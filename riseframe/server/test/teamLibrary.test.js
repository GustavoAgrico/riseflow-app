import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir } from '../testkit/tmp.js';
import { copyAnim } from '../../shared/animClip.js';

process.env.DATA_DIR = tmpDir('rf-team-');
const { config } = await import('../src/config.js');
const T = await import('../src/teamLibraryStore.js');

const ana = { id: 'u-ana', name: 'Ana Souza', email: 'ana@x.com' };
const bia = { id: 'u-bia', name: 'Bia', email: 'bia@x.com' };
const caio = { id: 'u-caio', name: '', email: 'caio@x.com' };
const clip = copyAnim({ x: 0.5, y: 0.5, start: 0, end: 2, motion: 'float', kf: { scale: [{ t: 0, v: 0.5, cb: [0.34, 1.56, 0.64, 1] }, { t: 0.6, v: 1 }] } }, 'text');

test('equipe: criar, convidar pelo código, compartilhar, apagar, sair', () => {
  assert.equal(T.getTeamLibrary(ana.id).team, null);
  const a = T.createTeam(ana, '  Estúdio   Rise ');
  assert.equal(a.team.name, 'Estúdio Rise');
  assert.equal(a.team.isOwner, true);
  assert.match(a.team.code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  assert.throws(() => T.joinTeam(bia, 'AAAAA-AAAAA'), /não encontrado/);
  const b = T.joinTeam(bia, a.team.code.toLowerCase().replace('-', ' '));
  assert.equal(b.team.members, 2);
  assert.equal(b.team.isOwner, false);
  assert.deepEqual(b.team.memberNames, ['Ana', 'Bia'], 'primeiro nome de cada um');
  // Bia compartilha uma animação e um movimento; Ana vê
  T.addTeamItem(bia, 'anim', { name: 'Pop elástico', clip });
  T.addTeamItem(bia, 'motion', { name: 'Flutua', anim: { animIn: 'fade', motion: 'float' } });
  const again = T.addTeamItem(bia, 'anim', { name: 'Pop elástico', clip });
  assert.equal(again.anims.length, 1, 'o mesmo item não repete');
  const seenByAna = T.getTeamLibrary(ana.id);
  assert.equal(seenByAna.anims[0].name, 'Pop elástico');
  assert.equal(seenByAna.anims[0].byName, 'Bia');
  assert.deepEqual(seenByAna.anims[0].clip.kf.scale[0].cb, [0.34, 1.56, 0.64, 1], 'curva vai junto');
  assert.equal(seenByAna.anims[0].mine, true, 'quem criou a equipe pode apagar');
  assert.throws(() => T.addTeamItem(bia, 'anim', { name: 'vazio', clip: { kind: 'text' } }), /nada para compartilhar/);
  assert.throws(() => T.addTeamItem(caio, 'anim', { name: 'x', clip }), /não está em uma equipe/);
  // Caio entra; não apaga o que é da Bia
  const c = T.joinTeam(caio, a.team.code);
  assert.equal(c.anims[0].mine, false);
  assert.throws(() => T.removeTeamItem(caio.id, c.anims[0].id), /só quem adicionou/);
  assert.equal(T.removeTeamItem(bia.id, c.anims[0].id).anims.length, 0);
  // código novo: só quem criou; o antigo para de valer
  assert.throws(() => T.resetTeamCode(bia.id), /só quem criou/);
  const nc = T.resetTeamCode(ana.id).team.code;
  assert.notEqual(nc, a.team.code);
  assert.throws(() => T.joinTeam({ id: 'u-dan', name: 'Dan' }, a.team.code), /não encontrado/);
  // dono sai: passa para quem entrou primeiro; o último a sair apaga a equipe
  T.leaveTeam(ana.id);
  assert.equal(T.getTeamLibrary(bia.id).team.isOwner, true);
  T.leaveTeam(bia.id);
  T.leaveTeam(caio.id);
  assert.equal(T.getTeamLibrary(caio.id).team, null);
  const saved = JSON.parse(fs.readFileSync(path.join(config.paths.data, 'teamlibs.json'), 'utf8'));
  assert.equal(Object.keys(saved.teams).length, 0);
});

test('equipe: uma por vez — criar ou entrar em outra sai da atual', () => {
  const t1 = T.createTeam(ana, 'Um');
  T.joinTeam(bia, t1.team.code);
  const t2 = T.createTeam(bia, 'Dois');
  assert.equal(t2.team.name, 'Dois');
  assert.equal(T.getTeamLibrary(ana.id).team.members, 1, 'Bia saiu da primeira');
  assert.throws(() => T.createTeam(ana, '   '), /nome/);
});

test('equipe: etiquetas e novidades (o que outras pessoas compartilharam)', async () => {
  const { teamNews } = await import('../../shared/motionLibrary.js');
  const t = T.createTeam(ana, 'Etiquetas');
  T.joinTeam(bia, t.team.code);
  const a = T.addTeamItem(ana, 'anim', { name: 'Entrada A', clip, tags: 'Entradas, marca X, entradas' });
  assert.deepEqual(a.anims[0].tags, ['Entradas', 'marca X'], 'sem repetir, sem diferenciar maiúsculas');
  assert.equal(a.anims[0].byMe, true);
  const b = T.addTeamItem(bia, 'motion', { name: 'Chamada', anim: { animIn: 'pop' }, tags: ['Chamadas'] });
  // Ana vê 1 novidade (a da Bia), não a dela
  const seen = b.anims[0].at - 1;
  const forAna = T.getTeamLibrary(ana.id);
  assert.deepEqual(teamNews(forAna, seen), { count: 1, latest: forAna.motions[0] });
  assert.equal(teamNews(forAna, Date.now() + 1).count, 0, 'já viu');
  // etiquetar: quem adicionou ou a dona; a Bia não muda as da Ana
  assert.throws(() => T.setTeamItemTags(bia.id, forAna.anims[0].id, 'x'), /só quem adicionou/);
  assert.deepEqual(T.setTeamItemTags(ana.id, forAna.motions[0].id, 'Chamadas, Vendas').motions[0].tags, ['Chamadas', 'Vendas'], 'a dona etiqueta tudo');
  assert.equal(T.setTeamItemTags(ana.id, forAna.anims[0].id, '').anims[0].tags, undefined, 'vazio tira as etiquetas');
  T.leaveTeam(bia.id);
  T.leaveTeam(ana.id);
});
