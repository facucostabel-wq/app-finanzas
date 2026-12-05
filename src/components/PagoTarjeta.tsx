import type { Cuenta, SaldoInicial } from '../lib/datos'
import { formatMonto, hoyISO, montoAEditable, type Moneda } from '../lib/format'
import { armarResumen, cierresAlrededor, mesUltimoCierre, useCierresTarjeta, useMovimientosTarjetas, useSaldoTarjetaAl } from '../lib/tarjetas'

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * Lo que falta pagar de una tarjeta: el resumen cerrado (si tiene día de cierre) o, si no,
 * todo lo que se debe. Ofrece un botón por moneda para completar el monto.
 */
export default function PagoTarjeta(props: {
  tarjeta: Cuenta
  saldos: SaldoInicial[]
  /** Movimiento que se está editando: no cuenta como ya pagado. */
  excluirId?: string
  monto: string
  moneda: Moneda
  onElegir: (monto: string, moneda: Moneda) => void
}) {
  const { tarjeta, saldos, excluirId, monto, moneda, onElegir } = props
  const { cierres, loading } = useCierresTarjeta()
  const hoy = hoyISO()
  const mesUlt = loading ? null : mesUltimoCierre(tarjeta, hoy, cierres)
  const f = mesUlt ? cierresAlrededor(tarjeta, mesUlt, cierres) : null
  const movs = useMovimientosTarjetas([tarjeta.id], f?.anterior ?? null, f?.siguiente ?? null)
  const saldoCierre = useSaldoTarjetaAl(tarjeta.id, f?.actual ?? null)

  let titulo: string
  let detalle: string | null = null
  const falta = new Map<Moneda, number>()
  if (f?.anterior && f.actual && f.siguiente && movs && saldoCierre) {
    const r = armarResumen(tarjeta.id, f.anterior, f.actual, f.siguiente, movs.filter((m) => m.id !== excluirId), saldoCierre)
    for (const [m, v] of r.total) falta.set(m, Math.max(0, r2(v - (r.pagado.get(m) ?? 0))))
    titulo = `Resumen que cerró el ${dm(f.actual)}`
    detalle = [...r.total]
      .map(([m, v]) => `A pagar ${formatMonto(r2(v), m)} · pagaste ${formatMonto(r2(r.pagado.get(m) ?? 0), m)}`)
      .join(' · ')
  } else {
    // Sin día de cierre: lo que se debe hoy (saldo negativo de la tarjeta).
    for (const s of saldos) if (s.cuenta_id === tarjeta.id && s.monto < -0.005) falta.set(s.moneda, r2(-s.monto))
    titulo = 'Lo que debés de esta tarjeta'
  }
  const opciones = [...falta].filter(([, v]) => v >= 0.01)

  return (
    <div className="pago-tarjeta">
      <p className="pago-tarjeta-titulo">{titulo}</p>
      {detalle && <p className="muted chico">{detalle}</p>}
      {opciones.length === 0 ? (
        <p className="muted chico">{loading || (f && (!movs || !saldoCierre)) ? 'Calculando…' : 'No queda nada por pagar.'}</p>
      ) : (
        <>
          <p className="chico negativo">Falta {opciones.map(([m, v]) => formatMonto(v, m)).join(' + ')}</p>
          <div className="chips">
            {opciones.map(([m, v]) => {
              const elegido = moneda === m && monto === montoAEditable(v)
              return (
                <button type="button" key={m} className="chip" aria-pressed={elegido} onClick={() => onElegir(montoAEditable(v), m)}>
                  {opciones.length > 1 ? `Pagar en ${m}: ` : 'Total '}
                  {formatMonto(v, m)}
                </button>
              )
            })}
          </div>
        </>
      )}
      {!tarjeta.dia_cierre && f === null && !loading && (
        <p className="muted chico">Con el día de cierre cargado en la tarjeta vas a ver el resumen exacto.</p>
      )}
    </div>
  )
}
