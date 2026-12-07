import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir } from '../testkit/tmp.js';
import { cleanAnimClip, cleanMotionLibrary, mergeMotionLibrary, libraryFile, parseLibraryFile, importMotionLibrary, cleanLibName, LIB_FILE_TYPE } from '../../shared/motionLibrary.js';
import { copyAnim } from '../../shared/animClip.js';

process.env.DATA_DIR = tmpDir('rf-mlib-');
const { config } = await import('../src/config.js');
const store = await import('../src/motionLibraryStore.js');

const clip = copyAnim({ x: 0.5, y: 0.5, start: 0, end: 3, motion: 'float', kf: { pos: [{ t: 0, v: [0.2, 0.5], cb: [0, 0.55, 0.45, 1], so: [0, -0.2] }, { t: 1, v: [0.5, 0.5] }] } }, 'text');
const anim = (id, name = 'Sobe') => ({ id, name, clip });
const mot = (id, name = 'Flutua') => ({ id, name, anim: { animIn: 'fade', motion: 'float', animInDur: 0.5 } });

test('biblioteca: limpeza do que vem do navegador, da conta ou de um arquivo', () => {
  const c = cleanAnimClip({ ...clip, kind: 'x' });
  assert.equal(c, null, 'tipo desconhecido');
  const ok = cleanAnimClip({ ...clip, motion: 'nao-existe', animIn: '<script>', dur: 9999, base: { pos: [9, 0.3], scale: 1, rot: 0 } });
  assert.equal(ok.motion, undefined);
  assert.equal(ok.animIn, undefined);
  assert.equal(ok.dur, 600);
  assert.deepEqual(ok.base.pos, [2, 0.3]);
  assert.deepEqual(ok.kf.pos[0].cb, [0, 0.55, 0.45, 1], 'curvas de velocidade e alças ficam');
  assert.deepEqual(ok.kf.pos[0].so, [0, -0.2]);
  assert.equal(cleanLibName('  a\u0000b \n c  '), 'a b c');
  const lib = cleanMotionLibrary({ anims: [anim('ma1'), anim('ma1'), anim('bad id!'), { id: 'ma2', name: '', clip }, { id: 'ma3', name: 'vazio', clip: { kind: 'text' } }], motions: [mot('mm1'), { id: 'mm2', name: 'nada', anim: {} }] });
  assert.deepEqual(lib.anims.map((a) => a.id), ['ma1'], 'sem repetir id, sem nome, sem animação');
  assert.equal(lib.anims[0].clip.label, 'Sobe');
  assert.deepEqual(lib.motions.map((m) => m.id), ['mm1']);
});

test('biblioteca: mescla navegador × conta (a conta manda; novos sem conexão entram)', () => {
  const server = { anims: [anim('ma1000')], motions: [mot('mm1000')] };
  const local = { anims: [anim('ma500', 'apagada em outro PC'), anim('ma1000'), anim('ma3000', 'feita sem conexão')], motions: [mot('mm2999', 'nova')] };
  const m = mergeMotionLibrary(local, server, 2000);
  assert.deepEqual(m.anims.map((a) => a.id), ['ma3000', 'ma1000']);
  assert.deepEqual(m.motions.map((a) => a.id), ['mm2999', 'mm1000']);
  assert.equal(m.changed, true);
  // conta vazia (primeira vez): tudo do navegador sobe
  const first = mergeMotionLibrary(local, { anims: [], motions: [] }, 0);
  assert.equal(first.anims.length, 3);
  assert.equal(mergeMotionLibrary(server, server, 2000).changed, false);
});

test('biblioteca: exportar e importar arquivo (sem duplicar, id novo se repetir)', () => {
  const file = libraryFile({ anims: [anim('ma1'), anim('ma2', 'Gira')], motions: [mot('mm1')] }, '2026-12-05T00:00:00Z');
  assert.equal(file.type, LIB_FILE_TYPE);
  const parsed = parseLibraryFile(JSON.stringify(file));
  assert.equal(parsed.anims.length, 2);
  assert.throws(() => parseLibraryFile('{oi'), /JSON/);
  assert.throws(() => parseLibraryFile(JSON.stringify({ type: 'outra-coisa' })), /não é uma biblioteca/);
  assert.throws(() => parseLibraryFile(JSON.stringify({ type: LIB_FILE_TYPE, anims: [] })), /não tem/);
  const cur = { anims: [anim('ma1'), anim('ma2', 'Outra com o mesmo id')], motions: [] };
  const r = importMotionLibrary(cur, parsed, 5000);
  assert.deepEqual(r.added, { anims: 1, motions: 1 }, '"Sobe" igual não repete; "Gira" e o movimento entram');
  const gira = r.lib.anims.find((a) => a.name === 'Gira');
  assert.equal(gira.id, 'ma5000', 'id repetido ganha id novo');
  assert.equal(r.lib.anims.length, 3);
  // importar de novo não muda nada
  assert.deepEqual(importMotionLibrary(r.lib, parsed, 6000).added, { anims: 0, motions: 0 });
});

test('biblioteca na conta: cada usuário a sua, limpa e guardada no disco', () => {
  assert.deepEqual(store.getMotionLibrary('u1'), { anims: [], motions: [], pins: {}, updatedAt: 0 });
  const saved = store.saveMotionLibrary('u1', { anims: [anim('ma1'), { id: 'x', name: 'ruim', clip: {} }], motions: [mot('mm1')] }, 1234);
  assert.equal(saved.updatedAt, 1234);
  assert.deepEqual(saved.anims.map((a) => a.id), ['ma1']);
  assert.equal(store.getMotionLibrary('u2').anims.length, 0, 'cada conta vê só a sua');
  assert.ok(fs.existsSync(path.join(config.paths.data, 'motionlib.json')));
  const big = { anims: Array.from({ length: 80 }, (_, i) => ({ id: `ma${i}`, name: `a${i}`, clip: { ...clip, kf: { pos: Array.from({ length: 160 }, (__, j) => ({ t: j * 0.05, v: [0.1234 + j / 1000, 0.5678], cb: [0.123, 0.456, 0.789, 0.987], so: [0.1111, -0.2222], si: [-0.1111, 0.2222] })) } } })) };
  assert.throws(() => store.saveMotionLibrary('u1', big), /grande demais/);
});

test('biblioteca: etiquetas limpas, listadas e mantidas na mescla/arquivo', async () => {
  const { cleanTags, libTags, hasTag } = await import('../../shared/motionLibrary.js');
  assert.deepEqual(cleanTags(' #Entradas , chamadas,ENTRADAS,, '), ['Entradas', 'chamadas']);
  assert.equal(cleanTags(Array.from({ length: 20 }, (_, i) => `t${i}`)).length, 8);
  assert.equal(cleanTags('x'.repeat(60))[0].length, 24);
  const lib = cleanMotionLibrary({ anims: [{ ...anim('ma1'), tags: 'Entradas, Marca X' }, { ...anim('ma2', 'B'), tags: ['entradas'] }, anim('ma3', 'C')] });
  assert.deepEqual(lib.anims[0].tags, ['Entradas', 'Marca X']);
  assert.equal(lib.anims[2].tags, undefined);
  assert.deepEqual(libTags(lib.anims), [{ tag: 'Entradas', n: 2 }, { tag: 'Marca X', n: 1 }]);
  assert.ok(hasTag(lib.anims[1], 'ENTRADAS'));
  // vai no arquivo e volta
  assert.deepEqual(parseLibraryFile(JSON.stringify(libraryFile(lib))).anims[0].tags, ['Entradas', 'Marca X']);
});

test('biblioteca: ordem (mais usadas, por último, mais novas, A–Z), contagem de uso e renomear', async () => {
  const { sortLibrary, bumpLibUse, renameLibItem, LIB_SORTS } = await import('../../shared/motionLibrary.js');
  const list = [anim('ma3000', 'banana'), anim('ma1000', 'Abacaxi'), anim('ma2000', 'caju')];
  assert.deepEqual(sortLibrary(list, 'novas').map((x) => x.id), ['ma3000', 'ma2000', 'ma1000']);
  assert.deepEqual(sortLibrary(list, 'az').map((x) => x.name), ['Abacaxi', 'banana', 'caju'], 'sem diferenciar maiúsculas');
  assert.deepEqual(sortLibrary(list, 'padrao').map((x) => x.id), list.map((x) => x.id));
  let used = bumpLibUse(list, 'ma1000', 10);
  used = bumpLibUse(used, 'ma1000', 20);
  used = bumpLibUse(used, 'ma2000', 30);
  assert.equal(used.find((x) => x.id === 'ma1000').uses, 2);
  assert.deepEqual(sortLibrary(used, 'uso').map((x) => x.id), ['ma1000', 'ma2000', 'ma3000']);
  assert.deepEqual(sortLibrary(used, 'ultimo').map((x) => x.id), ['ma2000', 'ma1000', 'ma3000']);
  // contagem vai junto na limpeza (conta/arquivo)
  const c = cleanMotionLibrary({ anims: used });
  assert.equal(c.anims.find((x) => x.id === 'ma1000').uses, 2);
  assert.equal(c.anims.find((x) => x.id === 'ma1000').lastUsed, 20);
  assert.equal(c.anims.find((x) => x.id === 'ma3000').uses, undefined);
  // renomear: o nome e o rótulo da animação mudam; vazio não muda
  const r = renameLibItem(used, 'ma2000', '  Caju  maduro ');
  assert.equal(r.find((x) => x.id === 'ma2000').name, 'Caju maduro');
  assert.equal(r.find((x) => x.id === 'ma2000').clip.label, 'Caju maduro');
  assert.equal(renameLibItem(used, 'ma2000', '   '), used);
  assert.ok(Object.keys(LIB_SORTS).includes('uso'));
});

test('biblioteca: duplicar para variar e desfazer ao apagar', async () => {
  const { duplicateLibItem, removeLibItem, restoreLibItem } = await import('../../shared/motionLibrary.js');
  const list = [{ ...anim('ma1', 'Sobe'), tags: ['Entradas'], uses: 5, lastUsed: 9 }, anim('ma2', 'Gira'), mot('mm3')];
  const d1 = duplicateLibItem(list, 'ma1', 1000);
  assert.deepEqual(d1.list.map((x) => x.id), ['ma1', 'ma1000', 'ma2', 'mm3'], 'a cópia fica logo depois');
  assert.equal(d1.item.name, 'Sobe (cópia)');
  assert.equal(d1.item.clip.label, 'Sobe (cópia)');
  assert.deepEqual(d1.item.tags, ['Entradas']);
  assert.equal(d1.item.uses, undefined, 'sem a contagem de uso');
  assert.notEqual(d1.item.clip, list[0].clip, 'cópia de verdade (mexer numa não muda a outra)');
  const d2 = duplicateLibItem(d1.list, 'ma1000', 1000);
  assert.equal(d2.item.name, 'Sobe (cópia 2)');
  assert.equal(d2.item.id, 'ma1001', 'id não repete');
  assert.equal(duplicateLibItem(list, 'mm3', 7).item.id, 'mm7', 'movimento continua sendo movimento');
  assert.equal(duplicateLibItem(list, 'nada').item, null);
  // apagar e desfazer: volta no mesmo lugar, sem duplicar
  const r = removeLibItem(list, 'ma2');
  assert.deepEqual(r.list.map((x) => x.id), ['ma1', 'mm3']);
  assert.equal(r.index, 1);
  assert.deepEqual(restoreLibItem(r.list, r.item, r.index).map((x) => x.id), ['ma1', 'ma2', 'mm3']);
  assert.equal(restoreLibItem(list, r.item, 1), list, 'já está lá: não repete');
  assert.deepEqual(restoreLibItem([], r.item, 9).map((x) => x.id), ['ma2']);
});

test('teclas 1–9: fixadas primeiro, o resto com as mais usadas', async () => {
  const { quickSlots, pinQuickKey } = await import('../../shared/motionLibrary.js');
  const it = (uid, uses, last = 0) => ({ uid, uses, lastUsed: last });
  const items = [it('a', 5), it('b', 9), it('c', 0), it('d', 2, 10), it('e', 2, 20)];
  let slots = quickSlots(items);
  assert.deepEqual(slots.slice(0, 5).map((x) => x && x.uid), ['b', 'a', 'e', 'd', null], 'sem fixar: por uso (empate: usado por último)');
  let pins = pinQuickKey({}, 'c', 1);
  pins = pinQuickKey(pins, 'd', 5);
  slots = quickSlots(items, pins);
  assert.deepEqual(slots.slice(0, 6).map((x) => x && x.uid), ['c', 'b', 'a', 'e', 'd', null], 'c na 1 mesmo sem uso; d fixa na 5');
  assert.equal(slots[0].pinned, true);
  // fixar o mesmo item em outra tecla tira da anterior; tecla 0 solta
  pins = pinQuickKey(pins, 'c', 3);
  assert.deepEqual(pins, { 5: 'd', 3: 'c' });
  assert.deepEqual(pinQuickKey(pins, 'c', 0), { 5: 'd' });
  // fixado que não existe mais é ignorado
  assert.deepEqual(quickSlots(items, { 1: 'sumiu' }).slice(0, 2).map((x) => x && x.uid), ['b', 'a']);
});

test('teclas fixadas na conta: limpeza, mescla e gravação', async () => {
  const { cleanQuickPins } = await import('../../shared/motionLibrary.js');
  assert.deepEqual(cleanQuickPins({ 1: 'motion:wobble', 2: 'motion:wobble', 3: 'myanim:ma123', 0: 'motion:x', 10: 'motion:y', 4: 'hack:<script>', 5: 42 }), { 1: 'motion:wobble', 3: 'myanim:ma123' });
  assert.deepEqual(cleanQuickPins(null), {});
  // a conta manda; se ela nunca gravou, sobem as do navegador
  const local = { anims: [], motions: [], pins: { 1: 'motion:pulse' } };
  assert.deepEqual(mergeMotionLibrary(local, { anims: [], motions: [], pins: { 2: 'motion:float' } }, 500).pins, { 2: 'motion:float' });
  const first = mergeMotionLibrary(local, { anims: [], motions: [], pins: {} }, 0);
  assert.deepEqual(first.pins, { 1: 'motion:pulse' });
  assert.equal(first.changed, true, 'precisa subir as fixações do navegador');
  const saved = store.saveMotionLibrary('u9', { anims: [], motions: [], pins: { 7: 'animpreset:ap-x', 8: 'nada' } }, 99);
  assert.deepEqual(saved.pins, { 7: 'animpreset:ap-x' });
  assert.deepEqual(store.getMotionLibrary('u9').pins, { 7: 'animpreset:ap-x' });
});

test('teclas 1–9: arrastar uma tecla sobre a outra troca e fixa as duas', async () => {
  const { quickSlots, swapQuickSlots } = await import('../../shared/motionLibrary.js');
  const it = (uid, uses) => ({ uid, uses });
  const items = [it('a', 5), it('b', 9), it('c', 1)];
  let slots = quickSlots(items); // b, a, c
  let pins = swapQuickSlots({}, slots, 0, 2); // b ↔ c
  assert.deepEqual(pins, { 3: 'b', 1: 'c' });
  slots = quickSlots(items, pins);
  assert.deepEqual(slots.slice(0, 3).map((x) => x.uid), ['c', 'a', 'b']);
  // para uma tecla livre: só muda de lugar
  pins = swapQuickSlots(pins, slots, 1, 6);
  slots = quickSlots(items, pins);
  assert.equal(slots[6].uid, 'a');
  assert.equal(slots[6].pinned, true);
  assert.equal(swapQuickSlots(pins, slots, 4, 1), pins, 'tecla vazia não arrasta');
});
