// Escritório virtual (Habblaud): pareamento da ponte local e a lista de eventos dos agentes.
//
//   POST /api/office/pair               público  → { code, expires_in }            (a ponte pede um código)
//   POST /api/office/pair/:code/approve  login    → { ok }                         (o usuário aprova na tela /escritorio)
//   GET  /api/office/pair/:code          público  → 202 esperando | 200 { token }  (a ponte busca a chave, uma vez)
//   GET  /api/office/events?after=N      chave    → { agents, events, last }
//
// A chave da ponte é assinada com uma chave DERIVADA do JWT_SECRET: não serve como login no resto da API (o
// middleware auth a recusa) e só dá acesso a esta lista de eventos, que é só leitura.
const express = require('express')
const crypto = require('crypto')
const jwt = require('jsonwebtoken')
const auth = require('../middleware/auth')
const feed = require('../office/feed')
const { supabase, isConfigured } = require('../supabaseClient')

const router = express.Router()
const PAIR_TTL_MS = 10 * 60_000
const MAX_PENDING = 500
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const pending = new Map() // code → { createdAt, userId?, token? }
const hits = new Map() // ip → [timestamps] (freio dos pedidos públicos)

const officeKey = () => crypto.createHmac('sha256', process.env.JWT_SECRET || '').update('riseflow-office-bridge').digest()

function signToken(userId) {
  return jwt.sign({ sub: userId, scope: 'office' }, officeKey(), { expiresIn: '365d' })
}
function verifyToken(token) {
  const p = jwt.verify(token, officeKey(), { clockTolerance: 30 })
  if (p.scope !== 'office' || !p.sub) throw new Error('escopo')
  return p
}

function newCode() {
  const b = crypto.randomBytes(8)
  return [...b].map(x => ALPHABET[x % ALPHABET.length]).join('')
}
function sweep() {
  const now = Date.now()
  for (const [c, p] of pending) if (now - p.createdAt > PAIR_TTL_MS) pending.delete(c)
}
function limited(req, max = 20) {
  const ip = req.ip || req.socket?.remoteAddress || '?'
  const now = Date.now()
  const list = (hits.get(ip) || []).filter(t => now - t < 60_000)
  list.push(now)
  hits.set(ip, list)
  if (hits.size > 5000) hits.clear()
  return list.length > max
}
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)

router.post('/pair', (req, res) => {
  if (!process.env.JWT_SECRET) return res.status(503).json({ error: 'Servidor sem JWT_SECRET.' })
  if (limited(req, 5)) return res.status(429).json({ error: 'Muitos pedidos. Tente em 1 minuto.' })
  sweep()
  if (pending.size >= MAX_PENDING) return res.status(503).json({ error: 'Muitos pareamentos abertos. Tente em alguns minutos.' })
  const code = newCode()
  pending.set(code, { createdAt: Date.now() })
  res.status(201).json({ code, expires_in: PAIR_TTL_MS / 1000 })
})

router.post('/pair/:code/approve', auth, (req, res) => {
  sweep()
  const code = normCode(req.params.code)
  const p = pending.get(code)
  if (!p) return res.status(404).json({ error: 'Código vencido ou inválido. Rode a ponte de novo para gerar outro.' })
  if (p.userId && p.userId !== req.user.sub) return res.status(409).json({ error: 'Este código já foi usado por outra conta.' })
  p.userId = req.user.sub
  p.token = signToken(req.user.sub)
  res.json({ ok: true })
})

router.get('/pair/:code', (req, res) => {
  if (limited(req, 60)) return res.status(429).json({ error: 'Muitos pedidos.' })
  sweep()
  const code = normCode(req.params.code)
  const p = pending.get(code)
  if (!p) return res.status(404).json({ error: 'Código vencido ou inválido.' })
  if (!p.token) return res.status(202).json({ status: 'waiting' })
  pending.delete(code) // a chave sai uma vez só
  res.json({ token: p.token })
})

function officeAuth(req, res, next) {
  const [scheme, token] = String(req.headers.authorization || '').split(' ')
  if (scheme !== 'Bearer' || !token) return res.status(401).json({ error: 'Chave da ponte ausente.' })
  try {
    req.office = verifyToken(token)
    next()
  } catch {
    res.status(401).json({ error: 'Chave da ponte inválida ou vencida. Pareie de novo.' })
  }
}

// Quem aparece no escritório: os agentes de equipe e os agentes ligados (ou que agiram há pouco).
const rosterCache = new Map() // userId → { at, agents }
async function roster(userId) {
  const hit = rosterCache.get(userId)
  if (hit && Date.now() - hit.at < 60_000) return hit.agents
  const agents = []
  if (isConfigured) {
    const one = (table, cols = 'enabled') => supabase.from(table).select(cols).eq('user_id', userId).maybeSingle()
      .then(r => r.data || null).catch(() => null)
    const [team, sched, voice, lead] = await Promise.all([
      supabase.from('agents').select('id, name, role, kind').eq('user_id', userId).order('created_at')
        .then(r => r.data || []).catch(() => []),
      one('scheduling_agent'), one('voice_agent'), one('lead_agent_settings'),
    ])
    for (const a of team) agents.push({ key: `equipe:${a.id}`, title: `${a.name} · ${a.role || a.kind}`, model: 'Equipe de IA' })
    if (sched?.enabled) agents.push({ key: 'agendamento', ...feed.FIXED.agendamento })
    if (voice?.enabled) agents.push({ key: 'ligacao', ...feed.FIXED.ligacao })
    if (lead?.enabled) agents.push({ key: 'qualificacao', ...feed.FIXED.qualificacao })
  }
  rosterCache.set(userId, { at: Date.now(), agents })
  return agents
}

router.get('/events', officeAuth, async (req, res) => {
  const userId = req.office.sub
  const after = Math.max(0, Number(req.query.after) || 0)
  const events = feed.since(userId, after)
  const base = await roster(userId)
  // Agente que agiu na última meia hora sem estar na lista (ex.: o atendente IA) entra também.
  const keys = new Set(base.map(a => a.key))
  const extra = []
  const recent = feed.since(userId, 0).filter(e => Date.now() - e.at < 30 * 60_000)
  for (const e of recent) {
    if (keys.has(e.agent)) continue
    keys.add(e.agent)
    extra.push({ key: e.agent, ...(feed.FIXED[e.agent] || { title: e.title || e.agent }) })
  }
  res.set('Cache-Control', 'no-store')
  res.json({ agents: [...base, ...extra], events, last: feed.lastId(), boot: feed.BOOT })
})

router._test = { signToken, verifyToken, pending, normCode }
module.exports = router
