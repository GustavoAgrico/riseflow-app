// Biblioteca de animações da pessoa ("Minhas animações" e "Meus movimentos"): limpeza do que
// vem do navegador, do servidor ou de um arquivo importado, a mescla entre o navegador e a
// conta e o formato do arquivo de exportação (para passar para a equipe). Puro — o servidor
// guarda com estas mesmas contas.
import { cleanLayerKf } from './layerKeys.js';
import { ELEMENT_MOTIONS } from './elementMotion.js';

export const LIB_MAX_ANIMS = 80;
export const LIB_MAX_MOTIONS = 60;
export const LIB_FILE_TYPE = 'riseframe-motion-library';

const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null; };
const animId = (v) => (typeof v === 'string' && /^[a-z0-9-]{1,30}$/.test(v) ? v : null);
const okId = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : null);
/** Nome curto e sem caracteres de controle. */
export function cleanLibName(v) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

/**
 * Etiquetas de um item ("Entradas", "Chamadas", "Marca X"): lista ou texto separado por
 * vírgula → até 8, cada uma com até 24 letras, sem repetir (maiúsculas não contam). Puro.
 */
export const LIB_MAX_TAGS = 8;
export function cleanTags(raw) {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const out = [];
  const seen = new Set();
  for (const t of list) {
    const n = cleanLibName(t).replace(/^#+/, '').slice(0, 24).trim();
    const k = n.toLocaleLowerCase('pt-BR');
    if (!n || seen.has(k)) continue;
    seen.add(k);
    out.push(n);
    if (out.length >= LIB_MAX_TAGS) break;
  }
  return out;
}
/** Todas as etiquetas usadas nos itens, com quantos itens cada uma tem (mais usadas primeiro). Puro. */
export function libTags(items) {
  const m = new Map();
  for (const x of items || []) for (const t of x?.tags || []) {
    const k = t.toLocaleLowerCase('pt-BR');
    const cur = m.get(k) || { tag: t, n: 0 };
    cur.n++;
    m.set(k, cur);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag, 'pt-BR'));
}
/** O item tem a etiqueta? (sem diferenciar maiúsculas) Puro. */
export const hasTag = (x, tag) => (x?.tags || []).some((t) => t.toLocaleLowerCase('pt-BR') === String(tag || '').toLocaleLowerCase('pt-BR'));

// ── Ordem, uso e nome dos itens ──────────────────────────────────────────────────────────
export const LIB_SORTS = { padrao: 'Padrão', uso: 'Mais usadas', ultimo: 'Usadas por último', novas: 'Mais novas', az: 'A–Z' };

/**
 * Itens da biblioteca na ordem escolhida. `stat(x)` → { n: vezes usada, last: última vez };
 * empate fica na ordem original (estável). "Mais novas" usa a hora de criação (no id). Puro.
 */
export function sortLibrary(items, mode = 'padrao', stat = (x) => ({ n: x.uses || 0, last: x.lastUsed || 0 })) {
  const list = (items || []).map((x, i) => ({ x, i, s: stat(x) || { n: 0, last: 0 } }));
  const by = {
    uso: (a, b) => (b.s.n || 0) - (a.s.n || 0),
    ultimo: (a, b) => (b.s.last || 0) - (a.s.last || 0),
    novas: (a, b) => libItemTime(b.x.id) - libItemTime(a.x.id),
    az: (a, b) => String(a.x.name ?? a.x.label ?? '').localeCompare(String(b.x.name ?? b.x.label ?? ''), 'pt-BR', { sensitivity: 'base' }),
  }[mode];
  if (by) list.sort((a, b) => by(a, b) || a.i - b.i);
  return list.map((e) => e.x);
}

/** Conta mais um uso do item `id` (vezes e quando). Devolve a lista nova. Puro. */
export function bumpLibUse(list, id, now = Date.now()) {
  return (list || []).map((x) => (x.id === id ? { ...x, uses: (x.uses || 0) + 1, lastUsed: now } : x));
}

/** Renomeia o item `id` (a animação leva o nome novo junto). Nome vazio não muda nada. Puro. */
export function renameLibItem(list, id, name) {
  const n = cleanLibName(name);
  if (!n) return list;
  return (list || []).map((x) => (x.id === id ? { ...x, name: n, ...(x.clip ? { clip: { ...x.clip, label: n } } : {}) } : x));
}

/**
 * Duplica o item `id` (para criar uma variação): cópia logo depois do original, com o nome
 * "… (cópia)", as mesmas etiquetas e sem a contagem de uso. Devolve { list, item }. Puro.
 */
export function duplicateLibItem(list, id, now = Date.now()) {
  const i = (list || []).findIndex((x) => x.id === id);
  if (i < 0) return { list, item: null };
  const src = list[i];
  const prefix = String(src.id).replace(/\d+$/, '') || 'ma';
  const ids = new Set(list.map((x) => x.id));
  let t = now;
  while (ids.has(`${prefix}${t}`)) t++;
  const base = cleanLibName(src.name).replace(/ \(cópia( \d+)?\)$/, '');
  const names = new Set(list.map((x) => x.name));
  let name = cleanLibName(`${base.slice(0, 31)} (cópia)`);
  for (let k = 2; names.has(name); k++) name = cleanLibName(`${base.slice(0, 28)} (cópia ${k})`);
  const { uses: _u, lastUsed: _l, ...rest } = JSON.parse(JSON.stringify(src));
  const item = { ...rest, id: `${prefix}${t}`, name, ...(rest.clip ? { clip: { ...rest.clip, label: name } } : {}) };
  return { list: [...list.slice(0, i + 1), item, ...list.slice(i + 1)], item };
}

/** Tira o item `id` e devolve { list, item, index } — para poder desfazer. Puro. */
export function removeLibItem(list, id) {
  const index = (list || []).findIndex((x) => x.id === id);
  if (index < 0) return { list, item: null, index: -1 };
  return { list: [...list.slice(0, index), ...list.slice(index + 1)], item: list[index], index };
}

/** Desfaz a remoção: o item volta no mesmo lugar (se ainda não estiver na lista). Puro. */
export function restoreLibItem(list, item, index) {
  if (!item || (list || []).some((x) => x.id === item.id)) return list;
  const at = Math.max(0, Math.min(list.length, index));
  return [...list.slice(0, at), item, ...list.slice(at)];
}

/**
 * As 9 teclas de atalho: primeiro as fixadas (`pins` = { "1": uid, … }, só se o item existe),
 * depois as teclas livres recebem os mais usados (uso > 0) que não estão fixados. `statOf(x)` →
 * { n, last }. Devolve uma lista de 9 posições (item ou null). Puro.
 */
export function quickSlots(items, pins = {}, statOf = (x) => ({ n: x.uses || 0, last: x.lastUsed || 0 })) {
  const byUid = new Map((items || []).map((x) => [x.uid, x]));
  const slots = Array(9).fill(null);
  const pinned = new Set();
  for (let k = 1; k <= 9; k++) {
    const it = byUid.get(pins?.[k] ?? pins?.[String(k)]);
    if (it && !pinned.has(it.uid)) { slots[k - 1] = { ...it, pinned: true }; pinned.add(it.uid); }
  }
  const rest = (items || []).filter((x) => !pinned.has(x.uid) && (statOf(x)?.n || 0) > 0)
    .sort((a, b) => (statOf(b).n - statOf(a).n) || (statOf(b).last - statOf(a).last));
  let r = 0;
  for (let k = 0; k < 9 && r < rest.length; k++) if (!slots[k]) slots[k] = rest[r++];
  return slots;
}
/** Fixa (ou solta, com key 0) o item `uid` numa tecla: tira de outra tecla em que estava. Puro. */
export function pinQuickKey(pins, uid, key) {
  const out = {};
  for (const [k, v] of Object.entries(pins || {})) if (v !== uid && Number(k) >= 1 && Number(k) <= 9) out[k] = v;
  const n = Number(key);
  if (n >= 1 && n <= 9) out[String(n)] = uid;
  return out;
}

/**
 * Arrastar a tecla `a` (0–8) para a tecla `b`: os dois itens trocam de lugar e ficam FIXADOS
 * (a ordem escolhida passa a valer). `slots` = quickSlots(...). Devolve as fixações novas. Puro.
 */
export function swapQuickSlots(pins, slots, a, b) {
  const A = slots?.[a];
  const B = slots?.[b];
  if (!A || a === b || b < 0 || b > 8) return pins;
  const out = {};
  for (const [k, v] of Object.entries(pins || {})) if (v !== A.uid && v !== B?.uid) out[k] = v;
  out[String(b + 1)] = A.uid;
  if (B) out[String(a + 1)] = B.uid;
  return out;
}

function motionFields(raw, out) {
  if (raw.motion && Object.hasOwn(ELEMENT_MOTIONS, raw.motion)) out.motion = raw.motion;
  const sp = num(raw.motionSpeed, 0.25, 3);
  const amp = num(raw.motionAmp, 0, 3);
  if (sp != null) out.motionSpeed = +sp.toFixed(2);
  if (amp != null) out.motionAmp = +amp.toFixed(2);
}

/** Animação copiada/salva (de copyAnim) limpa, ou null. Puro. */
export function cleanAnimClip(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind === 'media' ? 'media' : raw.kind === 'text' ? 'text' : null;
  if (!kind) return null;
  const b = raw.base || {};
  const px = num(b.pos?.[0], -1, 2);
  const py = num(b.pos?.[1], -1, 2);
  const out = {
    kind,
    base: { pos: [px ?? 0.5, py ?? 0.5], scale: num(b.scale, 0.01, 10) ?? 1, rot: num(b.rot, -720, 720) ?? 0 },
    dur: +(num(raw.dur, 0.1, 600) ?? 3).toFixed(3),
  };
  const kf = cleanLayerKf(raw.kf, 160, { curves: true });
  if (kf) out.kf = kf;
  motionFields(raw, out);
  for (const f of ['animIn', 'animOut', 'animEase']) { const v = animId(raw[f]); if (v) out[f] = v; }
  for (const f of ['animInDur', 'animOutDur', 'animDur']) { const v = num(raw[f], 0, 5); if (v != null) out[f] = +v.toFixed(2); }
  const label = cleanLibName(raw.label);
  if (label) out.label = label;
  const has = out.kf || (out.motion && out.motion !== 'none') || (out.animIn && out.animIn !== 'none') || (out.animOut && out.animOut !== 'none');
  return has ? out : null;
}

/** "Meu movimento" (entrada + movimento + saída de um texto) limpo, ou null. Puro. */
export function cleanMotionAnim(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const f of ['animIn', 'animOut']) { const v = animId(raw[f]); if (v) out[f] = v; }
  for (const f of ['animInDur', 'animOutDur']) { const v = num(raw[f], 0, 5); if (v != null) out[f] = +v.toFixed(2); }
  motionFields(raw, out);
  return Object.keys(out).length ? out : null;
}

/** { anims: [{ id, name, clip }], motions: [{ id, name, anim }] } limpos (sem repetir id). Puro. */
/**
 * Teclas 1–9 fixadas: { "1": "motion:wobble", "3": "myanim:ma17…" } — tecla de 1 a 9, item
 * identificado pelo tipo e id, sem repetir item. Puro.
 */
export function cleanQuickPins(raw) {
  const out = {};
  const used = new Set();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (let k = 1; k <= 9; k++) {
    const v = raw[k] ?? raw[String(k)];
    if (typeof v !== 'string' || !/^(myanim|mymotion|animpreset|motion):[A-Za-z0-9_-]{1,60}$/.test(v) || used.has(v)) continue;
    used.add(v);
    out[String(k)] = v;
  }
  return out;
}

export function cleanMotionLibrary(raw) {
  const seen = new Set();
  const take = (list, max, inner, field) => (Array.isArray(list) ? list : []).map((x) => {
    const id = okId(x?.id);
    const name = cleanLibName(x?.name);
    const v = inner(x?.[field]);
    if (!id || !name || !v || seen.has(id)) return null;
    seen.add(id);
    const tags = cleanTags(x?.tags);
    const uses = Math.floor(num(x?.uses, 0, 1e6) || 0);
    const lastUsed = Math.floor(num(x?.lastUsed, 0, 1e13) || 0);
    return { id, name, [field]: field === 'clip' ? { ...v, label: name } : v, ...(tags.length ? { tags } : {}), ...(uses ? { uses } : {}), ...(lastUsed ? { lastUsed } : {}) };
  }).filter(Boolean).slice(0, max);
  return { anims: take(raw?.anims, LIB_MAX_ANIMS, cleanAnimClip, 'clip'), motions: take(raw?.motions, LIB_MAX_MOTIONS, cleanMotionAnim, 'anim'), pins: cleanQuickPins(raw?.pins) };
}

/** Quando o item foi criado (o id leva a hora: ma1712345678901). 0 se não der para saber. */
export const libItemTime = (id) => Number(String(id || '').replace(/^\D+/, '')) || 0;

/**
 * Mescla a biblioteca do navegador com a da conta. A da conta manda; do navegador entram só os
 * itens criados DEPOIS da última gravação na conta (feitos sem conexão). Um item que falta na
 * conta e é mais antigo foi apagado em outro computador — não volta. Puro.
 */
export function mergeMotionLibrary(local, server, serverUpdatedAt = 0) {
  const L = cleanMotionLibrary(local);
  const S = cleanMotionLibrary(server);
  const ids = new Set([...S.anims, ...S.motions].map((x) => x.id));
  const fresh = (x) => !ids.has(x.id) && libItemTime(x.id) > (Number(serverUpdatedAt) || 0);
  const anims = [...L.anims.filter(fresh), ...S.anims].slice(0, LIB_MAX_ANIMS);
  const motions = [...L.motions.filter(fresh), ...S.motions].slice(0, LIB_MAX_MOTIONS);
  // teclas fixadas: as da conta mandam; se a conta nunca gravou, sobem as do navegador
  const saved = (Number(serverUpdatedAt) || 0) > 0;
  const pins = saved ? S.pins : L.pins;
  const pinsChanged = !saved && Object.keys(L.pins).length > 0;
  return { anims, motions, pins, changed: anims.length !== S.anims.length || motions.length !== S.motions.length || pinsChanged };
}

/** Conteúdo do arquivo de exportação. Puro. */
export function libraryFile(lib, exportedAt = new Date().toISOString()) {
  const c = cleanMotionLibrary(lib);
  return { type: LIB_FILE_TYPE, version: 1, exportedAt, anims: c.anims, motions: c.motions };
}

/** Lê um arquivo de biblioteca (texto JSON). Erro com mensagem clara se não for um. Puro. */
export function parseLibraryFile(text) {
  let data;
  try { data = JSON.parse(String(text || '')); } catch { throw new Error('o arquivo não é uma biblioteca de animações do Riseframe (JSON inválido)'); }
  if (!data || data.type !== LIB_FILE_TYPE) throw new Error('o arquivo não é uma biblioteca de animações do Riseframe');
  const c = cleanMotionLibrary(data);
  if (!c.anims.length && !c.motions.length) throw new Error('o arquivo não tem animações nem movimentos válidos');
  return c;
}

/**
 * Junta uma biblioteca importada à atual: o que já existe igual (mesmo nome e conteúdo) não
 * repete; id repetido ganha id novo. `now` gera os ids novos. Puro.
 */
export function importMotionLibrary(current, incoming, now = Date.now()) {
  const cur = cleanMotionLibrary(current);
  const inc = cleanMotionLibrary(incoming);
  const ids = new Set([...cur.anims, ...cur.motions].map((x) => x.id));
  let seq = 0;
  const sig = (x, f) => `${x.name}|${JSON.stringify({ ...x[f], label: undefined })}`;
  const add = (list, curList, f, prefix) => {
    const have = new Set(curList.map((x) => sig(x, f)));
    const out = [];
    for (const x of list) {
      if (have.has(sig(x, f))) continue;
      have.add(sig(x, f));
      let id = x.id;
      if (ids.has(id)) { id = `${prefix}${now + seq}`; seq++; }
      ids.add(id);
      out.push({ ...x, id });
    }
    return out;
  };
  const newA = add(inc.anims, cur.anims, 'clip', 'ma');
  const newM = add(inc.motions, cur.motions, 'anim', 'mm');
  return {
    lib: { anims: [...newA, ...cur.anims].slice(0, LIB_MAX_ANIMS), motions: [...newM, ...cur.motions].slice(0, LIB_MAX_MOTIONS) },
    added: { anims: newA.length, motions: newM.length },
  };
}
