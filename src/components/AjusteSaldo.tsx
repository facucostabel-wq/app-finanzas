import { useEffect, useState } from 'react'
import InputNumero from './InputNumero'
import { nombreCuenta, obtenerMovimiento, saldosAl, type Cuenta, type Movimiento } from '../lib/datos'
import { formatMonto, hoyISO, montoAEditable, parseMonto, type Moneda } from '../lib/format'
import { nombreCortoMoneda } from '../lib/monedas'
import { supabase } from '../lib/supabase'

const r2 = (n: number) => Math.round(n * 100) / 100

/** Día siguiente (YYYY-MM-DD), para pedir el saldo "al final de" un día. */
export function diaSiguiente(fecha: string): string {
  const [y, m, d] = fecha.split('-').map(Number)
  const x = new Date(y, m - 1, d + 1)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}

/**
 * Ajuste de saldo: decís cuánto hay realmente en la cuenta al final de un día y se
 * registra la diferencia con lo que dice la app. No cuenta como gasto ni ingreso.
 */
export default function AjusteSaldo(props: {
  cuenta: Cuenta
  monedas: Moneda[]
  monedaInicial?: Moneda
  /** Id del ajuste a editar; sin él, se crea uno nuevo. */
  editarId?: string | null
  onListo: () => void
  onCancelar: () => void
}) {
  const { cuenta, monedas, editarId, onListo, onCancelar } = props
  const [original, setOriginal] = useState<Movimiento | null>(null)
  const [cargando, setCargando] = useState(Boolean(editarId))
  const [fecha, setFecha] = useState(hoyISO())
  const [moneda, setMoneda] = useState<Moneda>(props.monedaInicial ?? monedas[0] ?? 'ARS')
  const [texto, setTexto] = useState('')
  const [negativo, setNegativo] = useState(false)
  const [nota, setNota] = useState('')
  const [enApp, setEnApp] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Al editar: traer el ajuste.
  useEffect(() => {
    if (!editarId) return
    obtenerMovimiento(editarId).then((m) => {
      if (!m || m.tipo !== 'ajuste' || m.cuenta_id !== cuenta.id) setError('No se encontró el ajuste.')
      else {
        setOriginal(m)
        setFecha(m.fecha)
        setMoneda(m.moneda)
        setNota(m.nota ?? '')
      }
      setCargando(false)
    })
  }, [editarId, cuenta.id])

  // Saldo que dice la app al final de ese día (sin contar el ajuste que se está editando).
  useEffect(() => {
    if (cargando || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return
    let vigente = true
    setEnApp(null)
    saldosAl(diaSiguiente(fecha))
      .then((ss) => {
        if (!vigente) return
        let v = ss.find((s) => s.cuenta_id === cuenta.id && s.moneda === moneda)?.monto ?? 0
        if (original && original.moneda === moneda && original.fecha <= fecha) v -= original.monto
        setEnApp(r2(v))
      })
      .catch((e: Error) => vigente && setError(`No se pudo calcular el saldo: ${e.message}`))
    return () => {
      vigente = false
    }
  }, [cargando, fecha, moneda, cuenta.id, original])

  // Al editar, el saldo real arranca en lo que quedó con el ajuste guardado.
  useEffect(() => {
    if (!original || enApp === null || texto) return
    const real = r2(enApp + original.monto)
    setNegativo(real < 0)
    setTexto(montoAEditable(Math.abs(real)))
    // Solo la primera vez que se conoce el saldo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [original, enApp])

  const limpio = texto.trim()
  const absoluto = /^0+(,0*)?$/.test(limpio) ? 0 : parseMonto(limpio)
  const real = absoluto === null ? null : negativo ? -absoluto : absoluto
  const diferencia = real === null || enApp === null ? null : r2(real - enApp)

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return setError('Elegí la fecha.')
    if (real === null) return setError('Escribí cuánto hay realmente en la cuenta. Ejemplo: 150.000 o 150000,50')
    if (diferencia === null) return setError('Todavía se está calculando el saldo, probá de nuevo en un segundo.')
    if (Math.abs(diferencia) < 0.005) return setError('Coincide con lo que dice la app: no hace falta ajuste.')
    const datos = { tipo: 'ajuste', fecha, monto: diferencia, moneda, cuenta_id: cuenta.id, nota: nota.trim() || null }
    setBusy(true)
    const { error } = original
      ? await supabase.from('movimientos').update(datos).eq('id', original.id)
      : await supabase
          .from('movimientos')
          .insert({ ...datos, categoria_id: null, cuenta_destino_id: null, forma_pago: null, activo_id: null, cantidad: null })
    setBusy(false)
    if (error) {
      const faltaSql = error.code === '23514' && /tipo_check|monto_check/.test(error.message)
      return setError(faltaSql ? 'Falta correr el SQL 0023 en Supabase para poder guardar ajustes.' : error.message)
    }
    onListo()
  }

  async function borrar() {
    if (!original || !window.confirm('¿Borrar este ajuste? El saldo vuelve a ser el que calcula la app.')) return
    setBusy(true)
    const { error } = await supabase.from('movimientos').delete().eq('id', original.id)
    setBusy(false)
    if (error) return setError(error.message)
    onListo()
  }

  if (cargando) return <section className="card ajuste-saldo muted">Cargando…</section>

  return (
    <form className="card formulario ajuste-saldo" onSubmit={guardar}>
      <h2>{original ? 'Editar ajuste' : 'Ajustar saldo'}</h2>
      <p className="muted chico">
        Poné cuánto hay realmente en {nombreCuenta(cuenta)} y se registra la diferencia. No cuenta como gasto ni como ingreso.
      </p>
      <label>
        Fecha
        <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} max="2100-12-31" />
      </label>
      {monedas.length > 1 && (
        <div className="grupo">
          <span className="grupo-titulo">Moneda</span>
          <div className="chips">
            {monedas.map((m) => (
              <button type="button" key={m} className="chip" aria-pressed={moneda === m} onClick={() => setMoneda(m)}>
                {nombreCortoMoneda(m)}
              </button>
            ))}
          </div>
        </div>
      )}
      <label>
        Saldo real al final de ese día{monedas.length > 1 ? ` (${moneda})` : ''}
        <InputNumero value={texto} onChange={setTexto} placeholder="Ej.: 150.000" autoFocus={!original} />
      </label>
      <label className="check">
        <input type="checkbox" checked={negativo} onChange={(e) => setNegativo(e.target.checked)} />
        <span>Está en negativo (descubierto)</span>
      </label>
      <div className="ajuste-calculo" aria-live="polite">
        <p>
          <span className="muted">Según la app</span>
          <span>{enApp === null ? '…' : formatMonto(enApp, moneda)}</span>
        </p>
        <p>
          <span className="muted">Ajuste</span>
          <strong className={diferencia && diferencia < 0 ? 'negativo' : ''}>
            {diferencia === null
              ? '—'
              : Math.abs(diferencia) < 0.005
                ? 'Coincide'
                : `${diferencia > 0 ? '+' : '−'} ${formatMonto(Math.abs(diferencia), moneda)}`}
          </strong>
        </p>
      </div>
      <label>
        Nota (opcional)
        <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={120} placeholder="Ej.: diferencia con el homebanking" />
      </label>
      {error && <p className="error">{error}</p>}
      <div className="ajuste-botones">
        <button type="submit" className="primary" disabled={busy}>
          {original ? 'Guardar cambios' : 'Guardar ajuste'}
        </button>
        <button type="button" className="link" onClick={onCancelar} disabled={busy}>
          Cancelar
        </button>
        {original && (
          <button type="button" className="link texto-peligro" onClick={borrar} disabled={busy}>
            Borrar ajuste
          </button>
        )}
      </div>
    </form>
  )
}
