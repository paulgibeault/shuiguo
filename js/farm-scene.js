// The mountainside: everything behind and around the plants.
//
// Sibling of js/scene.js and the same contract — a 2D context in, nothing
// global touched, everything static precomputed at module load, a handful of
// gently animated elements and all of them off under reduced motion. Tests
// under node against a stub.
//
// The picture is central Taiwan seen from the road below: stone-walled terraces
// stacked up a tall slope, a stream cascading down across them in little
// falls, the farmhouse and its red-tiled roof at the foot, fog lying where the
// valley gives way to the hillside and the hillside to the ridge, and three
// ranges of mountains behind. Light theme is a clear morning; dark is evening,
// lit by the same paper lanterns the stall hangs — the market and the farm are
// one place at two hours of the day.
//
// The world is TALL (js/farm-layout.js owns every number about where things
// are; this file only draws to them) and the host scrolls a window up and down
// it, so the painters that cover the whole height take an optional
// `view = { top, bottom }` in world y and skip what is off screen. Leave it out
// and they paint the lot — which is what the tests do.
//
// Budget: everything that shares a colour is batched into ONE path and filled
// once — a wall is forty stones but five fills — and every gradient is built
// once per context and reused, mostly at a translated origin so one gradient
// serves every terrace.

import { MAX_TERRACES, FRUITS, radiusOf } from './constants.js';
import { paintFruit } from './fruit-art.js';
import {
  LAYOUT, worldHeight, groundYOf, groundYAt, tileGeom, streamCrossing, tilesBeforeStream,
  streamXAt, streamRightAt, streamCenterAt, streamWAt, forSaleBox, terracePriceBox, SHELF_H,
} from './farm-layout.js';
import { altitudeOf } from './terrain.js';

export { forSaleBox, terracePriceBox };

// Timings and sizes that are about the ART rather than about where things are.
export const FARM_ART = {
  fogDriftMs: 26000, fogDrift: 16,
  shimmerMs: 2600,
  cloudMs: 240000,                       // one lap of the sky: you notice it, you do not watch it
  signSwayMs: 4200, signSway: 0.026,     // radians about the posts: a breeze, not a pendulum
  lanternPool: 96,
  // the lowest terrace of each altitude band carries a marker post
  bandStarts: [0, 3, 7],
  bandNames: { low: '谷地', mid: '山腰', high: '高山' },
};

export const FARM_THEMES = {
  light: {
    id: 'light',
    sky: ['#a9d6ee', '#fdf1d6'],          // device letterbox: clear morning, warm at the horizon
    skyWorld: ['#8fcbec', '#cbe8f3', '#fff3da'],
    sun: '#fff6d2', sunGlow: ['rgba(255, 244, 200, 0.75)', 'rgba(255, 244, 200, 0)'],
    moon: null, moonShade: null, star: null,
    cloud: '#ffffff', cloudShade: '#dcebf3',
    bird: 'rgba(70, 86, 104, 0.55)',
    // far → near; each fades into the haze at its foot
    ridges: ['#b4cde0', '#93b8c4', '#7ba693'],
    ridgeHaze: '#eef4ee',
    ridgeLight: 'rgba(255, 255, 255, 0.28)',
    hillHigh: '#7fae86', hillMid: '#8cbb68', hillLow: '#9cc25e',
    bankShadow: ['rgba(38, 70, 40, 0.26)', 'rgba(38, 70, 40, 0)'],
    patchLight: 'rgba(214, 240, 150, 0.26)', patchDark: 'rgba(60, 110, 50, 0.12)',
    shrub: '#5d9446', shrubLight: '#86bd5a',
    tree: '#4e8a4c', treeLight: '#74b25c', trunk: '#7a5a3c',
    bamboo: '#6f9e44', bambooLeaf: '#8fbf52',
    rock: '#c4bcab', rockDark: '#978e7e',
    soil: '#93693f', soilDark: '#6d4c2d', soilLight: '#b08556',
    stone: '#cdbfa5', stoneAlt: '#bfb197', stoneLight: '#e6dcc6', stoneShade: 'rgba(90, 74, 52, 0.30)',
    mortar: '#8a7d68', moss: '#86ac54',
    wallUnowned: 'rgba(60, 64, 40, 0.22)',
    grass: '#93c45c', grassDark: '#6f9f45',
    weeds: '#7d9f52', weedsTall: '#a3c46c', overgrown: '#78a04c',
    flowers: ['#f5a9bd', '#fff1a0', '#c8b5ee'],
    // the altitude bands, tinted over each terrace: warm valley, cool ridge
    tint: { low: 'rgba(255, 196, 110, 0.10)', mid: null, high: 'rgba(120, 165, 220, 0.14)' },
    fog: ['rgba(255, 253, 246, 0)', 'rgba(255, 253, 246, 0.5)'],
    stream: '#8ccbe3', streamDark: '#5d9fc0', streamLight: '#c8ecf6',
    foam: 'rgba(255, 255, 255, 0.85)', shimmer: 'rgba(255, 255, 255, 0.7)',
    bank: '#9a8a6e',
    // the lake far up in the saddle: muted toward the ridges' haze
    lake: '#9ccbde', lakeDeep: '#7aaec4', lakeFar: '#c3e0e8', lakeSheen: 'rgba(255, 255, 255, 0.75)',
    lakeShore: '#7fa48e', reed: 'rgba(92, 122, 96, 0.7)',
    poolDeep: '#4e8fb0',
    pipe: '#7f8c94', pipeLight: '#b8c4ca',
    road: '#d6b98a', roadDark: '#b8966a', roadEdge: '#a7865c',
    house: '#f8f3e8', houseShade: '#ddd3c1',
    roof: '#c9573f', roofDark: '#9a3d2d', roofLight: '#e07a5d',
    door: '#7a4e30', window: '#6f8fa6', couplet: '#d23c50',
    crate: '#c9a06a', crateDark: '#94703f', fruit: '#f39a3a', fruitAlt: '#e8c23a',
    awning: ['#d23c50', '#f7e3c0'],       // the stall's own stripes, rolled up on the cart
    cat: '#8a8178',
    smoke: 'rgba(255, 255, 255, 0.55)',
    sign: '#dcbc8c', signDark: '#b8935e', signEdge: '#8a6742', signInk: '#8a2436',
    noteInk: 'rgba(90, 70, 50, 0.72)',
    text: '#5a4632',
    lantern: null,                        // morning: the lanterns are unlit
    lanternGlow: null,
    signGlow: null,                       // …and nothing needs lighting
    firefly: null,                        // …and nothing is out yet
  },
  // Dusk, and the same evening the stall is open in — which means WARM. The
  // first version of this table was a night table: near-black greens, cold blue
  // fog, and a mountainside that read as a void with nothing to do on it. Every
  // colour here has been walked a step toward the lantern it is standing under.
  dark: {
    id: 'dark',
    sky: ['#2c2550', '#6d4552'],          // dusk over the ridge, sunset at the horizon
    skyWorld: ['#29224e', '#5a3c63', '#b3675c'],
    sun: null, sunGlow: ['rgba(255, 230, 190, 0.30)', 'rgba(255, 230, 190, 0)'],
    moon: '#fbebc8', moonShade: 'rgba(120, 90, 120, 0.35)', star: '#fff4d8',
    cloud: '#86607a', cloudShade: '#5e4466',
    bird: null,
    ridges: ['#6d5784', '#524569', '#40394f'],
    ridgeHaze: '#a2625e',
    ridgeLight: 'rgba(255, 200, 170, 0.10)',
    hillHigh: '#44585e', hillMid: '#4b6449', hillLow: '#58694a',
    bankShadow: ['rgba(20, 14, 20, 0.34)', 'rgba(20, 14, 20, 0)'],
    patchLight: 'rgba(240, 200, 130, 0.10)', patchDark: 'rgba(30, 20, 20, 0.14)',
    shrub: '#3a4a2e', shrubLight: '#56663c',
    tree: '#33432f', treeLight: '#4f5f3a', trunk: '#4a3626',
    bamboo: '#4a5a32', bambooLeaf: '#61733e',
    rock: '#7a6e5e', rockDark: '#544b40',
    soil: '#5e4630', soilDark: '#3f2e1e', soilLight: '#76593b',
    stone: '#7a6a55', stoneAlt: '#6c5d4a', stoneLight: '#958267', stoneShade: 'rgba(20, 12, 8, 0.34)',
    mortar: '#3d3328', moss: '#56653a',
    wallUnowned: 'rgba(20, 16, 24, 0.28)',
    grass: '#5e7040', grassDark: '#46552f',
    weeds: '#4f5e36', weedsTall: '#667645', overgrown: '#46552f',
    flowers: ['#d98a9e', '#f0d890', '#a898d0'],
    tint: { low: 'rgba(255, 170, 90, 0.10)', mid: null, high: 'rgba(110, 120, 200, 0.14)' },
    // A thin warm haze rather than a cold band: evening air over turned earth,
    // not weather.
    fog: ['rgba(228, 202, 186, 0)', 'rgba(228, 202, 186, 0.16)'],
    stream: '#3f6178', streamDark: '#2a4356', streamLight: '#6d8fa6',
    foam: 'rgba(230, 236, 255, 0.55)', shimmer: 'rgba(255, 214, 160, 0.45)',
    bank: '#4f4334',
    // …and at dusk the lake holds the last of the sunset
    lake: '#a06a76', lakeDeep: '#71506c', lakeFar: '#c48a7c', lakeSheen: 'rgba(255, 214, 180, 0.5)',
    lakeShore: '#504c5f', reed: 'rgba(36, 32, 44, 0.6)',
    poolDeep: '#223748',
    pipe: '#5a5f62', pipeLight: '#848a8c',
    road: '#7d6448', roadDark: '#634d36', roadEdge: '#54412d',
    house: '#d9cdb8', houseShade: '#a99c88',
    roof: '#8e3a2e', roofDark: '#62271f', roofLight: '#a8503e',
    door: '#3e2a1c', window: '#ffc874', couplet: '#c23a48',
    crate: '#7a5e3e', crateDark: '#54402a', fruit: '#e08a38', fruitAlt: '#d0aa3a',
    awning: ['#8e2233', '#c9b18c'],
    cat: '#4a443e',
    smoke: 'rgba(230, 210, 200, 0.30)',
    sign: '#7a6040', signDark: '#5e4930', signEdge: '#3a2c1c', signInk: '#ef6478',
    noteInk: 'rgba(232, 220, 200, 0.70)',
    text: '#e8dcc8',
    lantern: '#ffb45a',                   // evening: lanterns by the house and the bridge
    lanternGlow: ['rgba(255, 190, 110, 0.34)', 'rgba(255, 178, 96, 0.13)', 'rgba(255, 190, 110, 0)'],
    // …and one over the sign, so the only writing on the mountain is the one
    // thing dusk cannot swallow. Inner stop then transparent, same shape as the
    // lantern pools.
    signGlow: ['rgba(255, 190, 110, 0.34)', 'rgba(255, 190, 110, 0)'],
    firefly: '#ffe08a',                   // …and the evening has something living in it
  },
};

export function farmThemeOf(settings) {
  return FARM_THEMES[settings && settings.theme === 'dark' ? 'dark' : 'light'];
}

// ── world facts this file keeps asking for ────────────────────────────────

const W = LAYOUT.width;
const H = worldHeight();
const TOP_G = groundYOf(MAX_TERRACES - 1);
const BOTTOM_WALL = groundYOf(0) + LAYOUT.wallH;   // nominal: the real foot wanders
const SPAN_L = -40, SPAN_R = W + 40;       // horizontal reach of "everything"
const ROAD_Y = H - 46;                     // top edge of the road
const ROAD_H = 26;

// The hill's crest above the top terrace: a dome right of centre and a lower
// shoulder on the left, with a saddle between them right above the head of
// the stream — the fold the lake sits in.
function crestY(x) {
  const g = (t) => Math.exp(-t * t);
  return TOP_G - 34 - 54 * g((x - 240) / 130) - 34 * g((x + 10) / 60);
}

function inView(view, y0, y1) {
  return !view || (y1 >= view.top && y0 <= view.bottom);
}

// ── precomputed static geometry ────────────────────────────────────────────

function lcg(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// Three ranges behind the farm, built once. Per-frame noise would make the
// mountains crawl, which is the one thing mountains must never do.
function ridge(seed, base, amp, step, wobble) {
  const rnd = lcg(seed);
  const pts = [];
  for (let x = SPAN_L - 20; x <= SPAN_R + 20; x += step) {
    pts.push({ x, y: base - rnd() * amp - Math.sin(x / wobble + seed) * amp * 0.6 });
  }
  return pts;
}
const RIDGES = [
  { pts: ridge(7717, 84, 50, 30, 70), foot: 200 },
  { pts: ridge(3391, 112, 40, 24, 55), foot: 220 },
  { pts: ridge(5113, 138, 30, 16, 38), foot: 240 },
];
// The lake the stream comes out of: small, flat and far off, in the saddle of
// the crest, half hidden by the near slope. Seen from the road it is a sliver
// of sky lying in the hills.
const LAKE = (() => {
  const y = crestY(streamCenterAt(TOP_G - 52)) - 8;
  const x = streamCenterAt(y + 6);
  const rnd = lcg(6061);
  return {
    x, y, rx: 50, ry: 10,
    reeds: Array.from({ length: 16 }, (_, k) => {
      const side = k < 8 ? -1 : 1;
      return { x: x + side * (30 + rnd() * 22), h: 3 + rnd() * 5, lean: (rnd() - 0.5) * 2.5 };
    }),
    rocks: [[x - 40, y + 1.5, 2.6], [x + 37, y + 0.5, 3], [x + 44, y + 2, 2]],
    shore: Array.from({ length: 9 }, (_, k) => ({ x: x - 84 + k * 21, y: y - 11 - Math.sin(k / 8 * Math.PI) * 9 - rnd() * 3 })),
  };
})();

const CREST = (() => {
  const pts = [];
  for (let x = SPAN_L; x <= SPAN_R; x += 20) pts.push({ x, y: crestY(x) });
  return pts;
})();

// ── the shelves, along their contours ──────────────────────────────────────
//
// Every shelf follows its own ground line (farm-layout's groundYAt), which
// bows and tilts, and has its own ends: it starts against the stream's bank
// and runs out into the hillside at its own length. All of that is fixed, so
// it is all worked out here, once: the contour sampled every few units, the
// stones laid along it course by course, the grass lip, the weeds.

const STEP = 6;
const WALL_STONE_H = [7.6, 7.2, 7.2];

function sample(i, from, to) {
  const pts = [];
  for (let x = from; x < to; x += STEP) pts.push({ x, y: groundYAt(i, x) });
  pts.push({ x: to, y: groundYAt(i, to) });
  return pts;
}

// Where the stream crosses a shelf: the water's banks sampled from just above
// the shelf's earth down to the foot of its wall, split at the ground line into
// the run over the shelf and the fall down the wall face; and the plunge pool
// the fall lands in, on the slope below.
function crossingOf(i, c) {
  const gy = c.y, top = gy - SHELF_H - 6, foot = gy + LAYOUT.wallH;   // even steps from top land on gy
  const banks = [];
  for (let y = top; y <= foot + 2.01; y += 2) banks.push({ y, l: streamXAt(y), r: streamRightAt(y) });
  const at = (y) => banks.reduce((b, p) => (Math.abs(p.y - y) < Math.abs(b.y - y) ? p : b));
  const lip = at(gy), base = at(foot);
  const rnd = lcg(3700 + i * 11);

  // The plunge pool where the fall lands: on the slope below the wall, the
  // stream simply spreading out and deepening — wider than it is long, its
  // top tucked under the foot of the fall, the run carrying on out of its
  // downhill side. No rim: its edge is the stream's own colour.
  const w = streamWAt(foot + 8);
  const halfW = 0.82 * w;
  const halfH = halfW * 0.62;
  const cy = foot + halfH * 0.85;
  const cx = streamCenterAt(cy);
  const phase = rnd() * 6.28;
  const unit = [];
  for (let k = 0; k < 22; k++) {
    const a = (k / 22) * Math.PI * 2;
    const wob = 1 + 0.06 * Math.sin(3 * a + phase) + 0.035 * Math.sin(5 * a - phase * 1.7);
    unit.push({ x: Math.cos(a) * wob, y: Math.sin(a) * wob });
  }
  // a loose pebble on each outer flank — never across the way in or out
  const flank = [[cx - halfW * 1.1, cy + (rnd() - 0.3) * halfH * 0.5, 2.2 + rnd()], [cx + halfW * 1.1, cy + (rnd() - 0.3) * halfH * 0.5, 2.4 + rnd()]];
  // white water where the fall lands, scattered rather than in a line
  const splash = Array.from({ length: 6 }, () => ({
    x: base.l + 2 + rnd() * (base.r - base.l - 4), y: foot + 0.5 + rnd() * halfH * 0.55, r: 1.4 + rnd() * 1.8,
  }));
  return { gy, top, foot, banks, lip, base, pool: { cx, cy, halfW, halfH, unit, flank, splash } };
}

// The plunge pool at the foot of terrace i's fall, for anything that must keep
// out of it: its box in world units.
export function streamPool(i) {
  const p = (SHELVES[i] || SHELVES[0]).cross.pool;
  const wob = 1.1;
  return { x: p.cx - p.halfW * wob, w: p.halfW * 2 * wob, top: p.cy - p.halfH * wob, bottom: p.cy + p.halfH * wob, cx: p.cx, cy: p.cy };
}

const SHELVES = Array.from({ length: MAX_TERRACES }, (_, i) => {
  // every shelf runs edge to edge — and a little past, into any letterbox
  const L = SPAN_L, R = SPAN_R;
  const top = sample(i, L, R);
  const cross = streamCrossing(i);
  const wet = (x, pad) => x > cross.lo - pad && x < cross.hi + pad;
  const rndB = lcg(1900 + i * 37);
  // the foot of the wall wanders a little: dry stone, not a ruler
  const bottom = top.map((p) => ({ x: p.x, y: p.y + LAYOUT.wallH + (rndB() - 0.5) * 1.6 }));
  const yL = top[0].y, yR = top[top.length - 1].y;

  // stones: three courses laid ALONG the contour, each skewed to it
  const rnd = lcg(1300 + i * 97);
  const stones = [];
  let off = 0.6;
  WALL_STONE_H.forEach((rh, row) => {
    let x = L - 4 - row * 3 - rnd() * 4;
    while (x < R + 4) {
      const w = 13 + rnd() * 17;
      stones.push({
        x, w, h: rh - 1.1,
        yl: groundYAt(i, x) + off, yr: groundYAt(i, x + w) + off,
        alt: rnd() < 0.42, moss: row === 0 && rnd() < 0.22,
      });
      x += w + 1.2;
    }
    off += rh;
  });

  // the grassy lip hanging over the wall top
  const rndL = lcg(2100 + i * 53);
  const lip = [];
  for (let x = L; x < R; x += 5 + rndL() * 5) lip.push({ x, y: groundYAt(i, x), d: 1.5 + rndL() * 3.2 });
  lip.push({ x: R, y: yR, d: 0 });

  // what an unbought shelf has gone to: tall grass, wildflowers, a bush or two
  const rndO = lcg(4400 + i * 31);
  // — across the whole shelf, but never standing in the water
  const a = 0, span = W;
  const at = (x, dy) => groundYAt(i, x) - SHELF_H - dy;
  const blades = Array.from({ length: 52 }, () => {
    const x = a + rndO() * span;
    return { x, y: at(x, 0), h: 8 + rndO() * 16, lean: (rndO() - 0.5) * 9, tall: rndO() < 0.45 };
  }).filter((b) => !wet(b.x, 3));
  const flowers = Array.from({ length: 16 }, () => {
    const x = a + 4 + rndO() * (span - 8);
    return { x, y: at(x, 6 + rndO() * 16), r: 1.3 + rndO() * 1.1, c: Math.floor(rndO() * 3) };
  }).filter((f) => !wet(f.x, 4));
  const bushes = Array.from({ length: 2 }, (__, k) => {
    const x = cross.hi + 30 + (W - cross.hi - 60) * (0.1 + k * 0.6 + rndO() * 0.2);
    return { x, y: at(x, 0), r: 9 + rndO() * 5 };
  });

  return { i, L, R, offEdge: true, top, bottom, yL, yR, stones, lip, blades, flowers, bushes, cross: crossingOf(i, cross) };
});

// The outline of a shelf body from `up` above its ground line down to its
// wall's foot, edge to edge. One path, used for the mortar, the clip and the
// tint.
function shelfBody(ctx, sh, up) {
  const { top, bottom } = sh;
  ctx.moveTo(top[0].x, top[0].y - up);
  for (const p of top) ctx.lineTo(p.x, p.y - up);
  for (let k = bottom.length - 1; k >= 0; k--) ctx.lineTo(bottom[k].x, bottom[k].y);
  ctx.closePath();
}

// A stone skewed to the contour: its top edge runs yl→yr, its bottom h below.
function skewStone(ctx, x, w, yl, yr, h, r) {
  const yt = (px) => yl + (yr - yl) * (px - x) / w;
  ctx.moveTo(x + r, yt(x + r));
  ctx.lineTo(x + w - r, yt(x + w - r));
  ctx.quadraticCurveTo(x + w, yr, x + w, yr + r);
  ctx.lineTo(x + w, yr + h - r);
  ctx.quadraticCurveTo(x + w, yr + h, x + w - r, yt(x + w - r) + h);
  ctx.lineTo(x + r, yt(x + r) + h);
  ctx.quadraticCurveTo(x, yl + h, x, yl + h - r);
  ctx.lineTo(x, yl + r);
  ctx.quadraticCurveTo(x, yl, x + r, yt(x + r));
  ctx.closePath();
}

// Stroke-ready polyline along a shelf's contour, `dy` below it, from x0 to x1.
function alongContour(ctx, sh, dy, x0 = -Infinity, x1 = Infinity) {
  let started = false;
  for (const p of sh.top) {
    if (p.x < x0 || p.x > x1) continue;
    if (!started) { ctx.moveTo(p.x, p.y + dy); started = true; } else ctx.lineTo(p.x, p.y + dy);
  }
}

// The bank behind each shelf: a few soft patches of lighter and darker grass,
// so the slope has a texture rather than a colour.
const PATCHES = Array.from({ length: MAX_TERRACES }, (_, i) => {
  const rnd = lcg(5100 + i * 71);
  return Array.from({ length: 7 }, () => ({
    x: LAYOUT.left + rnd() * (W - LAYOUT.left), y: 20 + rnd() * 54, rx: 20 + rnd() * 34, ry: 2.5 + rnd() * 3.5, light: rnd() < 0.55,
  }));
});

// Framing on the right-hand edge, outside the shelves: a tree or a clump of
// bamboo per band, alternating, half off the world so they read as "the
// hillside carries on" rather than as things planted on the farm.
const FRAMING = Array.from({ length: MAX_TERRACES }, (_, i) => {
  const rnd = lcg(6200 + i * 13);
  if (i % 2 === 0) {
    return { kind: 'bamboo', culms: Array.from({ length: 4 }, (__, k) => ({ x: W - 6 + k * 6 + rnd() * 3, h: 58 + rnd() * 26, lean: 2 + rnd() * 5 })) };
  }
  return { kind: 'tree', x: W + 2 + rnd() * 6, r: 20 + rnd() * 6 };
});

// The crest: a row of rounded trees and tea bushes along the top of the hill.
const CREST_TREES = (() => {
  const rnd = lcg(7311);
  const out = [];
  for (let x = SPAN_L + 10; x < SPAN_R; x += 22 + rnd() * 26) {
    const r = 9 + rnd() * 9;
    if (Math.abs(x - LAKE.x) < LAKE.rx + 4) continue;    // keep the saddle open
    out.push({ x, r, y: crestY(x) + 4 });
  }
  return out;
})();

// The stream, sampled once: both banks every few units from the spring to the
// bottom of the world, so a frame walks an array rather than the meander.
const STREAM_TOP = crestY(LAKE.x) - 1;          // it leaves the lake at the saddle
const BANK_STEP = 3;          // dense enough that the banks follow every swell
const BANKS = (() => {
  const out = [];
  for (let y = STREAM_TOP; y < H + 10 + BANK_STEP; y += BANK_STEP) out.push({ y, l: streamXAt(y), r: streamRightAt(y) });
  return out;
})();

// Pebbles along both banks, wherever the banks happen to be.
const PEBBLES = (() => {
  const rnd = lcg(8800);
  const out = [];
  const pools = SHELVES.map((sh) => sh.cross.pool);
  // never in a plunge pool, nor in the run just below one
  const inPool = (x, y) => pools.some((p) => ((x - p.cx) / (p.halfW + 4)) ** 2 + ((y - p.cy) / (p.halfH + 10)) ** 2 < 1);
  for (let y = STREAM_TOP + 20; y < H; y += 12 + rnd() * 18) {
    const side = rnd() < 0.5;
    const x = side ? streamRightAt(y) + 1.5 : streamXAt(y) - 1.5;
    const r = 1.8 + rnd() * 2.2;
    if (!inPool(x, y)) out.push({ y, x, r });
  }
  return out;
})();

// Still ripples on the water: there with or without motion.
const RIPPLES = (() => {
  const rnd = lcg(9901);
  const out = [];
  for (let y = STREAM_TOP + 16; y < H; y += 22 + rnd() * 18) {
    out.push({ y, x: streamXAt(y) + streamWAt(y) * (0.2 + rnd() * 0.45), len: 4 + rnd() * 6 });
  }
  return out;
})();

const STARS = (() => {
  const rnd = lcg(3003);
  return Array.from({ length: 26 }, (_, k) => ({ x: rnd() * W, y: 6 + rnd() * 150, r: 0.5 + rnd() * 0.9, g: k % 3 }));
})();

const CLOUDS = [
  { x: 40, y: 44, s: 1.0, lobes: [[0, 0, 13], [14, -6, 15], [30, -1, 12], [44, 3, 8], [-12, 4, 8]] },
  { x: 230, y: 92, s: 0.75, lobes: [[0, 0, 12], [14, -7, 14], [28, 0, 11], [-11, 3, 7]] },
  { x: 150, y: 18, s: 0.55, lobes: [[0, 0, 11], [13, -5, 12], [25, 1, 9]] },
];

// Fireflies, spread up the whole mountain. Each one is a closed-form Lissajous
// loop off its own period and phase, so nothing is simulated, nothing
// accumulates, and a dropped frame cannot leave one stranded.
const FIREFLIES = (() => {
  const rnd = lcg(8123);
  return Array.from({ length: 18 }, () => ({
    x: 50 + rnd() * (W - 90),
    y: TOP_G - 40 + rnd() * (BOTTOM_WALL + 60 - TOP_G),
    rx: 16 + rnd() * 30, ry: 10 + rnd() * 22,
    ms: 9000 + rnd() * 11000,
    phase: rnd() * Math.PI * 2,
    blinkMs: 2200 + rnd() * 2600,
    r: 1.1 + rnd() * 0.9,
  }));
})();

const gradients = new WeakMap();
function cached(ctx, key, make) {
  let byKey = gradients.get(ctx);
  if (!byKey) { byKey = new Map(); gradients.set(ctx, byKey); }
  let grad = byKey.get(key);
  if (grad === undefined) { grad = make(); byKey.set(key, grad); }
  return grad;
}

// ── drawing helpers (path building only: the caller fills) ────────────────

function smoothThrough(ctx, pts) {
  for (let k = 1; k < pts.length - 1; k++) {
    const mx = (pts[k].x + pts[k + 1].x) / 2, my = (pts[k].y + pts[k + 1].y) / 2;
    ctx.quadraticCurveTo(pts[k].x, pts[k].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

function roundBox(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function disc(ctx, x, y, r) {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

function blob(ctx, x, y, rx, ry) {
  ctx.moveTo(x + rx, y);
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
}

// A soft round glow, cached at the origin and painted translated.
function glow(ctx, th, key, stops, x, y, r) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = cached(ctx, `farm-glow:${th.id}:${key}:${r}`, () => {
    const g = ctx.createRadialGradient(0, 0, 1, 0, 0, r);
    stops.forEach((c, k) => g.addColorStop(k / (stops.length - 1), c));
    return g;
  });
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ── the layers ─────────────────────────────────────────────────────────────

/** Sky. Drawn in DEVICE space so it fills the letterbox too. */
export function paintFarmSky(ctx, th, width, height) {
  ctx.fillStyle = cached(ctx, `farmsky:${th.id}:${height}`, () => {
    const g = ctx.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, th.sky[0]);
    g.addColorStop(1, th.sky[1]);
    return g;
  });
  ctx.fillRect(0, 0, width, height);
}

/**
 * The sky over the top of the world, in world space: a gradient down to the
 * ridges, the sun (morning) or the moon and a scatter of stars (dusk), two or
 * three flat storybook clouds and, in the morning, a couple of far birds.
 * Clouds and birds drift only when `motion`; stars twinkle only when `motion`.
 */
export function paintSky(ctx, th, tMs, motion) {
  const t = motion ? tMs || 0 : 0;
  const bottom = 300;
  ctx.fillStyle = cached(ctx, `farm-skyworld:${th.id}`, () => {
    const g = ctx.createLinearGradient(0, 0, 0, bottom);
    g.addColorStop(0, th.skyWorld[0]);
    g.addColorStop(0.55, th.skyWorld[1]);
    g.addColorStop(1, th.skyWorld[2]);
    return g;
  });
  ctx.fillRect(SPAN_L, -400, SPAN_R - SPAN_L, bottom + 400);

  if (th.star) {
    ctx.save();
    ctx.fillStyle = th.star;
    for (let grp = 0; grp < 3; grp++) {
      ctx.globalAlpha = motion ? 0.45 + 0.4 * Math.sin(t / 1700 + grp * 2.1) : 0.6 + grp * 0.1;
      ctx.beginPath();
      for (const s of STARS) if (s.g === grp) disc(ctx, s.x, s.y, s.r);
      ctx.fill();
    }
    ctx.restore();
  }

  // the sun or the moon, up and to the right, with a halo
  const bx = 292, by = 58;
  glow(ctx, th, 'orb', th.sunGlow, bx, by, 64);
  if (th.sun) {
    ctx.fillStyle = th.sun;
    ctx.beginPath();
    disc(ctx, bx, by, 15);
    ctx.fill();
  } else if (th.moon) {
    ctx.fillStyle = th.moon;
    ctx.beginPath();
    disc(ctx, bx, by, 11);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = th.moonShade;
    ctx.beginPath();
    disc(ctx, bx + 6, by + 3, 11);
    ctx.fill();
    ctx.restore();
  }

  // clouds: a shadow body, then the lit body nudged up — two tones, no outline
  for (const [k, c] of CLOUDS.entries()) {
    const lap = W + 160;
    const x = ((c.x + (t / FARM_ART.cloudMs) * lap * (0.6 + k * 0.25)) % lap + lap) % lap - 80;
    for (const [fill, dy, shrink] of [[th.cloudShade, 2.5, 0], [th.cloud, -0.5, 1.6]]) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      for (const [lx, ly, r] of c.lobes) disc(ctx, x + lx * c.s, c.y + ly * c.s + dy, Math.max(1, r * c.s - shrink));
      ctx.fill();
    }
  }

  if (th.bird) {
    ctx.strokeStyle = th.bird;
    ctx.lineWidth = 1.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [k, [bx0, by0]] of [[70, 86], [84, 80], [196, 60]].entries()) {
      const x = bx0 + (motion ? ((t / 900 + k * 40) % 420) - 30 : 0);
      const y = by0 + (motion ? Math.sin(t / 1300 + k) * 2 : 0);
      const flap = motion ? Math.sin(t / 220 + k * 1.7) * 1.6 : 0;
      ctx.moveTo(x - 4, y - 1.5 - flap);
      ctx.quadraticCurveTo(x - 1.5, y - 2, x, y);
      ctx.quadraticCurveTo(x + 1.5, y - 2, x + 4, y - 1.5 - flap);
    }
    ctx.stroke();
    ctx.lineCap = 'butt';
  }
}

/** Three ranges behind the farm, far to near, each fading into the haze at its foot. */
export function paintRidges(ctx, th) {
  for (const [k, r] of RIDGES.entries()) {
    const top = Math.min(...r.pts.map((p) => p.y));
    ctx.fillStyle = cached(ctx, `farm-ridge:${th.id}:${k}`, () => {
      const g = ctx.createLinearGradient(0, top, 0, r.foot);
      g.addColorStop(0, th.ridges[k]);
      g.addColorStop(1, th.ridgeHaze);
      return g;
    });
    ctx.beginPath();
    ctx.moveTo(r.pts[0].x, r.foot + 200);
    ctx.lineTo(r.pts[0].x, r.pts[0].y);
    smoothThrough(ctx, r.pts);
    ctx.lineTo(r.pts[r.pts.length - 1].x, r.foot + 200);
    ctx.closePath();
    ctx.fill();
  }
  // the morning (or the last of the sunset) catching the left-hand faces of
  // the nearest range: one pale wash, cheap, and the whole range gains a side
  const near = RIDGES[2].pts;
  ctx.fillStyle = th.ridgeLight;
  ctx.beginPath();
  for (let k = 1; k < near.length - 1; k++) {
    const a = near[k - 1], p = near[k], b = near[k + 1];
    if (p.y < a.y && p.y <= b.y) {          // a local peak: light its sunward slope
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(a.x, a.y);
      ctx.lineTo(a.x + 6, a.y + 22);
      ctx.closePath();
    }
  }
  ctx.fill();

  paintLake(ctx, th);
}

// The lake in the saddle. Drawn with the ridges — behind the hillside — so the
// near slope's crest overlaps its lower edge and it sits IN the fold rather
// than on top of it. Muted, like everything that far off; still water, so its
// sheen is drawn here and only its shimmer moves (in paintStream).
function paintLake(ctx, th) {
  const { x, y, rx, ry } = LAKE;
  // the far shore: a low, hazy bank of land the lake lies against
  ctx.fillStyle = th.lakeShore;
  ctx.beginPath();
  ctx.moveTo(LAKE.shore[0].x, y + 6);
  ctx.lineTo(LAKE.shore[0].x, LAKE.shore[0].y);
  smoothThrough(ctx, LAKE.shore);
  ctx.lineTo(LAKE.shore[LAKE.shore.length - 1].x, y + 6);
  ctx.closePath();
  ctx.fill();
  // the water: deep, then the paler far shallows, then the surface sheen
  ctx.fillStyle = th.lakeDeep;
  ctx.beginPath();
  blob(ctx, x, y, rx, ry);
  ctx.fill();
  ctx.fillStyle = th.lake;
  ctx.beginPath();
  blob(ctx, x - 2, y - 1, rx - 3, ry - 2);
  ctx.fill();
  ctx.fillStyle = th.lakeFar;
  ctx.beginPath();
  blob(ctx, x - 3, y - ry + 2.2, rx - 9, 1.6);
  ctx.fill();
  ctx.strokeStyle = th.lakeSheen;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (const [dx, dy, len] of [[-24, -2, 16], [6, 0.5, 20], [-8, 3, 10]]) {
    ctx.moveTo(x + dx, y + dy);
    ctx.lineTo(x + dx + len, y + dy);
  }
  ctx.stroke();
  // reeds and a few stones at either end of the rim
  ctx.strokeStyle = th.reed;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (const r of LAKE.reeds) {
    const by = y + Math.sqrt(Math.max(0, 1 - ((r.x - x) / rx) ** 2)) * ry * 0.4;
    ctx.moveTo(r.x, by);
    ctx.lineTo(r.x + r.lean, by - r.h);
  }
  ctx.stroke();
  ctx.fillStyle = th.reed;
  ctx.beginPath();
  for (const [rx0, ry0, r] of LAKE.rocks) blob(ctx, rx0, ry0, r * 1.3, r * 0.8);
  ctx.fill();
}

/**
 * The slope the terraces are cut into, behind every shelf: one body of green
 * from the crest to the road, warm at the valley and cooling toward the ridge;
 * a shadow under every wall; soft patches of lighter and darker grass; trees
 * and bamboo off the right-hand edge for framing, and a line of trees along the
 * crest. `view` (optional, world y) skips bands that are off screen.
 */
export function paintHillside(ctx, th, view) {
  ctx.fillStyle = cached(ctx, `farm-hill:${th.id}`, () => {
    const g = ctx.createLinearGradient(0, TOP_G - 90, 0, BOTTOM_WALL);
    g.addColorStop(0, th.hillHigh);
    g.addColorStop(0.5, th.hillMid);
    g.addColorStop(1, th.hillLow);
    return g;
  });
  ctx.beginPath();
  ctx.moveTo(CREST[0].x, H + 40);
  ctx.lineTo(CREST[0].x, CREST[0].y);
  smoothThrough(ctx, CREST);
  ctx.lineTo(SPAN_R, H + 40);
  ctx.closePath();
  ctx.fill();

  if (inView(view, TOP_G - 140, TOP_G)) paintCrest(ctx, th);

  const shade = wallShade(ctx, th);

  for (let i = 0; i < MAX_TERRACES; i++) {
    const g = groundYOf(i);
    const bankTop = g - LAYOUT.bandH + LAYOUT.wallH;   // the foot of the wall above
    if (!inView(view, bankTop - 30, g + LAYOUT.wallH)) continue;

    // the wall above throws its shade down the bank (not on the top shelf,
    // which has no wall above it), following that wall's wandering foot
    if (i < MAX_TERRACES - 1) paintWallShadow(ctx, shade, SHELVES[i + 1]);
    // …and the bottom wall's on the verge above the road, also behind the water
    if (i === 0) paintWallShadow(ctx, shade, SHELVES[0]);

    for (const light of [true, false]) {
      ctx.fillStyle = light ? th.patchLight : th.patchDark;
      ctx.beginPath();
      for (const p of PATCHES[i]) if (p.light === light) blob(ctx, p.x, bankTop + p.y, p.rx, p.ry);
      ctx.fill();
    }

    paintFraming(ctx, th, FRAMING[i], i);
  }
}

function paintCrest(ctx, th) {
  for (const [fill, dx, dy, k] of [[th.tree, 0, 0, 1], [th.treeLight, -2.5, -3, 0.62]]) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (const t of CREST_TREES) {
      disc(ctx, t.x + dx, t.y - t.r * 0.6 + dy, t.r * k);
      disc(ctx, t.x + t.r * 0.7 + dx, t.y - t.r * 0.2 + dy, t.r * 0.7 * k);
    }
    ctx.fill();
  }
}

// The shade a wall throws on the slope below it. The gradient is cached at
// the origin and painted translated to the wall's nominal foot; the shape
// follows the real foot, which wanders a few units either side of it.
const SHADE_D = 34;
function wallShade(ctx, th) {
  return cached(ctx, `farm-wallshade:${th.id}`, () => {
    const g = ctx.createLinearGradient(0, -12, 0, SHADE_D);
    g.addColorStop(0, th.bankShadow[0]);
    g.addColorStop(0.3, th.bankShadow[0]);
    g.addColorStop(1, th.bankShadow[1]);
    return g;
  });
}

function paintWallShadow(ctx, shade, sh) {
  const base = groundYOf(sh.i) + LAYOUT.wallH;
  ctx.save();
  ctx.translate(0, base);
  ctx.fillStyle = shade;
  ctx.beginPath();
  const pts = sh.bottom;
  ctx.moveTo(pts[0].x - 6, pts[0].y - base);
  for (const p of pts) ctx.lineTo(p.x, p.y - base - 1);
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x + 10, last.y - base + SHADE_D * 0.4);
  for (let k = pts.length - 1; k >= 0; k -= 2) ctx.lineTo(pts[k].x, pts[k].y - base + SHADE_D);
  ctx.lineTo(pts[0].x - 6, pts[0].y - base + SHADE_D);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function paintFraming(ctx, th, f, i) {
  const foot = groundYAt(i, f.kind === 'tree' ? f.x : f.culms[0].x) - SHELF_H;
  if (f.kind === 'bamboo') {
    ctx.strokeStyle = th.bamboo;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (const c of f.culms) {
      ctx.moveTo(c.x, foot);
      ctx.quadraticCurveTo(c.x, foot - c.h * 0.6, c.x - c.lean, foot - c.h);
    }
    ctx.stroke();
    ctx.fillStyle = th.bambooLeaf;
    ctx.beginPath();
    for (const c of f.culms) {
      for (let k = 0; k < 4; k++) {
        const y = foot - c.h * (0.55 + k * 0.13);
        const x = c.x - c.lean * (0.4 + k * 0.18);
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x - 6, y - 3, x - 12, y + 1);
        ctx.quadraticCurveTo(x - 6, y + 1, x, y);
      }
    }
    ctx.fill();
  } else {
    ctx.fillStyle = th.trunk;
    ctx.fillRect(f.x - 2, foot - f.r * 1.6, 4, f.r * 1.6);
    for (const [fill, dx, dy, k] of [[th.tree, 0, 0, 1], [th.treeLight, -4, -4, 0.62]]) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      disc(ctx, f.x + dx, foot - f.r * 2 + dy, f.r * k);
      disc(ctx, f.x - f.r * 0.75 + dx, foot - f.r * 1.45 + dy, f.r * 0.7 * k);
      ctx.fill();
    }
  }
}

/**
 * The stream down the mountain — the irrigation fantasy made visible long
 * before it is affordable. This is the water on the SLOPE, between shelves,
 * from the spring at the top to the footbridge at the bottom; it is painted
 * behind the terraces, and each terrace paints its own crossing (channel and
 * fall) over its wall. Under reduced motion the water is simply still
 * (ripples are drawn, nothing slides); with motion a shimmer slides down it.
 * `view` (optional, world y) clips the work.
 */
export function paintStream(ctx, th, tMs, motion, view) {
  const top = STREAM_TOP;
  const y0 = Math.max(top, view ? view.top - 20 : top);
  const y1 = Math.min(H + 10, view ? view.bottom + 20 : H + 10);
  if (y1 <= y0) return;
  const k0 = Math.max(0, Math.floor((y0 - top) / BANK_STEP));
  const k1 = Math.min(BANKS.length - 1, Math.ceil((y1 - top) / BANK_STEP));
  if (k1 <= k0) return;

  // left bank down, right bank up, `pad` outside the water
  // the banks taper in from nothing at the lake's mouth
  const padAt = (k, pad) => pad * Math.min(1, (BANKS[k].y - top) / 14);
  const band = (pad) => {
    ctx.moveTo(BANKS[k0].l - padAt(k0, pad), BANKS[k0].y);
    for (let k = k0; k <= k1; k++) ctx.lineTo(BANKS[k].l - padAt(k, pad), BANKS[k].y);
    for (let k = k1; k >= k0; k--) ctx.lineTo(BANKS[k].r + padAt(k, pad), BANKS[k].y);
    ctx.closePath();
  };

  // banks: a strip of earth and stone either side of the water
  ctx.fillStyle = th.bank;
  ctx.beginPath();
  band(3.5);
  ctx.fill();
  ctx.fillStyle = th.stream;
  ctx.beginPath();
  band(0);
  ctx.fill();
  // the deeper water along both banks, so the band has a shape and a depth
  ctx.strokeStyle = th.streamDark;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(BANKS[k0].l + 1.5, BANKS[k0].y);
  for (let k = k0; k <= k1; k++) ctx.lineTo(BANKS[k].l + 1.5, BANKS[k].y);
  ctx.moveTo(BANKS[k0].r - 1.5, BANKS[k0].y);
  for (let k = k0; k <= k1; k++) ctx.lineTo(BANKS[k].r - 1.5, BANKS[k].y);
  ctx.stroke();

  // where it leaves the lake: the mouth is the lake's own water widening
  // into the stream — no lip, no foam, nothing across it that could read as
  // a dam, and the banks only begin a little way down
  if (y0 === top) {
    const px = streamCenterAt(top), w = streamWAt(top);
    ctx.fillStyle = th.lake;
    ctx.beginPath();
    blob(ctx, px, top, w * 0.95, 2.4);
    ctx.fill();
  }
  if (motion && LAKE.y - LAKE.ry < y1 && LAKE.y > y0) {
    // the lake's shimmer: two glints drifting slowly along its open water,
    // each fading up from nothing and back, so neither pops in at the end
    const u = ((tMs || 0) % 9000) / 9000;
    ctx.save();
    ctx.strokeStyle = th.lakeSheen;
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    for (const [k, off] of [0, 0.5].entries()) {
      const f = (u + off) % 1;
      const gx = LAKE.x - LAKE.rx * 0.6 + f * LAKE.rx * 1.2;
      const gy = LAKE.y - 3.5 + k * 2.2;
      ctx.globalAlpha = Math.sin(f * Math.PI);
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + 4 + 4 * Math.sin(f * Math.PI), gy);
      ctx.stroke();
    }
    ctx.restore();
  }

  // pebbles along both banks, two-tone
  for (const [fill, dy, k] of [[th.rockDark, 0.6, 1], [th.rock, -0.4, 0.75]]) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (const p of PEBBLES) {
      if (p.y < y0 || p.y > y1) continue;
      blob(ctx, p.x, p.y + dy, p.r * 1.3 * k, p.r * k);
    }
    ctx.fill();
  }

  // still ripples: present whatever the motion setting
  ctx.strokeStyle = th.streamLight;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const r of RIPPLES) {
    if (r.y < y0 || r.y > y1) continue;
    ctx.moveTo(r.x, r.y);
    ctx.lineTo(r.x + r.len, r.y + 1);
  }
  ctx.stroke();

  if (!motion) return;
  // Glints riding the current down each open stretch. Three a stretch, each
  // stretch on its own phase so the mountain does not pulse in unison, each
  // glint swelling in and fading out over its run rather than appearing at the
  // top and vanishing at the bottom, and each drifting across the current a
  // little as it goes. Batched into three alpha levels: three strokes, however
  // many terraces are in view.
  const span = LAYOUT.bandH - LAYOUT.wallH - 18;
  ctx.save();
  ctx.strokeStyle = th.shimmer;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (const [band, alpha] of [[0, 0.35], [1, 0.7], [2, 1]]) {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (let i = 0; i < MAX_TERRACES; i++) {
      const g = groundYOf(i);
      const phase = (i * 0.379) % 1;
      for (let k = 0; k < 3; k++) {
        const f = ((tMs / FARM_ART.shimmerMs) * (1 + k * 0.13) + phase + k / 3) % 1;
        const lit = Math.sin(f * Math.PI);
        if (Math.min(2, Math.floor(lit * 3)) !== band) continue;
        const y = g + LAYOUT.wallH + 8 + f * span;
        if (y < y0 || y > y1) continue;
        const x = streamXAt(y), w = streamWAt(y);
        const across = 0.24 + k * 0.1 + 0.08 * Math.sin(f * 3 + i + k * 2.1);
        const len = w * (0.2 + 0.18 * lit);
        ctx.moveTo(x + w * across, y);
        ctx.lineTo(x + w * across + len, y + 2);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * One terrace: its dry-stone retaining wall and the shelf of earth on top.
 *
 * The wall is three staggered courses of dressed stone in two tones, lit from
 * above and shaded underneath, with moss on a few of the capstones; the shelf
 * is a strip of turned earth with grass hanging over its front edge. Plots are
 * NOT drawn here — the host lays soil per tile on top of this.
 *
 * An unbought terrace is the same shelf gone to seed — tall grass, wildflowers,
 * a bush or two, a wall gone darker — so the player can see exactly what they
 * are buying and where it will be. The 出售 sign is painted separately.
 *
 * `opts.sprinkler` lays a pipe with sprinkler heads along the back of the
 * shelf; `opts.irrigated` a little channel of water there — both along the
 * row of tiles only, so neither crosses the stream. `opts.tMs`/`opts.motion`
 * (optional) animate the fall where the stream crosses this shelf.
 *
 * Every shelf runs edge to edge, and the stream crosses each one: that
 * crossing is drawn here, after the wall, so the fall sits on top of it.
 */
export function paintTerrace(ctx, th, i, owned, opts) {
  const sh = SHELVES[i] || SHELVES[0];
  // The shelf's earth is the bed strip plus the setback in front of it
  // (js/farm-layout.js): everything that runs along the BACK of the shelf is
  // measured from this.
  const soilH = SHELF_H;

  // the wall: mortar in the shape of the shelf, then stones laid along the
  // contour inside it — clipped, so the courses follow the wall's own outline
  ctx.fillStyle = th.mortar;
  ctx.beginPath();
  shelfBody(ctx, sh, 0);
  ctx.fill();
  ctx.save();
  ctx.clip();
  for (const alt of [false, true]) {
    ctx.fillStyle = alt ? th.stoneAlt : th.stone;
    ctx.beginPath();
    for (const s of sh.stones) if (s.alt === alt) skewStone(ctx, s.x, s.w, s.yl, s.yr, s.h, 2.4);
    ctx.fill();
  }
  ctx.fillStyle = th.stoneShade;                // the underside of every stone
  ctx.beginPath();
  for (const s of sh.stones) skewStone(ctx, s.x + 0.5, s.w - 1, s.yl + s.h * 0.58, s.yr + s.h * 0.58, s.h * 0.42, 1.8);
  ctx.fill();
  ctx.strokeStyle = th.stoneLight;              // …and the top edge catching the sky
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (const s of sh.stones) {
    const k = (s.yr - s.yl) / s.w;
    ctx.moveTo(s.x + 2, s.yl + 1.4 + 2 * k);
    ctx.lineTo(s.x + s.w - 2, s.yr + 1.4 - 2 * k);
  }
  ctx.stroke();
  ctx.fillStyle = th.moss;
  ctx.beginPath();
  for (const s of sh.stones) if (s.moss) blob(ctx, s.x + s.w * 0.5, (s.yl + s.yr) / 2 + 1.2, s.w * 0.32, 1.9);
  ctx.fill();
  if (!owned) {
    ctx.fillStyle = th.wallUnowned;
    ctx.fillRect(sh.L, sh.cross.gy - 30, sh.R - sh.L, 80);
  }
  ctx.restore();

  // the shelf: a band of earth (or of rough grass) riding the contour, edge to
  // edge — the strip on the near side of the stream too, which has no tiles
  ctx.fillStyle = owned ? th.soil : th.overgrown;
  ctx.beginPath();
  alongContour(ctx, sh, -soilH);
  for (let k = sh.top.length - 1; k >= 0; k--) ctx.lineTo(sh.top[k].x, sh.top[k].y);
  ctx.closePath();
  ctx.fill();
  if (owned) {
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = th.soilDark;              // the back of the shelf, in the bank's shade
    ctx.beginPath();
    alongContour(ctx, sh, -soilH + 1.25);
    ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = th.soilLight;             // …and its front edge in the light
    ctx.beginPath();
    alongContour(ctx, sh, -1.9);
    ctx.stroke();
  }

  // the grassy lip hanging over the top of the wall
  for (const [fill, dy] of [[th.grassDark, 1.2], [th.grass, 0]]) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    const lip = sh.lip;
    ctx.moveTo(lip[0].x, lip[0].y - 1.5 + dy);
    for (let k = 0; k < lip.length - 1; k++) {
      const a = lip[k], b = lip[k + 1];
      ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 + a.d + dy, b.x, b.y - 0.5 + dy);
    }
    for (let k = lip.length - 1; k >= 0; k--) ctx.lineTo(lip[k].x, lip[k].y - 2.5 + dy);
    ctx.closePath();
    ctx.fill();
  }

  if (!owned) paintOvergrowth(ctx, th, sh);

  // the plumbing runs along the row of tiles only, so it never crosses the
  // water: one run per group when the row parts around the stream
  const runs = owned && opts && (opts.irrigated || opts.sprinkler) ? tileRuns(i) : [];
  if (owned && opts && opts.irrigated) {
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = th.streamDark;
    ctx.beginPath();
    for (const [a, b] of runs) alongContour(ctx, sh, -soilH + 1.6, a, b);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = th.stream;
    ctx.beginPath();
    for (const [a, b] of runs) alongContour(ctx, sh, -soilH + 1.4, a, b);
    ctx.stroke();
  }
  if (owned && opts && opts.sprinkler) {
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = th.pipe;
    ctx.beginPath();
    for (const [a, b] of runs) alongContour(ctx, sh, -soilH - 0.2, a, b);
    ctx.stroke();
    ctx.fillStyle = th.pipe;
    ctx.beginPath();
    for (let col = 0; col < LAYOUT.cols; col++) {
      const t = tileGeom(i, col);
      const hx = t.x + t.w + LAYOUT.tileGap / 2;  // between tiles, out of the plants' way
      const py = groundYAt(i, hx) - soilH - 1.5;
      ctx.rect(hx - 0.7, py - 7, 1.4, 7);
      roundBox(ctx, hx - 2.4, py - 9.5, 4.8, 3, 1.2);
    }
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = th.pipeLight;
    ctx.beginPath();
    for (const [a, b] of runs) alongContour(ctx, sh, -soilH - 0.7, a, b);
    ctx.stroke();
  }

  // the altitude band, tinted over the whole shelf: warm valley, cool ridge
  const tint = th.tint[altitudeOf(i)];
  if (tint) {
    ctx.fillStyle = tint;
    ctx.beginPath();
    shelfBody(ctx, sh, soilH);
    ctx.fill();
  }

  paintCrossing(ctx, th, sh.cross, opts);
}

// The x-ranges the row of tiles covers on terrace i: one per group, either
// side of the stream.
function tileRuns(i) {
  const near = tilesBeforeStream(i);
  const runs = [];
  for (const [a, b] of [[0, near], [near, LAYOUT.cols]]) {
    if (b <= a) continue;
    const first = tileGeom(i, a), last = tileGeom(i, b - 1);
    runs.push([first.x - 3, last.x + last.w + 3]);
  }
  return runs;
}

/**
 * Where the stream crosses a shelf, drawn over it: it runs across the shelf at
 * its own width, tips over the lip and drops down the face of the wall into a
 * plunge pool on the slope below — white water where it lands, a deep middle,
 * no rim — and the next run carries on out of the pool's downhill side.
 * Part of paintTerrace, so each fall sits on top of its own wall. `opts.tMs`
 * and `opts.motion` (optional) run the streaks and the pool's glint; without
 * them it is drawn still.
 */
function paintCrossing(ctx, th, c, opts) {
  const { banks, gy, foot, base, pool } = c;
  const motion = opts && opts.motion;
  const t = motion ? opts.tMs || 0 : 0;

  const span = (from, to, pad) => {
    const seg = banks.filter((p) => p.y >= from - 0.01 && p.y <= to + 0.01);
    ctx.moveTo(seg[0].l - pad, seg[0].y);
    for (const p of seg) ctx.lineTo(p.l - pad, p.y);
    for (let k = seg.length - 1; k >= 0; k--) ctx.lineTo(seg[k].r + pad, seg[k].y);
    ctx.closePath();
  };

  // the plunge pool: the stream spread out and deepened where the fall lands —
  // dark in the middle, the stream's own colour at the edge, and no rim at all,
  // so it runs into and out of the stream without a seam
  ctx.save();
  ctx.translate(pool.cx, pool.cy);
  ctx.scale(pool.halfW, pool.halfH);
  ctx.fillStyle = cached(ctx, `farm-plunge:${th.id}`, () => {
    const g = ctx.createRadialGradient(0, -0.3, 0, 0, 0, 1);
    g.addColorStop(0, th.poolDeep);
    g.addColorStop(0.5, th.streamDark);
    g.addColorStop(1, th.stream);
    return g;
  });
  ctx.beginPath();
  ctx.moveTo(pool.unit[0].x, pool.unit[0].y);
  for (const p of pool.unit) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // the run across the shelf to the lip, at the stream's own width, and the
  // fall down the wall face into the pool
  ctx.fillStyle = th.bank;
  ctx.beginPath();
  span(c.top, gy - 1, 2);
  ctx.fill();
  ctx.fillStyle = th.stream;
  ctx.beginPath();
  span(c.top, gy, 0);
  ctx.fill();
  // the same deeper water along the banks as the run above, so it is one stream
  ctx.strokeStyle = th.streamDark;
  ctx.lineWidth = 3;
  ctx.beginPath();
  const run0 = banks.filter((p) => p.y <= gy);
  ctx.moveTo(run0[0].l + 1.5, run0[0].y);
  for (const p of run0) ctx.lineTo(p.l + 1.5, p.y);
  ctx.moveTo(run0[0].r - 1.5, run0[0].y);
  for (const p of run0) ctx.lineTo(p.r - 1.5, p.y);
  ctx.stroke();
  ctx.fillStyle = th.streamLight;
  ctx.beginPath();
  span(gy, foot, 0.4);
  ctx.fill();

  // Streaks running down the fall. Each fall keeps its own time, so the
  // mountain's falls are not one metronome; each streak ACCELERATES (water
  // falls, it does not slide), stretches as it speeds up, and fades in at the
  // lip and out into the foam, so none of them blinks into being.
  const fh = foot - gy;
  const own = (gy * 0.0137) % 1;
  ctx.save();
  ctx.strokeStyle = th.foam;
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  for (let k = 0; k < 5; k++) {
    const f = ((t / (640 + k * 37)) + own + k * 0.29) % 1;
    const fall = f * f;
    const y = gy + 1 + fall * (fh - 8);
    const p = banks.find((b) => b.y >= y) || base;
    const sx = p.l + 2.5 + ((k * 0.43) % 1) * (p.r - p.l - 5);
    ctx.globalAlpha = motion ? Math.sin(f * Math.PI) * 0.95 : 0.8;
    ctx.beginPath();
    ctx.moveTo(sx, y);
    ctx.lineTo(sx, y + 2.5 + fall * 6);
    ctx.stroke();
  }
  ctx.restore();

  // white water where it lands (none strung along the lip: that reads as a
  // weir), boiling gently when there is motion
  ctx.fillStyle = th.foam;
  ctx.beginPath();
  pool.splash.forEach((s, k) => {
    const boil = motion ? 1 + 0.18 * Math.sin(t / 260 + k * 1.9 + own * 6) : 1;
    blob(ctx, s.x, s.y, s.r * 1.4 * boil, s.r * boil);
  });
  ctx.fill();

  // a loose pebble on each outer flank
  for (const [fill, dy, k] of [[th.rockDark, 0.6, 1], [th.rock, -0.4, 0.75]]) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (const [x, y, r] of pool.flank) blob(ctx, x, y + dy, r * 1.3 * k, r * k);
    ctx.fill();
  }

  if (motion) {
    // a glint drifting slowly across the still water below the splash, fading
    // in and out as it goes rather than jumping back to where it started
    const u = ((t / 5200) + own) % 1;
    const gx = pool.cx - pool.halfW * 0.55 + u * pool.halfW * 0.9;
    ctx.save();
    ctx.globalAlpha = Math.sin(u * Math.PI);
    ctx.strokeStyle = th.shimmer;
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(gx, pool.cy + pool.halfH * 0.45);
    ctx.lineTo(gx + 3 + 3 * Math.sin(u * Math.PI), pool.cy + pool.halfH * 0.45);
    ctx.stroke();
    ctx.restore();
  }
}

function paintOvergrowth(ctx, th, sh) {
  for (const [fill, dx, dy, k] of [[th.shrub, 0, 0, 1], [th.shrubLight, -2, -3, 0.62]]) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (const b of sh.bushes) {
      disc(ctx, b.x + dx, b.y - b.r * 0.45 + dy, b.r * k);
      disc(ctx, b.x + b.r * 0.85 + dx, b.y - b.r * 0.2 + dy, b.r * 0.65 * k);
      disc(ctx, b.x - b.r * 0.8 + dx, b.y - b.r * 0.15 + dy, b.r * 0.55 * k);
    }
    ctx.fill();
  }
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  for (const tall of [false, true]) {
    ctx.strokeStyle = tall ? th.weedsTall : th.weeds;
    ctx.beginPath();
    for (const b of sh.blades) {
      if (b.tall !== tall) continue;
      ctx.moveTo(b.x, b.y + 3);
      ctx.quadraticCurveTo(b.x + b.lean * 0.3, b.y - b.h * 0.6, b.x + b.lean, b.y - b.h);
    }
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  for (let c = 0; c < 3; c++) {
    ctx.fillStyle = th.flowers[c];
    ctx.beginPath();
    for (const f of sh.flowers) if (f.c === c) disc(ctx, f.x, f.y, f.r);
    ctx.fill();
  }
}

/**
 * The bottom of the world, below terrace 0's wall: a dirt road along the foot
 * of the mountain, a plank bridge where the stream crosses it, and a small
 * Taiwanese farmhouse — white walls, red-tiled roof with the ridge swept up at
 * both ends, red couplets either side of the door — with a crate or two of
 * fruit by the step. With motion, a wisp rises from the chimney.
 */
export function paintFoot(ctx, th, tMs, motion) {
  const t = motion ? tMs || 0 : 0;


  // the road, gently curved, two-tone with wheel ruts
  const ry = ROAD_Y;
  ctx.fillStyle = th.roadEdge;
  ctx.beginPath();
  ctx.moveTo(SPAN_L, ry + 1);
  ctx.quadraticCurveTo(W / 2, ry - 5, SPAN_R, ry + 3);
  ctx.lineTo(SPAN_R, ry + ROAD_H + 4);
  ctx.quadraticCurveTo(W / 2, ry + ROAD_H - 2, SPAN_L, ry + ROAD_H + 3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = th.road;
  ctx.beginPath();
  ctx.moveTo(SPAN_L, ry + 2);
  ctx.quadraticCurveTo(W / 2, ry - 4, SPAN_R, ry + 4);
  ctx.lineTo(SPAN_R, ry + ROAD_H + 1);
  ctx.quadraticCurveTo(W / 2, ry + ROAD_H - 5, SPAN_L, ry + ROAD_H);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = th.roadDark;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const dy of [8, 17]) {
    ctx.moveTo(SPAN_L, ry + dy + 1);
    ctx.quadraticCurveTo(W / 2, ry + dy - 4, SPAN_R, ry + dy + 2);
  }
  ctx.stroke();

  // a plank bridge over the stream
  const sx = streamXAt(ry + 10), sw = streamWAt(ry + 10);
  ctx.fillStyle = th.crateDark;
  ctx.fillRect(sx - 6, ry + 1, sw + 12, ROAD_H - 2);
  ctx.fillStyle = th.crate;
  ctx.beginPath();
  for (let k = 0; k < 4; k++) ctx.rect(sx - 5, ry + 2 + k * 6, sw + 10, 4.6);
  ctx.fill();

  paintHouse(ctx, th, t, motion);

  // stepping stones from the road up to the bottom shelf
  for (const [fill, dy, k] of [[th.rockDark, 0.8, 1], [th.rock, -0.3, 0.82]]) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (const [px, py, r] of STEPS) blob(ctx, px, py + dy, r * 1.5 * k, r * 0.75 * k);
    ctx.fill();
  }

  // grass and flowers along the near verge of the road
  ctx.strokeStyle = th.grassDark;
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let x = 44; x < W; x += 9 + (x * 7) % 6) {
    const y = ry + ROAD_H + 6;
    ctx.moveTo(x, y + 4);
    ctx.lineTo(x - 2, y - 2);
    ctx.moveTo(x + 2, y + 4);
    ctx.lineTo(x + 4, y - 1);
  }
  ctx.stroke();
  ctx.lineCap = 'butt';
  for (let c = 0; c < 3; c++) {
    ctx.fillStyle = th.flowers[c];
    ctx.beginPath();
    for (let x = 60 + c * 23; x < W; x += 71) disc(ctx, x, ry + ROAD_H + 7 + (c % 2) * 3, 1.6);
    ctx.fill();
  }
}

const HOUSE = { x: 204, w: 106, wallTop: ROAD_Y - 32, eave: 12 };
const STEP_TOP = groundYAt(0, 122) + LAYOUT.wallH;
const STEPS = [[124, STEP_TOP + 8, 6], [118, STEP_TOP + 20, 6.5], [126, STEP_TOP + 32, 7], [119, ROAD_Y - 6, 7.5]];

// The farmhouse at the foot of the mountain. Not a backdrop: the place the
// farm is run from, and it should look lived in — a stone plinth and timber
// corner posts, tile ends along the eave and its shadow on the wall, shutters,
// a string of persimmons drying under the eave (the farm's own fruit, being
// kept), a bench by the door with the cat asleep on it, and at dusk the
// windows lit from inside.
function paintHouse(ctx, th, t, motion) {
  const { x, w, wallTop, eave } = HOUSE;
  const base = ROAD_Y + 1;
  const roofTop = wallTop - 22;

  // chimney, behind the roof
  ctx.fillStyle = th.houseShade;
  ctx.fillRect(x + w - 26, roofTop - 6, 8, 16);
  ctx.fillStyle = th.roofDark;
  ctx.fillRect(x + w - 27.5, roofTop - 8, 11, 3);

  // walls, with the shaded gable end
  ctx.fillStyle = th.house;
  ctx.fillRect(x, wallTop, w, base - wallTop);
  ctx.fillStyle = th.houseShade;
  ctx.fillRect(x + w - 16, wallTop, 16, base - wallTop);
  // the eave's shadow across the top of the wall
  ctx.fillStyle = th.stoneShade;
  ctx.fillRect(x, wallTop, w, 4);
  // a plinth of field stones, two-tone, laid along the foot
  ctx.fillStyle = th.stoneAlt;
  ctx.fillRect(x - 1, base - 6, w + 2, 6);
  ctx.fillStyle = th.stone;
  ctx.beginPath();
  for (let sx = x; sx < x + w - 2; sx += 9) {
    roundBox(ctx, sx + ((sx / 9) % 2) * 1.5, base - 5.6, 7.6, 2.4, 1);
    roundBox(ctx, sx + 4 - ((sx / 9) % 2) * 1.5, base - 2.8, 7.6, 2.4, 1);
  }
  ctx.fill();
  // timber posts at the corners and either side of the door bay
  ctx.fillStyle = th.door;
  for (const px of [x, x + 37, x + 66, x + w - 3]) ctx.fillRect(px, wallTop + 2, 3, base - wallTop - 8);

  // door, couplets, windows with shutters
  const dx = x + 45;
  ctx.fillStyle = th.door;
  ctx.beginPath();
  roundBox(ctx, dx, wallTop + 9, 15, base - wallTop - 15, 2);
  ctx.fill();
  ctx.fillStyle = th.crateDark;                   // the door's two leaves
  ctx.fillRect(dx + 7.2, wallTop + 10, 0.8, base - wallTop - 16);
  ctx.fillStyle = th.fruitAlt;                    // and their brass rings
  ctx.beginPath();
  disc(ctx, dx + 5.5, wallTop + 22, 0.9);
  disc(ctx, dx + 9.7, wallTop + 22, 0.9);
  ctx.fill();
  ctx.fillStyle = th.couplet;
  ctx.beginPath();
  ctx.rect(dx - 5, wallTop + 9, 3, 18);
  ctx.rect(dx + 17, wallTop + 9, 3, 18);
  ctx.rect(dx - 1, wallTop + 4, 17, 3.2);
  ctx.fill();
  const windows = [x + 12, x + 72];
  if (th.lantern) {
    // dusk: lamplight inside, spilling a little onto the wall
    for (const wx of windows) glow(ctx, th, 'window', th.lanternGlow, wx + 7.5, wallTop + 15.5, 20);
  }
  ctx.fillStyle = th.window;
  ctx.beginPath();
  for (const wx of windows) roundBox(ctx, wx, wallTop + 10, 15, 11, 1.5);
  ctx.fill();
  ctx.strokeStyle = th.door;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const wx of windows) {
    ctx.moveTo(wx + 7.5, wallTop + 10); ctx.lineTo(wx + 7.5, wallTop + 21);
    ctx.moveTo(wx, wallTop + 15.5); ctx.lineTo(wx + 15, wallTop + 15.5);
  }
  ctx.stroke();
  ctx.fillStyle = th.signDark;                    // shutters, folded back
  ctx.beginPath();
  for (const wx of windows) {
    ctx.rect(wx - 4.5, wallTop + 9.5, 3.5, 12);
    ctx.rect(wx + 16, wallTop + 9.5, 3.5, 12);
  }
  ctx.fill();
  // a sill with a pot of something on it
  ctx.fillStyle = th.crateDark;
  ctx.fillRect(windows[1] - 1, wallTop + 21.5, 17, 1.6);
  ctx.fillStyle = th.roofLight;
  ctx.fillRect(windows[1] + 10, wallTop + 18.5, 4, 3);
  ctx.fillStyle = th.shrubLight;
  ctx.beginPath();
  blob(ctx, windows[1] + 12, wallTop + 17.5, 3, 2);
  ctx.fill();

  // the bench by the door, with the cat on it
  const bx = x + 70, by = base - 10;
  ctx.fillStyle = th.crateDark;
  ctx.fillRect(bx + 1, by, 2, 7);
  ctx.fillRect(bx + 22, by, 2, 7);
  ctx.fillStyle = th.crate;
  ctx.fillRect(bx - 1, by - 2, 27, 2.6);
  paintCat(ctx, th, bx + 17, by - 2, t, motion);

  // the roof: a band of red tile with the ridge swept up at both ends
  const l = x - eave, r = x + w + eave;
  ctx.fillStyle = th.roofDark;
  ctx.beginPath();
  ctx.moveTo(l - 2, wallTop + 3);
  ctx.lineTo(r + 2, wallTop + 3);
  ctx.lineTo(r - 6, roofTop + 2);
  ctx.lineTo(l + 6, roofTop + 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = th.roof;
  ctx.beginPath();
  ctx.moveTo(l, wallTop);
  ctx.lineTo(r, wallTop);
  ctx.lineTo(r - 7, roofTop + 1);
  ctx.lineTo(l + 7, roofTop + 1);
  ctx.closePath();
  ctx.fill();
  // tile rows: courses across, and the barrel-tile ribs running down them
  ctx.strokeStyle = th.roofDark;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let k = 1; k < 4; k++) {
    const y = roofTop + 1 + k * (wallTop - roofTop - 1) / 4;
    const inset = 7 * (1 - k / 4);
    ctx.moveTo(l + inset, y); ctx.lineTo(r - inset, y);
  }
  ctx.stroke();
  ctx.strokeStyle = th.roofLight;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let tx = l + 10; tx < r - 8; tx += 7) {
    const top = tx < l + 7 || tx > r - 7 ? wallTop : roofTop + 2;
    ctx.moveTo(tx, top); ctx.lineTo(tx - 1.4, wallTop - 0.5);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  // round tile ends along the eave
  ctx.fillStyle = th.roofDark;
  ctx.beginPath();
  for (let tx = l + 3; tx <= r - 2; tx += 7) disc(ctx, tx - 1.4, wallTop + 0.6, 1.9);
  ctx.fill();
  ctx.fillStyle = th.roofLight;                  // the ridge, swallowtail ends
  ctx.beginPath();
  ctx.moveTo(l + 2, roofTop - 6);
  ctx.quadraticCurveTo(l + 10, roofTop + 1, l + 22, roofTop);
  ctx.lineTo(r - 22, roofTop);
  ctx.quadraticCurveTo(r - 10, roofTop + 1, r - 2, roofTop - 6);
  ctx.quadraticCurveTo(r - 10, roofTop + 4.5, r - 22, roofTop + 3.5);
  ctx.lineTo(l + 22, roofTop + 3.5);
  ctx.quadraticCurveTo(l + 10, roofTop + 4.5, l + 2, roofTop - 6);
  ctx.closePath();
  ctx.fill();

  // persimmons drying on a string under the eave, the way every hill farm
  // keeps its autumn — they sway a little with the string
  const sway = motion ? Math.sin(t / 1900) * 0.6 : 0;
  ctx.strokeStyle = th.signEdge;
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  for (const sx of [x + 6, x + 92]) {
    ctx.moveTo(sx, wallTop + 3);
    ctx.lineTo(sx + sway, wallTop + 14);
  }
  ctx.stroke();
  ctx.fillStyle = th.fruit;
  ctx.beginPath();
  for (const sx of [x + 6, x + 92]) {
    for (let k = 0; k < 3; k++) {
      const f = (k + 1) / 3.2;
      blob(ctx, sx + sway * f, wallTop + 4.5 + k * 3.3, 1.6, 1.4);
    }
  }
  ctx.fill();

  // empty crates stacked by the gable end, waiting for the next harvest
  const ox = x + w + 4;
  for (const [cx, cy] of [[ox, base - 9], [ox + 12, base - 9], [ox + 6, base - 18]]) {
    ctx.fillStyle = th.crate;
    ctx.fillRect(cx, cy, 11, 9);
    ctx.fillStyle = th.crateDark;
    ctx.fillRect(cx, cy + 4, 11, 1);
    ctx.fillRect(cx, cy + 8, 11, 1);
    ctx.fillRect(cx + 1, cy, 1, 9);
    ctx.fillRect(cx + 9, cy, 1, 9);
  }

  if (!motion) return;
  ctx.save();
  ctx.fillStyle = th.smoke;
  for (let k = 0; k < 3; k++) {
    const u = ((t / 3200) + k / 3) % 1;
    ctx.globalAlpha = Math.sin(u * Math.PI) * 0.6;
    ctx.beginPath();
    disc(ctx, x + w - 22 + Math.sin(u * 5 + k) * 2 + u * 10, roofTop - 9 - u * 18, 1.8 + u * 3);
    ctx.fill();
  }
  ctx.restore();
}

// The house cat, a loaf on the bench. It breathes, and now and then its tail
// lifts and settles — the only thing at the foot of the mountain that is in no
// hurry at all.
function paintCat(ctx, th, x, y, t, motion) {
  const breathe = motion ? Math.sin(t / 900) * 0.25 : 0;
  const flick = motion ? Math.max(0, Math.sin(t / 2600)) ** 6 : 0;
  ctx.fillStyle = th.cat;
  ctx.beginPath();
  blob(ctx, x, y - 2.6 - breathe * 0.5, 5, 2.7 + breathe);      // body
  blob(ctx, x - 4.6, y - 3.8, 2.4, 2.1);                         // head
  ctx.fill();
  ctx.beginPath();                                               // ears
  ctx.moveTo(x - 6.6, y - 4.6); ctx.lineTo(x - 6.2, y - 7); ctx.lineTo(x - 5, y - 5.4);
  ctx.moveTo(x - 4.2, y - 5.6); ctx.lineTo(x - 3.1, y - 7.4); ctx.lineTo(x - 2.6, y - 5.2);
  ctx.fill();
  ctx.strokeStyle = th.cat;
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  ctx.beginPath();                                               // tail, curled round
  ctx.moveTo(x + 4.6, y - 1.6);
  ctx.quadraticCurveTo(x + 8, y - 1 - flick * 4, x + 6.5 - flick * 1.5, y - 4 - flick * 3);
  ctx.stroke();
  ctx.strokeStyle = th.door;                                     // a closed eye
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(x - 5.6, y - 3.8); ctx.lineTo(x - 4.6, y - 3.6);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

// ── the stowed stall ───────────────────────────────────────────────────────
//
// The market stall, as it lives between market days: a two-wheeled handcart
// parked beside the house, its striped awning rolled up and lashed between the
// canopy poles, and in its bed, whatever the farm has picked so far — the
// crate, made visible. Every fruit harvested lands here (the host flies it
// down), so the farm's progress towards a market day is a heap you can see
// growing, and the cart IS the way to market: tapping it goes.
//
// The fruit are the real fruit (js/fruit-art.js), faces and all, the big ones
// at the bottom of the heap. Past what the bed holds, the rest is stacked in
// crates beside it — a big harvest looks like a big harvest.

const CART = { x: 140, w: 54, bedY: ROAD_Y - 13, wheelR: 7.5 };
const CART_SHOWN = 26;                    // fruit drawn on the cart at most …
const CART_PER_CRATE = 16;                // … and each crate beside it holds the next this many

// The box a tap on the cart is tested against: the cart and its load.
export function cartBox() {
  return { x: CART.x - 14, y: CART.bedY - 40, w: CART.w + 16, h: ROAD_Y + 4 - (CART.bedY - 40) };
}

// How a crate of fruit is shown: up to CART_SHOWN of them on the cart, chosen
// so every kind present is represented and the rest in proportion, and then
// how many crates of overflow stand beside it. Pure: counts in, plan out.
export function cartLoad(crate) {
  const levels = [];
  let total = 0;
  for (let level = 11; level >= 1; level--) {
    const n = crate && Number.isInteger(crate[level]) && crate[level] > 0 ? crate[level] : 0;
    if (n) levels.push([level, n]);
    total += n;
  }
  const shown = [];
  if (total <= CART_SHOWN) {
    for (const [level, n] of levels) for (let i = 0; i < n; i++) shown.push(level);
  } else {
    // one of each kind first, then the rest in proportion to the counts
    const quota = levels.map(([level, n]) => [level, 1 + Math.floor((n - 1) * (CART_SHOWN - levels.length) / (total - levels.length))]);
    for (const [level, q] of quota) for (let i = 0; i < q; i++) shown.push(level);
  }
  const crates = Math.min(3, Math.ceil(Math.max(0, total - CART_SHOWN) / CART_PER_CRATE));
  return { shown, total, crates };
}

// Lay `levels` (biggest first) out as a heap in the bed: rows that narrow as
// they rise, each row centred. Returns [{ level, x, y, r }] bottom row first.
function heap(levels, left, right, floor) {
  const out = [];
  let row = 0, y = floor, l = left, rgt = right, cur = [];
  const flush = () => {
    if (!cur.length) return;
    const used = cur[cur.length - 1].x + cur[cur.length - 1].r - cur[0].x + cur[0].r;
    const shift = (rgt - l - used) / 2;
    for (const f of cur) { f.x += shift; out.push(f); }
    cur = [];
  };
  let x = l;
  for (const level of levels) {
    const r = 2.3 + Math.sqrt(level) * 0.95;
    if (x + 2 * r > rgt && cur.length) {
      flush();
      row++;
      const rowH = Math.max(...out.slice(-6).map((f) => f.r)) * 1.35;
      y -= rowH;
      l += 3.5; rgt -= 3.5;
      if (rgt - l < 8 || row > 5) break;
      x = l;
    }
    cur.push({ level, x: x + r, y: y - r, r });
    x += 2 * r * 0.92;
  }
  flush();
  return out;
}

export function paintCart(ctx, th, crate, tMs, motion) {
  const { x, w, bedY, wheelR } = CART;
  const base = ROAD_Y + 2;
  const load = cartLoad(crate);
  const awning = th.awning;

  // its shadow on the road
  ctx.save();
  ctx.fillStyle = th.stoneShade;
  ctx.beginPath();
  blob(ctx, x + w / 2, base, w * 0.62, 2.6);
  ctx.fill();
  ctx.restore();

  // the canopy poles at the back corners, and the awning rolled up between
  // them — the stall's own stripes, furled
  ctx.fillStyle = th.crateDark;
  ctx.fillRect(x + 2, bedY - 34, 2.2, 34);
  ctx.fillRect(x + w - 4, bedY - 34, 2.2, 34);
  const rollY = bedY - 33;
  ctx.fillStyle = awning[1];
  ctx.beginPath();
  roundBox(ctx, x - 1, rollY - 3.5, w + 2, 7, 3.5);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  roundBox(ctx, x - 1, rollY - 3.5, w + 2, 7, 3.5);
  ctx.clip();
  ctx.fillStyle = awning[0];
  for (let sx = x - 6; sx < x + w + 4; sx += 8) {
    ctx.beginPath();
    ctx.moveTo(sx, rollY + 4); ctx.lineTo(sx + 4, rollY + 4); ctx.lineTo(sx + 7, rollY - 4); ctx.lineTo(sx + 3, rollY - 4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = th.stoneShade;
  ctx.fillRect(x - 1, rollY + 1, w + 2, 3);
  ctx.restore();
  // the scalloped fringe, hanging loose from the roll
  ctx.fillStyle = awning[0];
  ctx.beginPath();
  for (let sx = x + 4; sx < x + w - 2; sx += 6) {
    ctx.moveTo(sx, rollY + 3);
    ctx.arc(sx + 3, rollY + 3, 3, Math.PI, 0, true);
  }
  ctx.fill();
  // lashings
  ctx.fillStyle = th.signEdge;
  ctx.fillRect(x + 9, rollY - 3.8, 1.4, 7.6);
  ctx.fillRect(x + w - 11, rollY - 3.8, 1.4, 7.6);

  // the bed's back board
  ctx.fillStyle = th.crateDark;
  ctx.fillRect(x, bedY - 9, w, 9);

  // past what the heap holds: crates of it, stacked along the back of the bed
  // behind the heap — a big harvest looks like a big harvest
  for (let k = 0; k < load.crates; k++) {
    const cx = x + 4 + k * 16;
    const cy = bedY - 19;
    ctx.fillStyle = th.crate;
    ctx.fillRect(cx, cy, 14, 10);
    ctx.fillStyle = th.crateDark;
    ctx.fillRect(cx, cy + 4.5, 14, 1);
    ctx.fillRect(cx + 1, cy, 1, 10);
    ctx.fillRect(cx + 12, cy, 1, 10);
    const lv = load.shown[(k * 5) % Math.max(1, load.shown.length)] || 1;
    ctx.fillStyle = FRUITS[lv - 1].color;
    ctx.beginPath();
    for (let j = 0; j < 4; j++) disc(ctx, cx + 2.2 + j * 3.2, cy - 0.6, 1.9);
    ctx.fill();
  }

  // the load
  const fruit = heap(load.shown, x + 2.5, x + w - 2.5, bedY - 1);
  for (const f of fruit) {
    const worldR = radiusOf(f.level);
    ctx.save();
    ctx.translate(f.x, f.y);
    const k = f.r / worldR;
    ctx.scale(k, k);
    paintFruit(ctx, f.level, worldR);
    ctx.restore();
  }

  // the front boards, low enough that the heap shows over them
  ctx.fillStyle = th.crate;
  ctx.fillRect(x - 1, bedY - 4, w + 2, 6);
  ctx.fillStyle = th.crateDark;
  ctx.fillRect(x - 1, bedY - 1.5, w + 2, 1);
  ctx.fillRect(x + 6, bedY - 4, 1.2, 6);
  ctx.fillRect(x + w - 8, bedY - 4, 1.2, 6);
  // under the bed: the axle beam and the shafts resting on the road
  ctx.fillStyle = th.crateDark;
  ctx.fillRect(x + 4, bedY + 2, w - 8, 2.4);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = th.crateDark;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(x + 6, bedY + 2);
  ctx.lineTo(x - 12, base - 1);
  ctx.stroke();
  ctx.strokeStyle = th.crate;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x + 9, bedY + 2);
  ctx.lineTo(x - 9, base - 0.5);
  ctx.stroke();
  ctx.restore();
  // the wheel, spoked
  const wx = x + w * 0.58, wy = base - wheelR;
  ctx.fillStyle = th.crateDark;
  ctx.beginPath();
  disc(ctx, wx, wy, wheelR);
  ctx.fill();
  ctx.fillStyle = th.road;
  ctx.beginPath();
  disc(ctx, wx, wy, wheelR - 1.8);
  ctx.fill();
  ctx.strokeStyle = th.crateDark;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI;
    ctx.moveTo(wx - Math.cos(a) * (wheelR - 1.5), wy - Math.sin(a) * (wheelR - 1.5));
    ctx.lineTo(wx + Math.cos(a) * (wheelR - 1.5), wy + Math.sin(a) * (wheelR - 1.5));
  }
  ctx.stroke();
  ctx.fillStyle = th.crateDark;
  ctx.beginPath();
  disc(ctx, wx, wy, 1.6);
  ctx.fill();

  // (overflow crates are drawn behind the heap, on the bed — see below)
}

// 出售 — for sale. The only writing on the mountainside, and the whole of the
// "buy a terrace" interaction: tap the sign, and the number on it is what it
// costs. `price` comes in from the host because this module does not know what
// anything is worth (js/economy.js does) — pass null and it is a bare 出售.
// `note` is an optional line under the price ('Rank 4 needed'), smaller and
// quieter, for a shelf the player can see but cannot buy yet.
//
// The sway is DECORATION and is therefore not in the hit box: the sign is drawn
// leaning by a couple of degrees about its posts and reports the upright box it
// leans around, which is the box the host tapped against. Returning
// `forSaleBox(i)` rather than a second copy of the arithmetic is what makes
// "what you tap is what you see" a fact rather than a promise.
export function paintForSale(ctx, th, i, price, tMs, motion, note) {
  const box = forSaleBox(i);
  const { signW, signH } = LAYOUT;
  const cx = box.x + signW / 2;
  const footY = groundYAt(i, cx) - SHELF_H / 2;   // where the posts meet the earth

  ctx.save();
  ctx.translate(cx, footY);
  if (motion) ctx.rotate(Math.sin((tMs || 0) / FARM_ART.signSwayMs * Math.PI * 2) * FARM_ART.signSway);
  ctx.translate(-cx, -footY);

  // Dusk pools a lantern's worth of warm light behind the board, so the one
  // thing on the mountain worth reading is the one thing the evening cannot
  // swallow. The morning theme has no glow and skips this entirely.
  if (th.signGlow) glow(ctx, th, 'sign', th.signGlow, cx, box.y + signH / 2, Math.round(signW * 0.9));

  // two posts, then the board: plank face, a shaded bottom, a lit top
  ctx.fillStyle = th.signEdge;
  ctx.beginPath();
  for (const px of [box.x + 14, box.x + signW - 18]) ctx.rect(px, box.y + 8, 4, footY - box.y - 8);
  ctx.fill();
  ctx.fillStyle = th.signEdge;
  ctx.beginPath();
  roundBox(ctx, box.x, box.y, signW, signH, 5);
  ctx.fill();
  ctx.fillStyle = th.sign;
  ctx.beginPath();
  roundBox(ctx, box.x + 2, box.y + 2, signW - 4, signH - 4, 4);
  ctx.fill();
  ctx.fillStyle = th.signDark;
  ctx.beginPath();
  ctx.rect(box.x + 2, box.y + signH * 0.5, signW - 4, 1);
  roundBox(ctx, box.x + 2, box.y + signH - 7, signW - 4, 5, 3);
  ctx.fill();

  ctx.fillStyle = th.signInk;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Two lines when there is a price to paint, one big one when there is not;
  // a third, small and quiet, when there is a note.
  if (price == null) {
    ctx.font = `700 ${Math.round(signH * 0.5)}px "Hiragino Sans", system-ui, sans-serif`;
    ctx.fillText('出售', cx, box.y + signH * 0.5);
  } else if (!note) {
    ctx.font = `700 ${Math.round(signH * 0.34)}px "Hiragino Sans", system-ui, sans-serif`;
    ctx.fillText('出售', cx, box.y + signH * 0.3);
    ctx.font = `700 ${Math.round(signH * 0.28)}px system-ui, sans-serif`;
    ctx.fillText(`${price}元`, cx, box.y + signH * 0.7);
  } else {
    ctx.font = `700 ${Math.round(signH * 0.28)}px "Hiragino Sans", system-ui, sans-serif`;
    ctx.fillText('出售', cx, box.y + signH * 0.24);
    ctx.font = `700 ${Math.round(signH * 0.25)}px system-ui, sans-serif`;
    ctx.fillText(`${price}元`, cx, box.y + signH * 0.53);
  }
  if (note) {
    ctx.fillStyle = th.noteInk;
    ctx.font = `600 ${Math.round(signH * 0.17)}px system-ui, sans-serif`;
    ctx.fillText(String(note), cx, box.y + signH * 0.8);
  }
  ctx.restore();
  return box;
}

// What every shelf further up costs, carved small on the shelf itself.
//
// Set dressing, deliberately: no hit box, no glint, low contrast, off to one
// side so it can never sit under the one sign that IS tappable. What it buys is
// a glance — the prices climbing the hill are the whole campaign arc in one
// look, and without them the mountain above the next terrace is scenery.
export function paintTerracePrice(ctx, th, i, price) {
  if (price == null) return null;
  const box = terracePriceBox(i);
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = th.signEdge;
  ctx.fillRect(box.x + box.w / 2 - 1, box.y + box.h, 2, groundYAt(i, box.x + box.w / 2) - box.y - box.h);
  ctx.fillStyle = th.sign;
  ctx.beginPath();
  roundBox(ctx, box.x, box.y, box.w, box.h, 3);
  ctx.fill();
  ctx.globalAlpha = 0.78;
  ctx.fillStyle = th.signInk;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(box.h * 0.56)}px system-ui, sans-serif`;
  ctx.fillText(`${price}元`, box.x + box.w / 2, box.y + box.h / 2);
  ctx.restore();
  return box;
}

/**
 * A small wooden post at the left edge of the lowest terrace of each altitude
 * band, standing on the shelf, with the band's name lettered down it — 谷地,
 * 山腰, 高山 — so the player notices that the mountain has climates. Scenery:
 * quiet, small, no hit box.
 */
export function altitudeMarkerBox(i) {
  // at the left edge of the shelf, clear of the water if the stream is near
  const x = Math.max(1, Math.min(4, streamCrossing(i).lo - 17));
  return { x, y: groundYAt(i, x + 5.5) - SHELF_H - 34, w: 11, h: 26 };
}

export function paintAltitudeMarkers(ctx, th) {
  ctx.save();
  ctx.globalAlpha = 0.88;
  for (const i of FARM_ART.bandStarts) {
    const b = altitudeMarkerBox(i);
    const name = FARM_ART.bandNames[altitudeOf(i)];
    ctx.fillStyle = th.signEdge;
    ctx.fillRect(b.x + b.w / 2 - 1, b.y + b.h, 2, groundYAt(i, b.x + b.w / 2) - b.y - b.h);
    ctx.beginPath();
    roundBox(ctx, b.x, b.y, b.w, b.h, 2);
    ctx.fill();
    ctx.fillStyle = th.sign;
    ctx.beginPath();
    roundBox(ctx, b.x + 1, b.y + 1, b.w - 2, b.h - 2, 1.5);
    ctx.fill();
    ctx.fillStyle = th.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 8px "Hiragino Sans", system-ui, sans-serif`;
    for (const [k, ch] of [...name].entries()) ctx.fillText(ch, b.x + b.w / 2, b.y + 7.5 + k * 10.5);
  }
  ctx.restore();
}

// Where the fog lies: across the foot of the first wall of each band above the
// valley, so it sits in the gap between one band's plants and the next.
export function fogBands() {
  return FOG_AT.map((i) => groundYOf(i) + LAYOUT.wallH + 4);
}
const FOG_AT = FARM_ART.bandStarts.slice(1);

const FOG_PUFFS = [[-0.05, -6, 90, 18], [0.3, 6, 80, 14], [0.58, -4, 100, 20], [0.95, 4, 90, 16]];

/**
 * Soft fog where the valley gives way to the hillside and the hillside to the
 * ridge. It drifts sideways at a pace you notice only if you look for it, and
 * holds still under reduced motion — atmosphere, never a thing to track.
 */
export function paintFog(ctx, th, tMs, motion, view) {
  const drift = motion ? Math.sin(((tMs || 0) / FARM_ART.fogDriftMs) * Math.PI * 2) * FARM_ART.fogDrift : 0;
  const band = cached(ctx, `farm-fog:${th.id}`, () => {
    const g = ctx.createLinearGradient(0, -40, 0, 40);
    g.addColorStop(0, th.fog[0]);
    g.addColorStop(0.5, th.fog[1]);
    g.addColorStop(1, th.fog[0]);
    return g;
  });
  const puff = cached(ctx, `farm-puff:${th.id}`, () => {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, th.fog[1]);
    g.addColorStop(1, th.fog[0]);
    return g;
  });
  for (const [k, y] of fogBands().entries()) {
    if (!inView(view, y - 40, y + 40)) continue;
    ctx.save();
    ctx.translate(0, y);
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = band;
    ctx.fillRect(SPAN_L, -40, SPAN_R - SPAN_L, 80);
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = puff;
    for (const [j, [at, dy, rx, ry]] of FOG_PUFFS.entries()) {
      ctx.save();
      // each puff lies along the wall it hangs under, not on a ruled line, and
      // keeps its own slow time — it drifts a little out of step with its
      // neighbours and swells and thins as it goes, so the bank of fog moves
      // like weather rather than sliding across like a stage flat
      const px = at * W;
      const own = motion ? ((tMs || 0) / FARM_ART.fogDriftMs) * Math.PI * 2 + j * 1.3 + k * 2.1 : 0;
      const sway = motion ? Math.sin(own * 0.7) * FARM_ART.fogDrift * 0.35 : 0;
      const swell = motion ? 1 + 0.08 * Math.sin(own * 1.3 + 0.5) : 1;
      ctx.translate(px + drift * (k % 2 ? -1 : 1) + sway, dy + groundYAt(FOG_AT[k], px) - groundYOf(FOG_AT[k]));
      ctx.scale(rx * swell, ry * (2 - swell));
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
}

// Dark theme only: the evening has something living in it.
//
// Pure decoration — no information rides on a firefly — so unlike the glint,
// these are simply GONE under reduced motion rather than held still. A still
// firefly is a dot on the hillside, which is worse than no firefly at all.
// `view` (optional) skips the ones off screen.
export function paintFireflies(ctx, th, tMs, motion, view) {
  if (!th.firefly || !motion) return;
  ctx.save();
  ctx.fillStyle = th.firefly;
  for (const f of FIREFLIES) {
    if (!inView(view, f.y - f.ry - 4, f.y + f.ry + 4)) continue;
    const u = (tMs / f.ms) * Math.PI * 2 + f.phase;
    // a lazy figure-of-eight: the vertical runs at half the horizontal rate
    // with a little wander on top, so the loop never quite closes
    const x = f.x + Math.sin(u) * f.rx + Math.sin(u * 2.7 + f.phase) * f.rx * 0.18;
    const y = f.y + Math.sin(u * 0.5) * f.ry + Math.sin(u * 3.1 + f.phase * 1.7) * 1.5;
    const lit = 0.5 + 0.5 * Math.sin((tMs / f.blinkMs) * Math.PI * 2 + f.phase * 2.3);
    ctx.globalAlpha = 0.12 + 0.62 * lit * lit;
    ctx.beginPath();
    ctx.arc(x, y, f.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// Dark theme only: a lantern under the farmhouse eave and one on a post by the
// bridge — the same idiom as the stall's, so evening is evening in both halves
// of the game.
//
// The pools are deliberately much wider than the lanterns are: what they are
// for is not "here is a lamp" but "the bottom of the mountain is a warm place
// to be standing", and a 30-unit halo lit nothing but itself.
export function lanternSpots() {
  return [
    { x: HOUSE.x + 36, y: HOUSE.wallTop + 9, post: false },
    { x: streamRightAt(ROAD_Y) + 12, y: ROAD_Y - 22, post: true },
  ];
}

export function paintLanterns(ctx, th, tMs, motion) {
  if (!th.lantern) return;
  const pool = FARM_ART.lanternPool;
  for (const [i, s] of lanternSpots().entries()) {
    if (s.post) {
      ctx.fillStyle = th.signEdge;
      ctx.fillRect(s.x - 1, s.y - 12, 2, ROAD_Y + 2 - (s.y - 12));
      ctx.fillRect(s.x - 1, s.y - 12, 7, 1.6);
    }
    // A lantern hangs from a hook and swings about it — a pendulum, not a
    // slide — and its flame breathes a little, which the pool of light follows.
    const swing = motion ? Math.sin(tMs / 1500 + i * 2.1) * 0.07 + Math.sin(tMs / 610 + i) * 0.015 : 0;
    const hookX = s.x + (s.post ? 5 : 0);
    const hookY = s.y - 10.5;
    const x = hookX - Math.sin(swing) * 10.5;
    const flicker = motion ? 0.9 + 0.06 * Math.sin(tMs / 170 + i * 3) + 0.04 * Math.sin(tMs / 53 + i) : 1;
    ctx.save();
    ctx.globalAlpha = flicker;
    glow(ctx, th, 'lantern', th.lanternGlow, x, s.y, pool);
    ctx.restore();
    ctx.save();
    ctx.translate(hookX, hookY);
    ctx.rotate(swing);
    ctx.translate(0, 10.5);
    ctx.fillStyle = th.lantern;
    ctx.beginPath();
    ctx.ellipse(0, 0, 5, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = th.signEdge;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-3.2, -6.4); ctx.lineTo(3.2, -6.4);
    ctx.moveTo(-3.2, 6.4); ctx.lineTo(3.2, 6.4);
    ctx.moveTo(0, -6.4); ctx.lineTo(0, -10.5);
    ctx.stroke();
    ctx.restore();
  }
}
