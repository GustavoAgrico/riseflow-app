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

export function brandTokens(lead) {
  const names = [lead?.name, lead?.company?.nome_fantasia, lead?.company?.razao_social, lead?.company?.fantasia].filter(Boolean)
  const out = new Set()
  for (const n of names) {
    for (const t of fold(n).split(/[^a-z0-9]+/)) if (t.length >= 4 && !GENERIC.has(t) && !/^\d+$/.test(t)) out.add(t)
  }
  return [...out]
}

// Texto de busca na web para achar as redes da empresa: nome sem "LTDA/ME/EIRELI" + cidade.
export function socialQuery(lead) {
  const name = String(lead?.company?.nome_fantasia || lead?.name || '')
    .replace(/\b(ltda|eireli|epp|me|s\/?a|sociedade|limitada|unipessoal)\b\.?/gi, ' ').replace(/\s+/g, ' ').trim()
  const city = String(lead?.city || lead?.company?.cidade || '').trim()
  return name ? `${name}${city ? ` ${city}` : ''} instagram` : ''
}

// Sites que listam empresas (não são o site do lead).
const DIRECTORY = /(^|\.)(instagram|facebook|fb|linkedin|youtube|tiktok|twitter|x|threads|pinterest|google|goo|wa|whatsapp|linktr|linktree|bio|beacons|cnpj|cnpja|econodata|solutudo|guiamais|apontador|telelistas|doctoralia|boaconsulta|reclameaqui|jusbrasil|casadosdados|empresaqui|consultasocio|informecadastral|listamais|encontreempresas|ifood|booking|tripadvisor|wikipedia|mercadolivre|olx|gov|yelp|waze|maps|kekanto|guiafacil|empresascnpj|serasaexperian|cnpjbrasil|cadastroempresa)\./i

const segOf = (u, i = 0) => (u.pathname.split('/').filter(Boolean)[i] || '').toLowerCase()

// Dos resultados de uma busca na web, escolhe Instagram, Facebook, LinkedIn e site da empresa.
// Só aceita o que tem um pedaço do nome da empresa no @/endereço ou no título (evita homônimos genéricos).
export function pickSocials(results, lead) {
  const tokens = brandTokens(lead)
  const out = {}
  if (!tokens.length) return out
  const hit = (s) => { const h = fold(s).replace(/[^a-z0-9]+/g, ''); return tokens.some(t => h.includes(t)) }
  for (const r of results || []) {
    let u
    try { u = new URL(r.url) } catch { continue }
    const host = u.hostname.toLowerCase().replace(/^(www|m|pt-br|br|web)\./, '')
    const title = `${r.title || ''}`
    if (host === 'instagram.com') {
      const h = segOf(u)
      if (!out.instagram && /^[a-z0-9._]{2,30}$/.test(h) && !['p', 'reel', 'reels', 'explore', 'stories', 'tv', 'accounts', 'popular'].includes(h) && (hit(h) || hit(title))) out.instagram = `https://www.instagram.com/${h}/`
    } else if (host === 'facebook.com') {
      const h = segOf(u)
      if (!out.facebook && h && !['login', 'sharer', 'sharer.php', 'groups', 'events', 'watch', 'marketplace', 'share', 'photo', 'photo.php', 'story.php', 'permalink.php', 'hashtag', 'search'].includes(h) && (hit(u.pathname) || hit(title))) out.facebook = `https://www.facebook.com${u.pathname.replace(/\/+$/, '')}`
    } else if (host === 'linkedin.com') {
      if (!out.linkedin && segOf(u) === 'company' && segOf(u, 1) && (hit(segOf(u, 1)) || hit(title))) out.linkedin = `https://www.linkedin.com/company/${segOf(u, 1)}`
    } else if (!out.website && !DIRECTORY.test(`${host}.`) && hit(host.split('.')[0])) {
      out.website = `${u.protocol}//${u.hostname}`
    }
  }
  return out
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
