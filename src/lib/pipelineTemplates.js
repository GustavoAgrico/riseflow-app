// CRM 3.4 — Funis modelo por nicho + mapa "etapa antiga → etapa nova".
// Cada etapa: [chave, nome, tipo, probabilidade]. Tipo: open | won | lost.

const OPEN_COLORS = ['#7C3AED', '#2563EB', '#0891B2', '#D97706', '#DB2777', '#4F46E5', '#0D9488']
const KIND_COLOR = { won: '#059669', lost: '#EF4444' }

const T = (id, name, emoji, desc, keywords, stages) => ({ id, name, emoji, desc, keywords, stages })
export const NICHE_TEMPLATES = [
  T('padrao', 'Padrão (vendas em geral)', '🎯', 'Funil simples que serve para quase todo negócio.', [], [
    ['lead', 'Novo Lead', 'open', 10], ['qual', 'Qualificado', 'open', 30], ['prop', 'Proposta', 'open', 50], ['neg', 'Negociação', 'open', 70], ['closed', 'Fechado', 'won', 100], ['lost', 'Perdido', 'lost', 0]]),
  T('clinica', 'Clínica / Odontologia', '🦷', 'Da primeira mensagem ao tratamento fechado.', ['clinic', 'odonto', 'dent', 'medic', 'saude', 'fisio', 'psico', 'nutri', 'consultorio'], [
    ['novo', 'Novo contato', 'open', 10], ['consulta', 'Consulta agendada', 'open', 30], ['compareceu', 'Compareceu', 'open', 45], ['orcamento', 'Orçamento apresentado', 'open', 60], ['negociacao', 'Negociação', 'open', 75], ['tratamento', 'Tratamento fechado', 'won', 100], ['nao_fechou', 'Não fechou', 'lost', 0]]),
  T('estetica', 'Estética / Salão / Spa', '💅', 'Agendamento, atendimento e venda de pacotes.', ['estetic', 'salao', 'beleza', 'spa', 'barbear', 'cabel', 'unha', 'depila', 'harmoniz'], [
    ['novo', 'Novo contato', 'open', 10], ['agendado', 'Agendado', 'open', 35], ['atendido', 'Atendido', 'open', 55], ['pacote', 'Pacote oferecido', 'open', 70], ['fechado', 'Pacote fechado', 'won', 100], ['perdido', 'Perdido', 'lost', 0]]),
  T('imobiliaria', 'Imobiliária / Corretor', '🏠', 'Qualificação, visita, proposta e documentação.', ['imob', 'imovel', 'imoveis', 'corretor', 'aluguel', 'construtora', 'incorpora'], [
    ['lead', 'Lead', 'open', 5], ['qualificado', 'Qualificado', 'open', 20], ['visita_agendada', 'Visita agendada', 'open', 35], ['visita_feita', 'Visita feita', 'open', 50], ['proposta', 'Proposta', 'open', 65], ['documentacao', 'Documentação', 'open', 85], ['fechado', 'Vendido / Alugado', 'won', 100], ['perdido', 'Perdido', 'lost', 0]]),
  T('academia', 'Academia / Studio', '🏋️', 'Aula experimental até a matrícula.', ['academia', 'studio', 'pilates', 'crossfit', 'yoga', 'funcional', 'personal', 'luta', 'danca', 'natacao'], [
    ['lead', 'Lead', 'open', 10], ['experimental_agendada', 'Aula experimental agendada', 'open', 35], ['experimental_feita', 'Fez a aula experimental', 'open', 55], ['plano', 'Plano oferecido', 'open', 75], ['matriculado', 'Matriculado', 'won', 100], ['perdido', 'Perdido', 'lost', 0]]),
  T('educacao', 'Educação / Cursos', '🎓', 'Interesse, apresentação e matrícula.', ['curso', 'escola', 'educa', 'ensino', 'faculdade', 'idioma', 'ingles', 'mentoria', 'treinamento', 'infoproduto'], [
    ['interessado', 'Interessado', 'open', 10], ['qualificado', 'Qualificado', 'open', 25], ['apresentacao', 'Apresentação / aula demo', 'open', 45], ['proposta', 'Proposta enviada', 'open', 65], ['matricula', 'Matrícula feita', 'won', 100], ['perdido', 'Perdido', 'lost', 0]]),
  T('b2b', 'Agência / Serviços B2B', '💼', 'Diagnóstico, proposta e contrato.', ['agencia', 'marketing', 'consultor', 'b2b', 'software', 'saas', 'servico', 'ti ', 'tecnologia', 'design', 'publicidade'], [
    ['lead', 'Lead', 'open', 5], ['qualificado', 'Qualificado', 'open', 20], ['diagnostico', 'Reunião de diagnóstico', 'open', 35], ['proposta', 'Proposta enviada', 'open', 55], ['negociacao', 'Negociação', 'open', 75], ['contrato', 'Contrato assinado', 'won', 100], ['perdido', 'Perdido', 'lost', 0]]),
  T('advocacia', 'Advocacia', '⚖️', 'Triagem do caso, consulta e honorários.', ['advoc', 'advog', 'juridic', 'direito', 'escritorio de advocacia'], [
    ['contato', 'Contato inicial', 'open', 10], ['triagem', 'Triagem do caso', 'open', 25], ['consulta', 'Consulta agendada', 'open', 45], ['honorarios', 'Proposta de honorários', 'open', 70], ['contratado', 'Contrato assinado', 'won', 100], ['nao_contratou', 'Não contratou', 'lost', 0]]),
  T('contabilidade', 'Contabilidade', '🧾', 'Diagnóstico da empresa até virar cliente.', ['contab', 'contador', 'fiscal', 'abertura de empresa', 'bpo'], [
    ['lead', 'Lead', 'open', 10], ['diagnostico', 'Diagnóstico', 'open', 30], ['proposta', 'Proposta', 'open', 55], ['negociacao', 'Negociação', 'open', 75], ['cliente', 'Cliente ativo', 'won', 100], ['perdido', 'Perdido', 'lost', 0]]),
  T('varejo', 'Loja / E-commerce', '🛍️', 'Venda pelo WhatsApp: orçamento ao pagamento.', ['loja', 'varejo', 'ecommerce', 'e-commerce', 'moda', 'roupa', 'calcado', 'joia', 'presente', 'delivery', 'restaurante'], [
    ['novo', 'Novo contato', 'open', 10], ['interessado', 'Interessado', 'open', 30], ['orcamento', 'Orçamento enviado', 'open', 55], ['pagamento', 'Aguardando pagamento', 'open', 85], ['vendido', 'Venda concluída', 'won', 100], ['desistiu', 'Desistiu', 'lost', 0]]),
  T('automotivo', 'Oficina / Automotivo', '🚗', 'Diagnóstico, aprovação do orçamento e entrega.', ['oficina', 'auto', 'mecanic', 'carro', 'moto', 'funilaria', 'pneu', 'veicul', 'concession'], [
    ['contato', 'Contato', 'open', 10], ['diagnostico', 'Orçamento / diagnóstico', 'open', 35], ['aprovacao', 'Aguardando aprovação', 'open', 60], ['servico', 'Em serviço', 'open', 90], ['entregue', 'Entregue e pago', 'won', 100], ['nao_aprovou', 'Não aprovou', 'lost', 0]]),
]

export const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

// Lista de etapas pronta para salvar (com cores).
export function templateStages(tpl) {
  let i = 0
  return tpl.stages.map(([key, label, kind, probability]) => ({
    key, label, kind, probability,
    color: KIND_COLOR[kind] || OPEN_COLORS[i++ % OPEN_COLORS.length],
  }))
}

// Sugere o modelo pelo nicho escrito na configuração da conta ("Clínica odontológica").
export function suggestTemplate(nicheText) {
  const t = ` ${fold(nicheText)} `
  if (!t.trim()) return null
  return NICHE_TEMPLATES.find(tpl => tpl.keywords.some(k => t.includes(fold(k)))) || null
}

// Para onde vai cada etapa antiga: mesmo nome → mesma etapa; ganho → ganho; perdido →
// perdido; em aberto → etapa em aberto na mesma posição relativa do funil.
export function autoMap(oldStages = [], newStages = []) {
  const open = newStages.filter(s => (s.kind || 'open') === 'open')
  const won = newStages.find(s => s.kind === 'won'), lost = newStages.find(s => s.kind === 'lost')
  const oldOpen = oldStages.filter(s => (s.kind || 'open') === 'open')
  const map = {}
  for (const s of oldStages) {
    const same = newStages.find(n => fold(n.label) === fold(s.label) && (n.kind || 'open') === (s.kind || 'open'))
    if (same) { map[s.key] = same.key; continue }
    if (s.kind === 'won' && won) { map[s.key] = won.key; continue }
    if (s.kind === 'lost' && lost) { map[s.key] = lost.key; continue }
    if (!open.length) { map[s.key] = newStages[0]?.key; continue }
    const i = oldOpen.findIndex(o => o.key === s.key)
    const rel = oldOpen.length > 1 && i >= 0 ? i / (oldOpen.length - 1) : 0
    map[s.key] = open[Math.round(rel * (open.length - 1))].key
  }
  return map
}

// Avisos antes de aplicar: ganho/perdido indo para etapa de outro tipo.
export function mapWarnings(oldStages = [], newStages = [], map = {}, counts = {}) {
  const kindOf = (list, k) => (list.find(s => s.key === k)?.kind || 'open')
  return oldStages
    .filter(s => (counts[s.key] || 0) > 0 && kindOf(oldStages, s.key) !== 'open' && kindOf(newStages, map[s.key]) !== kindOf(oldStages, s.key))
    .map(s => `${counts[s.key]} em "${s.label}" vão para uma etapa que não é de ${s.kind === 'won' ? 'ganho' : 'perda'} — as datas de ${s.kind === 'won' ? 'fechamento' : 'perda'} deles serão apagadas.`)
}
