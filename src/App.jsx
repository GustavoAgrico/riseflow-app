import React, { useEffect, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { native } from './services/nativeService'
import { AppProvider, useApp } from '@context/AppContext'
import { AuthProvider, useAuth } from '@context/AuthContext'
import { ProfileProvider, useProfile } from '@context/ProfileContext'
import { MfaGate } from '@components/Auth/MfaGate'
import { TeamInvitePrompt } from '@components/Auth/TeamInvitePrompt'
import { NotificationToast } from '@components/NotificationToast'
import { InstallPrompt } from '@components/InstallPrompt'
import { PrivateRoute } from '@components/PrivateRoute'
import { CommandCenter } from '@components/Command/CommandCenter'
import { TeamNudgeListener } from '@components/TeamNudge'
import { AgentDock } from '@components/Agents/AgentDock'
import { useLocation } from 'react-router-dom'
import { GoalCelebration } from '@components/Goals/GoalCelebration'
import { PageTransition } from '@components/PageTransition'
import { lazyPage, warmPages } from '@lib/lazyPage'

// Cada tela é um arquivo próprio, baixado ao abrir. warm = adiantada quando o navegador está parado.
const Dashboard = lazyPage(() => import('@pages/Dashboard'), 'Dashboard', { warm: true })
const Clients = lazyPage(() => import('@pages/Clients'), 'Clients', { warm: true })
const CRM = lazyPage(() => import('@pages/CRM'), 'CRM', { warm: true })
const PipelineBoard = lazyPage(() => import('@pages/PipelineBoard'), 'PipelineBoard')
const Billing = lazyPage(() => import('@pages/Billing'), 'Billing')
const Projects = lazyPage(() => import('@pages/Projects'), 'Projects')
const SalesPilot = lazyPage(() => import('@pages/SalesPilot'), 'SalesPilot')
const LeadAgent = lazyPage(() => import('@pages/LeadAgent'), 'LeadAgent')
const SchedulingAgent = lazyPage(() => import('@pages/SchedulingAgent'), 'SchedulingAgent')
const VoiceAgent = lazyPage(() => import('@pages/VoiceAgent'), 'VoiceAgent')
const Office = lazyPage(() => import('@pages/Office'), 'Office')
const GoogleCalendarReturn = lazyPage(() => import('@pages/GoogleCalendarReturn'), 'GoogleCalendarReturn')
const InstagramLoginReturn = lazyPage(() => import('@pages/InstagramLoginReturn'), 'InstagramLoginReturn')
const WhatsAppSignup = lazyPage(() => import('@pages/WhatsAppSignup'), 'WhatsAppSignup')
const CommentDm = lazyPage(() => import('@pages/CommentDm'), 'CommentDm')
const Lgpd = lazyPage(() => import('@pages/Lgpd'), 'Lgpd')
const Calls = lazyPage(() => import('@pages/Calls'), 'Calls')
const Integrations = lazyPage(() => import('@pages/Integrations'), 'Integrations')
const Analytics = lazyPage(() => import('@pages/Analytics'), 'Analytics')
const Funnel = lazyPage(() => import('@pages/Funnel'), 'Funnel')
const Automation = lazyPage(() => import('@pages/Automation'), 'Automation')
const Campaigns = lazyPage(() => import('@pages/Campaigns'), 'Campaigns')
const Schedules = lazyPage(() => import('@pages/Schedules'), 'Schedules')
const Teams = lazyPage(() => import('@pages/Teams'), 'Teams')
const TeamMonitor = lazyPage(() => import('@pages/TeamMonitor'), 'TeamMonitor')
const Settings = lazyPage(() => import('@pages/Settings'), 'Settings')
const Profile = lazyPage(() => import('@pages/Profile'), 'Profile')
const Login = lazyPage(() => import('@pages/Login'), 'Login')
const Register = lazyPage(() => import('@pages/Register'), 'Register')
const ForgotPassword = lazyPage(() => import('@pages/ForgotPassword'), 'ForgotPassword')
const ResetPassword = lazyPage(() => import('@pages/ResetPassword'), 'ResetPassword')
const Chat = lazyPage(() => import('@pages/Chat'), 'Chat', { warm: true })
const SmartAttendant = lazyPage(() => import('@pages/SmartAttendant'), 'SmartAttendant')
const Flows = lazyPage(() => import('@pages/Flows'))
const Templates = lazyPage(() => import('@pages/Templates'), 'Templates')
const Plans = lazyPage(() => import('@pages/Plans'), 'Plans')
const Goals = lazyPage(() => import('@pages/Goals'), 'Goals')
const Prospecting = lazyPage(() => import('@pages/Prospecting'), 'Prospecting', { warm: true })
const NovoAgente = lazyPage(() => import('@pages/Agentes/NovoAgente'))
const Product = lazyPage(() => import('@pages/Product'), 'Product')
const PlanDetails = lazyPage(() => import('@pages/PlanDetails'), 'PlanDetails')
const Organization = lazyPage(() => import('@pages/Organization'), 'Organization')
const Companies = lazyPage(() => import('@pages/Companies'), 'Companies')
const ActivityLogs = lazyPage(() => import('@pages/ActivityLogs'), 'ActivityLogs')
const Today = lazyPage(() => import('@pages/Today'), 'Today', { warm: true })
const Reports = lazyPage(() => import('@pages/Reports'), 'Reports')
const Marketing = lazyPage(() => import('@pages/Marketing'), 'Marketing')
const Proposals = lazyPage(() => import('@pages/Proposals'), 'Proposals')
const Agenda = lazyPage(() => import('@pages/Agenda'), 'Agenda', { warm: true })
const Notifications = lazyPage(() => import('@pages/Notifications'), 'Notifications')
const AuthCallback = lazyPage(() => import('@pages/AuthCallback'), 'AuthCallback')

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }
  static getDerivedStateFromError(error) {
    return { error }
  }
  componentDidCatch(error, info) {
    console.error('[RiseFlow] Erro capturado:', error.message, info.componentStack)
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{
          minHeight: '100vh', background: '#0A0E1A', display: 'flex',
          alignItems: 'center', justifyContent: 'center', fontFamily: 'sans-serif',
          padding: '2rem'
        }}>
          <div style={{
            background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,107,53,0.4)',
            borderRadius: '16px', padding: '2rem', maxWidth: '560px', width: '100%'
          }}>
            <h2 style={{ color: '#FF6B35', marginBottom: '1rem', fontSize: '1.2rem' }}>
              Erro na aplicação
            </h2>
            <pre style={{
              color: '#94A3B8', fontSize: '0.8rem', whiteSpace: 'pre-wrap',
              wordBreak: 'break-word', background: 'rgba(0,0,0,0.3)',
              padding: '1rem', borderRadius: '8px'
            }}>
              {this.state.error.message}
            </pre>
            <p style={{ color: '#64748B', fontSize: '0.8rem', marginTop: '1rem' }}>
              Verifique o console do browser (F12) para mais detalhes.
            </p>
            <button
              onClick={() => window.location.reload()}
              style={{
                marginTop: '1rem', background: '#FF6B35', color: 'white',
                border: 'none', borderRadius: '8px', padding: '0.6rem 1.2rem',
                cursor: 'pointer', fontWeight: 600
              }}
            >
              Recarregar
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// Toasts globais (fora do router) — consomem o estado compartilhado do AppContext.
function GlobalToasts() {
  const { toasts, dismissToast } = useApp()
  return <NotificationToast notifications={toasts} onDismiss={dismissToast} />
}

// Busca global (Ctrl+K), menu Criar (N), atalhos (?) e "G + letra" — em todas as telas logadas,
// inclusive as que não usam o Layout comum (CRM, Chat…).
// Telas sem o Layout comum (Chat, CRM, IA Central, Funil, Fluxos…) também têm os agentes:
// uma pílula flutuante com o agente da função da tela. Espera um instante para não piscar
// nas telas que já montam o trilho fixo.
const NO_AGENTS = ['/crm/board', '/login', '/register', '/forgot-password', '/reset-password', '/auth/callback']
function FloatingAgents() {
  const { dockMounted } = useApp()
  const { pathname } = useLocation()
  const [ready, setReady] = React.useState(false)
  React.useEffect(() => {
    setReady(false)
    if (dockMounted) return undefined
    const t = setTimeout(() => setReady(true), 450)
    return () => clearTimeout(t)
  }, [dockMounted, pathname])
  if (dockMounted || !ready || NO_AGENTS.some(p => pathname === p || pathname.startsWith(p + '/'))) return null
  return <AgentDock floating />
}

function GlobalCommands() {
  const { user, loading, isDemoMode } = useAuth()
  const inside = !loading && Boolean(user || isDemoMode)
  useEffect(() => (inside ? warmPages() : undefined), [inside])
  if (loading || (!user && !isDemoMode)) return null
  return <><CommandCenter /><TeamNudgeListener /><FloatingAgents /><TeamInvitePrompt /></>
}

const PageLoading = () => (
  <div role="status" style={{ minHeight: '60vh', display: 'grid', placeItems: 'center', color: 'var(--ink-3)', fontSize: 14 }}>Carregando…</div>
)

// Raiz: vai para a página inicial escolhida no perfil (se o cargo abre), senão o Dashboard; ou /login.
function RootRedirect() {
  const { user, loading, isDemoMode, canAccess } = useAuth()
  const { profile, ready } = useProfile()
  if (loading) return null
  if (!user && !isDemoMode) return <Navigate to="/login" replace />
  if (!ready) return null
  const start = profile?.start_page
  return <Navigate to={start && canAccess(start.split('?')[0]) ? start : '/dashboard'} replace />
}

function App() {
  useEffect(() => { native.init() }, [])

  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppProvider>
        <ProfileProvider>
          <GlobalToasts />
          <GoalCelebration />
          <InstallPrompt />
          {/* startTransition: a tela atual fica visível até a próxima terminar de baixar. */}
          <BrowserRouter future={{ v7_startTransition: true }}>
          <MfaGate>
            <PageTransition />
            <GlobalCommands />
            {/* Cada tela aparece em fade ao trocar de rota (src/styles/motion.css). */}
            <div className="rf-route" style={{ display: 'contents' }}>
            <Suspense fallback={<PageLoading />}>
            <Routes>
              {/* Public routes */}
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/auth/callback" element={<AuthCallback />} />

              {/* Root: redireciona conforme estado de login */}
              <Route path="/" element={<RootRedirect />} />

              {/* Protected routes */}
              <Route path="/dashboard" element={<PrivateRoute><Dashboard /></PrivateRoute>} />
              <Route path="/hoje" element={<PrivateRoute><Today /></PrivateRoute>} />
              <Route path="/chat" element={<PrivateRoute><Chat /></PrivateRoute>} />
              <Route path="/smart-attendant" element={<PrivateRoute><SmartAttendant /></PrivateRoute>} />
              {/* Um editor só: o que o servidor executa (nodes/edges). O antigo gravava em flow_data, que nada lia. */}
              <Route path="/flow-builder" element={<Navigate to="/flows" replace />} />
              <Route path="/flow-builder/:id" element={<Navigate to="/flows" replace />} />
              <Route path="/flows" element={<PrivateRoute><Flows /></PrivateRoute>} />
              <Route path="/flows/:id" element={<PrivateRoute><Flows /></PrivateRoute>} />
              <Route path="/flows-novo" element={<PrivateRoute><Flows /></PrivateRoute>} />
              <Route path="/crm" element={<PrivateRoute><CRM /></PrivateRoute>} />
              <Route path="/crm/board" element={<PrivateRoute><PipelineBoard /></PrivateRoute>} />
              <Route path="/billing" element={<PrivateRoute><Billing /></PrivateRoute>} />
              <Route path="/projetos" element={<PrivateRoute><Projects /></PrivateRoute>} />
              <Route path="/vendas-ia" element={<PrivateRoute><SalesPilot /></PrivateRoute>} />
              <Route path="/agente-leads" element={<PrivateRoute><LeadAgent /></PrivateRoute>} />
              <Route path="/agente-agendamento" element={<PrivateRoute><SchedulingAgent /></PrivateRoute>} />
              <Route path="/agente-ligacao" element={<PrivateRoute><VoiceAgent /></PrivateRoute>} />
              <Route path="/escritorio" element={<PrivateRoute><Office /></PrivateRoute>} />
              <Route path="/instagram/retorno" element={<PrivateRoute><InstagramLoginReturn /></PrivateRoute>} />
              <Route path="/google-agenda/retorno" element={<PrivateRoute><GoogleCalendarReturn /></PrivateRoute>} />
              <Route path="/whatsapp/conectar" element={<PrivateRoute><WhatsAppSignup /></PrivateRoute>} />
              <Route path="/comente-receba" element={<PrivateRoute><CommentDm /></PrivateRoute>} />
              <Route path="/lgpd" element={<PrivateRoute><Lgpd /></PrivateRoute>} />
              <Route path="/calls" element={<PrivateRoute><Calls /></PrivateRoute>} />
              <Route path="/clients" element={<PrivateRoute><Clients /></PrivateRoute>} />
              <Route path="/campaigns" element={<PrivateRoute><Campaigns /></PrivateRoute>} />
              <Route path="/schedules" element={<PrivateRoute><Schedules /></PrivateRoute>} />
              <Route path="/teams" element={<PrivateRoute><Teams /></PrivateRoute>} />
              <Route path="/org" element={<PrivateRoute><Organization /></PrivateRoute>} />
              <Route path="/empresas" element={<PrivateRoute><Companies /></PrivateRoute>} />
              <Route path="/monitor" element={<PrivateRoute><TeamMonitor /></PrivateRoute>} />
              <Route path="/integrations" element={<PrivateRoute><Integrations /></PrivateRoute>} />
              <Route path="/automation" element={<PrivateRoute><Automation /></PrivateRoute>} />
              <Route path="/analytics" element={<PrivateRoute><Analytics /></PrivateRoute>} />
              <Route path="/reports" element={<PrivateRoute><Reports /></PrivateRoute>} />
              <Route path="/marketing" element={<PrivateRoute><Marketing /></PrivateRoute>} />
              <Route path="/proposals" element={<PrivateRoute><Proposals /></PrivateRoute>} />
              <Route path="/agenda" element={<PrivateRoute><Agenda /></PrivateRoute>} />
              <Route path="/notifications" element={<PrivateRoute><Notifications /></PrivateRoute>} />
              <Route path="/funnel" element={<PrivateRoute><Funnel /></PrivateRoute>} />
              <Route path="/settings" element={<PrivateRoute><Settings /></PrivateRoute>} />
              <Route path="/perfil" element={<PrivateRoute><Profile /></PrivateRoute>} />
              <Route path="/activity-logs" element={<PrivateRoute><ActivityLogs /></PrivateRoute>} />
              <Route path="/templates" element={<PrivateRoute><Templates /></PrivateRoute>} />
              <Route path="/produto" element={<PrivateRoute><Product /></PrivateRoute>} />
              <Route path="/plans" element={<PrivateRoute><Plans /></PrivateRoute>} />
              <Route path="/goals" element={<PrivateRoute><Goals /></PrivateRoute>} />
              <Route path="/prospeccao" element={<PrivateRoute><Prospecting /></PrivateRoute>} />
              <Route path="/agentes/novo" element={<PrivateRoute><NovoAgente /></PrivateRoute>} />
              <Route path="/plans/:planId" element={<PrivateRoute><PlanDetails /></PrivateRoute>} />

              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
            </Suspense>
            </div>
          </MfaGate>
          </BrowserRouter>
        </ProfileProvider>
        </AppProvider>
      </AuthProvider>
    </ErrorBoundary>
  )
}

export default App

