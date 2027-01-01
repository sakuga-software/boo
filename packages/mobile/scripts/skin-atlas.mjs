// Makes the picture of a skin from its three sheets: `mat.png` (2 x 2 walls), `wall.png` and `prop.png` (3 x 3 sprites).
//   node scripts/skin-atlas.mjs <folder with one folder for each skin>
// It needs ImageMagick and pngquant. `assets/skins/README.md` says where the sheets come from.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SIZE = 1024;
const TILE = 256;
const GAP = 8;
const WALLS = ['wallA', 'wallB', 'roof', 'wallC'];
const SHEETS = {
  wall: ['window', 'opening', 'round', 'door', 'shutters', 'double', 'balcony', 'banner', 'special'],
  prop: ['tree', 'group', 'small', 'flying', 'mast', 'ghost', 'lamp', 'animal', 'hanging'],
};
const HEIGHTS = { tree: 250, flying: 180, mast: 210, banner: 210, balcony: 130 };
const LIGHT = 0.84;

const magick = (...args) => execFileSync('magick', args, { encoding: 'utf8' });
const root = process.argv[2];
const atlases = {};
for (const skin of ['haunted', 'medieval', 'cyberpunk']) {
  const work = mkdtempSync(join(tmpdir(), 'skin-'));
  const parts = [];
  const atlas = {};
  const put = (name, file, x, y, w, h, inset = 0) => {
    parts.push('(', file, ')', '-geometry', `+${x}+${y}`, '-composite');
    atlas[name] = {
      u: (x + inset) / SIZE,
      v: (y + inset) / SIZE,
      w: (w - 2 * inset) / SIZE,
      h: (h - 2 * inset) / SIZE,
      ratio: w / h,
    };
  };
  WALLS.forEach((name, index) => {
    const file = join(work, `${name}.png`);
    const source = join(root, skin, 'mat.png');
    const half = `1016x1016+${(index % 2) * 1024 + 4}+${Math.floor(index / 2) * 1024 + 4}`;
    magick(source, '-crop', half, '+repage', '-colorspace', 'Gray', '-resize', `${TILE}x${TILE}!`, file);
    const mean = Number(magick(file, '-format', '%[fx:mean]', 'info:'));
    // All the walls have the same mean light: the color of a state is the same on each of them.
    magick(file, '-evaluate', 'Multiply', String(LIGHT / mean), '-colorspace', 'sRGB', file);
    put(name, file, index * TILE, 0, TILE, TILE, 2);
  });
  const sprites = Object.entries(SHEETS).flatMap(([sheet, names]) =>
    names.map((name, index) => {
      const file = join(work, `${name}.png`);
      const third = 2048 / 3;
      const crop = `${Math.floor(third)}x${Math.floor(third)}+${Math.round((index % 3) * third)}+${Math.round(Math.floor(index / 3) * third)}`;
      magick(
        ...[
          join(root, skin, `${sheet}.png`),
          '-crop',
          crop,
          '+repage',
          '-channel',
          'A',
          '-level',
          '6%,100%',
          '+channel',
        ],
        ...['-trim', '+repage', '-resize', `240x${HEIGHTS[name] ?? 168}`, file],
      );
      const [w, h] = magick(file, '-format', '%w %h', 'info:').split(' ').map(Number);
      return { name, file, w, h };
    }),
  );
  let [x, y, row] = [GAP, TILE + GAP, 0];
  for (const { name, file, w, h } of sprites.sort((a, b) => b.h - a.h)) {
    if (x + w + GAP > SIZE) [x, y, row] = [GAP, y + row + GAP, 0];
    if (y + h + GAP > SIZE) throw new Error(`${skin}: the sprites do not fit`);
    put(name, file, x, y, w, h);
    x += w + GAP;
    row = Math.max(row, h);
  }
  const out = `assets/skins/${skin}.png`;
  magick('-size', `${SIZE}x${SIZE}`, 'xc:none', ...parts, '-depth', '8', `PNG32:${out}`);
  execFileSync('pngquant', ['--force', '--skip-if-larger', '--quality', '70-95', '--speed', '1', '--output', out, out]);
  magick(join(root, skin, 'sky.png'), '-resize', '900x900', '-quality', '82', `assets/skins/${skin}-sky.jpg`);
  atlases[skin] = atlas;
  rmSync(work, { recursive: true });
}
writeFileSync(
  'src/features/block/cubes/atlases.json',
  `${JSON.stringify(atlases, (_, value) => (typeof value === 'number' ? Number(value.toFixed(5)) : value), 2)}\n`,
);
