import React from 'react';
import { C } from '../theme.js';

/**
 * Entrevista (Corte de podcast): o texto do gancho e o nome/função de cada pessoa — usados no editor
 * e no assistente. Tudo opcional: sem gancho, a frase mais forte vira o título; sem nome, não há cartão.
 */
const inp = { width: '100%', boxSizing: 'border-box', height: 28, padding: '0 8px', borderRadius: 7, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.04)', color: C.text, fontSize: 11.5, fontFamily: 'inherit' };
const WHO = [['guest', 'Convidado', '#FFFFFF'], ['host', 'Apresentador', '#FFC64A'], ['guest2', '2º convidado', '#B9FF7A']];

export default function PodcastPeople({ hook = '', onHook, names, onNames, people = null, swapped = false, onSwap = null }) {
  const N = names || {};
  const [three, setThree] = React.useState(Boolean(N.guest2?.name));
  const put = (who, k, v) => onNames({ ...N, [who]: { ...(N[who] || {}), [k]: v } });
  return (
    <div data-podcast-people style={{ display: 'grid', gap: 5 }}>
      {onHook && <input data-podcast-hook value={hook} maxLength={80} onChange={(e) => onHook(e.target.value)} placeholder="Título do gancho (vazio = a frase mais forte)" style={inp} />}
      {WHO.filter(([id]) => id !== 'guest2' || three || people > 2).map(([id, label, color]) => (
        <div key={id} style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 1fr', gap: 5, alignItems: 'center' }}>
          <span title={`${label}: cor da legenda`} style={{ width: 9, height: 9, borderRadius: 99, background: color }} />
          <input data-podcast-name={id} aria-label={`Nome: ${label}`} value={N[id]?.name || ''} maxLength={40} onChange={(e) => put(id, 'name', e.target.value)} placeholder={`${label} (nome)`} style={inp} />
          <input data-podcast-role={id} aria-label={`Função: ${label}`} value={N[id]?.role || ''} maxLength={60} onChange={(e) => put(id, 'role', e.target.value)} placeholder="Quem é (função)" style={inp} />
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', fontSize: 10.5, color: C.muted, lineHeight: 1.4 }}>
        {people > 1 ? <span>{people} vozes achadas: a legenda sai na cor de quem fala.</span> : <span>O nome entra em neon na 1ª fala da pessoa. Com duas vozes, cada uma ganha uma cor.</span>}
        {onSwap && <button type="button" data-podcast-swap onClick={onSwap} style={{ height: 22, padding: '0 8px', borderRadius: 99, border: `1px solid ${swapped ? C.orange : C.border}`, background: 'transparent', color: C.text, fontSize: 10.5, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer' }}>⇄ Trocar apresentador e convidado</button>}
        {!three && !(people > 2) && <button type="button" onClick={() => setThree(true)} style={{ height: 22, padding: '0 8px', borderRadius: 99, border: `1px solid ${C.border}`, background: 'transparent', color: C.muted, fontSize: 10.5, fontFamily: 'inherit', cursor: 'pointer' }}>+ 2º convidado</button>}
      </div>
    </div>
  );
}
