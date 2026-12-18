// Fotos, áudios e documentos do WhatsApp ficam num bucket privado: o endereço salvo na
// mensagem só identifica o arquivo. Para exibir, o servidor gera um link temporário
// (só para arquivos da própria conta). Pedidos próximos são juntos num só.
import { api } from '@services/api'

const PRIVATE = '/storage/v1/object/public/whatsapp-media/'
const TTL = 5 * 3600 * 1000 // o servidor assina por 6 h; renova antes
const cache = new Map()      // endereço → { url, exp }
let queue = new Map()        // endereço → [resolve]
let timer = null

export const isPrivateMedia = (url) => typeof url === 'string' && url.includes(PRIVATE)

/** Link pronto em cache (ou o próprio endereço quando não é mídia privada). */
export function cachedMedia(url) {
  if (!isPrivateMedia(url)) return url
  const hit = cache.get(url)
  return hit && hit.exp > Date.now() ? hit.url : undefined
}

async function flush() {
  timer = null
  const batch = queue
  queue = new Map()
  const urls = [...batch.keys()]
  for (let i = 0; i < urls.length; i += 200) {
    const part = urls.slice(i, i + 200)
    let signed = {}
    try { signed = (await api.post('/media/sign', { urls: part })).data?.urls || {} } catch { /* tenta de novo na próxima vez */ }
    for (const u of part) {
      const s = signed[u] || null
      if (s) cache.set(u, { url: s, exp: Date.now() + TTL })
      for (const r of batch.get(u)) r(s)
    }
  }
}

/** Promessa com o link temporário (null se não for possível abrir). */
export function signMedia(url) {
  const hit = cachedMedia(url)
  if (hit !== undefined) return Promise.resolve(hit)
  return new Promise((resolve) => {
    queue.set(url, [...(queue.get(url) || []), resolve])
    if (!timer) timer = setTimeout(flush, 30)
  })
}
