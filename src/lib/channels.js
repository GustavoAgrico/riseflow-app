// De qual plataforma é a conversa: o prefixo do contato diz ("ig123", "fb123", "tg123"); sem prefixo é WhatsApp.
export const channelOf = (phone) => {
  const p = String(phone || '')
  if (/^fb\/?\d+$/.test(p)) return 'facebook'
  if (/^ig\/?\d+$/.test(p)) return 'instagram'
  if (/^tg\/?-?\d+$/.test(p)) return 'telegram'
  return 'whatsapp'
}

export const CHANNELS = [
  { id: 'whatsapp', label: 'WhatsApp', color: '#25D366' },
  { id: 'instagram', label: 'Instagram', color: '#E1306C' },
  { id: 'facebook', label: 'Facebook', color: '#1877F2' },
  { id: 'telegram', label: 'Telegram', color: '#2AABEE' },
]
export const channelLabel = (id) => CHANNELS.find(c => c.id === id)?.label ?? ''

// Abas do Chat: plataformas conectadas ou que já têm conversa, com total e não lidas.
export const channelTabs = (conversations, connected = []) => {
  const stat = (list) => ({ total: list.length, unread: list.filter(c => c.unread > 0).length })
  const by = (id) => conversations.filter(c => channelOf(c.phone) === id)
  return [
    { id: 'all', label: 'Todas', color: '#A78BFA', ...stat(conversations) },
    ...CHANNELS.map(c => ({ ...c, ...stat(by(c.id)) })).filter(c => c.total > 0 || connected.includes(c.id)),
  ]
}
