// Qual imagem de banco entra em cada momento (v1.156), pelo que se VÊ nela: a busca traz dezenas de opções e
// o modelo local (server/src/pipeline/clipModel.js) dá a semelhança de cada uma com a cena pedida. Aqui sai o
// que é desenho, slide ou pregador falando, e a escolha evita imagem parecida em seguida. Puro.
// Os números foram medidos com 1.000 fotos reais, 300 desenhos/pinturas e 100 slides (docs/AVALIACAO-MOTION.md).

const REAL = ['a real photograph', 'a photo of a real scene', 'a frame from a real video', 'a photo of a person outdoors', 'a photo of a place', 'a photo of an object'];
const DRAWN = ['a cartoon', 'a drawing or illustration', 'a comic book panel', 'an anime character', 'a painting', 'a pencil sketch', 'a 3D render or animation'];
const TEXT = ['a slide with text', 'an image with big words written on it', 'a title card with text', 'a quote written on a background', 'a poster or book cover with text', 'a screenshot'];
const TALK = ['a person preaching on a stage with a microphone', 'a person talking to the camera', 'a man giving a lecture with slides', 'a pastor at a pulpit in a church'];
const SHOT = ['a wide landscape view of a place', 'a close-up portrait of a face', 'a full body shot of a person'];
const KINDS = { real: REAL, drawn: DRAWN, text: TEXT, talk: TALK, shot: SHOT };
/** As perguntas fixas sobre cada imagem, na ordem em que `kindsOf` as lê. */
export const KIND_TEXTS = Object.values(KINDS).flat();

// quem PEDE desenho, texto ou gente falando não pode ter isso recusado
const WANTS = {
  drawn: /\b(draw|paint|cartoon|illustrat|animat|anime|3d|sketch|comic|art|graphic|diagram|desenh|pintur|ilustra)/i,
  text: /\b(text|word|sign|chart|graph|screen|book|newspaper|map|document|letter|poster|logo|quote|bible|website|app|code|contract|calendar|note|texto|livro|jornal|placa|mapa)/i,
  talk: /\b(speak|speech|preach|teach|pastor|priest|talk|interview|church|lectur|podcast|microphone|stage|presentation|presenter|class|pulpit|sermon|palestr|igreja|aula|entrevist|microfone)/i,
};
/** Abaixo disto a imagem não mostra o que foi pedido (metade das erradas fica abaixo; das certas, ~5%). */
export const LOOK_FLOOR = 0.2;
/** Sem IA para conferir, só entra sozinha a imagem que passa disto (3% das erradas passam; com 0,2 eram 20%). */
export const LOOK_SURE = 0.236;
const DUP = 0.93; // praticamente a mesma imagem (duas fotos quaisquer: 99,9% abaixo de 0,82)

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** O que é a imagem, pelas semelhanças com KIND_TEXTS (na mesma ordem). → { drawn, text, talk: margem sobre "foto real", shot } */
export function kindsOf(row) {
  let i = 0;
  const part = Object.fromEntries(Object.entries(KINDS).map(([k, l]) => { const v = row.slice(i, i + l.length); i += l.length; return [k, v]; }));
  const real = Math.max(...part.real);
  const [wide, face, body] = part.shot;
  return {
    drawn: Math.max(...part.drawn) - real, text: Math.max(...part.text) - real, talk: Math.max(...part.talk) - real,
    shot: wide > face && wide > body ? 'wide' : face > body && face > wide ? 'face' : '',
  };
}

/** Por que esta imagem não serve ('desenho' | 'texto' | 'fala' | null). `query`: o que foi pedido. */
export function refusedKind(k, { query = '', kind = 'image', source = '', bible = false } = {}) {
  if (!k) return null;
  // vídeo escuro de filme às vezes "parece pintura": folga maior
  if (k.drawn > (kind === 'video' ? 0.01 : 0) && (bible || !WANTS.drawn.test(query))) return 'desenho';
  if (k.text > 0 && !WANTS.text.test(query)) return 'texto';
  if (source === 'youtube' && k.talk > 0.01 && (bible || !WANTS.talk.test(query))) return 'fala';
  return null;
}

/**
 * Escolhe. `moments`: [{ query, bible?, cands: [{ id, kind, source, unseen?, sim, kinds, vec }] }] na ordem
 * do tempo (`sim` null = a miniatura não abriu). → um por momento: { order: índices do melhor ao pior,
 * out: [{ i, why }] }. O 1º de `order` já é diferente dos escolhidos nos outros momentos.
 */
export function pickByLook(moments, { floor = LOOK_FLOOR } = {}) {
  const chosen = [];
  let prevShot = '';
  return moments.map((m) => {
    const out = [];
    const ok = [];
    const blind = []; // não deu para ver: só no fim da fila
    m.cands.forEach((c, i) => {
      if (c.sim == null) { blind.push(i); return; }
      const why = refusedKind(c.kinds, { query: m.query, kind: c.kind, source: c.source, bible: Boolean(m.bible) }) || (c.sim < floor ? 'sem relação' : null);
      if (why) out.push({ i, why });
      // movimento ganha de foto parada quando as duas servem; o acervo da pessoa, dos bancos
      else ok.push({ i, c, score: c.sim + (c.kind === 'video' ? 0.01 : 0) + (c.source === 'acervo' ? 0.02 : 0) - (c.unseen ? 0.1 : 0) });
    });
    ok.sort((a, b) => b.score - a.score || a.i - b.i);
    let best = null;
    for (const o of ok) {
      const near = Math.max(0, ...chosen.map((p) => (p.id === o.c.id ? 1 : o.c.vec && p.vec ? dot(p.vec, o.c.vec) : 0)));
      const v = o.score - 0.3 * Math.max(0, near - 0.8) - (o.c.kinds?.shot && o.c.kinds.shot === prevShot ? 0.008 : 0) - (near >= DUP ? 1 : 0);
      if (!best || v > best.v) best = { ...o, v };
    }
    if (best) { chosen.push({ id: best.c.id, vec: best.c.vec }); prevShot = best.c.kinds?.shot || ''; }
    const order = [...(best ? [best.i] : []), ...ok.map((o) => o.i).filter((i) => i !== best?.i), ...(ok.length || !out.length ? blind : [])];
    return { order, out };
  });
}
