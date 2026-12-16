// Chamadas a endereços escolhidos pelo usuário (webhook do fluxo, mídia, SMTP) só podem sair
// para a internet pública. Sem isto, um fluxo conseguia falar com os serviços internos da
// máquina (servidor do WhatsApp, Asterisk, metadados da nuvem). Conferir só o texto da URL não
// basta: um domínio pode apontar para 127.0.0.1 e um site pode redirecionar para dentro — por
// isso o IP é conferido na hora de conectar, em cada redirecionamento.
const net = require('net')
const dns = require('dns')
const http = require('http')
const https = require('https')

function isPrivateIp(raw) {
  const ip = String(raw || '').replace(/^\[|\]$/g, '').split('%')[0]
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase()
    const mapped = v.match(/^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped) return isPrivateIp(mapped[1])
    // Só o bloco público (2000::/3); de fora: loopback, link-local, ULA, IPv4 embutido em hex, NAT64.
    return !/^[23][0-9a-f]{3}:/.test(v) || v.startsWith('2002:') || v.startsWith('2001:0:') || v.startsWith('2001::')
  }
  return true
}

const blocked = () => Object.assign(new Error('Endereço interno ou privado não é permitido.'), { code: 'EPRIVATE' })

function assertPublicUrl(raw) {
  let u
  try { u = new URL(String(raw)) } catch { throw Object.assign(new Error('URL inválida.'), { code: 'EBADURL' }) }
  if (!['http:', 'https:'].includes(u.protocol)) throw Object.assign(new Error('Use um endereço http:// ou https://.'), { code: 'EBADURL' })
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (!host || /(^|\.)(localhost|local|internal)\.?$/i.test(host)) throw blocked()
  if (net.isIP(host) && isPrivateIp(host)) throw blocked()
  return u
}

// dns.lookup que recusa o nome se QUALQUER endereço dele for interno.
function publicLookup(hostname, options, cb) {
  const opts = typeof options === 'number' ? { family: options } : { ...options }
  dns.lookup(hostname, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err)
    if (!list.length || list.some(a => isPrivateIp(a.address))) return cb(blocked())
    if (opts.all) return cb(null, list)
    cb(null, list[0].address, list[0].family)
  })
}

// Confere um host solto (ex.: servidor SMTP) e devolve o IP, para conectar nele mesmo.
async function resolvePublicHost(host) {
  const h = String(host || '').trim().replace(/^\[|\]$/g, '')
  if (!h || /(^|\.)(localhost|local|internal)\.?$/i.test(h)) throw blocked()
  if (net.isIP(h)) { if (isPrivateIp(h)) throw blocked(); return h }
  const list = await dns.promises.lookup(h, { all: true })
  if (!list.length || list.some(a => isPrivateIp(a.address))) throw blocked()
  return list[0].address
}

// Opções do axios para URL de usuário. Juntar com { url, method, data, timeout }.
const publicAxios = () => ({
  proxy: false,
  maxRedirects: 3,
  maxContentLength: 2_000_000,
  httpAgent: new http.Agent({ lookup: publicLookup }),
  httpsAgent: new https.Agent({ lookup: publicLookup }),
  beforeRedirect: (o) => { assertPublicUrl(o.href || `${o.protocol}//${o.hostname}`) },
})

module.exports = { isPrivateIp, assertPublicUrl, publicLookup, resolvePublicHost, publicAxios }
