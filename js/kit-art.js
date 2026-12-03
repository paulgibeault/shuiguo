// A picture for every thing the farm sells and every verb its drawers offer.
//
// The drawers used to be lists of words — "Fertilize 肥料 · Halves the time
// left", "Channel — terrace 2 · Wets the whole shelf" — and a list of words is
// a form, not a farm. Every row now carries a small painting of what it IS:
// the real beehive, the real pond (the same painter the mountain uses, so the
// thing in the shop is the thing that lands on the shelf), a sack of manure
// with a sprout in it, a spade in a heap of earth, a channel running along a
// cut in a terrace. The words stay, smaller; the picture is what is read.
//
// Pure painters. `paintKitIcon(ctx, key, size)` draws into a `size` square
// whose origin the caller put at its centre-bottom-ish (js/chips.js withChip
// drops the origin to 56% of the height, which is what these are drawn for).
// Everything is laid out in a 100-unit box and scaled.

import { FARM_PALETTE as P, paintStructure, paintSoil } from './plant-art.js';
import { STRUCTURES } from './constants.js';

const TAU = Math.PI * 2;
const WATER = '#5c9cb2', WATER_LIGHT = '#acd8e2', STONE = '#a59c8b', STONE_DARK = '#7b7366';
const GOLD = '#ffd97a';

function ellipse(ctx, x, y, rx, ry) { ctx.moveTo(x + rx, y); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); }

// A course of wall stones: the front of a terrace, in miniature.
function wall(ctx, x, y, w, h) {
  ctx.fillStyle = STONE_DARK;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = STONE;
  const rows = 2, rh = h / rows;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? 7 : 0;
    for (let sx = x - off; sx < x + w; sx += 14) {
      const a = Math.max(x, sx + 1), b = Math.min(x + w, sx + 13);
      if (b > a) ctx.fillRect(a, y + r * rh + 1, b - a, rh - 2);
    }
  }
}

// A strip of shelf earth with a grass lip — the ground every icon stands on.
function shelf(ctx, x, y, w) {
  ctx.fillStyle = P.mound;
  ctx.fillRect(x, y - 7, w, 7);
  ctx.fillStyle = P.leafMid;
  ctx.fillRect(x, y - 1.5, w, 3);
}

function sparkle(ctx, x, y, r) {
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU, b = a + Math.PI / 4;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    ctx.lineTo(x + Math.cos(b) * r * 0.28, y + Math.sin(b) * r * 0.28);
  }
  ctx.closePath();
  ctx.fill();
}

function sprout(ctx, x, y, s) {
  ctx.strokeStyle = P.stem;
  ctx.lineWidth = s * 0.12;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - s);
  ctx.stroke();
  ctx.fillStyle = P.leafLight;
  ctx.beginPath();
  ctx.ellipse(x - s * 0.32, y - s * 0.9, s * 0.34, s * 0.16, -0.5, 0, TAU);
  ctx.ellipse(x + s * 0.32, y - s * 0.98, s * 0.34, s * 0.16, 0.5, 0, TAU);
  ctx.fill();
}

const ICONS = {
  // the structures: the mountain's own painters, set on a little shelf
  pond: (ctx) => structure(ctx, 'pond'),
  beehive: (ctx) => structure(ctx, 'beehive'),
  compost: (ctx) => structure(ctx, 'compost'),

  // a cut along a terrace with water running in it, and its gate lifted
  channel: (ctx) => channel(ctx, true),
  'channel-open': (ctx) => channel(ctx, true),
  'channel-shut': (ctx) => channel(ctx, false),

  // a riser on a pipe, throwing water in two arcs
  sprinkler: (ctx) => {
    wall(ctx, -40, 22, 80, 14);
    shelf(ctx, -40, 22, 80);
    ctx.strokeStyle = '#7f8c94';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-40, 15); ctx.lineTo(40, 15);
    ctx.moveTo(0, 15); ctx.lineTo(0, -8);
    ctx.stroke();
    ctx.fillStyle = '#b8c4ca';
    ctx.fillRect(-5, -12, 10, 5);
    ctx.strokeStyle = WATER_LIGHT;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    for (const d of [-1, 1]) {
      ctx.moveTo(d * 3, -12);
      ctx.quadraticCurveTo(d * 22, -38, d * 38, 4);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = WATER;
    ctx.beginPath();
    for (const [x, y] of [[-26, -24], [24, -22], [-36, -6], [35, -8]]) ellipse(ctx, x, y, 2.2, 3);
    ctx.fill();
  },

  // the whole mountain, every shelf with water along it
  irrigation: (ctx) => {
    ctx.fillStyle = '#6f9450';
    ctx.beginPath();
    ctx.moveTo(-46, 34); ctx.lineTo(-6, -34); ctx.lineTo(8, -24); ctx.lineTo(46, 34); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#86a85a';
    ctx.beginPath();
    ctx.moveTo(-6, -34); ctx.lineTo(8, -24); ctx.lineTo(46, 34); ctx.lineTo(18, 34); ctx.closePath();
    ctx.fill();
    for (const [y, half] of [[-12, 13], [6, 24], [24, 36]]) {
      ctx.fillStyle = STONE_DARK;
      ctx.fillRect(-half, y, half * 2, 4);
      ctx.strokeStyle = WATER_LIGHT;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-half + 2, y - 1.5); ctx.lineTo(half - 2, y - 1.5);
      ctx.stroke();
    }
    ctx.strokeStyle = WATER;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-4, -30); ctx.quadraticCurveTo(-14, 0, -2, 34);
    ctx.stroke();
  },

  // one more shelf of mountain, with its sign
  terrace: (ctx) => {
    wall(ctx, -42, 16, 84, 18);
    ctx.fillStyle = '#7d8f4c';
    ctx.fillRect(-42, 8, 84, 8);
    ctx.fillStyle = P.wood;
    ctx.fillRect(-16, -26, 32, 20);
    ctx.fillStyle = P.woodDark;
    ctx.fillRect(-12, -6, 3, 14); ctx.fillRect(9, -6, 3, 14);
    ctx.fillStyle = '#d9534f';
    ctx.font = '700 13px "Hiragino Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('出售', 0, -16);
  },

  // a sack of manure, a sprout springing out of the earth beside it, and the
  // glint that says "faster"
  fertilize: (ctx) => {
    shelf(ctx, -40, 30, 80);
    ctx.fillStyle = '#c9a66b';
    ctx.beginPath();
    ctx.moveTo(-30, 24);
    ctx.quadraticCurveTo(-34, -6, -22, -16);
    ctx.lineTo(-6, -16);
    ctx.quadraticCurveTo(6, -6, 2, 24);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#a8864f';
    ctx.fillRect(-24, -20, 20, 5);
    ctx.fillStyle = P.humus;
    ctx.beginPath();
    ellipse(ctx, -14, -18, 9, 3);
    ctx.fill();
    ctx.fillStyle = '#8a6b3c';
    ctx.font = '700 12px "Hiragino Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('肥', -14, 6);
    sprout(ctx, 24, 24, 28);
    sparkle(ctx, 34, -18, 9);
    sparkle(ctx, 14, -30, 5);
  },

  // a seedling lifted in its root ball, with the arc of where it is going
  move: (ctx) => {
    shelf(ctx, -44, 30, 36);
    shelf(ctx, 8, 30, 36);
    ctx.fillStyle = P.moundDark;
    ctx.beginPath();
    ellipse(ctx, -26, 2, 10, 8);
    ctx.fill();
    sprout(ctx, -26, -4, 22);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(-14, -14);
    ctx.quadraticCurveTo(10, -40, 26, 12);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.moveTo(26, 22); ctx.lineTo(19, 9); ctx.lineTo(33, 10); ctx.closePath();
    ctx.fill();
  },

  // a spade standing in a heap of turned earth
  dig: (ctx) => {
    ctx.fillStyle = P.mound;
    ctx.beginPath();
    ctx.moveTo(-40, 32); ctx.quadraticCurveTo(-6, 0, 30, 32); ctx.closePath();
    ctx.fill();
    ctx.save();
    ctx.translate(8, 10);
    ctx.rotate(0.35);
    ctx.fillStyle = P.wood;
    ctx.fillRect(-2.5, -52, 5, 40);
    ctx.fillRect(-9, -56, 18, 5);
    ctx.fillStyle = '#9aa3a8';
    ctx.beginPath();
    ctx.moveTo(-10, -14); ctx.lineTo(10, -14); ctx.lineTo(8, 8); ctx.quadraticCurveTo(0, 14, -8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c9d0d4';
    ctx.fillRect(-8, -13, 4, 18);
    ctx.restore();
    ctx.fillStyle = P.moundDark;
    ctx.beginPath();
    ellipse(ctx, -22, 20, 5, 3); ellipse(ctx, -10, 26, 4, 2.5);
    ctx.fill();
  },

  // a rake drawn across the shelf, the last of it heaped to one side
  clear: (ctx) => {
    shelf(ctx, -44, 30, 88);
    ctx.fillStyle = '#7d8f4c';
    ctx.beginPath();
    ellipse(ctx, 30, 20, 13, 9);
    ctx.fill();
    ctx.fillStyle = STONE;
    ctx.beginPath();
    ellipse(ctx, 24, 22, 5, 3.5);
    ctx.fill();
    ctx.save();
    ctx.translate(-12, 18);
    ctx.rotate(-0.5);
    ctx.fillStyle = P.wood;
    ctx.fillRect(-2, -56, 4, 54);
    ctx.fillStyle = '#7d6041';
    ctx.fillRect(-14, -3, 28, 4);
    for (let i = -12; i <= 12; i += 6) ctx.fillRect(i - 1, 1, 2, 7);
    ctx.restore();
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const y of [-6, 2]) { ctx.moveTo(-36, y); ctx.lineTo(-22, y); }
    ctx.stroke();
  },
};

function structure(ctx, kind) {
  wall(ctx, -44, 34, 88, 10);
  shelf(ctx, -44, 34, 88);
  ctx.save();
  ctx.translate(0, 30);
  ctx.scale(2.05, 2.05);
  paintStructure(ctx, kind, 26, 48, { motion: false, seed: 3 });
  ctx.restore();
}

function channel(ctx, open) {
  wall(ctx, -44, 20, 88, 16);
  ctx.fillStyle = P.mound;
  ctx.fillRect(-44, 4, 88, 16);
  ctx.fillStyle = P.leafMid;
  ctx.fillRect(-44, 18, 88, 3);
  // the cut, stone-lined, along the back of the shelf
  ctx.fillStyle = STONE_DARK;
  ctx.fillRect(-30, 0, 74, 8);
  ctx.fillStyle = open ? WATER : P.moundDark;
  ctx.fillRect(-30, 2, 74, 4);
  if (open) {
    ctx.fillStyle = WATER_LIGHT;
    for (const x of [-22, -4, 14, 32]) ctx.fillRect(x, 2.5, 7, 1.6);
  }
  // a bed in front, a shade darker where the water reaches it
  paintSoilAt(ctx, 6, 18, 36, open ? 'wet' : 'dry');
  sprout(ctx, 6, 9, 18);
  // the stream it is led off, and the gate between
  ctx.fillStyle = WATER;
  ctx.fillRect(-46, -34, 12, 54);
  ctx.fillStyle = P.woodDark;
  ctx.fillRect(-35, -8, 3, 16); ctx.fillRect(-27, -8, 3, 16);
  ctx.fillStyle = P.wood;
  ctx.fillRect(-33, open ? -14 : -2, 7, 10);
}

function paintSoilAt(ctx, x, y, w, moisture) {
  ctx.save();
  ctx.translate(x, y - 6);
  paintSoil(ctx, w, 8, { moisture, bare: false });
  ctx.restore();
}

export const KIT_ICON_KEYS = Object.keys(ICONS);
export function hasKitIcon(key) { return Object.prototype.hasOwnProperty.call(ICONS, key); }

/**
 * Paint icon `key` into a `size` square around the origin (centre, a little
 * below middle — js/chips.js withChip's origin). Unknown keys paint nothing.
 */
export function paintKitIcon(ctx, key, size) {
  const draw = ICONS[key];
  if (!draw) return false;
  ctx.save();
  const k = size / 100;
  ctx.scale(k, k);
  ctx.translate(0, -8);
  draw(ctx);
  ctx.restore();
  return true;
}

// For a structure kind, its icon key is its own name; kept as a function so
// callers never have to know that.
export function iconForStructure(kind) { return STRUCTURES[kind] ? kind : null; }
