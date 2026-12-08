// Coerência do B-roll: o resultado do banco precisa ter a ver com a busca (nome do vídeo no
// Pexels, texto da foto, etiquetas do Pixabay). Antes entrava o primeiro resultado — "mindset
// brain" virava um sol de energia, "working office" um operário de capacete.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pexelsSlug, relevanceScore, rankByRelevance, sortByRelevance } from '../src/pipeline/broll.js';

test('nome do vídeo/foto na URL do Pexels (com ou sem idioma)', () => {
  assert.equal(pexelsSlug('https://www.pexels.com/video/abstract-energy-sun-857134/'), 'abstract energy sun');
  assert.equal(pexelsSlug('https://www.pexels.com/pt-br/video/homem-trabalhando-no-escritorio-3209211/'), 'homem trabalhando no escritorio');
  assert.equal(pexelsSlug('https://www.pexels.com/photo/brain-model-on-table-1234/'), 'brain model on table');
  assert.equal(pexelsSlug(''), '');
});

test('pontua pelas palavras da busca (por radical) e sem descrição não decide', () => {
  assert.equal(relevanceScore('abstract energy sun', 'mindset brain'), 0);
  assert.equal(relevanceScore('brain scan animation', 'mindset brain'), 1);
  assert.equal(relevanceScore('woman working at office desk', 'working office'), 2);
  assert.equal(relevanceScore('man in factory, worker, hard hat', 'working office'), 1, 'work ↔ worker');
  assert.equal(relevanceScore('', 'working office'), null);
  assert.equal(relevanceScore('the free stock video', 'working office'), null, 'só palavras vazias = sem descrição');
});

test('escolhe o mais coerente e tira do banco o que não tem nada a ver', () => {
  const cands = [
    { id: '1', source: 'pexels', kind: 'video', desc: 'abstract energy sun' },
    { id: '2', source: 'pexels', kind: 'video', desc: 'man in factory hard hat worker' },
    { id: '3', source: 'pexels', kind: 'image', desc: 'woman working at office desk' },
    { id: '4', source: 'google', kind: 'image', desc: 'Notícia qualquer' },
    { id: '5', source: 'wikimedia', kind: 'image' },
  ];
  const r = rankByRelevance(cands, 'working office');
  assert.deepEqual(r.map((c) => c.id), ['3', '2', '5', '4'], 'o sol (nada a ver) sai; escritório primeiro; sem descrição antes do que não combina');
  // nenhum do banco combina: fica sem (melhor que imagem aleatória)
  assert.deepEqual(rankByRelevance(cands.slice(0, 2), 'mindset brain'), []);
  // na revisão nada some, só reordena
  assert.deepEqual(sortByRelevance(cands, 'working office').map((c) => c.id), ['3', '2', '5', '1', '4']);
});
