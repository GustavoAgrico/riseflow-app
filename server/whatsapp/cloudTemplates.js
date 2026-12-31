// Modelos aprovados do WhatsApp oficial (message templates).
// A lista vem sempre da Meta (guardada por 1 minuto): não há cópia no banco para desencontrar.
// Os criados aqui usam campos com nome ({{nome}}, {{empresa}}); os criados no painel da Meta
// podem ter {{1}}, {{2}}: os dois formatos são aceitos no envio.
const VAR = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi
const SAMPLES = { nome: 'Maria', empresa: 'Padaria Central', telefone: '43999998888', data_hoje: '31/12/2026' }
const CATEGORIES = ['MARKETING', 'UTILITY']
const STATUS_LABEL = {
  APPROVED: 'Aprovado', PENDING: 'Em análise', IN_APPEAL: 'Em recurso', REJECTED: 'Recusado', PAUSED: 'Pausado pela Meta',
  DISABLED: 'Desativado pela Meta', PENDING_DELETION: 'Sendo apagado', DELETED: 'Apagado', LIMIT_EXCEEDED: 'Limite atingido', ARCHIVED: 'Arquivado',
}
const REASONS = {
  ABUSIVE_CONTENT: 'conteúdo ofensivo', INVALID_FORMAT: 'formato inválido (campos ou texto fora do padrão)', PROMOTIONAL: 'texto de propaganda na categoria errada',
  INCORRECT_CATEGORY: 'categoria errada para este texto', TAG_CONTENT_MISMATCH: 'idioma ou categoria não combina com o texto', SCAM: 'a Meta entendeu como golpe',
  CATEGORY_NOT_AVAILABLE: 'categoria indisponível para esta conta',
}
const reasonLabel = (r) => (!r || r === 'NONE' ? null : REASONS[r] || String(r).toLowerCase().replace(/_/g, ' '))

const bad = (message) => Object.assign(new Error(message), { status: 400, code: 'INVALID' })
const varsOf = (text) => [...new Set([...String(text || '').matchAll(VAR)].map((m) => m[1].toLowerCase()))]

const slug = (name) => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)

// Formulário da tela → corpo aceito pela Meta. Barra aqui o que ela recusaria depois da espera.
function build(input = {}) {
  const name = slug(input.name)
  if (name.length < 3) throw bad('Dê um nome ao modelo (pelo menos 3 letras).')
  const category = String(input.category || '').toUpperCase()
  if (!CATEGORIES.includes(category)) throw bad('Escolha a categoria: marketing ou utilidade.')

  const body = String(input.body || '').replace(/\r/g, '').trim().replace(VAR, (_, v) => `{{${v.toLowerCase()}}}`)
  if (!body) throw bad('Escreva a mensagem do modelo.')
  if (body.length > 1024) throw bad('A mensagem passou de 1.024 caracteres.')
  if (/^\{\{[^}]+\}\}/.test(body) || /\{\{[^}]+\}\}[\s.!?…]*$/.test(body)) throw bad('O texto não pode começar nem terminar com um campo. Ex.: comece com "Olá, {{nome}}".')
  if (/\}\}\s*\{\{/.test(body)) throw bad('Coloque algum texto entre um campo e outro.')
  if (/\n{3,}/.test(body)) throw bad('Use no máximo uma linha em branco seguida.')
  if (/[{}]/.test(body.replace(VAR, ''))) throw bad('Há um campo escrito errado. Use o formato {{nome}}, sem espaço nem acento.')
  const vars = varsOf(body)
  if (vars.some((v) => !/^[a-z][a-z0-9_]*$/.test(v))) throw bad('O nome do campo deve começar com letra. Ex.: {{nome}}.')
  if (vars.length > 10) throw bad('Use no máximo 10 campos.')
  const words = body.replace(VAR, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
  if (words < vars.length * 3) throw bad('Há campos demais para pouco texto. Escreva mais ou use menos campos.')

  const samples = input.samples || {}
  const example = vars.map((v) => {
    const value = String(samples[v] || SAMPLES[v] || '').trim()
    if (!value) throw bad(`Escreva um exemplo para o campo {{${v}}}. A Meta usa o exemplo na análise.`)
    return { param_name: v, example: value.slice(0, 120) }
  })

  const components = []
  const plain = (label, value, max) => {
    const t = String(value || '').trim()
    if (t.length > max) throw bad(`${label}: use até ${max} caracteres.`)
    if (/[{}\n]/.test(t)) throw bad(`${label}: escreva só texto, em uma linha e sem campos.`)
    return t
  }
  const header = plain('Título', input.header, 60)
  if (header) components.push({ type: 'HEADER', format: 'TEXT', text: header })
  components.push({ type: 'BODY', text: body, ...(vars.length ? { example: { body_text_named_params: example } } : {}) })
  const footer = plain('Rodapé', input.footer, 60)
  if (footer) components.push({ type: 'FOOTER', text: footer })

  const replies = (input.replies || []).map((r) => plain('Botão', r, 25)).filter(Boolean)
  if (replies.length > 3) throw bad('Use no máximo 3 botões de resposta.')
  if (new Set(replies.map((r) => r.toLowerCase())).size !== replies.length) throw bad('Os botões precisam ter textos diferentes.')
  const buttons = replies.map((text) => ({ type: 'QUICK_REPLY', text }))
  const linkText = plain('Botão com link', input.linkText, 25), linkUrl = String(input.linkUrl || '').trim()
  if (linkText || linkUrl) {
    if (!linkText || !linkUrl) throw bad('O botão com link precisa do texto e do endereço.')
    let ok = false
    try { ok = new URL(linkUrl).protocol === 'https:' } catch { /* inválido */ }
    if (!ok || linkUrl.length > 2000 || /[{}\s]/.test(linkUrl)) throw bad('O endereço do botão deve começar com https://.')
    buttons.push({ type: 'URL', text: linkText, url: linkUrl })
  }
  if (buttons.length) components.push({ type: 'BUTTONS', buttons })

  return { name, language: 'pt_BR', category, ...(vars.length ? { parameter_format: 'named' } : {}), components }
}

// Modelo da Meta → formato simples para a tela e para o envio.
function parse(t = {}) {
  const comp = (type) => (t.components || []).find((c) => String(c.type).toUpperCase() === type)
  const header = comp('HEADER'), body = comp('BODY'), buttons = comp('BUTTONS')?.buttons || []
  const list = buttons.map((b) => ({ type: String(b.type).toUpperCase(), text: b.text || '', url: b.url || null }))
  const headerText = header && String(header.format || 'TEXT').toUpperCase() === 'TEXT' ? header.text || '' : ''
  // O envio daqui cobre texto; o resto continua utilizável pelo painel da Meta.
  let unsupported = null
  if (header && !headerText) unsupported = 'tem imagem, vídeo ou arquivo no título'
  else if (list.some((b) => b.type === 'URL' && /\{\{/.test(b.url || ''))) unsupported = 'tem botão com link variável'
  else if (list.some((b) => !['URL', 'QUICK_REPLY', 'PHONE_NUMBER'].includes(b.type))) unsupported = 'tem um tipo de botão que o CRM ainda não envia'
  else if (t.category === 'AUTHENTICATION') unsupported = 'é de código de verificação'
  else if (!body) unsupported = 'não tem texto'
  const status = String(t.status || '').toUpperCase()
  return {
    id: t.id, name: t.name, language: t.language, category: t.category, status, statusLabel: STATUS_LABEL[status] || status,
    reason: reasonLabel(t.rejected_reason), quality: t.quality_score?.score && t.quality_score.score !== 'UNKNOWN' ? t.quality_score.score : null,
    named: String(t.parameter_format || '').toLowerCase() === 'named',
    header: headerText, body: body?.text || '', footer: comp('FOOTER')?.text || '', buttons: list,
    vars: [...new Set([...varsOf(headerText), ...varsOf(body?.text)])],
    unsupported, usable: status === 'APPROVED' && !unsupported,
  }
}

// A Meta recusa valor vazio, quebra de linha, tab e muitos espaços dentro de um campo.
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 600)
const fill = (text, values) => String(text || '').replace(VAR, (_, v) => clean(values[v.toLowerCase()]))

function missingVars(tpl, values = {}) { return tpl.vars.filter((v) => !clean(values[v])) }

function sendComponents(tpl, values = {}) {
  const params = (text) => varsOf(text).map((v) => ({ type: 'text', ...(tpl.named ? { parameter_name: v } : {}), text: clean(values[v]) }))
  const out = []
  if (varsOf(tpl.header).length) out.push({ type: 'header', parameters: params(tpl.header) })
  if (varsOf(tpl.body).length) out.push({ type: 'body', parameters: params(tpl.body) })
  return out
}

// Como a mensagem aparece para o cliente (vai para o histórico do Chat).
function render(tpl, values = {}) {
  return [fill(tpl.header, values), fill(tpl.body, values), tpl.footer].filter(Boolean).join('\n\n')
}

// Valores automáticos de cada contato. "fixed" são os que a pessoa digitou para a campanha toda.
// {{1}} de modelo antigo é o nome, que é o uso mais comum; a pessoa pode trocar.
function contactValues(tpl, contact = {}, fixed = {}) {
  const auto = {
    nome: clean(contact.name) || 'cliente', empresa: clean(contact.company) || 'sua empresa',
    telefone: clean(contact.phone), data_hoje: new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10).split('-').reverse().join('/'),
  }
  const out = {}
  for (const v of tpl.vars) {
    // O valor digitado pode citar os campos do contato: "{{empresa}}".
    const typed = clean(fixed[v])
    out[v] = typed ? clean(fill(typed, auto)) : auto[v] ?? (v === '1' ? auto.nome : '')
  }
  return out
}

module.exports = { build, parse, render, sendComponents, missingVars, contactValues, varsOf, slug, reasonLabel, SAMPLES, STATUS_LABEL }
