import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import BottomNav from '../components/BottomNav'
import BotonMenu from '../components/BotonMenu'
import Combobox, { type Opcion } from '../components/Combobox'
import FilaMovimiento, { coincideBusqueda, useContextoFilas } from '../components/FilaMovimiento'
import { CalendarDays, Funnel, List } from 'lucide-react'
import { CAMPOS_MOV, TEXTO_TIPO_CUENTA, nombreCuenta, normalizar, useMovimientosDelMes, useSaldosCuentas, type Movimiento } from '../lib/datos'
import { supabase } from '../lib/supabase'
import { formatMonto, hoyISO, mesActual, nombreDia, nombreMes } from '../lib/format'
import { usePerfil } from '../lib/perfil'
import { ResumenesDeTarjeta } from '../components/ResumenTarjeta'
import { nombreCortoMoneda } from '../lib/monedas'
import { SelectorMes, useMes } from '../lib/mes'

/** Todos los movimientos de todos los meses (solo se piden al buscar en todos los meses). */
function useTodosLosMovimientos(activo: boolean) {
  const [movs, setMovs] = useState<Movimiento[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!activo || movs) return
    let vigente = true
    ;(async () => {
      const todos: Movimiento[] = []
      for (let i = 0; ; i += 1000) {
        const { data, error } = await supabase
          .from('movimientos')
          .select(CAMPOS_MOV)
          .order('fecha', { ascending: false })
          .order('creado_at', { ascending: false })
          .range(i, i + 999)
        if (error) throw new Error(error.message)
        todos.push(...(data ?? []).map((m) => normalizar(m as Record<string, unknown>)))
        if ((data ?? []).length < 1000) break
      }
      return todos
    })()
      .then((t) => vigente && setMovs(t))
      .catch((e: Error) => vigente && setError(e.message))
    return () => {
      vigente = false
    }
  }, [activo, movs])
  return { todos: movs, errorTodos: error }
}

export default function Movimientos() {
  const { mes } = useMes()
  const { movimientos, loading, error } = useMovimientosDelMes(mes)
  const ctx = useContextoFilas()
  const { categorias, cuentas, cuenta, et } = ctx
  const { saldos: saldosHoy } = useSaldosCuentas(mesActual())

  // Filtros por categoría y por cuenta (vienen en la URL, así se puede llegar desde el resumen).
  const [params, setParams] = useSearchParams()
  const filtroCategoria = params.get('categoria') ?? ''
  const filtroCuenta = params.get('cuenta') ?? ''
  const filtroMoneda = filtroCuenta ? (params.get('moneda') ?? '') : ''
  const filtroEtiqueta = params.get('etiqueta') ?? ''
  const busqueda = params.get('q') ?? ''
  const buscando = busqueda.trim() !== ''
  // Al buscar se puede ampliar a todos los meses.
  const enTodos = buscando && params.get('en') === 'todos'
  const { todos, errorTodos } = useTodosLosMovimientos(enTodos)
  const hayFiltro = Boolean(filtroCategoria || filtroCuenta || filtroEtiqueta || buscando)
  // Vista lista o calendario (se recuerda en el dispositivo).
  const [vista, setVista] = useState<'lista' | 'calendario'>(() => {
    try {
      return localStorage.getItem('vista_movimientos') === 'calendario' ? 'calendario' : 'lista'
    } catch {
      return 'lista'
    }
  })
  const cambiarVista = (v: 'lista' | 'calendario') => {
    setVista(v)
    try {
      localStorage.setItem('vista_movimientos', v)
    } catch {
      /* nada */
    }
  }
  const [diaElegido, setDiaElegido] = useState<string | null>(null)
  const { perfil } = usePerfil()
  const [verFiltros, setVerFiltros] = useState(hayFiltro)
  function cambiarFiltro(clave: 'categoria' | 'cuenta' | 'etiqueta' | 'q' | 'en', valor: string) {
    const nuevos = new URLSearchParams(params)
    if (clave === 'cuenta') {
      // "id|USD" = una moneda de la cuenta; "id" = la cuenta entera.
      const [id, moneda] = valor.split('|')
      nuevos.delete('moneda')
      if (moneda) nuevos.set('moneda', moneda)
      valor = id
    }
    if (valor) nuevos.set(clave, valor)
    else nuevos.delete(clave)
    setParams(nuevos, { replace: true })
  }

  const opcionesCategoria: Opcion[] = [
    { valor: '', texto: 'Todas' },
    ...categorias.map((c) => ({
      valor: c.id,
      texto: c.nombre,
      grupo: c.tipo === 'gasto' ? 'Gastos' : c.tipo === 'ingreso' ? 'Ingresos' : 'Inversiones',
    })),
  ]
  // Monedas de cada cuenta (por saldo o por movimientos del mes), para filtrar por una sola.
  const monedasDe = new Map<string, Set<string>>()
  const sumarMoneda = (id: string | null, m: string) => {
    if (!id) return
    if (!monedasDe.has(id)) monedasDe.set(id, new Set())
    monedasDe.get(id)!.add(m)
  }
  for (const x of saldosHoy) if (Math.abs(x.monto) >= 0.01) sumarMoneda(x.cuenta_id, x.moneda)
  for (const m of movimientos) {
    sumarMoneda(m.cuenta_id, m.moneda)
    sumarMoneda(m.cuenta_destino_id, m.moneda)
  }
  const opcionesCuenta: Opcion[] = [
    { valor: '', texto: 'Todas' },
    ...cuentas.flatMap((c) => {
      const monedas = [...(monedasDe.get(c.id) ?? [])].sort()
      const entera = { valor: c.id, texto: nombreCuenta(c), detalle: monedas.length > 1 ? 'Todas las monedas' : TEXTO_TIPO_CUENTA[c.tipo] }
      if (monedas.length <= 1) return [entera]
      return [
        entera,
        ...monedas.map((m) => ({ valor: `${c.id}|${m}`, texto: `${nombreCuenta(c)} · ${nombreCortoMoneda(m)}`, detalle: m })),
      ]
    }),
  ]

  const base = enTodos ? (todos ?? []) : movimientos
  const cargandoLista = enTodos ? todos === null && !errorTodos : loading
  const textoPeriodo = enTodos ? 'en todos los meses' : `en ${nombreMes(mes).toLowerCase()}`
  const filtrados = base.filter(
    (m) =>
      (!buscando || coincideBusqueda(m, ctx, busqueda)) &&
      (!filtroCategoria || m.categoria_id === filtroCategoria) &&
      (!filtroCuenta || m.cuenta_id === filtroCuenta || m.cuenta_destino_id === filtroCuenta) &&
      (!filtroMoneda || m.moneda === filtroMoneda) &&
      (!filtroEtiqueta || et.deMovimiento(m).some((e) => e.id === filtroEtiqueta)),
  )

  // Totales de lo filtrado, por moneda: lo que entró y lo que salió.
  const totales = new Map<string, { entra: number; sale: number }>()
  for (const m of filtrados) {
    const t = totales.get(m.moneda) ?? { entra: 0, sale: 0 }
    const entra =
      m.tipo === 'ingreso' ||
      m.tipo === 'rescate' ||
      (m.tipo === 'ajuste' && m.monto > 0) ||
      (m.tipo === 'transferencia' && filtroCuenta && m.cuenta_destino_id === filtroCuenta)
    if (m.tipo === 'transferencia' && !filtroCuenta) continue
    if (entra) t.entra += Math.abs(m.monto)
    else t.sale += Math.abs(m.monto)
    totales.set(m.moneda, t)
  }

  // Agrupa por día (ya vienen ordenados del más reciente al más viejo).
  const dias: { fecha: string; items: Movimiento[] }[] = []
  const porFecha = new Map<string, Movimiento[]>()
  for (const m of filtrados) {
    if (!porFecha.has(m.fecha)) {
      porFecha.set(m.fecha, [])
      dias.push({ fecha: m.fecha, items: porFecha.get(m.fecha)! })
    }
    porFecha.get(m.fecha)!.push(m)
  }

  const renderDia = (d: { fecha: string; items: Movimiento[] }) => (
          <section key={d.fecha} className="dia">
            <h2 className="dia-titulo">
              {nombreDia(d.fecha)}
              {enTodos ? ` de ${nombreMes(d.fecha.slice(0, 7)).toLowerCase()}` : ''}
            </h2>
            <ul className="lista card">
              {d.items.map((m) => (
                <li key={m.id}>
                  <FilaMovimiento m={m} ctx={ctx} />
                </li>
              ))}
            </ul>
          </section>
  )

  return (
    <main className="screen con-nav">
      <header className="topbar">
        <div className="topbar-izq">
          <BotonMenu />
          <h1>Movimientos</h1>
        </div>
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
      </header>
      <SelectorMes />
      {filtroCuenta && cuenta.get(filtroCuenta)?.tipo === 'tarjeta' && <ResumenesDeTarjeta cuenta={cuenta.get(filtroCuenta)!} />}
      <div className="segmentado chico vista-mov" role="group" aria-label="Vista">
        <button aria-pressed={vista === 'lista'} onClick={() => cambiarVista('lista')}>
          <List size={16} aria-hidden="true" /> Lista
        </button>
        <button aria-pressed={vista === 'calendario'} onClick={() => cambiarVista('calendario')}>
          <CalendarDays size={16} aria-hidden="true" /> Calendario
        </button>
      </div>

      {verFiltros && (
        <section className="card filtros">
          <label>
            Buscar
            <input
              type="search"
              value={busqueda}
              onChange={(e) => cambiarFiltro('q', e.target.value)}
              placeholder="Palabra, monto, cuenta, nota…"
              enterKeyHint="search"
            />
          </label>
          {buscando && (
            <div className="segmentado chico" role="group" aria-label="Dónde buscar">
              <button type="button" aria-pressed={!enTodos} onClick={() => cambiarFiltro('en', '')}>
                En {nombreMes(mes).split(' ')[0].toLowerCase()}
              </button>
              <button type="button" aria-pressed={enTodos} onClick={() => cambiarFiltro('en', 'todos')}>
                En todos los meses
              </button>
            </div>
          )}
          <Combobox etiqueta="Categoría" opciones={opcionesCategoria} valor={filtroCategoria} onCambio={(v) => cambiarFiltro('categoria', v)} />
          <Combobox
            etiqueta="Cuenta"
            opciones={opcionesCuenta}
            valor={filtroMoneda ? `${filtroCuenta}|${filtroMoneda}` : filtroCuenta}
            onCambio={(v) => cambiarFiltro('cuenta', v)}
          />
          {et.etiquetas.length > 0 && (
            <Combobox
              etiqueta="Etiqueta"
              opciones={[{ valor: '', texto: 'Todas' }, ...et.etiquetas.map((e) => ({ valor: e.id, texto: `#${e.nombre}` }))]}
              valor={filtroEtiqueta}
              onCambio={(v) => cambiarFiltro('etiqueta', v)}
            />
          )}
          {hayFiltro && (
            <button type="button" className="link" onClick={() => setParams({}, { replace: true })}>
              Quitar filtros
            </button>
          )}
        </section>
      )}

      {hayFiltro && !cargandoLista && (
        <section className="filtro-resumen" aria-live="polite">
          <p className="muted chico">
            {filtrados.length === 1 ? '1 movimiento' : `${filtrados.length} movimientos`} {textoPeriodo}
          </p>
          {[...totales.entries()].map(([moneda, t]) => (
            <p key={moneda} className="filtro-totales">
              {t.sale > 0 && <span className="monto gasto">− {formatMonto(t.sale, moneda)}</span>}
              {t.entra > 0 && <span className="monto ingreso">+ {formatMonto(t.entra, moneda)}</span>}
            </p>
          ))}
        </section>
      )}

      {(error || errorTodos) && <p className="error">No se pudieron cargar los movimientos: {error ?? errorTodos}</p>}
      {cargandoLista ? (
        <p className="muted">{enTodos ? 'Buscando en todos los meses…' : 'Cargando…'}</p>
      ) : dias.length === 0 ? (
        vista === 'lista' || enTodos || !dias.length ? (
          <p className="muted">
            {buscando ? `No hay movimientos con "${busqueda.trim()}" ${textoPeriodo}.` : hayFiltro ? 'No hay movimientos con ese filtro en este mes.' : 'No hay movimientos en este mes.'}
          </p>
        ) : null
      ) : (
        vista === 'lista' || enTodos ? (
          dias.map((d) => renderDia(d))
        ) : (
          <Calendario
            mes={mes}
            movimientos={filtrados}
            moneda={perfil?.monedas_favoritas?.[0] ?? 'ARS'}
            elegido={diaElegido}
            onElegir={(f) => setDiaElegido(f === diaElegido ? null : f)}
          >
            {diaElegido && (dias.find((d) => d.fecha === diaElegido) ? renderDia(dias.find((d) => d.fecha === diaElegido)!) : <p className="muted">Sin movimientos ese día.</p>)}
          </Calendario>
        )
      )}
      <BottomNav />
    </main>
  )
}

const corto = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n))

/** El mes en grilla: lo gastado cada día (más intenso, más gasto) y un punto si hubo ingresos. */
function Calendario(props: {
  mes: string
  movimientos: Movimiento[]
  moneda: string
  elegido: string | null
  onElegir: (fecha: string) => void
  children: React.ReactNode
}) {
  const { mes, movimientos, moneda, elegido, onElegir, children } = props
  const [y, m] = mes.split('-').map(Number)
  const diasMes = new Date(y, m, 0).getDate()
  const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7 // lunes primero
  const gasto = new Map<string, number>()
  const otras = new Set<string>()
  const ingreso = new Set<string>()
  for (const x of movimientos) {
    if (x.tipo === 'gasto') {
      if (x.moneda === moneda) gasto.set(x.fecha, (gasto.get(x.fecha) ?? 0) + x.monto)
      else otras.add(x.fecha)
    }
    if (x.tipo === 'ingreso') ingreso.add(x.fecha)
  }
  const max = Math.max(0, ...gasto.values())
  const total = [...gasto.values()].reduce((a, b) => a + b, 0)
  const hoy = hoyISO()
  const celdas: (string | null)[] = [...Array(offset).fill(null), ...Array.from({ length: diasMes }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`)]
  return (
    <section className="calendario">
      <div className="calendario-grilla" role="grid" aria-label={`Gastos de ${nombreMes(mes)}`}>
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => (
          <span key={i} className="calendario-dia-semana" aria-hidden="true">
            {d}
          </span>
        ))}
        {celdas.map((f, i) => {
          if (!f) return <span key={`v${i}`} />
          const g = gasto.get(f) ?? 0
          const intensidad = max ? g / max : 0
          return (
            <button
              key={f}
              className={`calendario-celda ${f === elegido ? 'elegida' : ''} ${f === hoy ? 'hoy' : ''} ${f > hoy ? 'futura' : ''}`}
              style={g ? { background: `color-mix(in srgb, var(--accent) ${Math.round(10 + intensidad * 45)}%, transparent)` } : undefined}
              onClick={() => onElegir(f)}
              aria-label={`${nombreDia(f)}: ${g ? formatMonto(g, moneda) : 'sin gastos'}`}
              aria-pressed={f === elegido}
            >
              <span className="calendario-numero">{Number(f.slice(8))}</span>
              <span className="calendario-monto">{g ? corto(g) : ''}</span>
              <span className="calendario-puntos" aria-hidden="true">
                {ingreso.has(f) && <i className="punto-ingreso" />}
                {otras.has(f) && <i className="punto-otra" />}
              </span>
            </button>
          )
        })}
      </div>
      <p className="muted chico calendario-leyenda">
        Gastos en {moneda} por día ({formatMonto(total, moneda)} en el mes). <i className="punto-ingreso" /> ingreso{' '}
        <i className="punto-otra" /> gasto en otra moneda. Tocá un día para ver el detalle.
      </p>
      {children}
    </section>
  )
}
