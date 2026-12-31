// O PostgREST devolve no máximo 1000 linhas e NÃO avisa que cortou: o Chat perderia as mensagens
// novas e os painéis somariam errado. Aqui a leitura sem limite que bate no teto é refeita em
// páginas até o fim. Vale para o servidor inteiro (supabaseClient) e para as telas (restProxy).
const PAGE = 1000
const MAX_PAGES = 20 // 20 mil linhas: trava de memória da VM (1 GB)

const pageable = (url, method, headers) =>
  method === 'GET' &&
  url.pathname.includes('/rest/v1/') && !url.pathname.includes('/rest/v1/rpc/') &&
  !url.searchParams.has('limit') && !url.searchParams.has('offset') &&
  !headers.has('range') && !/pgrst\.object|csv/i.test(headers.get('accept') || '')

async function pagedFetch(input, init = {}) {
  const res = await globalThis.fetch(input, init)
  if (typeof input !== 'string' && !(input instanceof URL)) return res
  // Só segue quando a resposta veio cheia (0-999): o caso comum não paga nada.
  if (!res.ok || !/^0-999\//.test(res.headers.get('content-range') || '')) return res
  const url = new URL(input)
  const headers = new Headers(init.headers)
  if (!pageable(url, String(init.method || 'GET').toUpperCase(), headers)) return res

  // Sem desempate, linhas com a mesma data poderiam repetir ou sumir entre uma página e outra.
  const order = url.searchParams.get('order')
  if (!/(^|,)id(\.|,|$)/.test(order || '')) url.searchParams.set('order', order ? `${order},id.asc` : 'id.asc')
  url.searchParams.set('limit', String(PAGE))

  const rows = [], seen = new Set()
  let page = 0, last = PAGE
  for (; page < MAX_PAGES && last === PAGE; page++) {
    url.searchParams.set('offset', String(page * PAGE))
    const r = await globalThis.fetch(url.toString(), { ...init, headers })
    if (!r.ok) {
      // Tabela sem "id" (não dá para paginar com segurança): devolve o que veio, com aviso no log.
      if (page === 0) { console.warn(`[banco] ${url.pathname.split('/').pop()}: leitura cortada em ${PAGE} linhas`); return res }
      return r
    }
    const part = await r.json()
    last = part.length
    for (const row of part) {
      if (row?.id != null) { if (seen.has(row.id)) continue; seen.add(row.id) }
      rows.push(row)
    }
  }
  if (last === PAGE) console.warn(`[banco] ${url.pathname.split('/').pop()}: leitura parou em ${PAGE * MAX_PAGES} linhas`)

  const out = new Headers(res.headers)
  for (const h of ['content-length', 'content-encoding', 'transfer-encoding']) out.delete(h)
  out.set('content-range', `0-${rows.length - 1}/${(res.headers.get('content-range') || '').split('/')[1] || '*'}`)
  return new Response(JSON.stringify(rows), { status: 200, headers: out })
}

module.exports = { pagedFetch, PAGE, MAX_PAGES }
