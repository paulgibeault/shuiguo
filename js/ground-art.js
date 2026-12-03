// The ground before it is a bed, and the works that run along it.
//
// Pure painters, same contract as js/plant-art.js: no state, no DOM, every
// shape drawn about an origin the caller translated to, every animation a
// closed-form function of `tMs`, and `motion` false holds the picture still.
//
//   paintRoughGround   a tile on its way to tilled: wild scrub, cleared earth,
//                      conditioned earth (tilled ground is plant-art's
//                      paintSoil — that is a bed, and beds are plant-art's)
//   paintStone         a stone that has worked up through bare ground
//   paintChannel       the runnel along the back of a shelf, and its gate
//   paintNookTarget    where a beehive, a pond or a compost bin could go
//
// The colours come from plant-art's palette, so wild ground and a bed are
// visibly the same earth at two points in its life.

import { FARM_PALETTE as P } from './plant-art.js';

const TAU = Math.PI * 2;

// A small fixed hash, so a tile's weeds are the same weeds every frame and two
// tiles side by side are not the same picture.
function rand(seed) {
  let s = (Math.abs(seed | 0) * 2654435761 + 1013904223) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function ellipse(ctx, x, y, rx, ry) {
  ctx.moveTo(x + rx, y);
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
}

const EARTH = {
  dry: [P.soilDry, P.soilDryDark, P.soilDryLip],
  damp: [P.mound, P.moundDark, P.moundLip],
  wet: [P.soilWet, P.soilWetDark, P.soilWetLip],
};

// The flat band of earth a tile is, occupying [-h, 0] — its top lit, its front
// in shade. Rough ground is LOWER than a bed (it has not been heaped up into
// one), so it is drawn at two thirds of the height.
function slab(ctx, w, h, tones) {
  const r = Math.min(h * 0.4, w * 0.1);
  ctx.fillStyle = tones[0];
  ctx.beginPath();
  rounded(ctx, -w / 2, -h, w, h, r);
  ctx.fill();
  ctx.fillStyle = tones[1];
  ctx.beginPath();
  rounded(ctx, -w / 2, -h * 0.45, w, h * 0.45, Math.min(r, h * 0.2));
  ctx.fill();
}

// ctx.roundRect is newer than some of the phones this runs on.
function rounded(ctx, x, y, w, h, r) {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * A tile that is not a bed yet, standing on the origin, `w` wide and up to `h`
 * of earth (weeds rise above it). `stage`: 0 wild, 1 cleared, 2 conditioned.
 *
 * opts: { seed, moisture, tMs, motion }
 */
export function paintRoughGround(ctx, w, h, stage, opts) {
  const o = opts || {};
  const seed = Number.isInteger(o.seed) ? o.seed : 0;
  const tones = EARTH[o.moisture] || EARTH.damp;
  const r = rand(seed * 31 + stage);
  const eh = h * 0.7;
  ctx.save();
  if (stage === 0) {
    // scrub: the shelf's own grass grown back over the earth — a bramble, stones
    // shouldering up through it, and grass taller than any seedling would be.
    // It has to read as "not yours yet" from across the mountain.
    slab(ctx, w, eh, ['#6f7f42', '#55632f']);
    paintBramble(ctx, (r() - 0.5) * w * 0.3, -eh * 0.7, w * 0.22, r);
    paintStonesIn(ctx, w, eh, r, 2, 0.2);
    paintWeeds(ctx, w, eh, r, 6, o.tMs || 0, !!o.motion, seed);
  } else if (stage === 1) {
    // cleared: bare, packed, pale — raked flat, a few pebbles left
    slab(ctx, w, eh, [tones[2], tones[0]]);
    ctx.strokeStyle = tones[0];
    ctx.lineWidth = Math.max(0.5, eh * 0.06);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const x = -w * 0.38 + i * w * 0.24 + r() * 3;
      ctx.moveTo(x, -eh * 0.8);
      ctx.lineTo(x + w * 0.1, -eh * 0.62);
    }
    ctx.stroke();
    ctx.fillStyle = P.stoneLight;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) ellipse(ctx, (r() - 0.5) * w * 0.8, -eh * (0.55 + r() * 0.3), 0.9 + r() * 0.6, 0.6);
    ctx.fill();
  } else {
    // conditioned: dark, rich, worked through with straw and manure — heaped
    // a little, waiting for the hoe
    slab(ctx, w, eh * 1.1, [P.humusLight, P.humus]);
    ctx.fillStyle = P.humus;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) ellipse(ctx, -w * 0.3 + i * w * 0.3, -eh * 1.05, w * 0.15, eh * 0.22);
    ctx.fill();
    ctx.strokeStyle = '#d8bd72';
    ctx.lineWidth = Math.max(0.4, eh * 0.05);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 9; i++) {
      const x = (r() - 0.5) * w * 0.85;
      const y = -eh * (0.5 + r() * 0.5);
      const a = r() * Math.PI;
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * 2.2, y + Math.sin(a) * 0.9);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function paintStonesIn(ctx, w, eh, r, n, k) {
  for (let i = 0; i < n; i++) {
    const x = (r() - 0.5) * w * 0.75;
    const s = w * k * (0.7 + r() * 0.6);
    ctx.save();
    ctx.translate(x, -eh * (0.35 + r() * 0.3));
    stoneShape(ctx, s, r() * 0.6 - 0.3);
    ctx.restore();
  }
}

// Weeds: blades and a seed head or two, each tuft leaning in the breeze from
// its own root — the roots stay put, only the tips move.
function paintWeeds(ctx, w, eh, r, n, tMs, motion, seed) {
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1) - 0.5) * w * 0.86 + (r() - 0.5) * 3;
    const tall = eh * (1.8 + r() * 1.6);
    const lean = (r() - 0.5) * 0.5;
    const sway = motion ? Math.sin(tMs / 1900 + seed * 0.7 + i * 1.3) * 0.12 : 0;
    ctx.save();
    ctx.translate(x, -eh * 0.6);
    ctx.strokeStyle = i % 3 ? P.sprout : P.reed;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const fan of [-0.35, 0, 0.35]) {
      const a = lean + fan + sway * (1 + Math.abs(fan));
      const len = tall * (fan ? 0.75 : 1);
      // a quadratic from the root: the bend is in the blade, not at its foot
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(Math.sin(a) * len * 0.3, -len * 0.55, Math.sin(a) * len, -Math.cos(a) * len);
    }
    ctx.stroke();
    if (i % 3 === 1) {
      const a = lean + sway;
      ctx.fillStyle = '#c9b46a';
      ctx.beginPath();
      ellipse(ctx, Math.sin(a) * tall * 1.05, -Math.cos(a) * tall * 1.05, 1.1, 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// A low tangle of bramble: a dark mound of leaf with a lighter top and a few
// thorny canes arching out of it.
function paintBramble(ctx, x, y, s, r) {
  ctx.fillStyle = P.leafDeep;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) ellipse(ctx, x + (i - 1.5) * s * 0.45, y - r() * s * 0.25, s * 0.42, s * 0.34);
  ctx.fill();
  ctx.fillStyle = P.leafShade;
  ctx.beginPath();
  for (let i = 0; i < 3; i++) ellipse(ctx, x + (i - 1) * s * 0.45 - s * 0.08, y - s * 0.22, s * 0.28, s * 0.2);
  ctx.fill();
  ctx.strokeStyle = P.trunkDark;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (const d of [-1, 1]) {
    ctx.moveTo(x + d * s * 0.3, y - s * 0.2);
    ctx.quadraticCurveTo(x + d * s * 0.9, y - s * 0.9, x + d * s * 1.25, y - s * 0.15);
  }
  ctx.stroke();
}

// One stone, `s` across, sitting on the origin: shade body, lit cap, a crack.
function stoneShape(ctx, s, tilt) {
  ctx.fillStyle = P.stoneDark;
  ctx.beginPath();
  ctx.moveTo(-s * 0.55, 0);
  ctx.bezierCurveTo(-s * 0.6, -s * 0.55, -s * 0.1, -s * 0.75 + tilt * s, s * 0.3, -s * 0.6);
  ctx.bezierCurveTo(s * 0.62, -s * 0.48, s * 0.62, -s * 0.1, s * 0.5, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = P.stone;
  ctx.beginPath();
  ctx.moveTo(-s * 0.46, -s * 0.12);
  ctx.bezierCurveTo(-s * 0.5, -s * 0.52, -s * 0.08, -s * 0.66 + tilt * s, s * 0.26, -s * 0.54);
  ctx.bezierCurveTo(s * 0.48, -s * 0.44, s * 0.4, -s * 0.25, s * 0.1, -s * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = P.stoneLight;
  ctx.beginPath();
  ellipse(ctx, -s * 0.16, -s * 0.48, s * 0.17, s * 0.07);
  ctx.fill();
}

/**
 * A stone that has come up through a bed, sitting on its soil (the origin is
 * the top of the soil). `w` is the tile's width; the stone is a good third of
 * it, so it reads as "something in the way" from across the mountain.
 */
export function paintStone(ctx, w, seed) {
  const r = rand((seed | 0) * 7 + 3);
  const s = w * (0.36 + r() * 0.08);
  ctx.save();
  ctx.translate((r() - 0.5) * w * 0.25, 0);
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = P.shadow;
  ctx.beginPath();
  ellipse(ctx, 0, 0, s * 0.62, s * 0.12);
  ctx.fill();
  ctx.globalAlpha = 1;
  stoneShape(ctx, s, r() * 0.3 - 0.15);
  // a clod of earth still on its shoulder: it came UP
  ctx.fillStyle = P.moundDark;
  ctx.beginPath();
  ellipse(ctx, s * 0.22, -s * 0.5, s * 0.12, s * 0.06);
  ctx.fill();
  ctx.restore();
}

/**
 * The channel along one shelf: `runs` is a list of polylines in world units
 * (the host traces them along the ground line, from the stream's bank out to
 * the end of the shelf). A shallow stone-lined cut, with water in it while its
 * gate is open — the light on the water travels AWAY from the stream, so the
 * flow reads at a glance — and a dry bed when it is shut.
 *
 * opts: { open, tMs, motion, water, light }   (water/light: the theme's stream tones)
 */
export function paintChannel(ctx, runs, opts) {
  const o = opts || {};
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const trace = () => {
    ctx.beginPath();
    for (const pts of runs) {
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    }
  };
  // the cut, lined with stone
  ctx.strokeStyle = P.stoneDark;
  ctx.lineWidth = 4.2;
  trace();
  ctx.stroke();
  ctx.strokeStyle = o.open ? (o.water || P.water) : P.moundDark;
  ctx.lineWidth = 2.4;
  trace();
  ctx.stroke();
  if (o.open) {
    // the flow: short bright dashes, sliding out along the run
    ctx.strokeStyle = o.light || P.waterLight;
    ctx.lineWidth = 0.9;
    ctx.setLineDash([3, 7]);
    ctx.lineDashOffset = o.motion ? -((o.tMs || 0) / 90) % 10 : 0;
    trace();
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // the lip of stones along the front edge
  ctx.fillStyle = P.stone;
  ctx.beginPath();
  for (const pts of runs) {
    for (let i = 0; i < pts.length; i += 2) ellipse(ctx, pts[i][0], pts[i][1] + 1.6, 1.4, 0.8);
  }
  ctx.fill();
  ctx.restore();
}

/**
 * The channel's gate, where it leaves the stream: two posts and a board that
 * is down (shut) or lifted (open). Origin on the ground at the gate; `dir` is
 * +1 if the channel runs off to the right, −1 to the left.
 */
export function paintSluice(ctx, open, dir) {
  ctx.save();
  ctx.scale(dir < 0 ? -1 : 1, 1);
  ctx.fillStyle = P.woodDark;
  ctx.fillRect(-0.4, -7, 1.2, 7.5);
  ctx.fillRect(3.4, -7, 1.2, 7.5);
  ctx.fillStyle = P.wood;
  const lift = open ? 4.2 : 0;
  ctx.fillRect(0.4, -4.2 - lift, 3.2, 4.2);
  ctx.fillStyle = P.woodLight;
  ctx.fillRect(0.4, -4.2 - lift, 3.2, 0.8);
  ctx.fillStyle = P.woodDark;
  ctx.fillRect(-0.8, -7.6, 6, 1);
  ctx.restore();
}

/**
 * Where something could go, while the player is placing it: a soft ring on the
 * nook, brighter for a nook with plants on both sides (`reach`, 0..2) — the
 * place a hive does the most good says so before it is tapped. Breathes when
 * motion is on; holds still and bright when it is not, because it is
 * information.
 */
export function paintNookTarget(ctx, r, reach, tMs, motion) {
  const k = motion ? 0.75 + 0.25 * Math.sin((tMs || 0) / 420) : 1;
  ctx.save();
  ctx.globalAlpha = (0.4 + 0.25 * reach) * k;
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ellipse(ctx, 0, 0, r, r * 0.42);
  ctx.fill();
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = reach >= 2 ? '#ffd97a' : '#e8dcc0';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ellipse(ctx, 0, 0, r * (0.9 + 0.1 * k), r * 0.42 * (0.9 + 0.1 * k));
  ctx.stroke();
  // and a little arrow down into it
  ctx.fillStyle = reach >= 2 ? '#ffd97a' : '#e8dcc0';
  const bob = motion ? Math.sin((tMs || 0) / 300) * 1.5 : 0;
  ctx.beginPath();
  ctx.moveTo(-3, -r * 1.6 + bob);
  ctx.lineTo(3, -r * 1.6 + bob);
  ctx.lineTo(0, -r * 1.05 + bob);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
