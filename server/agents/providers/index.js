// Cadeia de provedores com troca automática (docs/AGENTES_ARQUITETURA.md, seção 4).
// Ordem padrão "sem custo": primeiro os planos gratuitos (três modelos do Groq, cada um com
// limite próprio, respondem em ~1 s; depois o Gemini do Google AI Studio, mais lento e limitado
// a 5 chamadas/min), e só depois Claude e OpenAI, que são pagos.
// Agentes com provider_chain próprio usam a ordem deles e, depois, o resto como reserva.
// Troca em erro de rede, limite, 5xx ou chave inválida; a troca vale só para este turno.
const claude = require('./claude')
const gemini = require('./gemini')
const { openai, groq, groqQwen, groqFast } = require('./openai')
const { NoProviderError } = require('./errors')
const keyHealth = require('../../keyHealth')

const ADAPTERS = { gemini, groq, groq_qwen: groqQwen, groq_fast: groqFast, claude, openai }
const KEY_FIELD = { gemini: 'gemini_key', groq: 'groq_key', groq_qwen: 'groq_key', groq_fast: 'groq_key', claude: 'anthropic_key', openai: 'openai_key' }
const DEFAULT_CHAIN = ['groq', 'groq_qwen', 'groq_fast', 'gemini', 'claude', 'openai']
const LABEL = { gemini: 'Gemini', groq: 'Groq', groq_qwen: 'Groq', groq_fast: 'Groq', claude: 'Claude', openai: 'OpenAI' }

// Todas as chaves tentadas foram recusadas (401/403): não adianta tentar de novo depois.
class KeysRejectedError extends Error {
  constructor(providers) {
    super(`Chave de IA recusada: ${[...new Set(providers.map(p => LABEL[p] || p))].join(', ')}.`)
    this.name = 'KeysRejectedError'
    this.providers = providers
  }
}

// ["claude","openai"] era o padrão antigo do banco (agents_core.sql): pagos primeiro. Tratado
// como "sem preferência" para os agentes usarem a ordem grátis (Groq → Gemini → pagos).
const LEGACY_DEFAULT = JSON.stringify(['claude', 'openai'])

function orderFor(chain, keys, adapters) {
  const custom = Array.isArray(chain) && chain.length && JSON.stringify(chain) !== LEGACY_DEFAULT
  const first = custom ? chain : DEFAULT_CHAIN
  const all = [...first, ...DEFAULT_CHAIN.filter(n => !first.includes(n)), ...Object.keys(adapters)]
  return [...new Set(all)].filter(name => adapters[name] && keys?.[KEY_FIELD[name]])
}

// tools/execute: ciclo de ferramentas dentro do provedor. O executor memoriza as chamadas,
// então refazer o turno no próximo provedor não repete ações já feitas.
async function runChain({ chain, keys, system, messages, tools = [], execute, adapters = ADAPTERS }) {
  const all = orderFor(chain, keys, adapters)
  if (!all.length) throw new NoProviderError()
  // Chave já recusada há pouco (401/403) fica de fora; se todas foram, nem tenta.
  const keyOf = (name) => keys[KEY_FIELD[name]]
  const order = all.filter(name => !keyHealth.isRejected(KEY_FIELD[name], keyOf(name)))
  if (!order.length) throw new KeysRejectedError(all)

  let firstFailed = null
  let lastError = null
  const rejected = new Set(all.filter(name => !order.includes(name)))
  for (const name of order) {
    if (keyHealth.isRejected(KEY_FIELD[name], keyOf(name))) { rejected.add(name); continue } // mesma chave recusada neste turno (ex.: Groq)
    try {
      const result = await adapters[name].run({ apiKey: keyOf(name), system, messages, tools, execute })
      return { ...result, provider: name, fallbackFrom: firstFailed }
    } catch (e) {
      lastError = e
      if (e?.name !== 'ProviderError' || !e.switchable) throw e
      firstFailed = firstFailed || name
      if (keyHealth.isAuthError(e.status)) {
        rejected.add(name)
        if (keyHealth.noteRejected(KEY_FIELD[name], keyOf(name))) console.warn(`[agents] ${LABEL[name] || name}: chave recusada (${e.status}) — fica de fora por 6 h ou até salvar uma chave nova`)
      } else {
        console.warn(`[agents] ${name} falhou (${e.status || 'rede'}) — tentando o próximo provedor`)
      }
    }
  }
  if (all.every(name => rejected.has(name))) throw new KeysRejectedError(all)
  throw lastError
}

module.exports = { runChain, orderFor, KEY_FIELD, DEFAULT_CHAIN, KeysRejectedError }
