// Põe as cenas geradas no app: JPG em server/assets/elements/biblia e a lista em shared/bibleImages.js.
//   node scripts/biblia/instalar.mjs <pasta dos PNG> [largura]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { createCanvas, loadImage } = createRequire(path.join(root, 'server', 'package.json'))('@napi-rs/canvas');
const [src, width] = process.argv.slice(2);
const dest = path.join(root, 'server', 'assets', 'elements', 'biblia');
fs.mkdirSync(dest, { recursive: true });
for (const f of src ? fs.readdirSync(src).filter((x) => /^[a-z0-9-]+\.png$/.test(x)) : []) {
  const out = path.join(dest, f.replace('.png', '.jpg'));
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs > fs.statSync(path.join(src, f)).mtimeMs) continue;
  const im = await loadImage(path.join(src, f)); // eslint-disable-line no-await-in-loop
  const w = Number(width) || im.width; const h = Math.round((im.height * w) / im.width);
  const c = createCanvas(w, h); c.getContext('2d').drawImage(im, 0, 0, w, h);
  fs.writeFileSync(out, c.toBuffer('image/jpeg', 86));
}
const order = fs.readFileSync(path.join(root, 'scripts', 'biblia', 'cenas.txt'), 'utf8').split('\n').filter((l) => /^[a-z0-9-]+\|/.test(l)).map((l) => l.split('|')[0]);
const have = order.filter((id) => fs.existsSync(path.join(dest, `${id}.jpg`)));
const rows = []; for (let i = 0; i < have.length; i += 12) rows.push(`  ${have.slice(i, i + 12).map((x) => `'${x}'`).join(', ')},`);
fs.writeFileSync(path.join(root, 'shared', 'bibleImages.js'), `// Gerado por scripts/biblia/instalar.mjs: as cenas que existem em server/assets/elements/biblia.\nexport const BIBLE_IMAGES = [\n${rows.join('\n')}\n];\n`);
console.log(`${have.length} de ${order.length} cenas`);
