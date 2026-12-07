// /api/deals (negócios adicionais) e /api/companies (empresas) — CRM 3.1.
// O dono vem do JWT (membros já recebem sub = dono); nada do corpo decide a conta.
const { Router } = require('express')
const { isConfigured } = require('../supabaseClient')
const { emitSalesUpdate } = require('../realtime')
const D = require('../crm/deals')

const guard = (req, res, next) => (isConfigured ? next() : res.status(503).json({ error: 'Supabase não configurado' }))
const owner = (req) => req.user?.sub
const fail = (res, e) => res.status(e.status || 500).json({ error: e.message, ...(e.existing ? { existing: e.existing } : {}) })
const isId = (s) => /^[0-9a-f-]{36}$/i.test(String(s || ''))

const deals = Router()
deals.get('/', guard, async (req, res) => {
  try {
    const { client_id: clientId, company_id: companyId } = req.query
    res.json(await D.listDeals(owner(req), { clientId: isId(clientId) ? clientId : null, companyId: isId(companyId) ? companyId : null }))
  } catch (e) { fail(res, e) }
})
deals.post('/', guard, async (req, res) => {
  try { const d = await D.createDeal(owner(req), req.body || {}); emitSalesUpdate(owner(req), 'deals'); res.json(d) } catch (e) { fail(res, e) }
})
deals.patch('/:id', guard, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Negócio não encontrado.' })
    const d = await D.updateDeal(owner(req), req.params.id, req.body || {}); emitSalesUpdate(owner(req), 'deals'); res.json(d)
  } catch (e) { fail(res, e) }
})
deals.delete('/:id', guard, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Negócio não encontrado.' })
    res.json(await D.deleteDeal(owner(req), req.params.id)); emitSalesUpdate(owner(req), 'deals')
  } catch (e) { fail(res, e) }
})

const companies = Router()
companies.get('/', guard, async (req, res) => {
  try { res.json(await D.listCompanies(owner(req))) } catch (e) { fail(res, e) }
})
companies.get('/:id', guard, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Empresa não encontrada.' })
    res.json(await D.getCompany(owner(req), req.params.id))
  } catch (e) { fail(res, e) }
})
companies.post('/', guard, async (req, res) => {
  try { res.json(await D.createCompany(owner(req), req.body || {})) } catch (e) { fail(res, e) }
})
companies.patch('/:id', guard, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Empresa não encontrada.' })
    const c = await D.updateCompany(owner(req), req.params.id, req.body || {}); emitSalesUpdate(owner(req), 'companies'); res.json(c)
  } catch (e) { fail(res, e) }
})
companies.delete('/:id', guard, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Empresa não encontrada.' })
    res.json(await D.deleteCompany(owner(req), req.params.id)); emitSalesUpdate(owner(req), 'companies')
  } catch (e) { fail(res, e) }
})

module.exports = { deals, companies }
