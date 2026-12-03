// Configurações → Dados: baixar todos os dados da conta em JSON (backup e portabilidade, LGPD).
// Servidor: GET /api/me/export/preview e GET /api/me/export (server/account/exportData.js).
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Database, Download, Loader2, ShieldCheck, Lock } from 'lucide-react'
import api from '@services/api'
import { useAuth } from '@context/AuthContext'

const card = { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, padding: 20, marginBottom: 16 }
const errMsg = (e) => e?.response?.data?.error || e?.message || 'Não foi possível concluir.'
const DEMO_ITEMS = [
  { table: 'clients', label: 'Clientes e leads', rows: 8 }, { table: 'messages', label: 'Mensagens', rows: 42 }, { table: 'crm_tasks', label: 'Tarefas', rows: 5 },
  { table: 'meetings', label: 'Agenda', rows: 3 }, { table: 'proposals', label: 'Propostas', rows: 2 }, { table: 'invoices', label: 'Cobranças', rows: 4 },
]

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const nameFrom = (disposition) => /filename="?([^";]+)"?/i.exec(disposition || '')?.[1] || `riseflow-dados-${new Date().toISOString().slice(0, 10)}.json`

// Erro de um pedido com responseType 'blob' chega como Blob: lê o texto para mostrar a mensagem.
async function blobError(e) {
  const d = e?.response?.data
  if (d instanceof Blob) { try { return JSON.parse(await d.text()).error || errMsg(e) } catch { return errMsg(e) } }
  return errMsg(e)
}

export function DataExport() {
  const { isDemoMode, isMember } = useAuth()
  const [items, setItems] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')

  useEffect(() => {
    if (isMember) return
    if (isDemoMode) { setItems(DEMO_ITEMS); return }
    let alive = true
    api.get('/me/export/preview').then(({ data }) => alive && setItems(data?.items || [])).catch((e) => alive && (setErr(errMsg(e)), setItems([])))
    return () => { alive = false }
  }, [isDemoMode, isMember])

  const download = async () => {
    setBusy(true); setErr(''); setDone('')
    try {
      if (isDemoMode) {
        const demo = { format: 'riseflow-export', version: 1, exported_at: new Date().toISOString(), notes: 'Exemplo do modo demonstração — sem dados reais.', counts: Object.fromEntries(DEMO_ITEMS.map((i) => [i.table, { label: i.label, rows: i.rows }])), tables: {} }
        saveBlob(new Blob([JSON.stringify(demo, null, 2)], { type: 'application/json' }), 'riseflow-dados-demo.json')
      } else {
        const res = await api.get('/me/export', { responseType: 'blob', timeout: 180000 })
        saveBlob(res.data, nameFrom(res.headers?.['content-disposition']))
      }
      setDone('Arquivo baixado. Guarde em um lugar seguro: ele tem os dados dos seus clientes.')
    } catch (e) { setErr(await blobError(e)) }
    setBusy(false)
  }

  const shown = (items || []).filter((i) => i.rows > 0).sort((a, b) => b.rows - a.rows)
  const total = shown.reduce((a, i) => a + i.rows, 0)

  return (
    <div>
      <h2 style={{ fontSize: 20, fontWeight: 700, color: 'var(--ink-1)', marginBottom: 6 }}>Dados da conta</h2>
      <p style={{ fontSize: 13, color: 'var(--ink-3)', margin: '0 0 20px' }}>Leve seus dados com você quando quiser — para ter um backup ou para mudar de sistema.</p>

      {isMember ? (
        <div style={{ ...card, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <Lock size={18} color="var(--ink-3)" style={{ flexShrink: 0, marginTop: 2 }} />
          <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-2)' }}>Só o dono da conta pode exportar todos os dados. Peça a ele se precisar de uma cópia.</p>
        </div>
      ) : (
        <div style={card}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <span style={{ width: 36, height: 36, borderRadius: 10, background: '#7C3AED1F', display: 'grid', placeItems: 'center' }}><Database size={18} color="#A78BFA" /></span>
            <div>
              <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'var(--ink-1)' }}>Exportar meus dados</p>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-3)' }}>Um arquivo JSON com clientes, negócios, conversas, tarefas, agenda, propostas, cobranças e mais.</p>
            </div>
          </div>

          {items === null ? <Loader2 size={16} className="animate-spin" /> : shown.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }} aria-label="O que vai no arquivo">
              {shown.map((i) => (
                <span key={i.table} style={{ fontSize: 11.5, color: 'var(--ink-2)', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 999, padding: '3px 10px' }}>
                  {i.label} <b style={{ color: 'var(--ink-1)' }}>{i.rows.toLocaleString('pt-BR')}</b>
                </span>
              ))}
            </div>
          )}

          <button type="button" onClick={download} disabled={busy || items === null}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#7C3AED', color: '#fff', border: 'none', borderRadius: 10, padding: '10px 16px', fontSize: 13, fontWeight: 700, cursor: busy ? 'default' : 'pointer', opacity: busy || items === null ? 0.6 : 1, fontFamily: 'inherit' }}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} {busy ? 'Preparando o arquivo…' : `Baixar meus dados (JSON)${total ? ` · ${total.toLocaleString('pt-BR')} registros` : ''}`}
          </button>
          {err && <p role="alert" style={{ margin: '10px 0 0', fontSize: 12.5, color: '#F87171' }}>{err}</p>}
          {done && <p style={{ margin: '10px 0 0', fontSize: 12.5, color: '#34D399' }}>{done}</p>}

          <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)', display: 'grid', gap: 6 }}>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-3)', display: 'flex', gap: 8 }}><ShieldCheck size={14} color="#22C55E" style={{ flexShrink: 0, marginTop: 1 }} /><span>Senhas, chaves de API e tokens de integração <b>não</b> vão no arquivo.</span></p>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-3)', paddingLeft: 22 }}>Pedido de um contato sobre os dados dele (LGPD)? Use a página <Link to="/lgpd" style={{ color: '#A78BFA', fontWeight: 700 }}>Privacidade (LGPD)</Link>, que gera o relatório só daquela pessoa.</p>
          </div>
        </div>
      )}
    </div>
  )
}

export default DataExport
