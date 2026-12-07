// Estrela de favoritar (cliente, empresa, projeto ou página). Usa o ProfileContext.
import React from 'react'
import { Star } from 'lucide-react'
import { useProfile } from '@context/ProfileContext'

export function FavStar({ item, size = 17 }) {
  const { isFavorite, toggleFavorite } = useProfile()
  if (!item?.id) return null
  const on = isFavorite(item.type, item.id)
  return (
    <button type="button" onClick={() => toggleFavorite(item)} aria-pressed={on}
      aria-label={on ? `Tirar ${item.label} dos favoritos` : `Favoritar ${item.label}`}
      title={on ? 'Tirar dos favoritos' : 'Favoritar (aparece no menu e no Ctrl+K)'}
      style={{ background: on ? 'rgba(251,191,36,0.12)' : 'none', border: 'none', cursor: 'pointer', padding: 6, borderRadius: 8, display: 'inline-flex', color: on ? '#FBBF24' : 'var(--ink-3)', flexShrink: 0 }}>
      <Star size={size} fill={on ? 'currentColor' : 'none'} />
    </button>
  )
}

export default FavStar
