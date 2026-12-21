// Quem está falando na abordagem: o nome da empresa (e da pessoa) que vende.
// Sem isso a IA deixava "[Sua Empresa]" no texto ou se apresentava como se fosse da empresa do lead.
// Funções puras — quem lê e grava é outreach.js.

// Campo por preencher: [Sua Empresa], {{nome}}, <empresa>
const PLACEHOLDER = /\[[^\]\n]{2,60}\]|\{+[^}\n]{2,60}\}+|<[^>\n]{2,60}>/
const ALL = new RegExp(PLACEHOLDER.source, 'g')
const IS_COMPANY = /empresa|neg[oó]cio|ag[eê]ncia|marca|loja|companhia|company/i
const IS_PERSON = /nome|vendedor|name/i

const clean = (v, max) => String(v ?? '').replace(/[[\]{}<>\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()
const cleanIdentity = (p = {}) => ({ company: clean(p?.company, 80), sender: clean(p?.sender, 60) })

const hasPlaceholder = (text) => PLACEHOLDER.test(String(text || ''))

// Troca os campos por preencher pelo que a conta informou; o que não dá para preencher fica como está.
function fillPlaceholders(text, me = {}) {
  return String(text || '').replace(ALL, (m) => {
    if (IS_COMPANY.test(m)) return me.company || m
    if (IS_PERSON.test(m)) return me.sender || m
    return m
  })
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Troca um nome por outro só quando aparece como palavra inteira ("Rise" não mexe em "RiseCash").
function swapName(text, from, to) {
  if (!from || !to || from === to) return text
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(from)}(?![\\p{L}\\p{N}])`, 'giu'), () => to)
}

const mentions = (text, name) => Boolean(name) && String(text || '').toLowerCase().includes(name.toLowerCase())

// A mensagem se apresenta em nome de uma empresa que não é a da conta?
const CLAIM = /(?<!\p{L})(?:[Ss]ou|[Ss]omos|[Rr]epresento|[Ff]alo|[Aa]qui é)(?!\p{L})[^.!?\n]{0,50}?(?<!\p{L})(?:da|do|das|dos|de|a|o)\s+\p{Lu}[^.!?\n]*/u
function falseIdentity(text, me = {}) {
  const m = CLAIM.exec(String(text || ''))
  return Boolean(m) && !mentions(m[0], me.company)
}

// "Aqui é Ana, da Rise. " — vazio quando a conta ainda não informou a empresa.
const intro = (me = {}) => (me.company ? `${me.sender ? `Aqui é ${me.sender}, da` : 'Aqui é da'} ${me.company}. ` : '')

// Garante que a mensagem diga de que empresa é: põe a apresentação logo depois do cumprimento.
const GREETING = /^(?:oi|ol[áa]|bom dia|boa tarde|boa noite)(?!\p{L})[^.!?\n]{0,45}[.!?]+(?:\s*(?:tudo bem|tudo bom|como vai)[^.!?\n]{0,12}[.!?]+)?\s*/iu
const HELLO = /^(oi|ol[áa]|bom dia|boa tarde|boa noite)\s*,\s*/iu
function introduce(text, me = {}) {
  const t = String(text || '').trim()
  if (!t || !me.company || mentions(t, me.company)) return t
  const up = (s) => s.replace(/^\p{Ll}/u, c => c.toUpperCase())
  const g = GREETING.exec(t)
  if (g) return `${g[0].trim()} ${intro(me)}${up(t.slice(g[0].length))}`.trim()
  const h = HELLO.exec(t)
  if (h) return `${h[1]}! ${intro(me)}${up(t.slice(h[0].length))}`
  return `Olá! ${intro(me)}${t}`
}

// Instrução para a IA sobre como se apresentar.
const promptRule = (me = {}) => (me.company
  ? `Apresente-se em poucas palavras como ${me.sender ? `${me.sender}, da ${me.company}` : `alguém da ${me.company}`}. Você NÃO trabalha na empresa que vai receber a mensagem e nunca cite outra empresa como sua.`
  : 'Não diga o seu nome nem o nome da sua empresa. Você NÃO trabalha na empresa que vai receber a mensagem.')
  + ' Nunca deixe campos por preencher, como [Sua Empresa] ou [Seu Nome].'

module.exports = { cleanIdentity, hasPlaceholder, fillPlaceholders, swapName, falseIdentity, introduce, intro, promptRule }
