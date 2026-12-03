// Relatório de crescimento por canal e por segmento (Relatórios → Crescimento).
// Tudo puro: recebe as linhas de clients (+ negócios adicionais ganhos) e devolve
// os números prontos. "Canal" = de onde o lead veio; "segmento" = ramo da empresa.

export const CHANNELS = {
  whatsapp: { label: 'WhatsApp', color: '#22C55E' },
  instagram: { label: 'Instagram', color: '#EC4899' },
  facebook: { label: 'Facebook / Messenger', color: '#2563EB' },
  telegram: { label: 'Telegram', color: '#0891B2' },
  comente: { label: 'Comente e receba', color: '#D97706' },
  anuncios: { label: 'Anúncios (Lead Ads)', color: '#8B5CF6' },
  prospeccao: { label: 'Prospecção', color: '#7C3AED' },
  importacao: { label: 'Importação / planilha', color: '#64748B' },
  manual: { label: 'Cadastro manual', color: '#14B8A6' },
  outros: { label: 'Outras origens', color: '#94A3B8' },
  sem_origem: { label: 'Sem origem', color: '#CBD5E1' },
}

const low = (v) => String(v ?? '').trim().toLowerCase()
const has = (s, ...words) => words.some((w) => s.includes(w))

// De onde veio o lead. A origem gravada (source / source_meta.via) manda; o canal
// da conversa (channel ou prefixo do telefone) só decide quando não há origem.
export function channelOf(row) {
  const s = low(row?.source)
  const via = low(row?.source_meta?.via)
  const ch = low(row?.channel)
  const phone = low(row?.phone)
  const tags = (Array.isArray(row?.tags) ? row.tags : []).map(low)

  if (has(via, 'coment') || has(s, 'coment', 'comment') || tags.some((t) => has(t, 'comente e receba'))) return 'comente'
  if (has(s, 'lead_ad', 'lead ads', 'leadads', 'meta_lead')) return 'anuncios'
  if (has(s, 'google_maps', 'maps', 'cnpj', 'prospec', 'lista') || has(via, 'prospec')) return 'prospeccao'
  if (has(s, 'planilha', 'import', 'csv', 'xlsx', 'contatos', 'excel')) return 'importacao'
  if (has(s, 'manual')) return 'manual'
  const msg = s || ch || (phone.startsWith('ig/') ? 'instagram' : phone.startsWith('fb/') ? 'facebook' : phone.startsWith('tg/') ? 'telegram' : '')
  if (has(msg, 'instagram')) return 'instagram'
  if (has(msg, 'facebook', 'messenger')) return 'facebook'
  if (has(msg, 'telegram')) return 'telegram'
  if (has(msg, 'whatsapp') || msg === 'wa') return 'whatsapp'
  return s ? 'outros' : 'sem_origem'
}

export const channelLabel = (k) => CHANNELS[k]?.label || k
export const channelColor = (k) => CHANNELS[k]?.color || '#94A3B8'

// "odontologia " e "Odontologia" viram o mesmo grupo.
const pretty = (v) => {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim()
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''
}
export const NO_SEGMENT = 'Sem segmento'

export function segmentOf(row, companies) {
  const co = row?.company_id && companies ? companies.get?.(row.company_id) : null
  const m = row?.source_meta || {}
  return pretty(co?.segment || m.segment || m.category || m.atividade || m.niche) || NO_SEGMENT
}

const DAY = 86_400_000
const ts = (v) => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : null }
const revenueOf = (r) => Number(r?.won_value != null && r.won_value !== '' ? r.won_value : r?.value) || 0
const empty = (key) => ({ key, leads: 0, won: 0, lost: 0, open: 0, revenue: 0, winDays: [], extraRevenue: 0 })

function finish(g, totalLeads) {
  const avg = g.winDays.length ? g.winDays.reduce((a, b) => a + b, 0) / g.winDays.length : null
  const { winDays, ...rest } = g
  return {
    ...rest,
    conv: g.leads ? (g.won / g.leads) * 100 : 0,
    ticket: g.won ? g.revenue / g.won : 0,
    daysToWin: avg == null ? null : Math.round(avg * 10) / 10,
    share: totalLeads ? g.leads / totalLeads : 0,
  }
}

// rows: clientes (uma linha por lead). extras: negócios adicionais (all_deals kind
// 'extra') — somam receita no canal/segmento do cliente, mas não são leads novos.
export function growthReport(rows, stages = [], { start = 0, companies = null, extras = [], months = 6, now = Date.now() } = {}) {
  const kind = new Map((stages || []).map((s) => [s.key, s.kind]))
  const kindOf = (r) => kind.get(r.stage) || (r.won_at ? 'won' : r.lost_at ? 'lost' : 'open')
  const byChannel = new Map()
  const bySegment = new Map()
  const all = new Map([['total', empty('total')]])
  const clientInfo = new Map()

  const add = (map, key, r, k) => {
    const g = map.get(key) || empty(key)
    g.leads++
    if (k === 'won') {
      g.won++
      g.revenue += revenueOf(r)
      const a = ts(r.created_at), b = ts(r.won_at)
      if (a != null && b != null && b >= a) g.winDays.push((b - a) / DAY)
    } else if (k === 'lost') g.lost++
    else g.open++
    map.set(key, g)
  }

  for (const r of rows || []) {
    const ch = channelOf(r)
    const seg = segmentOf(r, companies)
    clientInfo.set(String(r.id), { ch, seg })
    const t = ts(r.created_at)
    if (t == null || t < start) continue
    const k = kindOf(r)
    add(byChannel, ch, r, k)
    add(bySegment, seg, r, k)
    add(all, 'total', r, k)
  }

  // Negócio adicional ganho no período: receita para o canal/segmento do cliente.
  for (const d of extras || []) {
    if (kindOf(d) !== 'won') continue
    const t = ts(d.won_at) ?? ts(d.created_at)
    if (t == null || t < start) continue
    const info = clientInfo.get(String(d.client_id))
    if (!info) continue
    const v = revenueOf(d)
    for (const [map, key] of [[byChannel, info.ch], [bySegment, info.seg]]) {
      const g = map.get(key) || empty(key)
      g.extraRevenue += v
      g.revenue += v
      map.set(key, g)
    }
    all.get('total').extraRevenue += v
    all.get('total').revenue += v
  }

  const totals = all.get('total')
  const sortRows = (list) => list.sort((a, b) => b.leads - a.leads || b.revenue - a.revenue || String(a.key).localeCompare(String(b.key)))
  const channels = sortRows([...byChannel.values()].map((g) => finish(g, totals.leads)))
  const segments = sortRows([...bySegment.values()].map((g) => finish(g, totals.leads)))
  const total = finish(totals, totals.leads)

  return { total, channels, segments, trend: monthlyTrend(rows, { months, now }), insights: insightsOf(channels, segments) }
}

// Leads novos por mês e canal nos últimos N meses (sempre, independe do período).
export function monthlyTrend(rows, { months = 6, now = Date.now() } = {}) {
  const d = new Date(now)
  const keys = []
  for (let i = months - 1; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1)
    keys.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`)
  }
  const buckets = new Map(keys.map((k) => [k, { key: k, total: 0, byChannel: {} }]))
  for (const r of rows || []) {
    const t = ts(r.created_at)
    if (t == null) continue
    const m = new Date(t)
    const b = buckets.get(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`)
    if (!b) continue
    const ch = channelOf(r)
    b.total++
    b.byChannel[ch] = (b.byChannel[ch] || 0) + 1
  }
  return keys.map((k) => buckets.get(k))
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
export const monthLabel = (key) => { const [y, m] = key.split('-'); return `${MONTHS[Number(m) - 1]}/${y.slice(2)}` }

// Frases curtas para o topo. Só compara grupos com volume mínimo (evita "100% com 1 lead").
export const MIN_LEADS = 5
export function insightsOf(channels, segments) {
  const out = []
  const real = (l) => l.filter((g) => g.key !== 'sem_origem' && g.key !== NO_SEGMENT)
  const bestConv = (l) => real(l).filter((g) => g.leads >= MIN_LEADS && g.won > 0).sort((a, b) => b.conv - a.conv)[0]
  const topRev = (l) => real(l).filter((g) => g.revenue > 0).sort((a, b) => b.revenue - a.revenue)[0]
  const c1 = bestConv(channels)
  if (c1) out.push({ kind: 'conv', text: `${channelLabel(c1.key)} converte melhor: ${c1.conv.toFixed(1).replace('.', ',')}% dos leads viram venda.` })
  const c2 = topRev(channels)
  if (c2 && c2.key !== c1?.key) out.push({ kind: 'revenue', text: `${channelLabel(c2.key)} trouxe mais receita no período.` })
  const s1 = bestConv(segments)
  if (s1) out.push({ kind: 'segment', text: `No segmento ${s1.key}, ${s1.conv.toFixed(1).replace('.', ',')}% dos leads fecham.` })
  const big = channels.find((g) => g.leads >= MIN_LEADS * 2 && g.won === 0 && g.key !== 'sem_origem')
  if (big) out.push({ kind: 'warn', text: `${channelLabel(big.key)} trouxe ${big.leads} leads e nenhuma venda ainda.` })
  const none = channels.find((g) => g.key === 'sem_origem')
  if (none && none.share >= 0.2) out.push({ kind: 'warn', text: `${Math.round(none.share * 100)}% dos leads estão sem origem — preencha a origem para medir melhor.` })
  return out
}
