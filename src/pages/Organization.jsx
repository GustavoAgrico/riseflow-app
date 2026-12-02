import React, { useCallback, useEffect, useState } from 'react'
import { Layout } from '@components/Layout/Layout'
import { Building2, Check, Loader2, Pencil, Users, Shield, UserCog, Eye, User, X, RefreshCw, AlertCircle } from 'lucide-react'
import api from '@services/api'
import { useAuth } from '@context/AuthContext'

const C = {
  bg: 'var(--bg)', card: 'var(--card)', bd: 'var(--border)',
  tx: 'var(--ink-1)', mut: 'var(--ink-3)', pur: '#7C3AED', org: '#FF6B35',
}
const F = "'DM Sans', sans-serif"

const ROLE_META = {
  owner:   { label: 'Dono',       color: '#FF6B35', Icon: Shield },
  admin:   { label: 'Admin',      color: '#7C3AED', Icon: Shield },
  manager: { label: 'Gerente',    color: '#0EA5E9', Icon: UserCog },
  agent:   { label: 'Atendente',  color: '#22C55E', Icon: User },
  viewer:  { label: 'Leitura',    color: '#94A3B8', Icon: Eye },
}

const roleMeta = (r) => ROLE_META[r] || { label: r, color: '#94A3B8', Icon: User }

const RoleBadge = ({ role, small = false }) => {
  const m = roleMeta(role)
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      fontSize: small ? 11 : 12, fontWeight: 700,
      padding: small ? '2px 7px' : '3px 9px', borderRadius: 999,
      color: m.color, background: `${m.color}1f`,
      border: `1px solid ${m.color}44`,
    }}>
      <m.Icon size={small ? 10 : 11} />
      {m.label}
    </span>
  )
}

const Avatar = ({ name, size = 36 }) => {
  const ini = (name || '?').split(' ').slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase()
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%', flexShrink: 0,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'linear-gradient(135deg, #7C3AED, #4F46E5)',
      color: '#fff', fontWeight: 700, fontSize: size * 0.36, fontFamily: F,
    }}>{ini}</div>
  )
}

const StatCard = ({ icon: Icon, label, value, color }) => (
  <div style={{
    background: C.card, border: `1px solid ${C.bd}`, borderRadius: 14,
    padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12, fontFamily: F,
  }}>
    <div style={{ width: 42, height: 42, borderRadius: 12, display: 'grid', placeItems: 'center', background: `${color}1f`, color, flexShrink: 0 }}>
      <Icon size={20} />
    </div>
    <div>
      <div style={{ fontSize: 22, fontWeight: 800, color: C.tx, lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: 12, color: C.mut, marginTop: 2 }}>{label}</div>
    </div>
  </div>
)

export function Organization() {
  const { isDemoMode } = useAuth()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(false)
  const [nameInput, setNameInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveErr, setSaveErr] = useState('')

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const r = await api.get('/org')
      setData(r.data)
    } catch (e) {
      setError(e?.response?.data?.error || e?.message || 'Não foi possível carregar.')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  const startEdit = () => { setNameInput(data?.organization?.name || ''); setEditing(true); setSaveErr('') }
  const cancelEdit = () => { setEditing(false); setSaveErr('') }

  const saveName = async () => {
    setSaving(true); setSaveErr('')
    try {
      const r = await api.patch('/org', { name: nameInput })
      setData(d => ({ ...d, organization: { ...d.organization, name: r.data.organization.name } }))
      setEditing(false)
    } catch (e) {
      setSaveErr(e?.response?.data?.error || 'Erro ao salvar.')
    } finally { setSaving(false) }
  }

  const { organization, role, members = [] } = data || {}
  const canEdit = role === 'owner' || role === 'admin'

  const counts = members.reduce((acc, m) => {
    acc[m.role] = (acc[m.role] || 0) + 1; return acc
  }, {})
  const totalActive = members.filter(m => m.status !== 'removed').length

  if (loading) return (
    <Layout>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh' }}>
        <Loader2 size={28} style={{ color: C.pur, animation: 'spin 1s linear infinite' }} />
      </div>
    </Layout>
  )

  if (error || !organization) return (
    <Layout>
      <div style={{ maxWidth: 520, margin: '80px auto', textAlign: 'center', fontFamily: F, padding: '0 16px' }}>
        <div style={{ width: 60, height: 60, borderRadius: 18, background: '#EF444420', display: 'grid', placeItems: 'center', margin: '0 auto 16px', color: '#EF4444' }}>
          <AlertCircle size={28} />
        </div>
        <h2 style={{ color: C.tx, fontSize: 18, fontWeight: 700, margin: '0 0 8px' }}>Organização não encontrada</h2>
        <p style={{ color: C.mut, fontSize: 14, lineHeight: 1.6, margin: '0 0 20px' }}>
          {error || 'Rode supabase/organizations.sql no dashboard do Supabase para ativar esta funcionalidade.'}
        </p>
        <button onClick={load} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 18px', background: C.pur, color: '#fff', border: 'none', borderRadius: 10, fontWeight: 600, fontSize: 14, cursor: 'pointer', fontFamily: F }}>
          <RefreshCw size={14} /> Tentar novamente
        </button>
      </div>
    </Layout>
  )

  return (
    <Layout>
      <div style={{ maxWidth: 820, margin: '0 auto', padding: '28px 16px 48px', fontFamily: F }}>

        {/* Cabeçalho */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, marginBottom: 28, flexWrap: 'wrap' }}>
          <div style={{ width: 56, height: 56, borderRadius: 16, display: 'grid', placeItems: 'center', background: `${C.org}1f`, color: C.org, flexShrink: 0 }}>
            <Building2 size={26} />
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            {editing ? (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  autoFocus value={nameInput} maxLength={80}
                  onChange={e => setNameInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') cancelEdit() }}
                  aria-label="Nome da empresa"
                  style={{ flex: 1, minWidth: 160, padding: '8px 12px', borderRadius: 10, border: `1px solid ${C.pur}`, background: C.bg, color: C.tx, fontSize: 20, fontWeight: 700, outline: 'none', fontFamily: F }}
                />
                <button onClick={saveName} disabled={saving} aria-label="Salvar"
                  style={{ padding: '8px 14px', background: C.pur, color: '#fff', border: 'none', borderRadius: 10, fontWeight: 600, fontSize: 13, cursor: saving ? 'default' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5, fontFamily: F, opacity: saving ? 0.7 : 1 }}>
                  {saving ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Check size={14} />}
                  Salvar
                </button>
                <button onClick={cancelEdit} aria-label="Cancelar"
                  style={{ padding: '8px 10px', background: 'transparent', color: C.mut, border: `1px solid ${C.bd}`, borderRadius: 10, cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
                  <X size={14} />
                </button>
                {saveErr && <span style={{ color: '#EF4444', fontSize: 12, width: '100%' }}>{saveErr}</span>}
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: C.tx }}>{organization.name || 'Sem nome'}</h1>
                {canEdit && (
                  <button onClick={startEdit} aria-label="Editar nome"
                    style={{ width: 32, height: 32, display: 'grid', placeItems: 'center', borderRadius: 8, border: `1px solid ${C.bd}`, background: 'transparent', color: C.mut, cursor: 'pointer' }}>
                    <Pencil size={14} />
                  </button>
                )}
                <RoleBadge role={role} />
              </div>
            )}
            <div style={{ marginTop: 6, fontSize: 13, color: C.mut }}>
              Criada em {organization.created_at ? new Date(organization.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }) : '—'}
            </div>
          </div>
        </div>

        {/* Stats */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 28 }}>
          <StatCard icon={Users}   label="Membros ativos"  value={totalActive}          color="#22C55E" />
          <StatCard icon={Shield}  label="Admins"          value={(counts.owner || 0) + (counts.admin || 0)} color="#7C3AED" />
          <StatCard icon={UserCog} label="Gerentes"        value={counts.manager || 0}  color="#0EA5E9" />
          <StatCard icon={User}    label="Atendentes"      value={counts.agent || 0}    color="#FF6B35" />
        </div>

        {/* Membros */}
        <div style={{ background: C.card, border: `1px solid ${C.bd}`, borderRadius: 16, overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: `1px solid ${C.bd}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: C.tx }}>Membros da organização</h2>
            <span style={{ fontSize: 12, color: C.mut }}>{totalActive} {totalActive === 1 ? 'membro' : 'membros'}</span>
          </div>

          {members.length === 0 ? (
            <div style={{ padding: '32px 20px', textAlign: 'center', color: C.mut, fontSize: 14 }}>
              Nenhum membro ainda. Adicione membros na tela de <strong>Equipes</strong>.
            </div>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {members.map((m, i) => (
                <li key={m.id} style={{
                  display: 'flex', alignItems: 'center', gap: 12, padding: '12px 20px',
                  borderBottom: i < members.length - 1 ? `1px solid ${C.bd}` : 'none',
                }}>
                  <Avatar name={m.email} size={36} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: C.tx, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {m.email || 'sem e-mail'}
                    </div>
                    {m.status === 'invited' && (
                      <div style={{ fontSize: 11, color: '#EAB308', marginTop: 2 }}>Convite pendente — sem login ainda</div>
                    )}
                  </div>
                  <RoleBadge role={m.role} small />
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Nota sobre gestão */}
        <p style={{ marginTop: 16, fontSize: 12, color: C.mut, textAlign: 'center' }}>
          Adicione ou remova membros na tela <strong style={{ color: C.tx }}>Equipes</strong> — a organização é atualizada automaticamente.
        </p>
      </div>
    </Layout>
  )
}
