import type React from 'react'
import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import FranjaDemo from './components/FranjaDemo'
import AvisoPolitica from './components/AvisoPolitica'
import Tutorial from './components/Tutorial'
import { esDemo, horasRestantes } from './lib/demo'
import { sincronizarPush } from './lib/push'
import { usePilaNavegacion } from './lib/pila'
import { useAuth } from './lib/auth'
import { usePerfil } from './lib/perfil'
import { missingVars, supabase, supabaseMissingConfig, vinoDeRecuperacion } from './lib/supabase'
import Ajustes from './pages/Ajustes'
import Consentimiento from './pages/Consentimiento'
import GastoGrupoForm from './pages/GastoGrupoForm'
import GrupoDetalle from './pages/GrupoDetalle'
import Grupos from './pages/Grupos'
import Unirse from './pages/Unirse'
import Bienvenida from './pages/Bienvenida'
import CuentaForm from './pages/CuentaForm'
import Cuentas, { CuentaDetalle } from './pages/Cuentas'
import Demo from './pages/Demo'
import Ia from './pages/Ia'
import Presupuestos from './pages/Presupuestos'
import Etiquetas, { EtiquetaDetalle } from './pages/Etiquetas'
import Patrimonio from './pages/Patrimonio'
import Deudas, { DeudaDetalle } from './pages/Deudas'
import Home from './pages/Home'
import Inversiones from './pages/Inversiones'
import Login from './pages/Login'
import MovimientoForm from './pages/MovimientoForm'
import Movimientos from './pages/Movimientos'
import NuevaClave from './pages/NuevaClave'
import Objetivos from './pages/Objetivos'
import ObjetivoForm from './pages/ObjetivoForm'
import ObjetivoDetalle from './pages/ObjetivoDetalle'
import Cierre from './pages/Cierre'
import InversionDetalle from './pages/InversionDetalle'
import Privacidad from './pages/Privacidad'

export default function App() {
  const { session, loading } = useAuth()
  const { perfil, loading: perfilLoading } = usePerfil()
  const location = useLocation()
  const navigate = useNavigate()

  // Link de "recuperar contraseña": siempre a la pantalla para elegir una nueva,
  // aunque Supabase lo haya mandado a la página principal.
  useEffect(() => {
    if (vinoDeRecuperacion) navigate('/nueva-clave', { replace: true })
    const { data } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === 'PASSWORD_RECOVERY') navigate('/nueva-clave', { replace: true })
    })
    return () => data.subscription.unsubscribe()
  }, [navigate])

  // Botón atrás del celular: primero al Resumen, después sale de la app.
  usePilaNavegacion(Boolean(session) && !loading)

  // Si este dispositivo tenía avisos activos, quedan a nombre de la cuenta que entró.
  const uid = session?.user.id
  const demo = esDemo(session)
  useEffect(() => {
    if (uid && !demo) sincronizarPush()
  }, [uid, demo])

  // La demo dura 24 horas: después se cierra (y el servidor la borra con todo).
  useEffect(() => {
    if (!demo) return
    const revisar = () => {
      if (horasRestantes(session) > 0) return
      supabase.auth.signOut({ scope: 'local' }).catch(() => {})
      navigate('/ingresar?demo_terminada', { replace: true })
    }
    revisar()
    const t = setInterval(revisar, 60_000)
    return () => clearInterval(t)
  }, [demo, session, navigate])

  // Si alguien abre un link (ej. invitación a un grupo) sin estar logueado, se guarda
  // adónde iba y se lo lleva ahí después de ingresar.
  useEffect(() => {
    if (!session && location.pathname.startsWith('/unirse/')) {
      try {
        sessionStorage.setItem('volver_a', location.pathname)
      } catch {
        /* sin almacenamiento */
      }
    }
    if (session) {
      let destino: string | null = null
      try {
        destino = sessionStorage.getItem('volver_a')
        sessionStorage.removeItem('volver_a')
      } catch {
        /* sin almacenamiento */
      }
      if (destino && destino !== location.pathname) navigate(destino, { replace: true })
    }
  }, [session, location.pathname, navigate])

  if (supabaseMissingConfig) {
    return (
      <main className="screen center">
        <h1>Falta configurar Supabase</h1>
        <p className="muted">Faltan estas variables en Vercel: {missingVars.join(' y ')}.</p>
        <p className="muted">Versión publicada: {__BUILD_ID__}</p>
      </main>
    )
  }

  if (loading || (session && perfilLoading)) {
    return <main className="screen center muted">Cargando…</main>
  }

  // Logueado pero sin consentimiento registrado (p. ej. primera vez con Google).
  const faltaConsentimiento = session && !perfil?.consentimiento_at
  const protegida = (pagina: React.ReactNode) =>
    !session ? <Navigate to="/ingresar" replace /> : faltaConsentimiento ? <Consentimiento /> : pagina

  const verTutorial = session && !faltaConsentimiento && !location.pathname.startsWith('/unirse/') && location.pathname !== '/privacidad' && location.pathname !== '/nueva-clave' && location.pathname !== '/demo'

  return (
    <>
    {verTutorial && <Tutorial key={session.user.id} uid={session.user.id} />}
    {demo && location.pathname !== '/demo' && !faltaConsentimiento && <FranjaDemo />}
    {session && !faltaConsentimiento && !demo && location.pathname !== '/privacidad' && <AvisoPolitica />}
    <Routes>
      <Route path="/demo" element={<Demo />} />
      <Route path="/bienvenida" element={session ? <Navigate to="/" replace /> : <Bienvenida />} />
      <Route path="/privacidad" element={<Privacidad />} />
      <Route path="/nueva-clave" element={<NuevaClave />} />
      <Route path="/ingresar" element={session ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/" element={protegida(<Home />)} />
      <Route path="/movimientos" element={protegida(<Movimientos />)} />
      <Route path="/nuevo" element={protegida(<MovimientoForm key="nuevo" />)} />
      <Route path="/movimiento/:id" element={protegida(<MovimientoForm />)} />
      <Route path="/inversiones" element={protegida(<Inversiones />)} />
      <Route path="/inversiones/:clave" element={protegida(<InversionDetalle />)} />
      <Route path="/objetivos" element={protegida(<Objetivos />)} />
      <Route path="/objetivos/nuevo" element={protegida(<ObjetivoForm />)} />
      <Route path="/objetivos/:id" element={protegida(<ObjetivoDetalle />)} />
      <Route path="/objetivos/:id/editar" element={protegida(<ObjetivoForm />)} />
      <Route path="/cierre" element={protegida(<Cierre />)} />
      <Route path="/ia" element={protegida(<Ia />)} />
      <Route path="/presupuestos" element={protegida(<Presupuestos />)} />
      <Route path="/etiquetas" element={protegida(<Etiquetas />)} />
      <Route path="/patrimonio" element={protegida(<Patrimonio />)} />
      <Route path="/deudas" element={protegida(<Deudas />)} />
      <Route path="/deudas/:id" element={protegida(<DeudaDetalle />)} />
      <Route path="/etiquetas/:id" element={protegida(<EtiquetaDetalle />)} />
      <Route path="/ajustes" element={protegida(<Ajustes />)} />
      <Route path="/ajustes/:seccion" element={protegida(<Ajustes />)} />
      <Route path="/grupos" element={protegida(<Grupos />)} />
      <Route path="/grupos/:id" element={protegida(<GrupoDetalle />)} />
      <Route path="/grupos/:id/gasto/:gastoId" element={protegida(<GastoGrupoForm />)} />
      <Route path="/unirse/:token" element={protegida(<Unirse />)} />
      <Route path="/cuentas" element={protegida(<Cuentas />)} />
      <Route path="/cuentas/nueva" element={protegida(<CuentaForm key="nueva" />)} />
      <Route path="/cuentas/:id" element={protegida(<CuentaDetalle />)} />
      <Route path="/cuentas/:id/editar" element={protegida(<CuentaForm />)} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  )
}
