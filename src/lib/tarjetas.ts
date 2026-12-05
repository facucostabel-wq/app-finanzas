import { useCallback, useEffect, useState } from 'react'
import { CAMPOS_MOV, normalizar, type Cuenta, type Movimiento } from './datos'
import { moverMes, type Mes, type Moneda } from './format'
import { supabase } from './supabase'

/** Fecha real de cierre de una tarjeta en un mes (cargada en el cierre de mes). */
export type CierreTarjeta = { id: string; cuenta_id: string; mes: string; fecha: string }

export function useCierresTarjeta() {
  const [cierres, setCierres] = useState<CierreTarjeta[]>([])
  const [falta, setFalta] = useState(false)
  const [loading, setLoading] = useState(true)
  const recargar = useCallback(async () => {
    const { data, error } = await supabase.from('cierres_tarjeta').select('id, cuenta_id, mes, fecha')
    setFalta(Boolean(error))
    setCierres((data ?? []) as CierreTarjeta[])
    setLoading(false)
  }, [])
  useEffect(() => {
    recargar()
  }, [recargar])
  return { cierres, falta, loading, recargar }
}

const ultimoDia = (mes: Mes) => {
  const [y, m] = mes.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

/**
 * Fecha de cierre de una tarjeta en un mes (igual que en la base): la real si se cargó;
 * si no, el día habitual (o el último del mes si es más corto). Null si no tiene ninguna.
 */
export function fechaCierre(c: Pick<Cuenta, 'id' | 'dia_cierre'>, mes: Mes, reales: CierreTarjeta[]): string | null {
  const real = reales.find((x) => x.cuenta_id === c.id && x.mes.slice(0, 7) === mes)
  if (real) return real.fecha
  if (!c.dia_cierre) return null
  return `${mes}-${String(Math.min(c.dia_cierre, ultimoDia(mes))).padStart(2, '0')}`
}

/** Movimientos de unas tarjetas (cargos y pagos) entre dos fechas, inclusive. */
export function useMovimientosTarjetas(ids: string[], desde: string | null, hasta: string | null) {
  const [movs, setMovs] = useState<Movimiento[] | null>(null)
  const clave = ids.join(',')
  useEffect(() => {
    if (!clave || !desde || !hasta) {
      setMovs([])
      return
    }
    let vigente = true
    supabase
      .from('movimientos')
      .select(CAMPOS_MOV)
      .or(`cuenta_id.in.(${clave}),cuenta_destino_id.in.(${clave})`)
      .gte('fecha', desde)
      .lte('fecha', hasta)
      .then(({ data }) => vigente && setMovs((data ?? []).map((m) => normalizar(m as Record<string, unknown>))))
    return () => {
      vigente = false
    }
  }, [clave, desde, hasta])
  return movs
}

export type Resumen = {
  /** Fecha de cierre del resumen y la del anterior (las compras van del día siguiente a esta, hasta el cierre). */
  cierre: string
  desde: string
  /** Lo que hay que pagar de ese resumen, por moneda: la deuda de la tarjeta al cierre. */
  total: Map<Moneda, number>
  /** Compras, cuotas y cargos del período (sin lo que quedó del resumen anterior). */
  compras: Map<Moneda, number>
  /** Pagos cargados después del cierre (hasta el cierre siguiente), por moneda. */
  pagado: Map<Moneda, number>
}

const sumar = (m: Map<Moneda, number>, moneda: Moneda, v: number) => m.set(moneda, (m.get(moneda) ?? 0) + v)

/**
 * Resumen de una tarjeta que cierra en `cierre`: lo que se debía al cierre (si se pasa
 * `saldoAlCierre`; si no, solo lo cargado en el período), lo cargado en (cierreAnterior, cierre]
 * y lo pagado en (cierre, hastaPagos].
 */
export function armarResumen(
  tarjetaId: string,
  cierreAnterior: string,
  cierre: string,
  hastaPagos: string,
  movs: Movimiento[],
  saldoAlCierre?: Map<Moneda, number>,
): Resumen {
  const compras = new Map<Moneda, number>()
  const pagado = new Map<Moneda, number>()
  for (const m of movs) {
    if (m.cuenta_id === tarjetaId && m.fecha > cierreAnterior && m.fecha <= cierre) {
      // Cargos: gastos, compras de inversiones o transferencias desde la tarjeta; devoluciones restan.
      if (m.tipo === 'ingreso' || m.tipo === 'rescate') sumar(compras, m.moneda, -m.monto)
      else sumar(compras, m.moneda, m.monto)
    }
    if (m.cuenta_destino_id === tarjetaId && m.tipo === 'transferencia' && m.fecha > cierre && m.fecha <= hastaPagos)
      sumar(pagado, m.moneda, m.monto)
  }
  let total = compras
  if (saldoAlCierre) {
    total = new Map()
    for (const mo of new Set([...saldoAlCierre.keys(), ...compras.keys()])) total.set(mo, Math.max(0, -(saldoAlCierre.get(mo) ?? 0)))
  }
  return { cierre, desde: cierreAnterior, total, compras, pagado }
}

/** Saldo de una tarjeta al final de un día, por moneda (negativo = deuda). */
export function useSaldoTarjetaAl(tarjetaId: string, fecha: string | null) {
  const [saldo, setSaldo] = useState<Map<Moneda, number> | null>(null)
  useEffect(() => {
    if (!fecha) return setSaldo(null)
    let vigente = true
    const d = new Date(`${fecha}T12:00:00`)
    d.setDate(d.getDate() + 1)
    supabase.rpc('saldos_al', { hasta: d.toISOString().slice(0, 10) }).then(({ data }) => {
      if (!vigente) return
      const m = new Map<Moneda, number>()
      for (const r of (data ?? []) as { cuenta_id: string; moneda: Moneda; monto: number }[])
        if (r.cuenta_id === tarjetaId) m.set(r.moneda, Number(r.monto))
      setSaldo(m)
    })
    return () => {
      vigente = false
    }
  }, [tarjetaId, fecha])
  return saldo
}

/** Fechas de cierre alrededor de un mes: la del mes anterior, la del mes y la del siguiente. */
export function cierresAlrededor(c: Pick<Cuenta, 'id' | 'dia_cierre'>, mes: Mes, reales: CierreTarjeta[]) {
  return {
    anterior: fechaCierre(c, moverMes(mes, -1), reales),
    actual: fechaCierre(c, mes, reales),
    siguiente: fechaCierre(c, moverMes(mes, 1), reales),
  }
}

/** Mes (YYYY-MM) del último resumen ya cerrado a la fecha `hoy`. */
export function mesUltimoCierre(c: Pick<Cuenta, 'id' | 'dia_cierre'>, hoy: string, reales: CierreTarjeta[]): Mes | null {
  const mes = hoy.slice(0, 7)
  const este = fechaCierre(c, mes, reales)
  if (!este) return null
  return este <= hoy ? mes : moverMes(mes, -1)
}
