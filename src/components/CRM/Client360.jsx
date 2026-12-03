// Ficha 360° do cliente (topo do painel do CRM): saúde do relacionamento, resumo do
// histórico e download do contato em vCard. Dados de GET /clients/:id/timeline
// (summary + health, calculados em server/crm/client360.js).
import React, { useState } from 'react'
import { HeartPulse, Download, CheckCircle2, AlertCircle, ChevronDown, ChevronUp, Sparkles, Loader2 } from 'lucide-react'
import { downloadVCard } from '@lib/vcard'
import { brl } from '@lib/metrics'

const LEVEL = {
  boa: ['Relação saudável', '#22C55E'],
  atencao: ['Pede atenção', '#EAB308'],
  risco: ['Em risco', '#EF4444'],
}
const STATUS = { cliente: ['Cliente', '#22C55E'], negociando: ['Em negociação', '#38BDF8'], perdido: ['Perdido', '#94A3B8'] }
const date = (v) => (v ? new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—')
const ago = (d) => (d == null ? '' : d === 0 ? 'hoje' : d === 1 ? 'ontem' : `há ${d} dias`)
const cell = { background: 'var(--bg)', borderRadius: 8, padding: '7px 9px', minWidth: 0 }
const k = { fontSize: 10, color: 'var(--ink-4)', textTransform: 'uppercase', letterSpacing: '.05em', fontWeight: 700 }
const v = { fontSize: 12.5, color: 'var(--ink-1)', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const sub = { fontSize: 10.5, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }

function Ring({ score, color }) {
  const r = 18, c = 2 * Math.PI * r
  return (
    <svg width="46" height="46" viewBox="0 0 46 46" role="img" aria-label={`Saúde ${score} de 100`} style={{ flexShrink: 0, display: 'block' }}>
      <circle cx="23" cy="23" r={r} fill="none" stroke="var(--border)" strokeWidth="5" />
      <circle cx="23" cy="23" r={r} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} transform="rotate(-90 23 23)" style={{ transition: 'stroke-dashoffset .5s' }} />
      <text x="23" y="27.5" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--ink-1)">{score}</text>
    </svg>
  )
}

// Linha do vCard com o essencial do CRM.
export const vcardNote = (contact, stageLabel, s) => [
  stageLabel && `Etapa: ${stageLabel}`,
  Number(contact.value) ? `Valor: ${brl(contact.value)}` : '',
  contact.assigned_to && `Responsável: ${contact.assigned_to}`,
  s?.customerSince && `Cliente desde ${date(s.customerSince)}`,
  'Exportado do RiseFlow',
].filter(Boolean).join('\n')

export function Client360({ contact, timeline, stageLabel, demo = false }) {
  const [open, setOpen] = useState(false)
  const data = demo ? demoOverview(contact) : timeline?.data
  const s = data?.summary
  const h = data?.health
  const vcard = () => downloadVCard(contact, { note: vcardNote(contact, stageLabel, s) })

  const head = (
    <button type="button" onClick={vcard} aria-label="Baixar contato (vCard)" title="Baixar contato (.vcf) para a agenda do celular ou do e-mail"
      style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, color: 'var(--ink-2)', background: 'transparent', border: '1px solid var(--border)', borderRadius: 8, padding: '4px 8px', cursor: 'pointer', fontFamily: 'inherit' }}>
      <Download size={12} /> vCard
    </button>
  )

  if (!data) {
    return (
      <section aria-label="Ficha 360° do cliente" style={{ marginBottom: 14 }}>
        <p style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-1)', margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 6 }}><HeartPulse size={13} /> Visão 360° {head}</p>
        {timeline?.err ? <p style={{ fontSize: 11.5, color: 'var(--ink-4)', margin: 0 }}>Resumo indisponível agora.</p> : <Loader2 size={16} className="animate-spin" />}
      </section>
    )
  }
  if (!s || !h) {
    // Servidor antigo (sem a ficha 360°): fica só o vCard.
    return <section aria-label="Ficha 360° do cliente" style={{ marginBottom: 10, display: 'flex' }}>{head}</section>
  }

  const [lvl, color] = LEVEL[h.level] || LEVEL.atencao
  const [stTxt, stColor] = STATUS[s.status] || STATUS.negociando
  const factors = open ? h.factors : h.factors.slice(0, 3)

  return (
    <section aria-label="Ficha 360° do cliente" style={{ marginBottom: 14 }}>
      <p style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-1)', margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 6 }}><HeartPulse size={13} /> Visão 360° {head}</p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        <Ring score={h.score} color={color} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color }}>{lvl}</div>
          <div style={{ fontSize: 11.5, color: 'var(--ink-3)', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: stColor, background: stColor + '1A', borderRadius: 999, padding: '1px 7px' }}>{stTxt}</span>
            {s.status === 'cliente' ? `desde ${date(s.customerSince)}` : s.daysInStage != null ? `${s.daysInStage} dia${s.daysInStage === 1 ? '' : 's'} nesta etapa` : ''}
          </div>
        </div>
      </div>

      {h.factors.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '0 0 8px', padding: 0, display: 'grid', gap: 3 }} aria-label="Por que essa nota">
          {factors.map((f) => (
            <li key={f.text} style={{ display: 'flex', gap: 6, fontSize: 11.5, color: 'var(--ink-2)', alignItems: 'flex-start' }}>
              {f.ok ? <CheckCircle2 size={12} color="#22C55E" style={{ flexShrink: 0, marginTop: 2 }} /> : <AlertCircle size={12} color={f.delta <= -20 ? '#EF4444' : '#EAB308'} style={{ flexShrink: 0, marginTop: 2 }} />}
              <span>{f.text}</span>
            </li>
          ))}
          {h.factors.length > 3 && (
            <li><button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ background: 'none', border: 'none', padding: 0, color: '#A78BFA', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3, fontFamily: 'inherit' }}>
              {open ? <>Menos <ChevronUp size={11} /></> : <>Mais {h.factors.length - 3} <ChevronDown size={11} /></>}
            </button></li>
          )}
        </ul>
      )}

      {s.nextStep && (
        <p style={{ margin: '0 0 8px', fontSize: 11.5, color: 'var(--ink-1)', background: '#7C3AED14', border: '1px solid #7C3AED33', borderRadius: 8, padding: '6px 8px', display: 'flex', gap: 6 }}>
          <Sparkles size={12} color="#A78BFA" style={{ flexShrink: 0, marginTop: 2 }} /><span><b>Próximo passo:</b> {s.nextStep}</span>
        </p>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <div style={cell}><div style={k}>Primeiro contato</div><div style={v}>{date(s.firstContactAt)}</div></div>
        <div style={cell}><div style={k}>Último contato</div><div style={v}>{s.lastContactAt ? date(s.lastContactAt) : '—'}</div><div style={sub}>{ago(s.daysSinceContact)}</div></div>
        <div style={cell}><div style={k}>Mensagens</div><div style={v}>{s.messages.total >= 300 ? '300+' : s.messages.total}</div><div style={sub}>{s.messages.fromClient} do cliente · {s.calls} ligaç{s.calls === 1 ? 'ão' : 'ões'}</div></div>
        <div style={cell}><div style={k}>Valor da relação</div><div style={{ ...v, color: '#A78BFA' }}>{brl(s.lifetimeValue)}</div><div style={sub}>{s.proposals.total ? `${s.proposals.total} proposta${s.proposals.total > 1 ? 's' : ''} · ${s.proposals.accepted} aceita${s.proposals.accepted === 1 ? '' : 's'}` : 'sem propostas'}</div></div>
        <div style={cell}><div style={k}>Cobranças</div><div style={{ ...v, color: s.invoices.overdue ? '#F87171' : 'var(--ink-1)' }}>{s.invoices.overdue ? `${s.invoices.overdue} vencida${s.invoices.overdue > 1 ? 's' : ''}` : `${s.invoices.paid} paga${s.invoices.paid === 1 ? '' : 's'}`}</div><div style={sub}>{s.invoices.open ? `${brl(s.invoices.openValue)} em aberto` : 'nada em aberto'}</div></div>
        <div style={cell}><div style={k}>Tarefas</div><div style={{ ...v, color: s.tasks.late ? '#F87171' : 'var(--ink-1)' }}>{s.tasks.open} aberta{s.tasks.open === 1 ? '' : 's'}</div><div style={sub}>{s.tasks.late ? `${s.tasks.late} atrasada${s.tasks.late > 1 ? 's' : ''}` : 'nada atrasado'}</div></div>
      </div>
    </section>
  )
}

// Demonstração: números plausíveis a partir do próprio lead.
export function demoOverview(c = {}, now = Date.now()) {
  const won = c.stage === 'closed'
  const lost = c.stage === 'lost'
  const seed = [...String(c.id ?? c.name ?? 'x')].reduce((a, ch) => a + ch.charCodeAt(0), 0)
  const daysSinceContact = seed % 9
  const quiet = daysSinceContact > 3
  const factors = [
    ...(lost ? [{ ok: false, delta: -40, text: 'Negócio marcado como perdido' }] : []),
    ...(quiet ? [{ ok: false, delta: -15, text: `Você mandou a última mensagem e ele não responde há ${daysSinceContact} dias` }] : [{ ok: true, delta: 10, text: 'Respondeu nos últimos 7 dias' }]),
    { ok: !quiet, delta: quiet ? 0 : 10, text: daysSinceContact === 0 ? 'Conversaram hoje' : `Último contato há ${daysSinceContact} dia${daysSinceContact === 1 ? '' : 's'}` },
    ...(seed % 2 ? [{ ok: true, delta: 10, text: 'Conversa com tom positivo' }] : [{ ok: false, delta: -10, text: '1 tarefa atrasada' }]),
    ...(won ? [{ ok: true, delta: 5, text: 'Já é cliente' }] : []),
  ].sort((a, b) => a.delta - b.delta)
  const score = Math.max(0, Math.min(100, 70 + factors.reduce((a, f) => a + f.delta, 0)))
  const level = score >= 70 ? 'boa' : score >= 40 ? 'atencao' : 'risco'
  const day = (d) => new Date(now - d * 864e5).toISOString()
  return {
    summary: {
      status: won ? 'cliente' : lost ? 'perdido' : 'negociando', firstContactAt: day(20 + (seed % 40)), customerSince: won ? day(6) : null,
      lastContactAt: day(daysSinceContact), daysSinceContact, daysInStage: 2 + (seed % 12),
      messages: { total: 14 + (seed % 40), fromClient: 6 + (seed % 15) }, calls: seed % 3,
      proposals: { total: won ? 1 : seed % 2, accepted: won ? 1 : 0, open: 0 }, lifetimeValue: won ? Number(c.value) || 2400 : 0,
      invoices: { paid: won ? 1 : 0, paidValue: 0, open: 0, openValue: 0, overdue: 0, overdueValue: 0 }, tasks: { open: 1, late: seed % 2 ? 0 : 1 },
      nextStep: won || lost ? null : 'Enviar a proposta revisada e combinar uma ligação.',
    },
    health: { score, level, factors },
  }
}

export default Client360
