// /perfil — perfil da pessoa logada (dono ou membro da equipe) e seus favoritos.
// Dados em /api/me (user_profiles). Nome, cargo e telefone também vão para o cadastro de
// login (user_metadata), para Configurações e o restante do app mostrarem o mesmo.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Camera, Trash2, Star, ArrowUp, ArrowDown, X, Save, Loader2, ShieldCheck, Mail, Home, Check, AlertTriangle,
  LayoutDashboard, GitBranch, Users, ContactRound, Plug, Zap, MessageSquare, BarChart3, PieChart, Settings, Filter, Megaphone,
  Calendar, CalendarCheck, UserCog, FileText, ClipboardList, Crown, Bot, Sparkles, Receipt, PhoneCall, Activity, TrendingUp, Target,
  Search, FolderKanban, Building2, MessageCircleHeart, LogOut,
} from 'lucide-react'
import { Layout } from '@components/Layout/Layout'
import { useAuth } from '@context/AuthContext'
import { useProfile } from '@context/ProfileContext'
import { NAV_ITEMS } from '@constants/config'
import { favIcon, favKey, FAV_HINT, FAV_MAX } from '@lib/favorites'
import { resizeAvatar } from '@lib/avatar'
import { supabase } from '@/lib/supabase'
import { teamInvites } from '@services/teamInvites'

const ICONS = {
  LayoutDashboard, GitBranch, Users, ContactRound, Plug, Zap, MessageSquare, BarChart3, PieChart, Settings, Filter, Megaphone,
  Calendar, CalendarCheck, UserCog, FileText, ClipboardList, Crown, Bot, Sparkles, Receipt, PhoneCall, Activity, TrendingUp, Target,
  Search, FolderKanban, Building2, MessageCircleHeart, ShieldCheck, Star,
}
const ROLE_LABEL = { Owner: 'Dono da conta', Admin: 'Admin', Supervisor: 'Supervisor', Atendente: 'Atendente' }
const initialsOf = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'U'

const label = { display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }
const input = { width: '100%', boxSizing: 'border-box', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', color: 'var(--ink-1)', fontSize: 14, fontFamily: 'inherit', outline: 'none' }
const ghost = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--ink-1)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }
const iconBtn = { background: 'none', border: '1px solid var(--border)', borderRadius: 8, padding: 6, cursor: 'pointer', color: 'var(--ink-3)', display: 'inline-flex' }

function Section({ title, hint, children, i = 0 }) {
  return (
    <section className="rf-panel rf-fade-up rf-stagger" style={{ '--i': i, padding: 20 }}>
      <h2 className="rf-section-title" style={{ margin: '0 0 4px', fontSize: 15 }}>{title}</h2>
      {hint && <p style={{ margin: '0 0 16px', fontSize: 12.5, color: 'var(--ink-3)' }}>{hint}</p>}
      {children}
    </section>
  )
}

export function Profile() {
  const navigate = useNavigate()
  const { user, isDemoMode, isMember, role, canAccess } = useAuth()
  const { profile, favorites, missing, ready, displayName, avatar, saveProfile, toggleFavorite, moveFavorite } = useProfile()
  const fileRef = useRef(null)
  const meta = user?.user_metadata || {}

  const [form, setForm] = useState({ display_name: '', job_title: '', phone: '', start_page: '' })
  const [photo, setPhoto] = useState(undefined) // undefined = não mexeu; null = remover; string = nova
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    if (!ready) return
    setForm({
      display_name: profile?.display_name || meta.full_name || profile?.fallback_name || '',
      job_title: profile?.job_title || meta.role || '',
      phone: profile?.phone || meta.phone || '',
      start_page: profile?.start_page || '',
    })
    setPhoto(undefined)
  }, [ready, profile]) // eslint-disable-line react-hooks/exhaustive-deps

  const shownAvatar = photo === undefined ? avatar : photo
  const pages = useMemo(() => NAV_ITEMS.filter(i => canAccess(i.path)), [canAccess])
  const dirty = photo !== undefined
    || form.display_name !== (profile?.display_name || meta.full_name || profile?.fallback_name || '')
    || form.job_title !== (profile?.job_title || meta.role || '')
    || form.phone !== (profile?.phone || meta.phone || '')
    || form.start_page !== (profile?.start_page || '')

  const pickPhoto = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try { setPhoto(await resizeAvatar(file)); setMsg(null) } catch (err) { setMsg({ tone: 'bad', text: err.message }) }
  }

  const save = async () => {
    if (!form.display_name.trim()) { setMsg({ tone: 'bad', text: 'Coloque seu nome.' }); return }
    setBusy(true); setMsg(null)
    const patch = { display_name: form.display_name.trim(), job_title: form.job_title.trim(), phone: form.phone.trim(), start_page: form.start_page || null }
    if (photo !== undefined) patch.avatar = photo
    const r = await saveProfile(patch)
    if (r.ok && !isDemoMode) {
      // Mantém o cadastro de login igual (Configurações → Perfil lê de lá).
      supabase.auth.updateUser({ data: { full_name: patch.display_name, role: patch.job_title, phone: patch.phone } }).catch(() => {})
    }
    setBusy(false)
    setMsg(r.ok ? { tone: 'good', text: isDemoMode ? 'Salvo neste modo demo (não fica guardado).' : 'Perfil salvo.' } : { tone: 'bad', text: r.error })
    if (r.ok) setPhoto(undefined)
  }

  const leaveTeam = async () => {
    if (!window.confirm('Sair desta equipe? Você volta para a sua própria conta e perde o acesso aos dados da equipe. Para voltar, será preciso um novo convite.')) return
    try { await teamInvites.leave() } catch (e) { setMsg({ tone: 'bad', text: e.message }) }
  }

  const name = form.display_name || displayName || 'Usuário'

  return (
    <Layout title="Meu perfil" subtitle="Seus dados, sua foto e seus atalhos — só seus, não da conta toda">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 860, margin: '0 auto', fontFamily: "'DM Sans', sans-serif", color: 'var(--ink-1)' }}>
        {missing && (
          <div role="status" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '12px 14px', borderRadius: 12, background: 'rgba(234,179,8,0.1)', border: '1px solid rgba(234,179,8,0.3)', fontSize: 13, color: '#EAB308' }}>
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>Para salvar o perfil, rode <code>supabase/user_profiles.sql</code> no Supabase. Até lá, os favoritos ficam guardados só neste navegador.</span>
          </div>
        )}

        {/* Cabeçalho */}
        <section className="rf-panel rf-fade-up" style={{ padding: 20, position: 'relative', overflow: 'hidden' }}>
          <span aria-hidden style={{ position: 'absolute', inset: 0, background: 'radial-gradient(600px 180px at 0% 0%, rgba(255,107,53,0.14), transparent 60%), radial-gradient(500px 160px at 100% 0%, rgba(124,58,237,0.14), transparent 60%)', pointerEvents: 'none' }} />
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', flexShrink: 0 }}>
              {shownAvatar
                ? <img src={shownAvatar} alt={`Foto de ${name}`} style={{ width: 88, height: 88, borderRadius: '50%', objectFit: 'cover', border: '3px solid var(--panel)', boxShadow: '0 0 0 2px rgba(255,107,53,0.5)' }} />
                : <div aria-hidden style={{ width: 88, height: 88, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 30, fontWeight: 800, color: '#fff', background: 'linear-gradient(135deg,#FF6B35,#7C3AED)', boxShadow: '0 0 0 2px rgba(255,107,53,0.5)' }}>{initialsOf(name)}</div>}
              <button type="button" onClick={() => fileRef.current?.click()} aria-label="Trocar foto" title="Trocar foto"
                style={{ position: 'absolute', right: -2, bottom: -2, width: 30, height: 30, borderRadius: '50%', border: '2px solid var(--panel)', background: '#FF6B35', color: '#fff', display: 'grid', placeItems: 'center', cursor: 'pointer' }}>
                <Camera size={14} />
              </button>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={pickPhoto} hidden data-testid="avatar-input" />
            </div>
            <div style={{ flex: 1, minWidth: 200 }}>
              <p style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>{name}</p>
              <p style={{ margin: '2px 0 8px', fontSize: 13, color: 'var(--ink-3)' }}>{form.job_title || 'Sem cargo definido'}</p>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="rf-chip"><ShieldCheck size={12} /> {ROLE_LABEL[role] || role || 'Usuário'}</span>
                <span className="rf-chip"><Mail size={12} /> {user?.email || 'demo@riseflow.app'}</span>
                <span className="rf-chip"><Star size={12} /> {favorites.length} favorito{favorites.length === 1 ? '' : 's'}</span>
              </div>
            </div>
            {isMember && <button type="button" onClick={leaveTeam} style={ghost}><LogOut size={14} /> Sair da equipe</button>}
            {shownAvatar && (
              <button type="button" onClick={() => setPhoto(null)} style={ghost}><Trash2 size={14} /> Remover foto</button>
            )}
          </div>
        </section>

        {/* Dados (o formulário só abre depois de carregar, para não apagar o que a pessoa digitou) */}
        <Section i={1} title="Seus dados" hint="Aparecem para a equipe no menu, nas conversas e no Painel da Equipe.">
          {!ready ? <div className="rf-skeleton" style={{ height: 120, borderRadius: 12 }} /> : <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
            <div>
              <label style={label} htmlFor="pf-name">Nome</label>
              <input id="pf-name" style={input} value={form.display_name} maxLength={80} onChange={e => setForm(f => ({ ...f, display_name: e.target.value }))} placeholder="Como você quer ser chamado" />
            </div>
            <div>
              <label style={label} htmlFor="pf-job">Cargo ou função</label>
              <input id="pf-job" style={input} value={form.job_title} maxLength={80} onChange={e => setForm(f => ({ ...f, job_title: e.target.value }))} placeholder="Ex.: Consultora de vendas" />
            </div>
            <div>
              <label style={label} htmlFor="pf-phone">Telefone</label>
              <input id="pf-phone" style={input} value={form.phone} maxLength={30} inputMode="tel" onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="(11) 99999-9999" />
            </div>
            <div>
              <label style={{ ...label, display: 'flex', alignItems: 'center', gap: 4 }} htmlFor="pf-start"><Home size={11} /> Página inicial</label>
              <select id="pf-start" style={input} value={form.start_page} onChange={e => setForm(f => ({ ...f, start_page: e.target.value }))}>
                <option value="">Dashboard (padrão)</option>
                {pages.filter(p => p.path !== '/dashboard').map(p => <option key={p.path} value={p.path}>{p.label}</option>)}
              </select>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16, flexWrap: 'wrap' }}>
            <button type="button" onClick={save} disabled={busy || !dirty}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '10px 18px', borderRadius: 10, border: 'none', cursor: busy || !dirty ? 'default' : 'pointer', background: 'linear-gradient(135deg,#FF6B35,#E55100)', color: '#fff', fontWeight: 700, fontSize: 14, fontFamily: 'inherit', opacity: busy || !dirty ? 0.55 : 1 }}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} {busy ? 'Salvando…' : 'Salvar perfil'}
            </button>
            {msg && (
              <span role={msg.tone === 'bad' ? 'alert' : 'status'} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, color: msg.tone === 'bad' ? '#F87171' : '#22C55E' }}>
                {msg.tone === 'bad' ? <AlertTriangle size={14} /> : <Check size={14} />} {msg.text}
              </span>
            )}
          </div>
          </>}
        </Section>

        {/* Favoritos */}
        <Section i={2} title="Favoritos" hint={`Atalhos fixos no topo do menu e do Ctrl+K. Use a estrela ao lado das páginas no menu, na ficha do cliente (CRM) e na empresa. Até ${FAV_MAX}.`}>
          {favorites.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '22px 12px', border: '1px dashed var(--border)', borderRadius: 12, color: 'var(--ink-3)', fontSize: 13 }}>
              <Star size={22} style={{ color: '#FBBF24', marginBottom: 6 }} />
              <p style={{ margin: 0 }}>Nenhum favorito ainda. Passe o mouse numa página do menu e clique na estrela.</p>
            </div>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {favorites.map((f, i) => {
                const Ic = ICONS[favIcon(f, NAV_ITEMS)] || Star
                const blocked = !canAccess(String(f.path).split('?')[0])
                return (
                  <li key={favKey(f)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, background: 'var(--card)', border: '1px solid var(--border)', opacity: blocked ? 0.55 : 1 }}>
                    <span style={{ width: 30, height: 30, borderRadius: 9, display: 'grid', placeItems: 'center', background: 'rgba(251,191,36,0.12)', color: '#FBBF24', flexShrink: 0 }}><Ic size={15} /></span>
                    <button type="button" onClick={() => !blocked && navigate(f.path)} disabled={blocked}
                      style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 'none', padding: 0, cursor: blocked ? 'default' : 'pointer', color: 'var(--ink-1)', fontFamily: 'inherit' }}>
                      <span style={{ display: 'block', fontSize: 13.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.label}</span>
                      <span style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)' }}>{FAV_HINT[f.type]}{blocked ? ' · seu cargo não abre esta página' : ''}</span>
                    </button>
                    <button type="button" style={iconBtn} disabled={i === 0} onClick={() => moveFavorite(i, -1)} aria-label={`Subir ${f.label}`}><ArrowUp size={14} /></button>
                    <button type="button" style={iconBtn} disabled={i === favorites.length - 1} onClick={() => moveFavorite(i, 1)} aria-label={`Descer ${f.label}`}><ArrowDown size={14} /></button>
                    <button type="button" style={iconBtn} onClick={() => toggleFavorite(f)} aria-label={`Tirar ${f.label} dos favoritos`}><X size={14} /></button>
                  </li>
                )
              })}
            </ul>
          )}
        </Section>

        {/* Conta e segurança */}
        <Section i={3} title="Acesso e segurança">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 13, color: 'var(--ink-2, var(--ink-1))' }}>
            <span style={{ flex: 1, minWidth: 220 }}>
              Você entra com <b>{user?.email || 'demo@riseflow.app'}</b>{role === 'Owner' ? ' e é o dono da conta.' : `, como ${ROLE_LABEL[role] || role}.`}
            </span>
            {canAccess('/settings')
              ? <Link to="/settings?secao=security" style={{ ...ghost, textDecoration: 'none' }}><ShieldCheck size={14} /> Senha e verificação em duas etapas</Link>
              : <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>Para trocar a senha, use "Esqueci minha senha" na tela de login.</span>}
          </div>
        </Section>
      </div>
    </Layout>
  )
}

export default Profile
