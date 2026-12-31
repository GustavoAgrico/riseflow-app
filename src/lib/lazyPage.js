// Cada tela é baixada só quando é aberta (React.lazy).
import { lazy } from 'react'

const loaders = []

// lazyPage(() => import('@pages/Chat'), 'Chat') — o segundo argumento é o nome exportado.
export function lazyPage(load, name = 'default', { warm = false } = {}) {
  if (warm) loaders.push(load)
  return lazy(() => load().then(m => ({ default: m[name] })))
}

// As telas mais usadas são adiantadas quando o navegador está parado: o primeiro clique já é rápido.
export function warmPages() {
  if (navigator.connection?.saveData) return () => {}
  let stop = false
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 300))
  const next = (i) => { if (!stop && i < loaders.length) idle(() => { if (!stop) loaders[i]().catch(() => {}).then(() => next(i + 1)) }) }
  const t = setTimeout(() => next(0), 2500)
  return () => { stop = true; clearTimeout(t) }
}

// Publicamos uma versão nova com a aba aberta: o arquivo antigo da tela não existe mais.
// Recarrega UMA vez para pegar a versão nova (o Cloudflare responde a página no lugar do
// arquivo, e o navegador guardaria isso: por isso o arquivo é pedido de novo sem cache).
const KEY = 'rf_reload_chunk'
export async function recoverChunk(error, { reload = () => window.location.reload(), now = Date.now() } = {}) {
  let last = 0
  try { last = Number(sessionStorage.getItem(KEY)) || 0 } catch { /* sem armazenamento */ }
  if (now - last < 60_000) return false
  try { sessionStorage.setItem(KEY, String(now)) } catch { return false }
  const file = String(error?.message || '').match(/https?:\/\/[^\s"')]+\.(?:js|css)/)?.[0]
  if (file) await fetch(file, { cache: 'reload' }).catch(() => {})
  reload()
  return true
}
