import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, CreditCard, Funnel, Pencil, Scale, TriangleAlert } from 'lucide-react'
import BottomNav from '../components/BottomNav'
import BotonMenu from '../components/BotonMenu'
import Combobox from '../components/Combobox'
import FilaMovimiento, { coincideBusqueda, useContextoFilas } from '../components/FilaMovimiento'
import AjusteSaldo, { diaSiguiente } from '../components/AjusteSaldo'
import { ResumenesDeTarjeta } from '../components/ResumenTarjeta'
import {
  CAMPOS_MOV,
  TEXTO_TIPO_CUENTA,
  admiteAjuste,
  efectoEnCuenta,
  esCuentaDisponible,
  nombreCuenta,
  normalizar,
  ordenarMonedas,
  saldosAl,
  useCuentas,
  useCuotasFuturas,
  type Cuenta,
  type Movimiento,
  type SaldoInicial,
} from '../lib/datos'
import { formatMonto, hoyISO, mesActual, moverMes, nombreDia, nombreMes, rangoMes, type Moneda } from '../lib/format'
import { nombreCortoMoneda } from '../lib/monedas'
import { Oculto } from '../lib/ocultar'
import { usePerfil } from '../lib/perfil'
import { supabase } from '../lib/supabase'

const r2 = (n: number) => Math.round(n * 100) / 100
const MANANA = () => diaSiguiente(hoyISO())

function textoSaldo(tipo: Cuenta['tipo'], monto: number, moneda: Moneda) {
  if ((tipo === 'tarjeta' || tipo === 'grupo' || tipo === 'persona') && monto < 0) return `Debés ${formatMonto(r2(-monto), moneda)}`
  if (tipo === 'grupo' || tipo === 'persona') return `Te ${tipo === 'persona' ? 'debe' : 'deben'} ${formatMonto(r2(monto), moneda)}`
  return formatMonto(r2(monto), moneda)
}

/** Saldos de hoy (con todo lo cargado hasta hoy inclusive). */
function useSaldosHoy() {
  const [saldos, setSaldos] = useState<SaldoInicial[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const recargar = useCallback(() => {
    saldosAl(MANANA())
      .then((s) => {
        setSaldos(s)
        setError(null)
      })
      .catch((e: Error) => setError(e.message))
  }, [])
  useEffect(() => {
    recargar()
  }, [recargar])
  return { saldos, error, recargar }
}

const enlaceCuenta = (c: Cuenta) =>
  c.tipo === 'grupo' && c.grupo_id ? `/grupos/${c.grupo_id}` : c.tipo === 'persona' ? `/deudas/${c.id}` : `/cuentas/${c.id}`

/** Sección "Cuentas": todas las cuentas con su saldo de hoy. */
export default function Cuentas() {
  const { cuentas, loading, error: errorCuentas } = useCuentas()
  const { saldos, error } = useSaldosHoy()
  const { perfil } = usePerfil()
  const favoritas = perfil?.monedas_favoritas ?? []
  const futuras = useCuotasFuturas(MANANA())
  const [verOcultas, setVerOcultas] = useState(false)

  const saldosDe = (id: string) =>
    ordenarMonedas(
      (saldos ?? []).filter((s) => s.cuenta_id === id && Math.abs(s.monto) >= 0.005).map((s) => s.moneda),
      favoritas,
    ).map((m) => ({ moneda: m, monto: saldos!.find((s) => s.cuenta_id === id && s.moneda === m)!.monto }))
  const padre = new Map(cuentas.map((c) => [c.id, c]))
  const activas = cuentas.filter((c) => c.activa)
  const ocultas = cuentas.filter((c) => !c.activa && !['grupo', 'persona'].includes(c.tipo))
  const grupos = [
    { titulo: 'Para gastar', filas: activas.filter((c) => esCuentaDisponible(c.tipo)) },
    { titulo: 'En brokers', filas: activas.filter((c) => c.tipo === 'broker') },
    { titulo: 'Tarjetas', filas: activas.filter((c) => c.tipo === 'tarjeta') },
    { titulo: 'Deudas 1 a 1', filas: activas.filter((c) => c.tipo === 'persona' && saldosDe(c.id).length > 0) },
    { titulo: 'En grupos', filas: activas.filter((c) => c.tipo === 'grupo' && saldosDe(c.id).length > 0) },
  ].filter((g) => g.filas.length > 0)

  const fila = (c: Cuenta) => {
    const ss = saldosDe(c.id)
    const cuotas = c.tipo === 'tarjeta' ? futuras.filter((f) => f.cuenta_id === c.id) : []
    const negativa = admiteAjuste(c.tipo) && ss.some((s) => s.monto < -0.005)
    return (
      <li key={c.id}>
        <Link to={enlaceCuenta(c)} className={`fila cuenta-fila ${c.activa ? '' : 'inactiva'}`}>
          <div className="cuenta-nombre">
            <div>
              {nombreCuenta(c)}
              {negativa && (
                <span className="icono-alerta" title="Saldo negativo">
                  <TriangleAlert size={15} strokeWidth={2.2} aria-label="Saldo negativo" />
                </span>
              )}
            </div>
            <div className="muted chico">
              {TEXTO_TIPO_CUENTA[c.tipo]}
              {c.cuenta_padre_id && padre.get(c.cuenta_padre_id) ? ` · ${padre.get(c.cuenta_padre_id)!.nombre}` : ''}
            </div>
          </div>
          <div className="cuenta-saldos">
            {saldos === null ? (
              <span className="muted">…</span>
            ) : ss.length === 0 ? (
              <span className="muted">{formatMonto(0, favoritas[0] ?? 'ARS')}</span>
            ) : (
              ss.map((s) => (
                <span key={s.moneda} className={s.monto < 0 && admiteAjuste(c.tipo) ? 'negativo' : ''}>
                  <Oculto>{textoSaldo(c.tipo, s.monto, s.moneda)}</Oculto>
                </span>
              ))
            )}
            {cuotas.map((f) => (
              <span key={`f-${f.moneda}`} className="muted chico">
                + <Oculto>{formatMonto(r2(f.monto), f.moneda)}</Oculto> en cuotas
              </span>
            ))}
          </div>
          <span className="flecha" aria-hidden="true">
            ›
          </span>
        </Link>
      </li>
    )
  }

  return (
    <main className="screen con-nav cuentas">
      <header className="topbar">
        <div className="topbar-izq">
          <BotonMenu />
          <h1>Cuentas</h1>
        </div>
      </header>
      {(error || errorCuentas) && <p className="error">No se pudieron cargar los saldos: {error ?? errorCuentas}</p>}
      {loading ? (
        <p className="muted">Cargando…</p>
      ) : cuentas.length === 0 ? (
        <p className="muted">
          Todavía no tenés cuentas. <Link to="/cuentas/nueva">Creá la primera</Link>.
        </p>
      ) : (
        <>
          <p className="muted chico">Saldo de hoy, con todo lo cargado hasta hoy inclusive. Tocá una cuenta para ver sus movimientos.</p>
          {grupos.map((g) => (
            <section key={g.titulo}>
              <h2 className="dia-titulo">{g.titulo}</h2>
              <ul className="lista card">{g.filas.map(fila)}</ul>
            </section>
          ))}
          {ocultas.length > 0 && (
            <section>
              <button className="link-discreto" onClick={() => setVerOcultas((v) => !v)} aria-expanded={verOcultas}>
                {verOcultas ? 'Esconder' : 'Ver'} cuentas ocultas ({ocultas.length})
              </button>
              {verOcultas && <ul className="lista card">{ocultas.map(fila)}</ul>}
            </section>
          )}
          <Link to="/cuentas/nueva" className="boton-contorno agregar-cuenta">
            + Agregar cuenta
          </Link>
        </>
      )}
      <BottomNav />
    </main>
  )
}

type Periodo = 'mes' | 'todo' | 'fechas'
type FiltroTipo = '' | 'entradas' | 'salidas' | 'ajustes'
type MovConSaldo = Movimiento & { creado_at: string; saldo: number | null }

/** Todos los movimientos de una cuenta (como origen o destino) en un rango, del más viejo al más nuevo. */
async function movimientosDeCuenta(id: string, desde: string | null, hasta: string | null) {
  const todos: (Movimiento & { creado_at: string })[] = []
  for (let i = 0; ; i += 1000) {
    let q = supabase.from('movimientos').select(`${CAMPOS_MOV}, creado_at`).or(`cuenta_id.eq.${id},cuenta_destino_id.eq.${id}`)
    if (desde) q = q.gte('fecha', desde)
    if (hasta) q = q.lt('fecha', hasta)
    const { data, error } = await q
      .order('fecha')
      .order('creado_at')
      .range(i, i + 999)
    if (error) throw new Error(error.message)
    const filas = (data ?? []) as Record<string, unknown>[]
    todos.push(...filas.map((m) => ({ ...normalizar(m), creado_at: String(m.creado_at ?? '') })))
    if (filas.length < 1000) break
  }
  return todos
}


/** Una cuenta: saldo de hoy, ajuste de saldo y sus movimientos por mes, históricos o entre fechas. */
export function CuentaDetalle() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const ctx = useContextoFilas()
  const { cuentas } = ctx
  const { perfil } = usePerfil()
  const favoritas = perfil?.monedas_favoritas ?? []
  const desdeSaldos = perfil?.saldo_inicial_fecha ?? null
  const cuenta = cuentas.find((c) => c.id === id)
  const { saldos: saldosHoy, recargar: recargarHoy } = useSaldosHoy()
  const futuras = useCuotasFuturas(MANANA()).filter((f) => f.cuenta_id === id)

  // Período y filtros en la URL: al volver de un movimiento quedan como estaban.
  const periodo = (params.get('periodo') as Periodo) || 'mes'
  const mes = params.get('mes') || mesActual()
  const desde = params.get('desde') || ''
  const hasta = params.get('hasta') || ''
  const filtroMoneda = params.get('moneda') || ''
  const filtroTipo = (params.get('tipo') as FiltroTipo) || ''
  const filtroCategoria = params.get('categoria') || ''
  const busqueda = params.get('q') || ''
  const editarAjuste = params.get('ajuste')
  const [ajustando, setAjustando] = useState(false)
  const [verFiltros, setVerFiltros] = useState(Boolean(filtroTipo || filtroCategoria || busqueda))
  const cambiar = (cambios: Record<string, string | null>) => {
    const nuevos = new URLSearchParams(params)
    for (const [k, v] of Object.entries(cambios)) {
      if (v) nuevos.set(k, v)
      else nuevos.delete(k)
    }
    setParams(nuevos, { replace: true })
  }

  // Rango a consultar: [inicio, fin).
  const rango = useMemo((): { inicio: string | null; fin: string | null } | null => {
    if (periodo === 'todo') return { inicio: null, fin: null }
    if (periodo === 'fechas') {
      if (!desde || !hasta || desde > hasta) return null
      return { inicio: desde, fin: diaSiguiente(hasta) }
    }
    const r = rangoMes(mes)
    return { inicio: r.desde, fin: r.hasta }
  }, [periodo, mes, desde, hasta])

  const [movs, setMovs] = useState<(Movimiento & { creado_at: string })[] | null>(null)
  const [inicial, setInicial] = useState<SaldoInicial[]>([])
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!id || !rango) return
    let vigente = true
    setMovs(null)
    Promise.all([movimientosDeCuenta(id, rango.inicio, rango.fin), saldosAl(rango.inicio ?? '1900-01-01')])
      .then(([m, s]) => {
        if (!vigente) return
        setMovs(m)
        setInicial(s.filter((x) => x.cuenta_id === id))
        setError(null)
      })
      .catch((e: Error) => vigente && setError(e.message))
    return () => {
      vigente = false
    }
  }, [id, rango, version])

  // Saldo después de cada movimiento, por moneda (como el resumen del banco).
  const conSaldo: MovConSaldo[] = useMemo(() => {
    const acc = new Map(inicial.map((s) => [s.moneda, s.monto]))
    return (movs ?? []).map((m) => {
      if (desdeSaldos && m.fecha < desdeSaldos) return { ...m, saldo: null }
      const v = r2((acc.get(m.moneda) ?? 0) + efectoEnCuenta(m, id))
      acc.set(m.moneda, v)
      return { ...m, saldo: v }
    })
  }, [movs, inicial, id, desdeSaldos])

  if (!cuenta) return <main className="screen center muted">{ctx.cuentas.length ? 'No se encontró la cuenta.' : 'Cargando…'}</main>

  const esTarjeta = cuenta.tipo === 'tarjeta'
  const ajustable = admiteAjuste(cuenta.tipo)
  const hoyDe = (saldosHoy ?? []).filter((s) => s.cuenta_id === id)
  const monedas = ordenarMonedas(
    new Set([
      ...hoyDe.filter((s) => Math.abs(s.monto) >= 0.005).map((s) => s.moneda),
      ...inicial.filter((s) => Math.abs(s.monto) >= 0.005).map((s) => s.moneda),
      ...(movs ?? []).map((m) => m.moneda),
    ]),
    favoritas,
  )
  const monedasHoy = hoyDe.filter((s) => Math.abs(s.monto) >= 0.005)
  const monedasAjuste = ordenarMonedas(new Set([...monedas, ...favoritas.slice(0, 2)]), favoritas)

  // Filtros sobre la lista (el saldo de cada fila no cambia: es el de la cuenta).
  const filtrados = conSaldo.filter((m) => {
    if (filtroMoneda && m.moneda !== filtroMoneda) return false
    const efecto = efectoEnCuenta(m, id)
    if (filtroTipo === 'ajustes' && m.tipo !== 'ajuste') return false
    if (filtroTipo === 'entradas' && (m.tipo === 'ajuste' || efecto <= 0)) return false
    if (filtroTipo === 'salidas' && (m.tipo === 'ajuste' || efecto >= 0)) return false
    if (filtroCategoria && m.categoria_id !== filtroCategoria) return false
    if (busqueda && !coincideBusqueda(m, ctx, busqueda)) return false
    return true
  })
  const hayFiltro = Boolean(filtroTipo || filtroCategoria || busqueda)

  // Totales de lo que se ve, por moneda.
  const totales = new Map<Moneda, { entra: number; sale: number; ajuste: number }>()
  for (const m of filtrados) {
    const t = totales.get(m.moneda) ?? { entra: 0, sale: 0, ajuste: 0 }
    const e = efectoEnCuenta(m, id)
    if (m.tipo === 'ajuste') t.ajuste += e
    else if (e > 0) t.entra += e
    else t.sale += -e
    totales.set(m.moneda, t)
  }
  // Saldo al empezar y al terminar el período (de toda la cuenta, sin filtros de tipo).
  const finalDe = (moneda: Moneda) => {
    const ult = [...conSaldo].reverse().find((m) => m.moneda === moneda && m.saldo !== null)
    return ult ? ult.saldo! : (inicial.find((s) => s.moneda === moneda)?.monto ?? 0)
  }
  const monedasVista = filtroMoneda ? [filtroMoneda] : monedas

  // Por día, del más nuevo al más viejo.
  const dias: { fecha: string; items: MovConSaldo[] }[] = []
  for (const m of [...filtrados].reverse()) {
    const ultimo = dias[dias.length - 1]
    if (ultimo && ultimo.fecha === m.fecha) ultimo.items.push(m)
    else dias.push({ fecha: m.fecha, items: [m] })
  }

  const alListo = () => {
    setAjustando(false)
    cambiar({ ajuste: null })
    recargarHoy()
    setVersion((v) => v + 1)
  }
  const mesMax = esTarjeta ? moverMes(mesActual(), 24) : mesActual()
  const textoPeriodo =
    periodo === 'todo'
      ? 'en total'
      : periodo === 'fechas' && rango
        ? `del ${desde.split('-').reverse().join('/')} al ${hasta.split('-').reverse().join('/')}`
        : `en ${nombreMes(mes).toLowerCase()}`

  return (
    <main className="screen con-nav cuenta-detalle">
      <header className="topbar">
        <Link to="/cuentas" className="link">
          ← Cuentas
        </Link>
        <Link to={`/cuentas/${cuenta.cuenta_padre_id ?? cuenta.id}/editar`} className="boton-icono" aria-label="Editar cuenta">
          <Pencil size={18} strokeWidth={1.9} />
        </Link>
      </header>

      <section className="hero">
        <p className="hero-etiqueta">
          {nombreCuenta(cuenta)} · {esTarjeta ? 'deuda de hoy' : 'saldo de hoy'}
        </p>
        {saldosHoy === null ? (
          <p className="hero-monto muted">…</p>
        ) : monedasHoy.length === 0 ? (
          <p className="hero-monto">{formatMonto(0, favoritas[0] ?? 'ARS')}</p>
        ) : (
          monedasHoy.map((s, i) => (
            <p key={s.moneda} className={i === 0 ? `hero-monto ${s.monto < 0 && !esTarjeta ? 'negativo' : ''}` : 'hero-otras'}>
              <Oculto>{esTarjeta ? textoSaldo('tarjeta', s.monto, s.moneda) : formatMonto(r2(s.monto), s.moneda)}</Oculto>
            </p>
          ))
        )}
        {futuras.map((f) => (
          <p key={f.moneda} className="muted chico">
            y <Oculto>{formatMonto(r2(f.monto), f.moneda)}</Oculto> en cuotas a vencer
          </p>
        ))}
        {esTarjeta && (
          <Link to={`/nuevo?tipo=pago_tarjeta&tarjeta=${cuenta.id}`} className="boton-contorno ajustar">
            <CreditCard size={17} strokeWidth={1.9} aria-hidden="true" /> Pagar tarjeta
          </Link>
        )}
        {ajustable && !ajustando && !editarAjuste && (
          <button className="boton-contorno ajustar" onClick={() => setAjustando(true)}>
            <Scale size={17} strokeWidth={1.9} aria-hidden="true" /> Ajustar saldo
          </button>
        )}
      </section>

      {ajustable && (ajustando || editarAjuste) && (
        <AjusteSaldo
          key={editarAjuste ?? 'nuevo'}
          cuenta={cuenta}
          monedas={monedasAjuste}
          monedaInicial={filtroMoneda || monedas[0]}
          editarId={editarAjuste}
          onListo={alListo}
          onCancelar={() => {
            setAjustando(false)
            cambiar({ ajuste: null })
          }}
        />
      )}

      {esTarjeta && <ResumenesDeTarjeta cuenta={cuenta} />}

      <h2 className="seccion-titulo">Movimientos</h2>
      <div className="segmentado chico" role="group" aria-label="Período">
        {(
          [
            ['mes', 'Por mes'],
            ['todo', 'Histórico'],
            ['fechas', 'Entre fechas'],
          ] as [Periodo, string][]
        ).map(([v, t]) => (
          <button key={v} aria-pressed={periodo === v} onClick={() => cambiar({ periodo: v === 'mes' ? null : v })}>
            {t}
          </button>
        ))}
      </div>
      {periodo === 'mes' && (
        <div className="selector-mes">
          <button onClick={() => cambiar({ mes: moverMes(mes, -1) })} aria-label="Mes anterior">
            <ChevronLeft size={22} strokeWidth={2} />
          </button>
          <span className="mes-actual">{nombreMes(mes)}</span>
          <button onClick={() => cambiar({ mes: moverMes(mes, 1) })} aria-label="Mes siguiente" disabled={mes >= mesMax}>
            <ChevronRight size={22} strokeWidth={2} />
          </button>
        </div>
      )}
      {periodo === 'fechas' && (
        <div className="rango-fechas">
          <label>
            Desde
            <input type="date" value={desde} onChange={(e) => cambiar({ desde: e.target.value })} />
          </label>
          <label>
            Hasta
            <input type="date" value={hasta} onChange={(e) => cambiar({ hasta: e.target.value })} />
          </label>
        </div>
      )}

      <div className="filtros-cuenta">
        {monedas.length > 1 && (
          <div className="chips">
            <button className="chip" aria-pressed={!filtroMoneda} onClick={() => cambiar({ moneda: null })}>
              Todas
            </button>
            {monedas.map((m) => (
              <button key={m} className="chip" aria-pressed={filtroMoneda === m} onClick={() => cambiar({ moneda: m })}>
                {nombreCortoMoneda(m)}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className={`boton-icono ${hayFiltro || verFiltros ? 'activo' : ''}`}
          onClick={() => setVerFiltros((v) => !v)}
          aria-expanded={verFiltros}
          aria-label={hayFiltro ? 'Filtros (hay un filtro activo)' : 'Filtrar'}
        >
          <Funnel size={20} strokeWidth={1.9} />
          {hayFiltro && <span className="punto" aria-hidden="true" />}
        </button>
      </div>
      {verFiltros && (
        <section className="card filtros">
          <div className="segmentado chico" role="group" aria-label="Tipo">
            {(
              [
                ['', 'Todos'],
                ['entradas', 'Entradas'],
                ['salidas', 'Salidas'],
                ['ajustes', 'Ajustes'],
              ] as [FiltroTipo, string][]
            ).map(([v, t]) => (
              <button key={v} aria-pressed={filtroTipo === v} onClick={() => cambiar({ tipo: v || null })}>
                {t}
              </button>
            ))}
          </div>
          <Combobox
            etiqueta="Categoría"
            opciones={[
              { valor: '', texto: 'Todas' },
              ...ctx.categorias.map((c) => ({
                valor: c.id,
                texto: c.nombre,
                grupo: c.tipo === 'gasto' ? 'Gastos' : c.tipo === 'ingreso' ? 'Ingresos' : 'Inversiones',
              })),
            ]}
            valor={filtroCategoria}
            onCambio={(v) => cambiar({ categoria: v || null })}
          />
          <label>
            Buscar
            <input
              type="search"
              value={busqueda}
              onChange={(e) => cambiar({ q: e.target.value || null })}
              placeholder="Palabra, monto, nota…"
            />
          </label>
          {hayFiltro && (
            <button type="button" className="link" onClick={() => cambiar({ tipo: null, categoria: null, q: null })}>
              Quitar filtros
            </button>
          )}
        </section>
      )}

      {error && <p className="error">No se pudieron cargar los movimientos: {error}</p>}
      {!rango ? (
        <p className="muted">Elegí las dos fechas (la primera antes que la segunda).</p>
      ) : movs === null ? (
        <p className="muted">Cargando…</p>
      ) : (
        <>
          <section className="filtro-resumen cuenta-resumen" aria-live="polite">
            <p className="muted chico">
              {filtrados.length === 1 ? '1 movimiento' : `${filtrados.length} movimientos`} {textoPeriodo}
            </p>
            {monedasVista.map((m) => {
              const t = totales.get(m)
              return (
                <div key={m} className="cuenta-totales">
                  {t && (
                    <p className="filtro-totales">
                      {t.entra > 0 && <span className="monto ingreso">+ {formatMonto(r2(t.entra), m)}</span>}
                      {t.sale > 0 && <span className="monto gasto">− {formatMonto(r2(t.sale), m)}</span>}
                      {Math.abs(t.ajuste) >= 0.005 && (
                        <span className="monto ajuste">
                          ajustes {t.ajuste > 0 ? '+' : '−'} {formatMonto(r2(Math.abs(t.ajuste)), m)}
                        </span>
                      )}
                    </p>
                  )}
                  {!esTarjeta && (
                    <p className="muted chico">
                      {periodo === 'todo' ? 'Saldo inicial' : 'Saldo al empezar'}{' '}
                      <Oculto>{formatMonto(r2(inicial.find((s) => s.moneda === m)?.monto ?? 0), m)}</Oculto> → al terminar{' '}
                      <Oculto>{formatMonto(r2(finalDe(m)), m)}</Oculto>
                    </p>
                  )}
                </div>
              )
            })}
          </section>
          {dias.length === 0 ? (
            <p className="muted">{hayFiltro ? 'No hay movimientos con ese filtro.' : 'No hay movimientos en este período.'}</p>
          ) : (
            dias.map((d) => (
              <section key={d.fecha} className="dia">
                <h2 className="dia-titulo">
                  {nombreDia(d.fecha)}
                  {periodo !== 'mes' ? ` de ${nombreMes(d.fecha.slice(0, 7)).toLowerCase()}` : ''}
                </h2>
                <ul className="lista card">
                  {d.items.map((m) => (
                    <li key={m.id}>
                      <FilaMovimiento
                        m={m}
                        ctx={ctx}
                        cuentaVista={id}
                        extra={
                          m.saldo !== null && !esTarjeta ? (
                            <div className="mov-saldo">
                              <Oculto>{formatMonto(m.saldo, m.moneda)}</Oculto>
                            </div>
                          ) : null
                        }
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
          {desdeSaldos && conSaldo.some((m) => m.saldo === null) && (
            <p className="muted chico">
              Los movimientos anteriores al {desdeSaldos.split('-').reverse().join('/')} no cuentan para el saldo (lo elegiste en Ajustes).
            </p>
          )}
        </>
      )}
      <BottomNav />
    </main>
  )
}
