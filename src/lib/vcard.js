// Contato em vCard 3.0 (.vcf) — abre direto na agenda do celular, Outlook e Google Contatos.
const esc = (v) => String(v ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')

// Telefone no formato internacional: "43 99999-0000" → "+5543999990000". IDs de canal (ig/, fb/, tg/) ficam de fora.
export function vcardPhone(raw) {
  const s = String(raw || '').trim()
  if (!s || /^[a-z]{2}\//i.test(s)) return ''
  const d = s.replace(/\D/g, '')
  if (!d) return ''
  if (d.length === 10 || d.length === 11) return `+55${d}`
  return `+${d}`
}

// Linhas longas são dobradas em 75 caracteres (regra do vCard).
const fold = (line) => {
  const out = []
  let rest = line
  while (rest.length > 75) { out.push(rest.slice(0, 75)); rest = ' ' + rest.slice(75) }
  out.push(rest)
  return out.join('\r\n')
}

export function buildVCard(c = {}, { note } = {}) {
  const name = String(c.name || '').trim() || 'Contato'
  const parts = name.split(/\s+/)
  const last = parts.length > 1 ? parts.at(-1) : ''
  const first = parts.length > 1 ? parts.slice(0, -1).join(' ') : name
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${esc(last)};${esc(first)};;;`, `FN:${esc(name)}`]
  if (c.company) lines.push(`ORG:${esc(c.company)}`)
  const tel = vcardPhone(c.phone)
  if (tel) lines.push(`TEL;TYPE=CELL:${tel}`)
  if (c.email) lines.push(`EMAIL;TYPE=INTERNET:${esc(String(c.email).trim())}`)
  const city = c.source_meta?.city
  if (city) lines.push(`ADR;TYPE=WORK:;;;${esc(city)};${esc(c.source_meta?.uf || c.source_meta?.state || '')};;Brasil`)
  const tags = (Array.isArray(c.tags) ? c.tags : []).filter(Boolean)
  if (tags.length) lines.push(`CATEGORIES:${tags.map(esc).join(',')}`)
  if (note) lines.push(`NOTE:${esc(note)}`)
  lines.push('END:VCARD')
  return lines.map(fold).join('\r\n') + '\r\n'
}

export const vcardFilename = (c = {}) => `${String(c.name || 'contato').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'contato'}.vcf`

export function downloadVCard(c, opts) {
  const blob = new Blob([buildVCard(c, opts)], { type: 'text/vcard;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = vcardFilename(c)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
