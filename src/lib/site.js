// Presença de site de um lead da prospecção: 'sim' | 'provavel' | 'nao'.
// Google Maps já traz o site. A base CNPJ não traz, mas o e-mail comercial costuma
// estar no domínio da própria empresa (contato@clinicacaella.com.br → clinicacaella.com.br).
// O domínio só vale como palpite se parecer com o nome da empresa: muitos e-mails da
// Receita são do contador, e o site do contador não é o site do lead.

const FREE_MAIL = new Set([
  'gmail', 'googlemail', 'hotmail', 'outlook', 'live', 'msn', 'yahoo', 'ymail', 'rocketmail', 'bol', 'uol', 'terra',
  'ig', 'icloud', 'me', 'mac', 'aol', 'globo', 'globomail', 'zipmail', 'r7', 'oi', 'protonmail', 'proton', 'pm', 'gmx',
  'mail', 'email', 'yandex', 'zoho', 'tutanota', 'tuta', 'hey', 'fastmail', 'superig', 'pop', 'click21', 'brturbo', 'veloxmail',
])

// Palavras comuns em nome de empresa que não identificam a marca.
const GENERIC = new Set([
  'ltda', 'eireli', 'epp', 'me', 'sa', 'servicos', 'servico', 'comercio', 'comercial', 'atendimento', 'especializado', 'especializada',
  'centro', 'instituto', 'clinica', 'clinicas', 'estetica', 'esteticas', 'beleza', 'cuidados', 'consultorio', 'odontologia', 'odonto',
  'saude', 'studio', 'estudio', 'espaco', 'grupo', 'empresa', 'brasil', 'nacional', 'solucoes', 'consultoria', 'assessoria', 'gestao',
  'tecnologia', 'digital', 'marketing', 'facial', 'corporal', 'avancada', 'avancado', 'dermatologia', 'biomedica', 'medica', 'medicina',
  'associados', 'filho', 'filhos', 'irmaos', 'cia', 'companhia', 'industria', 'distribuidora', 'loja', 'casa', 'nova', 'novo',
  'escritorio', 'contabilidade', 'contabil', 'advocacia', 'advogados', 'restaurante', 'academia', 'salao', 'barbearia', 'pet', 'shop',
])

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// Domínio do e-mail, se não for de um provedor gratuito.
export function emailDomain(email) {
  const m = String(email || '').trim().toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})$/)
  if (!m) return ''
  const host = m[1].replace(/^(www|mail|email|contato)\./, '')
  return FREE_MAIL.has(host.split('.')[0]) ? '' : host
}

function brandTokens(lead) {
  const names = [lead?.name, lead?.company?.nome_fantasia, lead?.company?.razao_social, lead?.company?.fantasia].filter(Boolean)
  const out = new Set()
  for (const n of names) {
    for (const t of fold(n).split(/[^a-z0-9]+/)) if (t.length >= 4 && !GENERIC.has(t) && !/^\d+$/.test(t)) out.add(t)
  }
  return [...out]
}

// Domínio provável do site do lead, tirado do e-mail comercial (ou '' se não der para confiar).
export function guessSite(lead) {
  if (lead?.website) return ''
  const emails = [lead?.email, ...(lead?.emails || []), lead?.company?.email].filter(Boolean)
  const tokens = brandTokens(lead)
  if (!tokens.length) return ''
  for (const e of emails) {
    const host = emailDomain(e)
    if (!host) continue
    const label = host.split('.')[0].replace(/-/g, '')
    if (tokens.some(t => label.includes(t) || (label.length >= 4 && t.includes(label)))) return host
  }
  return ''
}

// 'sim' = site conhecido; 'provavel' = domínio próprio no e-mail, ainda não visitado; 'nao' = sem sinal de site.
export function siteStatus(lead) {
  if (lead?.website) return 'sim'
  if (lead?.siteGuess && !lead?.siteChecked) return 'provavel'
  return 'nao'
}

export const SITE_FILTERS = [['all', 'Todos'], ['com', 'Com site'], ['sem', 'Sem site']]

export function matchSiteFilter(lead, filter) {
  if (!filter || filter === 'all') return true
  const st = siteStatus(lead)
  return filter === 'com' ? st !== 'nao' : st === 'nao'
}
