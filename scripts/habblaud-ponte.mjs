#!/usr/bin/env node
// Ponte RiseFlow → Habblaud: põe os agentes do CRM no escritório virtual deste computador.
//
//   node scripts/habblaud-ponte.mjs            liga a ponte (na 1ª vez pede para conectar a conta no navegador)
//   node scripts/habblaud-ponte.mjs --sair     esquece a conta conectada (apaga a chave salva)
//
// O Habblaud só aceita eventos de agentes externos vindos do próprio computador (POST /api/external/events), e os
// agentes do CRM rodam no servidor. Então esta ponte busca no CRM o que cada agente está fazendo
// (GET /api/office/events, com uma chave só de leitura) e repassa ao Habblaud local. Sem dependências: Node 18+.
//
// Variáveis opcionais: RISEFLOW_API (padrão https://167-234-229-1.sslip.io), RISEFLOW_APP
// (padrão https://riseflow-app.pages.dev), HABBLAUD_URL (padrão http://127.0.0.1:4747).
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { join } from 'node:path'

const API = (process.env.RISEFLOW_API || 'https://167-234-229-1.sslip.io').replace(/\/+$/, '')
const APP = (process.env.RISEFLOW_APP || 'https://riseflow-app.pages.dev').replace(/\/+$/, '')
const HAB = (process.env.HABBLAUD_URL || 'http://127.0.0.1:4747').replace(/\/+$/, '')
const DIR = join(homedir(), '.habblaud')
const KEY_FILE = join(DIR, 'riseflow-ponte.json')
const LOCK_FILE = join(DIR, 'riseflow-ponte.pid')
// A sala vem do nome da pasta: "RiseFlow CRM". A pasta é só o endereço da sala (fica vazia).
const ROOM = join(DIR, 'salas', 'RiseFlow CRM')
const TOOL = 'riseflow'
const TOOL_LABEL = 'RiseFlow'
const POLL_MS = 2_000
const KEEPALIVE_MS = 10 * 60_000 // o Habblaud tira o agente externo depois de 30 min sem eventos

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), ...a)

function loadKey() {
  try { return JSON.parse(readFileSync(KEY_FILE, 'utf8')).token || null } catch { return null }
}
function saveKey(token) {
  mkdirSync(DIR, { recursive: true })
  writeFileSync(KEY_FILE, JSON.stringify({ api: API, token, saved_at: new Date().toISOString() }, null, 2), { mode: 0o600 })
  try { chmodSync(KEY_FILE, 0o600) } catch { /* Windows */ }
}

function openBrowser(url) {
  const p = platform()
  const cmd = p === 'win32' ? 'cmd' : p === 'darwin' ? 'open' : 'xdg-open'
  const args = p === 'win32' ? ['/c', 'start', '', url] : [url]
  try { spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref() } catch { /* mostra o link */ }
}

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  })
  let data = null
  try { data = await res.json() } catch { /* sem corpo */ }
  return { status: res.status, data }
}

async function pair() {
  const r = await api('/api/office/pair', { method: 'POST' })
  if (r.status !== 201) throw new Error(r.data?.error || `o CRM recusou o pareamento (HTTP ${r.status})`)
  const { code } = r.data
  const url = `${APP}/escritorio?code=${code}`
  console.log('\n  Conectar sua conta do RiseFlow')
  console.log(`  Código: ${code}`)
  console.log(`  Abrindo ${url}`)
  console.log('  (se o navegador não abrir, copie o link acima) — clique em "Conectar" lá.\n')
  openBrowser(url)
  const until = Date.now() + 10 * 60_000
  while (Date.now() < until) {
    await sleep(2_000)
    const s = await api(`/api/office/pair/${code}`).catch(() => ({ status: 0 }))
    if (s.status === 200 && s.data?.token) { saveKey(s.data.token); log('Conta conectada.'); return s.data.token }
    if (s.status === 404) throw new Error('o código venceu. Rode a ponte de novo.')
  }
  throw new Error('ninguém clicou em Conectar em 10 minutos. Rode a ponte de novo.')
}

// ── Habblaud ─────────────────────────────────────────────────────────────────
let habOk = null
async function hab(ev) {
  try {
    const res = await fetch(`${HAB}/api/external/events`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: TOOL, toolLabel: TOOL_LABEL, cwd: ROOM, ...ev }),
      signal: AbortSignal.timeout(5_000),
    })
    if (habOk !== true) { habOk = true; log(`Habblaud encontrado em ${HAB}.`) }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      log(`Habblaud recusou um evento (${res.status}): ${body.error || ''}`)
    }
    return res.ok
  } catch {
    if (habOk !== false) { habOk = false; log(`Habblaud não respondeu em ${HAB}. Ele está aberto? Tento de novo sozinho.`) }
    return false
  }
}

const present = new Map() // key → { title, model, sentAt }
async function ensure(agent, force = false) {
  const p = present.get(agent.key)
  if (!force && p && Date.now() - p.sentAt < KEEPALIVE_MS && p.title === agent.title) return
  const ok = await hab({ session: agent.key, event: 'start', title: agent.title, model: agent.model })
  if (ok) present.set(agent.key, { title: agent.title, model: agent.model, sentAt: Date.now() })
  else present.delete(agent.key)
}

async function leaveAll() {
  await Promise.all([...present.keys()].map((k) => hab({ session: k, event: 'end' })))
  present.clear()
}

// Uma ponte só por computador: duas repetiriam cada evento no escritório.
function takeLock() {
  try {
    const pid = Number(readFileSync(LOCK_FILE, 'utf8'))
    if (pid && pid !== process.pid) {
      try { process.kill(pid, 0); return pid } catch { /* processo morto: a trava é velha */ }
    }
  } catch { /* sem trava */ }
  mkdirSync(DIR, { recursive: true })
  writeFileSync(LOCK_FILE, String(process.pid))
  process.on('exit', () => {
    try { if (Number(readFileSync(LOCK_FILE, 'utf8')) === process.pid) rmSync(LOCK_FILE) } catch { /* já saiu */ }
  })
  return 0
}

// ── Laço principal ───────────────────────────────────────────────────────────
async function run() {
  if (process.argv.includes('--sair')) {
    if (existsSync(KEY_FILE)) rmSync(KEY_FILE)
    console.log('Conta esquecida. Na próxima vez a ponte pede para conectar de novo.')
    return
  }
  const other = takeLock()
  if (other) {
    console.log(`A ponte já está rodando neste computador (processo ${other}). Nada a fazer.`)
    return
  }
  mkdirSync(ROOM, { recursive: true })
  let token = loadKey() || await pair()
  let after = null
  let boot = null
  let agents = []
  let lastHab = habOk
  let crmOk = true
  log(`Ponte ligada: ${API} → ${HAB}. Ctrl+C para sair.`)

  const stop = async () => { log('Saindo: os agentes vão embora do escritório.'); await leaveAll(); process.exit(0) }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)

  for (;;) {
    try {
      const r = await api(`/api/office/events?after=${after ?? 0}`, { token })
      if (r.status === 401) {
        log('A chave da ponte não vale mais. Conecte de novo.')
        rmSync(KEY_FILE, { force: true })
        token = await pair()
        continue
      }
      if (r.status !== 200) throw new Error(r.data?.error || `HTTP ${r.status}`)
      if (!crmOk) { crmOk = true; log('CRM voltou.') }
      // Servidor reiniciou (o contador zerou): recomeça do ponto atual.
      if (boot && r.data.boot && r.data.boot !== boot) after = null
      boot = r.data.boot || boot
      const first = after === null
      agents = r.data.agents || []
      // Habblaud voltou depois de cair: todo mundo entra de novo.
      const habBack = lastHab === false && habOk === true
      for (const a of agents) await ensure(a, habBack)
      lastHab = habOk
      // Na 1ª busca só marca onde parou: eventos antigos não viram animação.
      if (!first) {
        const titleOf = new Map(agents.map((a) => [a.key, a.title]))
        for (const e of r.data.events || []) {
          if (!present.has(e.agent)) await ensure({ key: e.agent, title: e.title || titleOf.get(e.agent) || e.agent })
          await hab({ session: e.agent, event: e.event, text: e.text, kind: e.kind, detail: e.detail, title: e.title })
        }
      } else {
        log(`${agents.length} agente(s) no escritório: ${agents.map((a) => a.title).join(', ') || 'nenhum ligado ainda'}.`)
      }
      after = r.data.last ?? after ?? 0
      // Quem saiu da lista (agente desligado) vai embora.
      const keys = new Set(agents.map((a) => a.key))
      for (const k of [...present.keys()]) {
        if (!keys.has(k)) { await hab({ session: k, event: 'end' }); present.delete(k) }
      }
    } catch (e) {
      if (crmOk) { crmOk = false; log(`CRM indisponível (${e.message}). Tento de novo sozinho.`) }
      await sleep(8_000)
    }
    await sleep(POLL_MS)
  }
}

run().catch((e) => { console.error(`Ponte parou: ${e.message}`); process.exit(1) })
