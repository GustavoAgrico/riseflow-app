import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { supabase, getProxyToken } from '@/lib/supabase'
import { logger } from '@services/activityLogger'
import { normalizeRole, canAccessPath, canManage as roleCanManage } from '@constants/access'

const AuthContext = createContext(null)

const DEMO_USER = {
  id: 'demo-user',
  email: 'demo@riseflow.app',
  user_metadata: { full_name: 'Usuário Demo' },
}

// Quem diz se a pessoa é membro (e de qual conta) é o servidor, no token do proxy —
// só depois que ela aceitou o convite (ver server/team/membership.js).
const memberIdOf = (token) => {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).member_id ?? null } catch { return null }
}

async function resolveMember(user) {
  if (!user?.email) return null
  try {
    const timeout = new Promise(res => setTimeout(() => res(null), 5000))
    const query = (async () => {
      const id = memberIdOf(await getProxyToken())
      if (!id) return null
      const { data } = await supabase.from('team_members').select('id, user_id, name, email, role').eq('id', id).maybeSingle()
      return data ?? null
    })().catch(() => null)
    return await Promise.race([query, timeout])
  } catch {
    return null
  }
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null)
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [isDemoMode, setIsDemoMode] = useState(false)
  const [member, setMember] = useState(null)
  // Ref lets the onAuthStateChange closure see the live value without re-subscribing
  const isDemoRef = useRef(false)

  // Presença (online/offline): o servidor marca sozinho quando o socket se autentica
  // (services/socket.js) — ele sabe pelo login quem é o membro.

  useEffect(() => {
    let mounted = true

    const sessionTimeout = new Promise(res => setTimeout(() => res(null), 30000))
    Promise.race([supabase.auth.getSession(), sessionTimeout]).then(async (result) => {
      if (!mounted || isDemoRef.current) return
      const s = result?.data?.session ?? null
      setSession(s)
      setUser(s?.user ?? null)
      setMember(await resolveMember(s?.user ?? null))
      setLoading(false)
    }).catch(() => {
      if (mounted && !isDemoRef.current) setLoading(false)
    })

    const { data } = supabase.auth.onAuthStateChange(async (_event, s) => {
      if (!mounted || isDemoRef.current) return
      setSession(s ?? null)
      setUser(s?.user ?? null)
      setMember(await resolveMember(s?.user ?? null))
      setLoading(false)
    })

    return () => {
      mounted = false
      data?.subscription?.unsubscribe()
    }
  }, [])

  const signUp = async (email, password, fullName) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    })
    if (error) throw error
    return data
  }

  const signIn = async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
    logger.log(data?.user?.id, 'login', { category: 'auth', description: 'Login realizado' })
    return data
  }

  const signInWithGoogle = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    })
    if (error) throw error
  }

  const resetPassword = async (email) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    if (error) throw error
  }

  const loginDemo = () => {
    isDemoRef.current = true
    setIsDemoMode(true)
    setUser(DEMO_USER)
    setSession(null)
    setLoading(false)
  }

  const signOut = async () => {
    logger.log(user?.id, 'logout', { category: 'auth', description: 'Logout realizado' })
    if (isDemoRef.current) {
      isDemoRef.current = false
      setIsDemoMode(false)
      setUser(null)
      setSession(null)
      setMember(null)
      localStorage.clear()
      sessionStorage.clear()
      return
    }
    await supabase.auth.signOut()
    localStorage.clear()
    sessionStorage.clear()
    setUser(null)
    setSession(null)
    setMember(null)
  }

  // Cargo efetivo: dono (acesso total) ou o cargo do membro (Admin/Supervisor/Atendente).
  const role = normalizeRole(member?.role, { isMember: !!member })

  return (
    <AuthContext.Provider value={{
      user, session, loading, isDemoMode,
      isMember: !!member,
      memberRecord: member,
      ownerUserId: member ? member.user_id : (user?.id ?? null),
      role,
      canAccess: (path) => canAccessPath(role, path),
      canManage: roleCanManage(role),
      signUp, signIn, signOut, signInWithGoogle, resetPassword, loginDemo,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be inside AuthProvider')
  return ctx
}
