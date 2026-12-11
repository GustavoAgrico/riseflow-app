// src/constants/config.js

export const APP_NAME = 'RiseFlow'
export const APP_VERSION = '1.0.0'
export const APP_TAGLINE = 'Automatize seus fluxos de vendas'

export const COLORS = {
  orange: '#FF6B35',
  orangeDark: '#E55100',
  blue: '#3B82F6',
  green: '#10B981',
  yellow: '#F59E0B',
  red: '#EF4444',
}

export const INTEGRATIONS = [
  { id: 'whatsapp', name: 'WhatsApp', color: '#25D366', icon: 'MessageCircle', connected: true },
  { id: 'instagram', name: 'Instagram', color: '#E1306C', icon: 'Instagram', connected: false },
  { id: 'facebook', name: 'Facebook', color: '#1877F2', icon: 'Facebook', connected: true },
  { id: 'telegram', name: 'Telegram', color: '#2AABEE', icon: 'Send', connected: false },
]

export const PLANS = [
  { id: 'starter', name: 'Starter', price: 0, messages: 100, integrations: 1, users: 1 },
  { id: 'pro', name: 'Professional', price: 49, messages: 10000, integrations: 3, users: 5 },
  { id: 'enterprise', name: 'Enterprise', price: 199, messages: -1, integrations: -1, users: -1 },
]

export const MOCK_STATS = {
  totalMessages: 12847,
  activeFlows: 24,
  totalClients: 1382,
  conversionRate: 68.4,
  responseTime: '1.2min',
  satisfaction: 94.2,
}

export const MOCK_CLIENTS = [
  { id: 1, name: 'Ana Paula Silva', phone: '+55 11 9999-0001', channel: 'whatsapp', status: 'active', lastMessage: '2 min atrás', tag: 'Lead Quente' },
  { id: 2, name: 'Carlos Eduardo', phone: '+55 21 9999-0002', channel: 'instagram', status: 'pending', lastMessage: '15 min atrás', tag: 'Prospect' },
  { id: 3, name: 'Marina Rodrigues', phone: '+55 31 9999-0003', channel: 'facebook', status: 'active', lastMessage: '1h atrás', tag: 'Cliente' },
  { id: 4, name: 'Roberto Santos', phone: '+55 11 9999-0004', channel: 'whatsapp', status: 'closed', lastMessage: '3h atrás', tag: 'Inativo' },
  { id: 5, name: 'Julia Ferreira', phone: '+55 41 9999-0005', channel: 'instagram', status: 'active', lastMessage: '5min atrás', tag: 'Lead Quente' },
  { id: 6, name: 'Marcos Lima', phone: '+55 85 9999-0006', channel: 'whatsapp', status: 'active', lastMessage: '30min atrás', tag: 'VIP' },
]

export const MOCK_FLOWS = [
  { id: 1, name: 'Boas-vindas WhatsApp', channel: 'whatsapp', status: 'active', triggers: 847, conversions: 312, rate: 36.8 },
  { id: 2, name: 'Qualificação de Leads', channel: 'instagram', status: 'active', triggers: 1203, conversions: 891, rate: 74.1 },
  { id: 3, name: 'Follow-up Carrinho', channel: 'facebook', status: 'paused', triggers: 445, conversions: 189, rate: 42.5 },
  { id: 4, name: 'Pós-venda Satisfação', channel: 'whatsapp', status: 'active', triggers: 2891, conversions: 2341, rate: 81.0 },
]

// Navegação agrupada por seção semântica (arquitetura de informação).
// Ordem dos grupos e itens = frequência/importância das tarefas.
// Nota: resolvido o conflito "Funis" x "Funil":
//   /flows  = construtor de fluxos do bot  → "Fluxos"        (Automação)
//   /funnel = funil de vendas (analítico)  → "Funil de vendas" (Vendas)
export const NAV_GROUPS = [
  {
    id: 'operacao', label: 'Operação', kind: 'op',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'LayoutDashboard', path: '/dashboard' },
      { id: 'hoje', label: 'Hoje', icon: 'CalendarCheck', path: '/hoje' },
      { id: 'chat', label: 'Chat', icon: 'MessageSquare', path: '/chat' },
      { id: 'crm', label: 'CRM', icon: 'Users', path: '/crm' },
      { id: 'clients', label: 'Clientes', icon: 'ContactRound', path: '/clients' },
      { id: 'companies', label: 'Empresas', icon: 'Building2', path: '/empresas' },
    ],
  },
  {
    id: 'vendas', label: 'Vendas', kind: 'op',
    items: [
      { id: 'sales-pilot', label: 'Piloto de Vendas', icon: 'Bot', path: '/vendas-ia', badge: 'IA' },
      { id: 'lead-agent', label: 'Agente de Qualificação', icon: 'Target', path: '/agente-leads', badge: 'IA' },
      { id: 'scheduling-agent', label: 'Agente de Agendamento', icon: 'CalendarClock', path: '/agente-agendamento', badge: 'IA' },
      { id: 'voice-agent', label: 'Agente de Ligação', icon: 'PhoneCall', path: '/agente-ligacao', badge: 'IA' },
      { id: 'funnel', label: 'Funil de vendas', icon: 'Filter', path: '/funnel' },
      { id: 'proposals', label: 'Propostas', icon: 'FileText', path: '/proposals' },
      { id: 'projects', label: 'Projetos', icon: 'FolderKanban', path: '/projetos' },
      { id: 'agenda', label: 'Agenda', icon: 'CalendarCheck', path: '/agenda' },
      { id: 'schedules', label: 'Agendamentos', icon: 'Calendar', path: '/schedules' },
      { id: 'calls', label: 'Ligações', icon: 'PhoneCall', path: '/calls' },
      { id: 'prospecting', label: 'Prospecção com IA', icon: 'Search', path: '/prospeccao', badge: 'IA' },
    ],
  },
  {
    id: 'automacao', label: 'Automação', kind: 'op',
    items: [
      { id: 'smart-attendant', label: 'IA Central', icon: 'Bot', path: '/smart-attendant', badge: 'IA' },
      { id: 'flows', label: 'Fluxos', icon: 'GitBranch', path: '/flows', badge: 'NEW' },
      { id: 'automation', label: 'Automação', icon: 'Zap', path: '/automation' },
      { id: 'campaigns', label: 'Campanhas', icon: 'Megaphone', path: '/campaigns' },
      { id: 'comment-dm', label: 'Comente e receba', icon: 'MessageCircleHeart', path: '/comente-receba', badge: 'NEW' },
      { id: 'templates', label: 'Templates', icon: 'FileText', path: '/templates' },
    ],
  },
  {
    id: 'analise', label: 'Análise', kind: 'op',
    items: [
      { id: 'monitor', label: 'Monitor do time', icon: 'Activity', path: '/monitor' },
      { id: 'marketing', label: 'Marketing', icon: 'TrendingUp', path: '/marketing' },
      { id: 'reports', label: 'Relatórios', icon: 'PieChart', path: '/reports' },
      { id: 'analytics', label: 'Analytics', icon: 'BarChart3', path: '/analytics' },
      { id: 'logs', label: 'Logs', icon: 'ClipboardList', path: '/activity-logs' },
    ],
  },
  {
    id: 'admin', label: 'Administração', kind: 'admin',
    items: [
      { id: 'goals', label: 'Metas e produtos', icon: 'Target', path: '/goals' },
      { id: 'teams', label: 'Equipes', icon: 'UserCog', path: '/teams' },
      { id: 'org', label: 'Organização', icon: 'Building2', path: '/org' },
      { id: 'lgpd', label: 'Privacidade (LGPD)', icon: 'ShieldCheck', path: '/lgpd', badge: 'NEW' },
      { id: 'integrations', label: 'Integrações', icon: 'Plug', path: '/integrations' },
      { id: 'billing', label: 'Cobranças', icon: 'Receipt', path: '/billing' },
      { id: 'plans', label: 'Planos', icon: 'Crown', path: '/plans' },
      { id: 'produto', label: 'Produto', icon: 'Sparkles', path: '/produto' },
      { id: 'settings', label: 'Configurações', icon: 'Settings', path: '/settings' },
    ],
  },
]

// Quais grupos começam abertos (os de maior uso). Persistência sobrescreve isto.
export const NAV_DEFAULT_OPEN = { operacao: true, vendas: true, automacao: true, analise: true, admin: false }

// Lista achatada — mantida p/ retrocompatibilidade (mesma forma de antes).
export const NAV_ITEMS = NAV_GROUPS.flatMap(g => g.items)
