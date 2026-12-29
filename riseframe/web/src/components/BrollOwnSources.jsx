// Duas fontes do B-roll que são da própria pessoa (v1.154):
//  • Vídeos meus: o editor acha as cenas, põe cada uma na frase que ela mostra e deixa trocar com um clique.
//  • Criar com Gemini: uma imagem realista por momento, com a chave da pessoa no Google AI Studio (pago) ou de
//    graça (v1.160): o editor copia o pedido pronto, a pessoa cola no app do Gemini e traz a imagem com Ctrl+V.
import React, { useEffect, useRef, useState } from 'react';
import { addProjectMedia, generateBrollImage, getSettings, mediaFileUrl, saveSettings } from '../api.js';
import { appPrompt, DEFAULT_GEMINI_MODEL, geminiAspect, GEMINI_IMAGE_MODELS } from '../../../shared/imagePrompt.js';
import Icon from './Icon.jsx';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const MODEL_KEY = 'rf_gemini_model';
const WAY_KEY = 'rf_gemini_way'; // 'app' (grátis) | 'key'
const readWay = () => { try { return localStorage.getItem(WAY_KEY); } catch { return null; } };
const PASTE = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || '') ? '⌘+V' : 'Ctrl+V';
const GEMINI_APP = 'https://gemini.google.com/app';
/** Copia na hora (antes de a outra janela abrir e tirar o foco desta). → true se copiou */
function copyNow(text) {
  const a = document.createElement('textarea');
  a.value = text;
  a.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.appendChild(a);
  a.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* sem permissão */ }
  a.remove();
  if (!ok) navigator.clipboard?.writeText(text).catch(() => {});
  return ok || Boolean(navigator.clipboard);
}
const readModel = () => { try { return localStorage.getItem(MODEL_KEY) || DEFAULT_GEMINI_MODEL; } catch { return DEFAULT_GEMINI_MODEL; } };

/**
 * `moments`: os da revisão (ou null); `ensureMoments()`: acha os momentos sem buscar imagem → lista;
 * `said(m)`: a frase falada no momento; `speech()`: a fala inteira; `apply(patches)`: { chave do momento: mudança };
 * `sel`/`onSel(i)`: momento selecionado; `film`/`onVideos(files)`/`own`: vídeos da pessoa (quem coloca é o editor).
 */
export default function BrollOwnSources({ C, tab: tabStyle, moments, sel, onSel, ensureMoments, said, speech, apply, film, onVideos, own, layout, frameAspect, disabled }) {
  const [open, setOpen] = useState(null); // 'video' | 'gemini'
  const [busy, setBusy] = useState(null); // { label, p }
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [hasKey, setHasKey] = useState(null);
  const [key, setKey] = useState('');
  const [model, setModel] = useState(readModel);
  const [extra, setExtra] = useState('');
  const [way, setWayState] = useState(readWay);
  const [copied, setCopied] = useState(null); // chave do momento com o pedido já copiado
  const [over, setOver] = useState(false);
  const picRef = useRef(null);
  const fileRef = useRef(null);
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  useEffect(() => { if (open === 'gemini' && hasKey === null) getSettings().then((d) => setHasKey(Boolean(d.status?.gemini))).catch(() => setHasKey(false)); }, [open, hasKey]);

  const usable = (list) => list.map((m, i) => ({ m, i })).filter(({ m }) => !m.removed || m.autoOff);
  const info = (m) => ({ start: m.start, end: m.end, query: m.query, term: m.term, bible: m.bible, said: said(m) });

  const sceneOf = (s) => ({ myMediaId: s.mediaId, myKind: s.image ? 'image' : 'video', myAt: s.image ? null : s.start, myThumb: s.thumb, own: true, gemini: false, removed: false, autoOff: false, fx: undefined, fy: undefined, zoom: 1 });

  const setWay = (w) => { setWayState(w); setErr(''); setNote(''); try { localStorage.setItem(WAY_KEY, w); } catch { /* sem armazenamento */ } };
  const byApp = (way || (hasKey ? 'key' : 'app')) === 'app';
  // o momento da vez: o selecionado ou o primeiro ainda sem imagem do Gemini
  const listed = moments ? usable(moments) : [];
  const turn = listed.find((x) => x.i === sel) || listed.find((x) => !x.m.gemini) || listed[0] || null;
  const after = turn && [...listed.slice(listed.indexOf(turn) + 1), ...listed.slice(0, listed.indexOf(turn))].find((x) => !x.m.gemini);
  const goTo = (x) => { if (!x) return; setErr(''); setNote(''); setExtra(''); onSel(x.i); };
  const promptOf = (m) => appPrompt({ query: m.query, queryPt: m.term, bible: m.bible }, { said: said(m), speech: speech(), extra, aspect: geminiAspect(layout(m), frameAspect), again: listed.some((x) => x.m.gemini && x.m.key !== m.key) });

  async function findMoments() {
    setErr(''); setNote('');
    setBusy({ label: 'Achando os momentos da sua fala…', p: 0.3 });
    try { if (!usable(await ensureMoments()).length) throw new Error('nenhum momento de B-roll neste vídeo: use "Adicionar B-roll aqui"'); } catch (e) { setErr(e.message); } finally { setBusy(null); }
  }
  /** A imagem que a pessoa trouxe do app entra neste momento, e só nele. */
  async function takePicture(file) {
    const m = turn?.m;
    if (!m || busy) return;
    if (!/^image\//.test(file?.type || '')) { setErr('isso não é uma imagem: no Gemini, passe o mouse na imagem e clique em copiar ou baixar'); return; }
    setErr(''); setNote('');
    setBusy({ label: `Colocando a imagem em ${clock(m.start)}…`, p: 0.5 });
    try {
      const d = await addProjectMedia(file);
      apply({ [m.key]: { myMediaId: d.id, myKind: 'image', myAt: null, myThumb: mediaFileUrl(d.id), gemini: true, own: false, removed: false, autoOff: false, fx: undefined, fy: undefined, zoom: 1 } });
      onSel(turn.i);
      setCopied(null);
      setNote(`Imagem colocada em ${clock(m.start)}. Não gostou? Traga outra: ela entra no lugar.`);
    } catch (e) { setErr(e.message || 'não deu para enviar a imagem'); } finally { setBusy(null); }
  }
  // Ctrl+V vale para o painel todo, antes do "colar do Google" do editor
  const paste = useRef(null);
  paste.current = open === 'gemini' && byApp && turn ? takePicture : null;
  useEffect(() => {
    const on = (e) => {
      const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
      if (!f || !paste.current) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      paste.current(f);
    };
    window.addEventListener('paste', on, true);
    return () => window.removeEventListener('paste', on, true);
  }, []);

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
      const list = only != null && moments?.[only] ? moments : await ensureMoments(); // só um: é o que está selecionado, sem refazer a lista
      const go = only != null ? [{ m: list[only], i: only }].filter((x) => x.m) : usable(list);
      total = go.length;
      if (!total) throw new Error('nenhum momento de B-roll neste vídeo: use "Adicionar B-roll aqui"');
      let refId = only != null ? list.find((m, i) => i !== only && m.gemini && m.myMediaId)?.myMediaId || null : null;
      for (const { m } of go) {
        if (stop.current) break;
        setBusy({ label: `Criando a imagem ${made + 1} de ${total}: ${m.term || ''}`, p: made / total + 0.03 });
        const img = await generateBrollImage({ moment: info(m), speech: speech(), extra: only != null ? extra : '', refMediaId: refId, model, layout: layout(m), frameAspect });
        apply({ [m.key]: { myMediaId: img.id, myKind: 'image', myAt: null, myThumb: mediaFileUrl(img.id), gemini: true, own: false, removed: false, autoOff: false, fx: undefined, fy: undefined, zoom: 1 } });
        refId ||= img.id;
        made++;
      }
      setNote(stop.current ? `Parei: ${made} de ${total} imagens criadas.` : only != null ? 'Imagem criada.' : `${made} imagens criadas. Não gostou de alguma? Selecione o momento e crie outra.`);
    } catch (e) {
      if (e.code === 'GEMINI_KEY') setHasKey(false);
      if (e.code === 'GEMINI_FREE') { // a chave não paga: segue pelo app, com a cena já escrita
        setWay('app');
        setNote('A sua chave está no plano grátis do Google, que não cria imagens. Dá para criar de graça por aqui, pelo app do Gemini:');
        return;
      }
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
          <div style={small}>Envie os vídeos e fotos de apoio, de uma vez. O editor olha cada cena, compara com o que você fala e coloca na hora certa, sem o som deles. Se já estiverem na ordem da fala, melhor ainda.{listed.some((x) => !x.m.own) ? ' As imagens que o editor achou saem; para trocar só uma, use "Minha" no momento.' : ''}</div>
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
          <div style={{ display: 'flex', gap: 6 }}>
            {[['app', 'Grátis, pelo app do Gemini'], ['key', 'Automático, com chave paga']].map(([id, label]) => (
              <button key={id} type="button" data-gemini-way={id} aria-pressed={byApp === (id === 'app')} disabled={Boolean(busy)} onClick={() => setWay(id)} style={{ ...tabStyle(byApp === (id === 'app')), flex: 1, fontSize: 11.5 }}>{label}</button>
            ))}
          </div>
          {byApp && !turn && (
            <>
              <div style={small}>O editor escreve o pedido de cada cena. Você cola no app do Gemini, que é grátis, e traz a imagem de volta com {PASTE}.</div>
              <button type="button" data-gemini-find style={main} disabled={Boolean(busy)} onClick={findMoments}>Achar os momentos da minha fala</button>
            </>
          )}
          {byApp && turn && (
            <>
              {note && !busy && <div data-gemini-note style={{ ...small, color: C.text, background: 'rgba(255,255,255,0.05)', borderRadius: 8, padding: '7px 9px' }}>{note}</div>}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button type="button" aria-label="Cena anterior" disabled={listed.length < 2 || Boolean(busy)} onClick={() => goTo(listed[(listed.indexOf(turn) - 1 + listed.length) % listed.length])} style={{ ...plain, padding: 0, width: 32, minHeight: 32 }}>‹</button>
                <div data-gemini-turn style={{ flex: 1, minWidth: 0, textAlign: 'center', fontSize: 12, color: C.text }}>
                  <b>Cena {listed.indexOf(turn) + 1} de {listed.length}</b> · {clock(turn.m.start)}{turn.m.gemini ? ' · pronta' : ''}
                  {said(turn.m) && <div style={{ ...small, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>“{said(turn.m)}”</div>}
                </div>
                <button type="button" aria-label="Próxima cena" disabled={listed.length < 2 || Boolean(busy)} onClick={() => goTo(listed[(listed.indexOf(turn) + 1) % listed.length])} style={{ ...plain, padding: 0, width: 32, minHeight: 32 }}>›</button>
              </div>
              <input data-gemini-extra value={extra} onChange={(e) => { setExtra(e.target.value); setCopied(null); }} maxLength={400} placeholder="Descreva a cena, se quiser (ex.: jogam Daniel na cova dos leões)" style={field} />
              <button type="button" data-gemini-copy style={copied === turn.m.key || turn.m.gemini ? plain : main} disabled={Boolean(busy)}
                onClick={() => { setNote(''); setErr(copyNow(promptOf(turn.m)) ? '' : 'não deu para copiar sozinho: abra "Ver o pedido" e copie o texto'); setCopied(turn.m.key); window.open(GEMINI_APP, '_blank', 'noopener'); }}>
                1. Copiar o pedido e abrir o Gemini
              </button>
              {copied === turn.m.key && <div style={{ ...small, color: C.text }}>Pedido copiado. No Gemini, cole com <b>{PASTE}</b> e envie. Quando a imagem sair, copie ou baixe e volte aqui.</div>}
              <input ref={picRef} data-gemini-file type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) takePicture(f); }} />
              <button type="button" data-gemini-drop disabled={Boolean(busy)} onClick={() => picRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
                onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) takePicture(f); else setErr('arraste o arquivo da imagem: baixe no Gemini primeiro, ou copie e cole com ' + PASTE); }}
                style={{ minHeight: 62, borderRadius: 9, border: `1.5px dashed ${over || copied === turn.m.key ? C.orange : C.border}`, background: over ? 'rgba(194,65,12,0.16)' : 'rgba(0,0,0,0.25)', color: C.text, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', padding: '8px 12px', lineHeight: 1.45 }}>
                <b>2. Cole a imagem aqui com {PASTE}</b><br /><span style={{ color: C.muted, fontSize: 11 }}>ou clique para escolher o arquivo baixado, ou arraste para cá</span>
              </button>
              {turn.m.gemini && after && <button type="button" data-gemini-next style={main} onClick={() => goTo(after)}>Ir para a próxima cena ({clock(after.m.start)})</button>}
              {!listed.some((x) => x.m.query || x.m.bible || x.m.own || x.m.candidates?.length) && <button type="button" data-gemini-find style={plain} disabled={Boolean(busy) || !turn.m.gemini} title={turn.m.gemini ? 'O editor acha as outras frases que pedem imagem' : 'Primeiro coloque a imagem desta cena'} onClick={findMoments}>Achar outros momentos da minha fala</button>}
              <details style={small}>
                <summary style={{ cursor: 'pointer' }}>Ver o pedido</summary>
                <textarea readOnly data-gemini-prompt value={promptOf(turn.m)} onFocus={(e) => e.target.select()} rows={7} style={{ ...field, marginTop: 6, fontSize: 11, resize: 'vertical', padding: 9 }} />
              </details>
              <div style={small}>Use sempre a mesma conversa do Gemini para os personagens ficarem iguais. O app grátis tem um limite de imagens por dia e pode pôr uma marca pequena no canto.</div>
            </>
          )}
          {!byApp && hasKey === null && <div style={small}>Conferindo a sua chave…</div>}
          {!byApp && hasKey === false && (
            <form onSubmit={(e) => { e.preventDefault(); saveKey(); }} style={{ display: 'grid', gap: 8 }}>
              <div style={small}>As imagens são criadas na sua conta do Google. Crie uma chave em <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" style={{ color: C.orangeSoft, fontWeight: 700 }}>aistudio.google.com/apikey</a>, com o faturamento ativado (o plano grátis do Google não cria imagens), e cole aqui uma vez só.</div>
              <input data-gemini-key type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Chave do Google AI Studio" style={field} />
              <button type="submit" style={main} disabled={key.trim().length < 30}>Salvar a chave</button>
            </form>
          )}
          {!byApp && hasKey && (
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
      {((open === 'gemini' && byApp && turn ? '' : note) || own.note) && !busy && !own.busy && <div data-own-note style={{ ...small, color: C.text }}>{(open === 'gemini' && byApp && turn ? '' : note) || own.note}</div>}
      {(err || own.err) && !busy && !own.busy && <div data-own-err style={{ ...small, color: '#FCA5B4' }}>{err || own.err}</div>}
    </div>
  );
}
