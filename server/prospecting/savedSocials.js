// Confere Instagram/redes/site de leads já salvos em "Meus leads" e grava o resultado.
//   Pessoas (LinkedIn): procura o @ pelo nome e só aceita se o perfil do Instagram tiver o
//   mesmo nome E falar da oferta (evita homônimos) — exige o Instagram conectado.
//   Empresas: site, CNPJ e 1 busca na web pelo nome (mesma regra da tela de busca).
// "Não tem" também fica gravado (data.socialCheckedAt), para não gastar busca de novo.
const { supabase } = require('../supabaseClient')
const saved = require('./saved')

const MAX = 20

async function pickRows(userId, { ids, source, search, onlyMissing = true, limit = 10 } = {}) {
  const lim = Math.max(1, Math.min(MAX, Number(limit) || 10))
  let q = supabase.from('prospect_leads').select('*').eq('user_id', userId).neq('status', 'descartado')
  if (Array.isArray(ids) && ids.length) q = q.in('id', ids.map(String).slice(0, MAX))
  if (saved.SOURCES.includes(source)) q = q.eq('source', source)
  const text = String(search || '').replace(/[%,()*]/g, ' ').trim().slice(0, 80)
  if (text) q = q.or(`name.ilike.%${text}%,search_label.ilike.%${text}%,category.ilike.%${text}%`)
  if (onlyMissing) q = q.is('instagram', null).is('data->>socialCheckedAt', null)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(lim)
  if (error) throw error
  return data || []
}

async function checkRow(row, ctx) {
  const d = row.data || {}
  const found = {}
  if (row.source === 'linkedin') {
    if (!ctx.acc) return { skipped: 'instagram_desconectado' }
    if (ctx.web.isAvailable?.() && ctx.web.usage().left <= 50) return { skipped: 'sem_busca' } // reserva da cota
    const p = { name: row.name, phone: row.phone || '', website: row.website || '' }
    await ctx.li.crossInstagram1(ctx.acc, p, { offerList: ctx.offerList, stats: ctx.stats, deps: ctx.deps, webApi: ctx.web, igApi: ctx.ig })
    if (p.igUsername) { found.instagram = `https://www.instagram.com/${p.igUsername}/`; found.igFollowers = p.igFollowers ?? null }
    if (p.website && !row.website) found.website = p.website
    if (p.phone && !row.phone) found.phone = p.phone
  } else {
    const r = await ctx.enrich.enrichLead({ website: row.website || '', cnpj: row.cnpj || '', name: row.name, city: row.city || '', social: true }, ctx.deps)
    if (r.instagram) found.instagram = r.instagram
    for (const k of ['facebook', 'linkedin', 'whatsapp']) if (r[k] && !d[k]) found[k] = r[k]
    if (!row.website && (r.site || r.foundSite)) found.website = r.site || r.foundSite
    if (!row.email && r.emails?.[0]) found.email = r.emails[0]
    if (!r.instagram && !r.socialSearched && !r.site) return { skipped: 'sem_busca' } // cota da web acabou etc.
  }
  const patch = { updated_at: new Date().toISOString(), data: { ...d, socialCheckedAt: new Date().toISOString() } }
  for (const k of ['instagram', 'website', 'phone', 'email']) if (found[k]) patch[k] = found[k]
  for (const k of ['facebook', 'linkedin', 'whatsapp']) if (found[k]) patch.data[k] = found[k]
  if (found.igFollowers != null) patch.data.liProfile = { ...(d.liProfile || {}), igFollowers: found.igFollowers }
  const { error } = await supabase.from('prospect_leads').update(patch).eq('id', row.id).eq('user_id', row.user_id)
  if (error) throw error
  return { found }
}

// Devolve um resumo por lead: tem_instagram sim/não, @, site, WhatsApp.
async function findSavedSocials(userId, opts = {}, deps = {}) {
  const rows = await pickRows(userId, opts)
  const ig = deps.ig || require('./instagram')
  const ctx = {
    deps, stats: {}, ig, li: deps.li || require('./linkedinFind'), enrich: deps.enrich || require('./enrich'),
    web: deps.web || require('./webSearch'),
    offerList: require('./instagramCrawl').offerTerms(require('./instagramCrawl').DEFAULT_RULES.offer),
    acc: rows.some(r => r.source === 'linkedin') ? await ig.loadAccount(userId, deps).catch(() => null) : null,
  }
  const out = []
  for (const row of rows) {
    let res
    try { res = await checkRow(row, ctx) } catch (e) {
      if (e.status === 429) { out.push({ name: row.name, tem_instagram: 'não conferido', motivo: 'limite do Instagram/busca por agora' }); break }
      res = { skipped: 'erro' }
    }
    const f = res.found || {}
    out.push({
      name: row.name, origem: row.source,
      tem_instagram: res.skipped ? 'não conferido' : f.instagram ? 'sim' : 'não',
      instagram: f.instagram || row.instagram || null, site: f.website || row.website || null,
      whatsapp: row.phone || f.phone || null, facebook: f.facebook || null,
      motivo: res.skipped === 'instagram_desconectado' ? 'conecte o Instagram em Integrações para conferir pessoas do LinkedIn' : res.skipped === 'sem_busca' ? 'buscas na web do mês esgotadas' : undefined,
    })
  }
  const web = ctx.web
  return { checked: out.length, with_instagram: out.filter(o => o.tem_instagram === 'sim').length, leads: out, web_searches_left: web.isAvailable?.() ? web.usage().left : 0 }
}

module.exports = { findSavedSocials, pickRows, MAX }
