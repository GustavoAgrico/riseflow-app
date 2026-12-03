// Perfil da pessoa logada + favoritos, compartilhados pelo menu, topo, Ctrl+K e /perfil.
// Fonte: /api/me (tabela user_profiles). Sem a migração, os favoritos ficam neste navegador.
// Demo: tudo local. Sem provider (testes de componentes isolados): valores neutros.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import api from '@services/api'
import { useAuth } from '@context/AuthContext'
import { toggleFav, moveFav, isFav } from '@lib/favorites'

const ProfileContext = createContext(null)

const lsKey = (uid) => `rf_favs:${uid || 'demo'}`
const readLocal = (uid) => { try { const v = JSON.parse(localStorage.getItem(lsKey(uid)) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
const writeLocal = (uid, list) => { try { localStorage.setItem(lsKey(uid), JSON.stringify(list)) } catch { /* cheio/bloqueado */ } }

export const nameOf = (profile, user) =>
  profile?.display_name || profile?.fallback_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Usuário'

export function ProfileProvider({ children }) {
  const { user, isDemoMode, loading: authLoading } = useAuth()
  const [profile, setProfile] = useState(null)
  const [favorites, setFavorites] = useState([])
  const [missing, setMissing] = useState(false)
  const [ready, setReady] = useState(false)
  const favRef = useRef([])
  favRef.current = favorites
  const uid = user?.id

  useEffect(() => {
    if (authLoading) return
    let on = true
    setReady(false)
    if (!user) { setProfile(null); setFavorites([]); setReady(true); return }
    if (isDemoMode) {
      setProfile({ display_name: 'Usuário Demo', job_title: 'Gestor comercial', favorites: [] })
      setFavorites(readLocal('demo')); setMissing(false); setReady(true)
      return
    }
    api.get('/me')
      .then(({ data }) => { if (!on) return; setProfile(data); setFavorites(data?.favorites || []); setMissing(false) })
      .catch((e) => {
        if (!on) return
        const isMissing = e?.response?.data?.code === 'migration_missing'
        setMissing(isMissing)
        setProfile(null)
        setFavorites(readLocal(uid))
      })
      .finally(() => { if (on) setReady(true) })
    return () => { on = false }
  }, [authLoading, uid, isDemoMode]) // eslint-disable-line react-hooks/exhaustive-deps

  // Salva a lista inteira (otimista). Falhou → volta ao que era.
  const commitFavorites = useCallback(async (next) => {
    const prev = favRef.current
    if (next === prev) return true
    setFavorites(next)
    if (isDemoMode) { writeLocal('demo', next); return true }
    if (missing) { writeLocal(uid, next); return true }
    try {
      const { data } = await api.put('/me/favorites', { favorites: next })
      setFavorites(data?.favorites || next)
      return true
    } catch (e) {
      if (e?.response?.data?.code === 'migration_missing') { setMissing(true); writeLocal(uid, next); return true }
      setFavorites(prev)
      return false
    }
  }, [isDemoMode, missing, uid])

  const toggleFavorite = useCallback((item) => commitFavorites(toggleFav(favRef.current, item)), [commitFavorites])
  const moveFavorite = useCallback((index, dir) => commitFavorites(moveFav(favRef.current, index, dir)), [commitFavorites])
  const isFavorite = useCallback((type, id) => isFav(favorites, type, id), [favorites])

  const saveProfile = useCallback(async (patch) => {
    if (isDemoMode) { setProfile(p => ({ ...p, ...patch })); return { ok: true } }
    try {
      const { data } = await api.put('/me', patch)
      setProfile(data)
      return { ok: true }
    } catch (e) {
      if (e?.response?.data?.code === 'migration_missing') setMissing(true)
      return { ok: false, error: e?.response?.data?.error || 'Não foi possível salvar o perfil.' }
    }
  }, [isDemoMode])

  const value = useMemo(() => ({
    profile, favorites, missing, ready,
    displayName: nameOf(profile, user),
    avatar: profile?.avatar || null,
    toggleFavorite, moveFavorite, isFavorite, saveProfile,
  }), [profile, favorites, missing, ready, user, toggleFavorite, moveFavorite, isFavorite, saveProfile])

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
}

const NEUTRAL = {
  profile: null, favorites: [], missing: false, ready: true, displayName: null, avatar: null,
  toggleFavorite: async () => false, moveFavorite: async () => false, isFavorite: () => false, saveProfile: async () => ({ ok: false }),
}

export const useProfile = () => useContext(ProfileContext) || NEUTRAL
