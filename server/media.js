// Mídia do WhatsApp (bucket privado `whatsapp-media`).
// O wa-server grava cada arquivo em `<id da conta>/<arquivo>` e manda para cá o endereço no
// formato público do Supabase. Esse endereço fica salvo em messages.media_url só como
// identificador: o bucket é privado, então para abrir é preciso um link temporário assinado,
// e só para arquivos da própria conta.
const { supabase, isConfigured } = require('./supabaseClient')

const BUCKET = process.env.MEDIA_BUCKET || 'whatsapp-media'
const MARK = `/storage/v1/object/`

/** Caminho do arquivo dentro do bucket, ou null se o endereço não for da nossa mídia. */
function mediaPath(url) {
  if (typeof url !== 'string') return null
  let u
  try { u = new URL(url) } catch { return null }
  const base = (process.env.SUPABASE_URL || '').replace(/\/+$/, '')
  if (base && u.origin !== new URL(base).origin) return null
  const i = u.pathname.indexOf(MARK)
  if (i < 0) return null
  const rest = u.pathname.slice(i + MARK.length).split('/') // public|sign|authenticated, bucket, ...path
  if (!['public', 'sign', 'authenticated'].includes(rest[0]) || rest[1] !== BUCKET) return null
  const path = rest.slice(2).map(decodeURIComponent).join('/')
  if (!path || path.split('/').some((p) => p === '..' || p === '.' || p === '')) return null
  return path
}

const ownedBy = (path, ownerId) => !!ownerId && path.startsWith(`${ownerId}/`)

/**
 * Links temporários para uma lista de endereços. Devolve { endereço: link | null }.
 * Endereço que não é da nossa mídia volta igual (ex.: foto do Instagram);
 * arquivo de outra conta volta null.
 */
async function signMany(urls, ownerId, seconds = 6 * 3600) {
  const out = {}
  const paths = []
  for (const url of new Set(urls)) {
    const path = mediaPath(url)
    if (!path) { out[url] = url; continue }
    if (!ownedBy(path, ownerId)) { out[url] = null; continue }
    paths.push([url, path])
  }
  if (paths.length && isConfigured) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths.map((p) => p[1]), seconds)
    if (error) throw new Error(error.message)
    const byPath = new Map((data || []).map((d) => [d.path, d.signedUrl]))
    for (const [url, path] of paths) out[url] = byPath.get(path) || null
  } else for (const [url] of paths) out[url] = null
  return out
}

async function signMedia(url, ownerId, seconds) {
  if (!url) return null
  return (await signMany([url], ownerId, seconds))[url]
}

module.exports = { mediaPath, signMany, signMedia, BUCKET }
