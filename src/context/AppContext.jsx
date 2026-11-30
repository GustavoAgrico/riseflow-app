import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react'
import { useNotifications } from '@hooks/useNotifications'

const AppContext = createContext(null)

export const AppProvider = ({ children }) => {
  // Menu lateral: aberto em telas largas (≥1280px); em tablet/notebook pequeno começa só com
  // ícones para sobrar espaço ao conteúdo. Ao cruzar 1280px ajusta sozinho, a menos que a
  // pessoa tenha aberto/fechado na mão.
  const WIDE = 1280
  const [sidebarOpen, setSidebarOpenRaw] = useState(() => typeof window === 'undefined' || window.innerWidth >= WIDE)
  const userChose = useRef(false)
  const setSidebarOpen = useCallback((v) => { userChose.current = true; setSidebarOpenRaw(v) }, [])
  useEffect(() => {
    let wide = window.innerWidth >= WIDE
    const onResize = () => {
      const now = window.innerWidth >= WIDE
      if (now !== wide) { wide = now; if (!userChose.current) setSidebarOpenRaw(now) }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const [newFlowModalOpen, setNewFlowModalOpen] = useState(false)
  const [flowsVersion, setFlowsVersion] = useState(0)
  // Paleta de comandos: null (fechada) | 'search' (Ctrl+K) | 'create' (N) | 'help' (?)
  const [command, setCommand] = useState(null)
  // Quantos trilhos de agentes estão montados (Layout). Zero → telas sem Layout mostram a versão flutuante.
  const [dockMounted, setDockMounted] = useState(0)

  // Notificações em tempo real (sino da topbar + toasts globais)
  const notif = useNotifications()

  const onFlowCreated = useCallback(() => {
    setNewFlowModalOpen(false)
    setFlowsVersion(v => v + 1)
  }, [])

  return (
    <AppContext.Provider value={{
      sidebarOpen, setSidebarOpen,
      ...notif,
      newFlowModalOpen, setNewFlowModalOpen,
      flowsVersion, onFlowCreated,
      command, setCommand,
      dockMounted, setDockMounted,
    }}>
      {children}
    </AppContext.Provider>
  )
}

export const useApp = () => {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be inside AppProvider')
  return ctx
}
