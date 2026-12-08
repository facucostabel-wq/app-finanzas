import { Link } from 'react-router-dom'
import type { Cuenta, Movimiento } from '../lib/datos'
import { formatMonto, hoyISO, type Moneda } from '../lib/format'
import { Oculto } from '../lib/ocultar'
import {
  armarResumen,
  cierresAlrededor,
  mesUltimoCierre,
  useCierresTarjeta,
  useMovimientosTarjetas,
  useSaldoTarjetaAl,
} from '../lib/tarjetas'

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const r2 = (n: number) => Math.round(n * 100) / 100
const lista = (m: Map<Moneda, number>) =>
  [...m].filter(([, v]) => Math.abs(v) >= 0.005).map(([mo, v]) => formatMonto(r2(v), mo)).join(' + ') || formatMonto(0, 'ARS')

/**
 * Un resumen de tarjeta. Si ya cerró: lo que había que pagar (la deuda de la tarjeta al
 * cierre, que incluye lo que haya quedado del anterior), cuánto pagaste después y cuánto
 * falta. Si todavía no cerró (o es el próximo): lo cargado hasta ahora.
 */
export default function ResumenTarjeta(props: {
  tarjetaId: string
  anterior: string
  cierre: string
  hastaPagos: string
  movs: Movimiento[]
  hoy: string
  titulo?: string
  /** Muestra "Pagar resumen" cuando falta pagar. */
  conPagar?: boolean
}) {
  const { tarjetaId, anterior, cierre, hastaPagos, movs, hoy, titulo, conPagar } = props
  const cerrado = cierre <= hoy
  const saldo = useSaldoTarjetaAl(tarjetaId, cerrado ? cierre : null)
  const saldoAnterior = useSaldoTarjetaAl(tarjetaId, cerrado ? anterior : null)
  if (cerrado && (!saldo || !saldoAnterior)) return <p className="muted chico">Calculando el resumen…</p>
  const resumen = armarResumen(tarjetaId, anterior, cierre, hastaPagos, movs, cerrado ? saldo! : undefined)
  const falta = new Map<Moneda, number>()
  for (const [m, v] of resumen.total) falta.set(m, Math.max(0, v - (resumen.pagado.get(m) ?? 0)))
  const saldado = [...falta.values()].every((v) => v < 0.005)
  // Como en el resumen del banco: saldo anterior − pagos del período + compras = a pagar.
  const pagosPeriodo = new Map<Moneda, number>()
  for (const m of movs)
    if (m.cuenta_destino_id === tarjetaId && m.tipo === 'transferencia' && m.fecha > anterior && m.fecha <= cierre)
      pagosPeriodo.set(m.moneda, (pagosPeriodo.get(m.moneda) ?? 0) + m.monto)
  const deudaAnterior = new Map<Moneda, number>()
  if (saldoAnterior) for (const [m, v] of saldoAnterior) if (Math.abs(v) >= 0.005) deudaAnterior.set(m, -v)
  const conDetalle = cerrado && (deudaAnterior.size > 0 || pagosPeriodo.size > 0)
  return (
    <div className="resumen-tarjeta">
      <div className="resumen-tarjeta-fila">
        <span className="resumen-tarjeta-titulo">
          {titulo ?? (cerrado ? `Resumen que cerró el ${dm(cierre)}` : `Resumen que cierra el ${dm(cierre)}`)}
          <small className="muted">
            Compras del {dm(nextDay(anterior))} al {dm(cierre)}
            {cerrado && (
              <>
                : <Oculto>{lista(resumen.compras)}</Oculto>
              </>
            )}
          </small>
          {conDetalle && (
            <small className="muted">
              Saldo anterior <Oculto>{lista(deudaAnterior)}</Oculto> − pagos del período <Oculto>{lista(pagosPeriodo)}</Oculto> +
              compras
            </small>
          )}
        </span>
        <strong>
          <Oculto>{lista(resumen.total)}</Oculto>
        </strong>
      </div>
      {cerrado ? (
        <div className="resumen-tarjeta-fila chico">
          <span className="muted">
            Pagaste <Oculto>{lista(resumen.pagado)}</Oculto>
          </span>
          {saldado ? (
            <span className="positivo">Pagado</span>
          ) : (
            <span className="negativo">
              Falta <Oculto>{lista(falta)}</Oculto>
            </span>
          )}
        </div>
      ) : (
        <p className="muted chico">Lleva lo cargado hasta hoy y las cuotas que caen en este resumen.</p>
      )}
      {cerrado && !saldado && conPagar && (
        <Link to={`/nuevo?tipo=pago_tarjeta&tarjeta=${tarjetaId}`} className="boton-contorno pagar-resumen">
          Pagar resumen
        </Link>
      )}
    </div>
  )
}

function nextDay(iso: string) {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + 1)
  return d.toISOString().slice(0, 10)
}

/** Para la pantalla de una tarjeta: el último resumen cerrado y el próximo. */
export function ResumenesDeTarjeta({ cuenta }: { cuenta: Cuenta }) {
  const { cierres, loading } = useCierresTarjeta()
  const hoy = hoyISO()
  const mesUlt = loading ? null : mesUltimoCierre(cuenta, hoy, cierres)
  const f = mesUlt ? cierresAlrededor(cuenta, mesUlt, cierres) : null
  const movs = useMovimientosTarjetas([cuenta.id], f?.anterior ?? null, f?.siguiente ?? null)
  if (loading) return null
  if (!mesUlt || !f?.actual || !f.anterior || !f.siguiente)
    return (
      <p className="muted chico resumenes-tarjeta">
        Para ver los resúmenes de esta tarjeta, cargale el día de cierre en{' '}
        <Link to={`/cuentas/${cuenta.cuenta_padre_id ?? cuenta.id}/editar`}>sus datos</Link>.
      </p>
    )
  if (!movs) return null
  return (
    <section className="card resumenes-tarjeta">
      <ResumenTarjeta tarjetaId={cuenta.id} anterior={f.anterior} cierre={f.actual} hastaPagos={f.siguiente} movs={movs} hoy={hoy} conPagar />
      <ResumenTarjeta
        tarjetaId={cuenta.id}
        anterior={f.actual}
        cierre={f.siguiente}
        hastaPagos={f.siguiente}
        movs={movs}
        hoy={hoy}
        titulo={`Próximo resumen (cierra cerca del ${dm(f.siguiente)})`}
      />
    </section>
  )
}
