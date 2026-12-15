import React from 'react'
import { BrandIcon } from '@components/Integrations/BrandIcons'

/* Abas por plataforma no topo da lista de conversas. */
export const ChannelTabs = ({ tabs, value, onChange }) => (
  <div role="tablist" aria-label="Plataforma" style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 10 }}>
    {tabs.map(t => {
      const on = t.id === value
      return (
        <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => onChange(t.id)}
          title={`${t.label}: ${t.total} conversa${t.total === 1 ? '' : 's'}${t.unread ? `, ${t.unread} não lida${t.unread === 1 ? '' : 's'}` : ''}`}
          style={{ flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, padding: '7px 5px', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap',
            border: `1px solid ${on ? t.color + '88' : '#334155'}`, background: on ? t.color + '22' : 'transparent', color: on ? '#F1F5F9' : '#94A3B8' }}>
          {t.id !== 'all' && <BrandIcon id={t.id} size={14} />}
          {t.label}
          <span style={{ fontSize: 11, fontWeight: 600, opacity: .7 }}>{t.total}</span>
          {t.unread > 0 && <span aria-hidden style={{ width: 7, height: 7, borderRadius: '50%', background: '#FF6B35', flexShrink: 0 }} />}
        </button>
      )
    })}
  </div>
)

/* Selo da plataforma no canto da foto do contato. */
export const ChannelBadge = ({ id, border }) => (
  <span data-channel={id} style={{ position: 'absolute', bottom: -2, right: -3, width: 19, height: 19, borderRadius: '50%', background: '#fff', border: `2px solid ${border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', boxSizing: 'border-box' }}>
    <BrandIcon id={id} size={15} />
  </span>
)
