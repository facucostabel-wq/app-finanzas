import { Link } from 'react-router-dom'
import type { Cuenta } from '../lib/datos'
import { formatMonto, hoyISO, type Moneda } from '../lib/format'
import { Oculto } from '../lib/ocultar'
import {
  armarResumen,
  cierresAlrededor,
  mesUltimoCierre,
  useCierresTarjeta,
  useMovimientosTarjetas,
  type Resumen,
} from '../lib/tarjetas'

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const r2 = (n: number) => Math.round(n * 100) / 100
const lista = (m: Map<Moneda, number>) =>
  [...m].filter(([, v]) => Math.abs(v) >= 0.005).map(([mo, v]) => formatMonto(r2(v), mo)).join(' + ') || formatMonto(0, 'ARS')

/**
 * Un resumen de tarjeta: si ya cerró, cuánto suma, cuánto pagaste después del cierre y
 * cuánto falta; si todavía no cerró, cuánto lleva.
 */
export default function ResumenTarjeta({ resumen, hoy, titulo }: { resumen: Resumen; hoy: string; titulo?: string }) {
  const cerrado = resumen.cierre <= hoy
  const falta = new Map<Moneda, number>()
  for (const [m, v] of resumen.total) falta.set(m, Math.max(0, v - (resumen.pagado.get(m) ?? 0)))
  const saldado = [...falta.values()].every((v) => v < 0.005)
  return (
    <div className="resumen-tarjeta">
      <div className="resumen-tarjeta-fila">
        <span className="resumen-tarjeta-titulo">
          {titulo ?? (cerrado ? `Resumen que cerró el ${dm(resumen.cierre)}` : `Resumen que cierra el ${dm(resumen.cierre)}`)}
          <small className="muted">
            Compras del {dm(nextDay(resumen.desde))} al {dm(resumen.cierre)}
          </small>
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
        <Link to={`/cuentas/${cuenta.cuenta_padre_id ?? cuenta.id}`}>sus datos</Link>.
      </p>
    )
  if (!movs) return null
  return (
    <section className="card resumenes-tarjeta">
      <ResumenTarjeta resumen={armarResumen(cuenta.id, f.anterior, f.actual, f.siguiente, movs)} hoy={hoy} />
      <ResumenTarjeta
        resumen={armarResumen(cuenta.id, f.actual, f.siguiente, f.siguiente, movs)}
        hoy={hoy}
        titulo={`Próximo resumen (cierra cerca del ${dm(f.siguiente)})`}
      />
    </section>
  )
}
