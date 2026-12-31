// Modelos aprovados da Meta no navegador: prévia e campos que faltam preencher.
// O envio e a validação de verdade são do servidor (server/whatsapp/cloudTemplates.js).
export const AUTO = { nome: 'Nome do contato', empresa: 'Empresa do contato', telefone: 'Telefone do contato', data_hoje: 'Data de hoje' }
const isAuto = (v) => v in AUTO || v === '1' // {{1}} de modelo antigo é o nome

export const varsOf = (text) => [...new Set([...String(text || '').matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))]
export const missing = (tpl, values = {}) => (tpl?.vars || []).filter((v) => !isAuto(v) && !String(values[v] || '').trim())

// contact preenchido: mostra como vai chegar. Sem contato: mostra o nome do campo.
export function preview(text, values = {}, contact = null) {
  const auto = contact ? { nome: contact.name || 'cliente', 1: contact.name || 'cliente', empresa: contact.company || 'sua empresa', telefone: contact.phone || '', data_hoje: new Date().toLocaleDateString('pt-BR') } : {}
  const once = (t, map) => String(t || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (all, k) => String(map[k] || '').trim() || all)
  return once(once(text, { ...auto, ...Object.fromEntries(Object.entries(values).filter(([, v]) => String(v || '').trim())) }), auto)
}

export const CATEGORY = { MARKETING: 'Marketing', UTILITY: 'Utilidade', AUTHENTICATION: 'Autenticação' }
export const STATUS_COLOR = { APPROVED: '#22C55E', PENDING: '#EAB308', IN_APPEAL: '#EAB308', REJECTED: '#EF4444', PAUSED: '#F97316', DISABLED: '#EF4444' }
