// Duas fontes do B-roll que são da própria pessoa (v1.154):
//  • Vídeos meus: o editor acha as cenas, põe cada uma na frase que ela mostra e deixa trocar com um clique.
//  • Criar com Gemini: uma imagem realista por momento, com a chave da pessoa no Google AI Studio.
import React, { useEffect, useRef, useState } from 'react';
import { generateBrollImage, getSettings, mediaFileUrl, saveSettings } from '../api.js';
import { DEFAULT_GEMINI_MODEL, GEMINI_IMAGE_MODELS } from '../../../shared/imagePrompt.js';
import Icon from './Icon.jsx';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const MODEL_KEY = 'rf_gemini_model';
const readModel = () => { try { return localStorage.getItem(MODEL_KEY) || DEFAULT_GEMINI_MODEL; } catch { return DEFAULT_GEMINI_MODEL; } };

/**
 * `moments`: os da revisão (ou null); `ensureMoments()`: acha os momentos sem buscar imagem → lista;
 * `said(m)`: a frase falada no momento; `speech()`: a fala inteira; `apply(patches)`: { chave do momento: mudança };
 * `sel`: momento selecionado; `film`/`onVideos(files)`/`own`: vídeos da pessoa (quem coloca é o editor).
 */
export default function BrollOwnSources({ C, tab: tabStyle, moments, sel, ensureMoments, said, speech, apply, film, onVideos, own, layout, frameAspect, disabled }) {
  const [open, setOpen] = useState(null); // 'video' | 'gemini'
  const [busy, setBusy] = useState(null); // { label, p }
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [hasKey, setHasKey] = useState(null);
  const [key, setKey] = useState('');
  const [model, setModel] = useState(readModel);
  const [extra, setExtra] = useState('');
  const fileRef = useRef(null);
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  useEffect(() => { if (open === 'gemini' && hasKey === null) getSettings().then((d) => setHasKey(Boolean(d.status?.gemini))).catch(() => setHasKey(false)); }, [open, hasKey]);

  const usable = (list) => list.map((m, i) => ({ m, i })).filter(({ m }) => !m.removed || m.autoOff);
  const info = (m) => ({ start: m.start, end: m.end, query: m.query, term: m.term, bible: m.bible, said: said(m) });

  const sceneOf = (s) => ({ myMediaId: s.mediaId, myKind: s.image ? 'image' : 'video', myAt: s.image ? null : s.start, myThumb: s.thumb, own: true, gemini: false, removed: false, autoOff: false, fx: undefined, fy: undefined, zoom: 1 });

  async function saveKey() {
    setErr('');
    try { const d = await saveSettings({ geminiKey: key.trim() }); setHasKey(Boolean(d.status?.gemini)); setKey(''); } catch (e) { setErr(e.message); }
  }
  async function dropKey() { try { await saveSettings({ geminiKey: '' }); setHasKey(null); } catch (e) { setErr(e.message); } }

  /** Cria as imagens dos momentos `only` (ou de todos). A 1ª vira referência: os mesmos personagens. */
  async function create(only = null) {
    setErr(''); setNote(''); stop.current = false;
    let made = 0;
    let total = 0;
    try {
      setBusy({ label: 'Achando os momentos da sua fala…', p: 0.02 });
      const list = await ensureMoments();
      const go = only != null ? [{ m: list[only], i: only }].filter((x) => x.m) : usable(list);
      total = go.length;
      if (!total) throw new Error('nenhum momento de B-roll neste vídeo: use "Adicionar B-roll aqui"');
      let refId = only != null ? list.find((m, i) => i !== only && m.gemini && m.myMediaId)?.myMediaId || null : null;
      for (const { m } of go) {
        if (stop.current) break;
        setBusy({ label: `Criando a imagem ${made + 1} de ${total}: ${m.term || ''}`, p: made / total + 0.03 });
        const img = await generateBrollImage({ moment: info(m), speech: speech(), extra: only != null ? extra : '', refMediaId: refId, model, layout, frameAspect });
        apply({ [m.key]: { myMediaId: img.id, myKind: 'image', myAt: null, myThumb: mediaFileUrl(img.id), gemini: true, own: false, removed: false, autoOff: false, fx: undefined, fy: undefined, zoom: 1 } });
        refId ||= img.id;
        made++;
      }
      setNote(stop.current ? `Parei: ${made} de ${total} imagens criadas.` : only != null ? 'Imagem criada.' : `${made} imagens criadas. Não gostou de alguma? Selecione o momento e crie outra.`);
    } catch (e) {
      if (e.code === 'GEMINI_KEY') setHasKey(false);
      setErr(`${e.message || 'não deu para criar a imagem'}${made ? ` (${made} de ${total} já ficaram prontas)` : ''}`);
    } finally { setBusy(null); }
  }

  const box = { background: 'rgba(255,255,255,0.03)', border: `1px solid ${C.border}`, borderRadius: 10, padding: 10, marginBottom: 10, display: 'grid', gap: 8 };
  const field = { width: '100%', minHeight: 32, padding: '0 9px', borderRadius: 8, border: `1px solid ${C.border}`, background: 'rgba(0,0,0,0.35)', color: C.text, fontSize: 12, fontFamily: 'inherit', boxSizing: 'border-box' };
  const main = { minHeight: 34, borderRadius: 9, border: 'none', background: C.orange, color: '#fff', fontWeight: 700, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', padding: '0 12px' };
  const plain = { ...main, background: 'rgba(255,255,255,0.08)', color: C.text };
  const small = { fontSize: 11, color: C.muted, lineHeight: 1.45 };
  const selM = moments?.[sel];
  const n = moments ? usable(moments).length : 0;
  const usd = GEMINI_IMAGE_MODELS.find((m) => m.id === model)?.usd || 0;
  const cost = (k) => `US$ ${(usd * k).toFixed(2).replace('.', ',')}`;

  return (
    <div data-broll-own style={{ marginBottom: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 8 }}>
        {[['video', 'film', 'Usar meus vídeos', 'Envie os vídeos de apoio: o editor coloca cada cena na hora certa da fala'], ['gemini', 'sparkles', 'Criar com Gemini', 'Cria uma imagem realista para cada momento da sua fala']].map(([id, icon, label, hint]) => (
          <button key={id} type="button" data-own={id} title={hint} disabled={disabled} aria-expanded={open === id} onClick={() => { setOpen(open === id ? null : id); setErr(''); setNote(''); }}
            style={{ ...tabStyle(open === id), minHeight: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontWeight: 700 }}>
            <Icon name={icon} size={14} strokeWidth={2} /> {label}
          </button>
        ))}
      </div>

      {(open === 'video' || own.busy) && (
        <div style={box}>
          <input ref={fileRef} data-own-file type="file" multiple accept="video/*,image/*" style={{ display: 'none' }} onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; if (f.length) onVideos(f); }} />
          <div style={small}>Envie os vídeos e fotos de apoio, de uma vez. O editor olha cada cena, compara com o que você fala e coloca na hora certa, sem o som deles. Se já estiverem na ordem da fala, melhor ainda.</div>
          <button type="button" style={film ? plain : main} disabled={Boolean(own.busy)} onClick={() => fileRef.current?.click()}>{film ? 'Enviar outros vídeos' : 'Escolher os vídeos'}</button>
          {film && !own.busy && (
            <>
              <div style={{ ...small, color: C.text }}><b>{film.length} {film.length === 1 ? 'cena' : 'cenas'}</b>. {selM ? <>Clique na cena para o momento <b>{clock(selM.start)} · {selM.term}</b>:</> : 'Para trocar, selecione um momento na lista abaixo e clique na cena.'}</div>
              <div data-own-scenes style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(108px, 1fr))', gridAutoRows: 72, gap: 5, maxHeight: 236, overflowY: 'auto' }}>
                {film.map((s) => {
                  const is = (m) => !m.removed && m.myMediaId === s.mediaId && (s.image || m.sceneAt === s.start);
                  const on = selM && is(selM);
                  const used = moments?.some(is);
                  return (
                    <button key={`${s.mediaId}-${s.start}`} type="button" disabled={!selM} title={`${s.name || 'Cena'}${s.image ? '' : ` em ${clock(s.start)}`}${used ? ' (em uso)' : ''}`} onClick={() => apply({ [selM.key]: { ...sceneOf(s), sceneAt: s.start } })}
                      style={{ position: 'relative', padding: 0, border: `2px solid ${on ? C.orange : 'transparent'}`, borderRadius: 7, overflow: 'hidden', background: '#000', cursor: selM ? 'pointer' : 'default' }}>
                      <img src={s.thumb} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: used && !on ? 0.5 : 1 }} />
                      {!s.image && <span style={{ position: 'absolute', left: 3, bottom: 3, fontSize: 9.5, fontWeight: 700, background: 'rgba(0,0,0,0.7)', color: '#fff', borderRadius: 4, padding: '1px 4px' }}>{clock(s.start)}</span>}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {open === 'gemini' && (
        <div style={box}>
          {hasKey === null && <div style={small}>Conferindo a sua chave…</div>}
          {hasKey === false && (
            <form onSubmit={(e) => { e.preventDefault(); saveKey(); }} style={{ display: 'grid', gap: 8 }}>
              <div style={small}>As imagens são criadas na sua conta do Google. Crie uma chave em <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" style={{ color: C.orangeSoft, fontWeight: 700 }}>aistudio.google.com/apikey</a>, com o faturamento ativado (o plano grátis do Google não cria imagens), e cole aqui uma vez só.</div>
              <input data-gemini-key type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Chave do Google AI Studio" style={field} />
              <button type="submit" style={main} disabled={key.trim().length < 30}>Salvar a chave</button>
            </form>
          )}
          {hasKey && (
            <>
              <div style={{ display: 'flex', gap: 6 }}>
                {GEMINI_IMAGE_MODELS.map((m) => (
                  <button key={m.id} type="button" onClick={() => { setModel(m.id); try { localStorage.setItem(MODEL_KEY, m.id); } catch { /* sem armazenamento */ } }} style={{ ...tabStyle(model === m.id), flex: 1, fontSize: 11.5 }}>{m.label}</button>
                ))}
              </div>
              <button type="button" data-gemini-all style={main} disabled={Boolean(busy)} onClick={() => create()}>{n ? `Criar ${n} ${n === 1 ? 'imagem' : 'imagens'} (cerca de ${cost(n)})` : 'Criar as imagens deste vídeo'}</button>
              <div style={small}>O Google cobra cerca de {cost(1)} por imagem{n ? '' : `; um vídeo costuma ter de 6 a 12, até ${cost(12)}`}. As imagens entram no lugar das atuais (Ctrl+Z desfaz).</div>
              {selM && (
                <div style={{ display: 'grid', gap: 6, borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
                  <div style={{ ...small, color: C.text }}>Só o momento <b>{clock(selM.start)} · {selM.term}</b></div>
                  <input value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={400} placeholder="Descreva a cena, se quiser (ex.: Davi de costas, segurando a faca)" style={field} />
                  <button type="button" data-gemini-one style={plain} disabled={Boolean(busy)} onClick={() => create(sel)}>{selM.gemini ? 'Criar outra para este momento' : 'Criar só esta'}</button>
                </div>
              )}
              <button type="button" onClick={dropKey} style={{ background: 'none', border: 'none', padding: 0, color: C.faint, fontSize: 11, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}>Trocar ou apagar a chave</button>
            </>
          )}
        </div>
      )}

      {(own.busy || busy) && (
        <div style={{ ...small, display: 'grid', gap: 5 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ flex: 1, color: C.text }}>{(own.busy || busy).label}</span>
            <button type="button" onClick={() => { stop.current = true; own.stop?.(); }} style={{ background: 'none', border: 'none', color: C.orangeSoft, fontWeight: 700, fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}>Parar</button>
          </div>
          <div style={{ height: 4, borderRadius: 4, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}><div style={{ height: '100%', width: `${Math.round(Math.min(1, (own.busy || busy).p) * 100)}%`, background: C.orange, transition: 'width .3s' }} /></div>
        </div>
      )}
      {(note || own.note) && !busy && !own.busy && <div data-own-note style={{ ...small, color: C.text }}>{note || own.note}</div>}
      {(err || own.err) && !busy && !own.busy && <div data-own-err style={{ ...small, color: '#FCA5B4' }}>{err || own.err}</div>}
    </div>
  );
}
