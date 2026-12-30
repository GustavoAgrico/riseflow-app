// As cenas da Bíblia que vão com o app (v1.161): procurar pelo nome e pôr no momento com um clique.
import React, { useMemo, useState } from 'react';
import { elementUrl } from '../api.js';
import { BIBLE_IMAGES, bibleTitle, searchBible } from '../../../shared/bibleLibrary.js';
import Icon from './Icon.jsx';

/** A cena no formato das opções do B-roll. */
export const bibleCandidate = (id) => ({ id: `biblia:${id}`, element: `biblia/${id}`, kind: 'image', source: 'biblia', thumb: elementUrl(`biblia/${id}`), desc: bibleTitle(id), credit: 'Cena da biblioteca do Riseframe (criada com IA)' });

export default function BibleLibrary({ C, button, value, onPick, start = false }) {
  const [open, setOpen] = useState(start);
  const [q, setQ] = useState('');
  const list = useMemo(() => searchBible(q), [q]);
  if (!BIBLE_IMAGES.length) return null;
  return (
    <div data-bible-library style={{ display: 'grid', gap: 6 }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={button}><Icon name="film" size={13} strokeWidth={2} /> Cenas da Bíblia ({BIBLE_IMAGES.length})</button>
      {open && (
        <>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar: Davi, cova dos leões, cruz…" aria-label="Procurar cena da Bíblia"
            style={{ width: '100%', boxSizing: 'border-box', minHeight: 30, padding: '0 9px', borderRadius: 8, border: `1px solid ${C.border}`, background: 'rgba(0,0,0,0.35)', color: C.text, fontSize: 12, fontFamily: 'inherit' }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: 5, maxHeight: 300, overflowY: 'auto' }}>
            {list.map((id) => (
              <button key={id} type="button" data-bible={id} title={bibleTitle(id)} aria-pressed={value === `biblia/${id}`} onClick={() => onPick(id)}
                style={{ position: 'relative', padding: 0, height: 124, borderRadius: 7, overflow: 'hidden', cursor: 'pointer', background: '#000', border: `2px solid ${value === `biblia/${id}` ? C.orange : 'transparent'}` }}>
                <img src={elementUrl(`biblia/${id}`)} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '14px 4px 4px', background: 'linear-gradient(transparent, rgba(0,0,0,0.85))', color: '#fff', fontSize: 9.5, fontWeight: 650, lineHeight: 1.2, textAlign: 'left', fontFamily: 'inherit' }}>{bibleTitle(id)}</span>
              </button>
            ))}
          </div>
          {!list.length && <div style={{ fontSize: 11, color: C.muted }}>Nenhuma cena com esse nome. Tente o personagem ou a história.</div>}
        </>
      )}
    </div>
  );
}
