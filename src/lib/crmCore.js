// CRM — motivos de perda, valor fechado e prazos (mesmas chaves de server/crm/core.js).

export const LOSS_REASONS = {
  preco: 'Preço',
  concorrente: 'Fechou com concorrente',
  sem_resposta: 'Parou de responder',
  sem_orcamento: 'Sem orçamento agora',
  timing: 'Não é o momento',
  sem_fit: 'Não precisa / não serve',
  desistiu: 'Desistiu sem motivo claro',
  outro: 'Outro',
}
export const LOSS_COLORS = { preco: '#EF4444', concorrente: '#F97316', sem_resposta: '#94A3B8', sem_orcamento: '#EAB308', timing: '#38BDF8', sem_fit: '#A78BFA', desistiu: '#64748B', outro: '#475569', sem_motivo: '#334155' }

export const lossLabel = (k) => LOSS_REASONS[k] || (k ? String(k) : 'Sem motivo')

export function formatDuration(sec) {
  const s = Math.max(0, Number(sec) || 0)
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`
  if (s < 86400) return `${Math.round(s / 3600)} h`
  const d = Math.round(s / 86400)
  return `${d} dia${d !== 1 ? 's' : ''}`
}

// Perdidos por motivo (para o painel do CRM), do maior para o menor.
export function lossBreakdown(deals = [], isLost = (d) => d.stage === 'lost') {
  const lost = deals.filter(isLost)
  const counts = {}
  let value = {}
  for (const d of lost) {
    const k = d.lost_reason && LOSS_REASONS[d.lost_reason] ? d.lost_reason : 'sem_motivo'
    counts[k] = (counts[k] || 0) + 1
    value[k] = (value[k] || 0) + (Number(d.value) || 0)
  }
  return Object.entries(counts)
    .map(([key, count]) => ({ key, label: key === 'sem_motivo' ? 'Sem motivo informado' : LOSS_REASONS[key], count, value: value[key], share: lost.length ? count / lost.length : 0, color: LOSS_COLORS[key] }))
    .sort((a, b) => b.count - a.count)
}

// Situação da previsão de fechamento de um negócio aberto.
export function closeStatus(expected, today = new Date().toISOString().slice(0, 10)) {
  if (!expected) return null
  if (expected < today) {
    const days = Math.round((Date.parse(today) - Date.parse(expected)) / 86400000)
    return { tone: 'late', text: `atrasado ${days} dia${days !== 1 ? 's' : ''}` }
  }
  const days = Math.round((Date.parse(expected) - Date.parse(today)) / 86400000)
  if (days === 0) return { tone: 'soon', text: 'fecha hoje' }
  if (days <= 7) return { tone: 'soon', text: `em ${days} dia${days !== 1 ? 's' : ''}` }
  return { tone: 'ok', text: expected.split('-').reverse().join('/') }
}

// Diferença entre fechado e estimado ("R$ 200 abaixo do estimado").
export function closedVsEstimated(closed, estimated) {
  const c = Number(closed), e = Number(estimated)
  if (!Number.isFinite(c) || !Number.isFinite(e) || !e || c === e) return null
  const diff = c - e
  const fmt = Math.abs(diff).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
  return { up: diff > 0, text: `${fmt} ${diff > 0 ? 'acima' : 'abaixo'} do estimado (${Math.round((diff / e) * 100)}%)` }
}
