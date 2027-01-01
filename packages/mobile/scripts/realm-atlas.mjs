// Makes the pictures of a painted world from its sheets, and the places of the pictures.
//   node scripts/realm-atlas.mjs <folder with one folder for each world> <world>
// It needs ImageMagick and pngquant. `assets/realms/README.md` says where the sheets come from.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const WIDTH = 2048;
const TILE = 512;
const GAP = 10;

/**
 * `walls`: the sheet, the column, the row, the part to cut on each side, and the mean light of a grey one.
 * `sheets`: the columns, the rows, and the largest side of each picture in pixels. 0: no picture there.
 * `shift`: for a picture that goes over its part of the sheet, how many pixels to add on its left and on its right.
 * `sky`: the part of a sheet for each picture, and its width.
 */
/** The sheets of these worlds have the same places. */
const WALLS = [
  ['matA', 0, 0, 6, 0.92],
  ['matA', 1, 0, 6, 0.86],
  ['matA', 0, 1, 6, 0.84],
  ['matA', 1, 1, 30, 0.86],
  ['matB', 0, 0, 6],
  ['matB', 1, 0, 6],
  ['matB', 0, 1, 6],
  ['matB', 1, 1, 6],
];
const BOO = [3, 2, { booLamp: 360, booCalm: 300, booSleep: 300, booRain: 360, booMask: 320, booWork: 320 }];
const SKY = {
  peak: ['far', '2720x930+0+0', 1100],
  hills: ['far', '2720x600+0+930', 2030],
  cumA: ['cloud', '1024x1010+0+0', 480],
  cumB: ['cloud', '1024x1010+1024+0', 480],
  bankA: ['cloud', '1024x580+0+1015', 620],
  bankB: ['cloud', '1024x580+1024+1015', 620],
  mistA: ['cloud', '1024x448+0+1600', 620],
  mistB: ['cloud', '1024x448+1024+1600', 620],
};
const HEIGHTS = { atlas: 2048, sky: 2048 };

const WORLDS = {
  haunted: {
    walls: WALLS,
    sheets: {
      // prettier-ignore
      face: [3, 3, { gothic: 300, sash: 290, rose: 300, door: 340, boarded: 290, wide: 400, lancet: 300, shut: 260, green: 320 }],
      // prettier-ignore
      prop: [3, 3, { lantern: 260, graves: 300, pumpkins: 300, bat: 260, cat: 260, raven: 240, candles: 280, mushrooms: 280, gargoyle: 300 }],
      // prettier-ignore
      tree: [3, 3, { puffA: 320, puffB: 320, puffC: 180, fir: 320, ivy: 300, bramble: 260, deadA: 440, deadB: 420, grass: 240 }],
      boo: BOO,
    },
    shift: { booLamp: [0, 70], booCalm: [-70, 0], booRain: [0, 70], booMask: [-80, 0] },
    sky: SKY,
    heights: HEIGHTS,
  },
  medieval: {
    walls: WALLS,
    sheets: {
      // prettier-ignore
      face: [3, 3, { arch: 300, cross: 290, rose: 290, door: 340, open: 360, wide: 400, slit: 260, shut: 260, flower: 320 }],
      // prettier-ignore
      prop: [3, 3, { lantern: 260, well: 320, rocks: 260, dove: 260, sheep: 260, barrels: 260, hollyhock: 280, hay: 280, stall: 340 }],
      // prettier-ignore
      tree: [3, 3, { puffA: 360, puffB: 360, puffC: 220, poplar: 340, apples: 320, bush: 240, oak: 420, appleTrunk: 380, grass: 240 }],
      boo: BOO,
    },
    sky: SKY,
    heights: HEIGHTS,
  },
  cyberpunk: {
    walls: WALLS,
    sheets: {
      // prettier-ignore
      face: [3, 3, { blinds: 320, neon: 290, port: 290, door: 360, cooler: 320, wide: 400, strip: 260, shut: 280, plants: 290 }],
      // prettier-ignore
      prop: [3, 3, { lantern: 260, vending: 280, crates: 280, whale: 400, cat: 260, car: 360, mast: 340, dish: 300, cart: 340 }],
      // prettier-ignore
      tree: [3, 3, { puffA: 360, puffB: 360, puffC: 220, palm: 360, cables: 260, bush: 240, trunk: 420, palmTrunk: 300, planter: 220 }],
      boo: BOO,
    },
    alpha: { whale: '30%,90%', lantern: '20%,97%' },
    shift: { booLamp: [0, 20], booCalm: [-30, 0], booRain: [0, 85], booMask: [-90, 0], palmTrunk: [-70, 0] },
    sky: SKY,
    heights: HEIGHTS,
  },
  japan: {
    walls: [
      ['matA', 0, 0, 6, 0.92],
      ['matA', 1, 0, 6, 0.84],
      ['matA', 0, 1, 2, 0.84],
      ['matA', 1, 1, 60, 0.84],
      ['matB', 0, 0, 6],
      ['matB', 1, 0, 6],
      ['matB', 0, 1, 6],
      ['matB', 1, 1, 6],
    ],
    sheets: {
      face: [
        3,
        3,
        { shoji: 300, koshi: 300, moon: 300, door: 340, blind: 290, wide: 420, star: 290, shut: 260, flower: 320 },
      ],
      prop: [
        3,
        3,
        { lantern: 240, toro: 300, rocks: 260, koi: 300, fox: 260, crane: 300, bamboo: 380, iris: 260, sake: 230 },
      ],
      tree: [
        3,
        3,
        { puffA: 360, puffB: 360, puffC: 220, pine: 360, maple: 340, bush: 260, trunk: 420, pineTrunk: 420, fern: 200 },
      ],
      boo: [3, 2, { booLamp: 360, booCalm: 300, booSleep: 300, booRain: 360, booMask: 300, booWork: 320 }],
    },
    shift: { booLamp: [0, 60], booCalm: [-60, 0] },
    sky: {
      fuji: ['far', '2720x800+0+0', 1400],
      hills: ['far', '2720x730+0+800', 2030],
      cumA: ['cloud', '1024x930+0+0', 460],
      cumB: ['cloud', '1024x930+1024+0', 460],
      bankA: ['cloud', '1024x560+0+940', 620],
      bankB: ['cloud', '1024x560+1024+940', 620],
      mistA: ['cloud', '1024x520+0+1520', 620],
      mistB: ['cloud', '1024x520+1024+1520', 620],
    },
    heights: { atlas: 2048, sky: 1500 },
  },
};

const [root, name] = process.argv.slice(2);
const world = WORLDS[name];
if (!root || !world) throw new Error(`Give the folder and the world: ${Object.keys(WORLDS).join(', ')}`);
const magick = (...args) => execFileSync('magick', args, { encoding: 'utf8' });
const work = mkdtempSync(join(tmpdir(), 'realm-'));
const out = `assets/realms/${name}`;
mkdirSync(out, { recursive: true });

const squares = world.walls.map(([sheet, column, row, inset, light], index) => {
  const file = join(work, `wall-${index}.png`);
  const size = 1024 - 2 * inset;
  const crop = `${size}x${size}+${column * 1024 + inset}+${row * 1024 + inset}`;
  const grey = light ? ['-colorspace', 'Gray'] : [];
  magick(join(root, name, `${sheet}.png`), '-crop', crop, '+repage', ...grey, '-resize', `${TILE}x${TILE}!`, file);
  if (light) {
    const mean = Number(magick(file, '-format', '%[fx:mean]', 'info:'));
    // The grey walls have the same mean light: the color of a state is the same on each of them.
    magick(file, '-evaluate', 'Multiply', String(light / mean), '-colorspace', 'sRGB', file);
  }
  return file;
});
magick(...squares, '-append', '-quality', '86', `${out}/walls.jpg`);

function cut(picture, sheet, crop, size) {
  // A picture of light has a large soft edge, which the chip would cut at a visible line.
  const file = join(work, `${picture}.png`);
  const alpha = ['-channel', 'A', '-level', world.alpha?.[picture] ?? '5%,97%', '+channel'];
  magick(
    join(root, name, `${sheet}.png`),
    '-crop',
    crop,
    '+repage',
    ...alpha,
    '-trim',
    '+repage',
    '-resize',
    size,
    file,
  );
  const [width, height] = magick(file, '-format', '%w %h', 'info:').split(' ').map(Number);
  return { picture, file, width, height };
}

/** Puts the pictures in rows, the highest first, then multiplies their colors by their alpha. */
function pack(pictures, file, height) {
  const places = {};
  const parts = [];
  let [x, y, row] = [8, 8, 0];
  for (const { picture, file: source, width, height: high } of pictures.sort((a, b) => b.height - a.height)) {
    if (x + width + 8 > WIDTH) [x, y, row] = [8, y + row + GAP, 0];
    if (y + high + 8 > height) throw new Error(`${name}: ${picture} does not fit`);
    parts.push('(', source, ')', '-geometry', `+${x}+${y}`, '-composite');
    places[picture] = [x / WIDTH, y / height, width / WIDTH, high / height, width / high].map((value) =>
      Number(value.toFixed(5)),
    );
    x += width + GAP;
    row = Math.max(row, high);
  }
  const flat = join(work, 'flat.png');
  magick('-size', `${WIDTH}x${height}`, 'xc:none', ...parts, '-depth', '8', `PNG32:${flat}`);
  const alpha = ['(', '-clone', '0', '-alpha', 'extract', ')'];
  const color = ['(', '-clone', '0', '-alpha', 'off', '-clone', '1', '-compose', 'Multiply', '-composite', ')'];
  const merge = ['-delete', '0', '+swap', '-alpha', 'off', '-compose', 'CopyOpacity', '-composite'];
  magick(flat, ...alpha, ...color, ...merge, `PNG32:${out}/${file}`);
  const files = ['--output', `${out}/${file}`, `${out}/${file}`];
  execFileSync('pngquant', ['--force', '--quality', '70-96', '--speed', '1', ...files]);
  return places;
}

const sprites = Object.entries(world.sheets).flatMap(([sheet, [columns, rows, sizes]]) =>
  Object.entries(sizes).flatMap(([picture, size], index) => {
    if (size === 0) return [];
    const [width, height] = [Math.floor(2048 / columns), Math.floor(2048 / rows)];
    const [before, after] = world.shift?.[picture] ?? [0, 0];
    const left = Math.round((index % columns) * (2048 / columns)) - before;
    const top = Math.round(Math.floor(index / columns) * (2048 / rows));
    return [cut(picture, sheet, `${width + before + after}x${height}+${left}+${top}`, `${size}x${size}`)];
  }),
);
const far = Object.entries(world.sky).map(([picture, [sheet, crop, width]]) => cut(picture, sheet, crop, `${width}x`));
const atlas = {
  pictures: pack(sprites, 'atlas.png', world.heights.atlas),
  sky: pack(far, 'sky.png', world.heights.sky),
};
writeFileSync(`src/features/block/realm/${name}/atlas.json`, `${JSON.stringify(atlas, null, 2)}\n`);
rmSync(work, { recursive: true });
