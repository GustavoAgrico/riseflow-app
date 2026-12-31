// Saúde de verdade: banco e WhatsApp respondendo (o /health simples só diz que o processo está de pé).
// Consultado de fora a cada 10 min (.github/workflows/monitor.yml). Resposta guardada por 20 s.
const { supabase } = require('./supabaseClient')
const { baileys } = require('./baileysClient')

const CACHE_MS = 20_000
let last = null, running = null

const within = (p, ms = 6000) => {
  let t
  return Promise.race([p, new Promise((_, ko) => { t = setTimeout(() => ko(new Error('demorou')), ms) })]).finally(() => clearTimeout(t))
}
const probes = {
  banco: async () => { if (!supabase) throw new Error('sem banco'); const { error } = await supabase.from('settings').select('user_id').limit(1); if (error) throw error },
  whatsapp: async () => { await baileys.get('/health', { timeout: 5000 }) },
}

async function check({ now = Date.now(), use = probes, ms } = {}) {
  if (last && now - last.at < CACHE_MS) return last.result
  if (!running) {
    running = Promise.all(Object.entries(use).map(([k, f]) => within(Promise.resolve().then(f), ms).then(() => [k, true], (e) => {
      console.warn(`[saude] ${k} fora:`, e?.message || e)
      return [k, false]
    }))).then((list) => {
      const parts = Object.fromEntries(list)
      const result = { ok: list.every(([, ok]) => ok), ...parts }
      last = { at: now, result }
      return result
    }).finally(() => { running = null })
  }
  return running
}

module.exports = { check, _reset: () => { last = null } }
