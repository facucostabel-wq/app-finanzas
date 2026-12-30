import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import IconoCategoria from './IconoCategoria'
import {
  TEXTO_FORMA_PAGO,
  TEXTO_TIPO,
  efectoEnCuenta,
  nombreCuenta,
  useActivos,
  useCategorias,
  useCuentas,
  type Cuenta,
  type Movimiento,
} from '../lib/datos'
import { useEtiquetas } from '../lib/etiquetas'
import { formatCantidad, formatMonto, formatPrecio } from '../lib/format'
import { supabase } from '../lib/supabase'

const SIGNO: Record<Movimiento['tipo'], string> = { gasto: '−', ingreso: '+', aporte: '→', rescate: '←', transferencia: '⇄', ajuste: '' }

/** Lo que hace falta para mostrar filas de movimientos: nombres de categorías, cuentas, cuotas, etiquetas. */
export function useContextoFilas() {
  const { categorias } = useCategorias()
  const { activos } = useActivos()
  const { cuentas } = useCuentas()
  const et = useEtiquetas()
  // Total de cuotas de cada compra, para mostrar "cuota 2 de 6".
  const [totalCuotas, setTotalCuotas] = useState<Map<string, number>>(new Map())
  useEffect(() => {
    supabase
      .from('compras_cuotas')
      .select('id, cuotas')
      .then(({ data }) => setTotalCuotas(new Map((data ?? []).map((c) => [c.id as string, c.cuotas as number]))))
  }, [])
  return {
    categorias,
    cuentas,
    et,
    nombres: new Map(categorias.map((c) => [c.id, c.nombre])),
    iconos: new Map(categorias.map((c) => [c.id, c.icono])),
    cuenta: new Map<string, Cuenta>(cuentas.map((c) => [c.id, c])),
    nombresActivo: new Map(activos.map((a) => [a.id, a.nombre])),
    totalCuotas,
  }
}

export type ContextoFilas = ReturnType<typeof useContextoFilas>

/** Título de un movimiento: su categoría, o qué tipo de movimiento sin categoría es. */
export function tituloMov(m: Movimiento, ctx: ContextoFilas) {
  if (m.tipo === 'ajuste') return 'Ajuste de saldo'
  if (m.categoria_id) return ctx.nombres.get(m.categoria_id) ?? '—'
  const destino = ctx.cuenta.get(m.cuenta_destino_id ?? '')
  const origen = ctx.cuenta.get(m.cuenta_id)
  if (destino?.tipo === 'tarjeta') return 'Pago de tarjeta'
  if (destino?.tipo === 'persona') return `Le diste plata a ${destino.nombre}`
  if (origen?.tipo === 'persona') return `${origen.nombre} te dio plata`
  return 'Transferencia'
}

const normalizarTexto = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * Busca por palabras en todo lo que se ve de un movimiento: categoría, subcategoría, cuentas,
 * nota, etiquetas, tipo, monto (con o sin puntos), moneda y fecha. Tienen que aparecer todas
 * las palabras, sin importar mayúsculas ni tildes.
 */
export function coincideBusqueda(m: Movimiento, ctx: ContextoFilas, busqueda: string) {
  const palabras = normalizarTexto(busqueda).split(/\s+/).filter(Boolean)
  if (!palabras.length) return true
  const cuentaDe = (id: string | null) => (id && ctx.cuenta.get(id) ? nombreCuenta(ctx.cuenta.get(id)!) : '')
  const monto = Math.abs(m.monto)
  const texto = normalizarTexto(
    [
      tituloMov(m, ctx),
      m.activo_id ? (ctx.nombresActivo.get(m.activo_id) ?? '') : '',
      cuentaDe(m.cuenta_id),
      cuentaDe(m.cuenta_destino_id),
      m.nota ?? '',
      ...ctx.et.deMovimiento(m).map((e) => `${e.nombre} #${e.nombre}`),
      TEXTO_TIPO[m.tipo],
      m.forma_pago ? TEXTO_FORMA_PAGO[m.forma_pago] : '',
      formatMonto(monto, m.moneda),
      String(monto),
      String(monto).replace('.', ','),
      m.moneda,
      m.fecha.split('-').reverse().join('/'),
    ].join(' | '),
  )
  return palabras.every((p) => texto.includes(p))
}

/** A dónde lleva tocar el movimiento: los ajustes se editan desde su cuenta. */
export const enlaceMov = (m: Movimiento) => (m.tipo === 'ajuste' ? `/cuentas/${m.cuenta_id}?ajuste=${m.id}` : `/movimiento/${m.id}`)

/**
 * Una fila de la lista de movimientos.
 * Con `cuentaVista`, el monto se muestra con el signo de lo que movió en esa cuenta
 * (como en un resumen del banco) y `extra` va debajo del monto (ej. el saldo).
 */
export default function FilaMovimiento({
  m,
  ctx,
  cuentaVista,
  extra,
}: {
  m: Movimiento
  ctx: ContextoFilas
  cuentaVista?: string
  extra?: ReactNode
}) {
  const titulo = tituloMov(m, ctx)
  const cuentaDe = (id: string | null) => (id && ctx.cuenta.get(id) ? nombreCuenta(ctx.cuenta.get(id)!) : '—')
  let signo = SIGNO[m.tipo]
  let clase: string = m.tipo
  let monto = m.monto
  if (m.tipo === 'ajuste') {
    signo = m.monto < 0 ? '−' : '+'
    monto = Math.abs(m.monto)
  }
  if (cuentaVista) {
    const efecto = efectoEnCuenta(m, cuentaVista)
    signo = efecto < 0 ? '−' : '+'
    clase = m.tipo === 'ajuste' ? 'ajuste' : efecto < 0 ? 'gasto' : 'ingreso'
    monto = Math.abs(efecto)
  }
  return (
    <Link to={enlaceMov(m)} className="fila fila-mov">
      <IconoCategoria nombre={titulo} tipo={m.tipo} icono={m.categoria_id ? ctx.iconos.get(m.categoria_id) : null} />
      <div className="mov-texto">
        <div className="mov-titulo">
          {titulo}
          {m.activo_id && <span className="muted"> · {ctx.nombresActivo.get(m.activo_id)}</span>}
        </div>
        <div className="muted chico mov-detalle">
          {m.tipo === 'transferencia'
            ? `${cuentaDe(m.cuenta_id)} → ${cuentaDe(m.cuenta_destino_id)}`
            : ((ctx.cuenta.get(m.cuenta_id) && nombreCuenta(ctx.cuenta.get(m.cuenta_id)!)) ??
              (m.forma_pago ? TEXTO_FORMA_PAGO[m.forma_pago] : TEXTO_TIPO[m.tipo]))}
          {m.cuota_n && m.compra_id
            ? `, cuota ${m.cuota_n}${ctx.totalCuotas.get(m.compra_id) ? ` de ${ctx.totalCuotas.get(m.compra_id)}` : ''}`
            : ''}
          {m.cantidad ? ` · ${formatCantidad(m.cantidad)} a ${formatPrecio(m.monto / m.cantidad, m.moneda)}` : ''}
          {m.nota ? ` · ${m.nota}` : ''}
          {ctx.et.deMovimiento(m).map((e) => (
            <span key={e.id} className="mov-etiqueta">
              #{e.nombre}
            </span>
          ))}
        </div>
      </div>
      <div className="mov-montos">
        <div className={`monto ${clase}`}>
          {signo} {formatMonto(monto, m.moneda)}
        </div>
        {extra}
      </div>
    </Link>
  )
}
