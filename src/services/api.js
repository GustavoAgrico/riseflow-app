// Cliente HTTP do backend proxy do RiseFlow (axios).
// A apikey da Evolution vive só no servidor; o frontend autentica com JWT.
//
// VITE_API_URL aponta para o backend (ex.: http://localhost:3001). Em dev o Vite
// proxia /api → :3333; em produção, defina a URL pública do backend.
import axios from 'axios'
import { supabase, getProxyToken, clearProxyToken } from '@/lib/supabase'

// Sem VITE_API_URL o BASE fica same-origin ('/api') — correto em produção,
// onde o Express serve o frontend e a API na mesma porta (ver Dockerfile).
// Em dev o .env define http://localhost:3001 e o Vite proxia /api → :3333.
const BASE = `${import.meta.env.VITE_API_URL || ''}/api`

// Origem pública do servidor — difere da do frontend quando ele está no Cloudflare Pages.
// Use para links que o servidor atende (feed iCal, webhooks), nunca window.location.origin.
export const API_ORIGIN = import.meta.env.VITE_API_URL || window.location.origin

export const api = axios.create({
  baseURL: BASE,
  timeout: 10000,
  headers: { 'Content-Type': 'application/json' },
})

/* Logout automático: limpa o token, encerra a sessão Supabase e volta ao login. */
const logout = async () => {
  clearProxyToken()
  try { await supabase.auth.signOut() } catch {}
  if (!window.location.pathname.startsWith('/login')) {
    window.location.assign('/login')
  }
}

/* ─── Interceptors ───────────────────────────────────────────────────── */
// Request: injeta o Bearer token em toda requisição.
// Sem a 2ª etapa (2FA) o token não sai: a requisição falha com code MFA_REQUIRED
// e a tela de verificação (MfaGate) aparece — sem logout.
api.interceptors.request.use(async (config) => {
  const token = await getProxyToken()
  config.headers = config.headers ?? {}
  config.headers.Authorization = `Bearer ${token}`
  return config
})

/* ─── Queda de conexão ───────────────────────────────────────────────────
   Servidor reiniciando (deploy), túnel instável ou internet oscilando: a
   requisição volta sem resposta (axios "Network Error") ou com 502/504 do
   Cloudflare. Leituras (GET/HEAD) são repetidas sozinhas por ~10 s; escritas
   não (poderiam duplicar). Se não voltar, a mensagem fica legível. */
const RETRY_DELAYS = [1500, 3000, 5000]
const SAFE = ['get', 'head']

export function isConnectionError(error) {
  if (!error || axios.isCancel?.(error) || error.code === 'ERR_CANCELED' || error.code === 'MFA_REQUIRED') return false
  const r = error.response
  if (!r) return true                                    // sem resposta: rede, CORS, servidor fora
  if (r.status === 502 || r.status === 504) return true  // túnel/Cloudflare sem o servidor
  return r.status === 503 && !r.data?.error             // 503 nosso traz { error } (ex.: rode a migração)
}

export function connectionMessage(error) {
  if (error?.code === 'ECONNABORTED' || /timeout/i.test(error?.message || '')) {
    return 'O servidor demorou para responder. Tente de novo em instantes.'
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Você está sem internet. Assim que a conexão voltar, tente de novo.'
  }
  return 'Não foi possível falar com o servidor agora (ele pode estar reiniciando). Tente de novo em alguns segundos.'
}

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))

// Response: em 401, renova o token e tenta 1x; se persistir, faz logout.
api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const { config, response } = error
    if (error?.code === 'MFA_REQUIRED') return Promise.reject(error)
    if (isConnectionError(error)) {
      const n = config?._netTries || 0
      if (config && SAFE.includes(String(config.method || 'get').toLowerCase()) && n < RETRY_DELAYS.length) {
        config._netTries = n + 1
        await wait(RETRY_DELAYS[n])
        return api(config)
      }
      error.message = connectionMessage(error)
      return Promise.reject(error)
    }
    if (response?.status === 401 && config && !config._retry) {
      config._retry = true
      try {
        const token = await getProxyToken({ force: true })
        config.headers.Authorization = `Bearer ${token}`
        return api(config)
      } catch (e) {
        if (e?.code === 'MFA_REQUIRED') return Promise.reject(e)
        // cai para o logout abaixo
      }
    }
    if (response?.status === 401) await logout()
    return Promise.reject(error)
  }
)

export default api
