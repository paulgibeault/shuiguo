// The farm screen: the mountainside on the canvas, the drawers over it, and the
// one tap that does whatever a tile needs doing.
//
// Host, not logic. Every rule it enforces is asked of js/farm.js, js/terrain.js,
// js/campaign.js, js/rank.js or js/economy.js — this file owns DOM, canvas,
// input and the Arcade calls, and nothing here decides what anything costs,
// how fast anything grows, or where anything may stand.
//
// THE ONE-TAP RULE. Tapping a tile does the obvious thing outright: a ripe crop
// is harvested, a thirsty one is watered, a stone is picked off, wild ground is
// worked one step on towards a bed. Only a tile with a CHOICE to make (bare
// earth, or a plant you might move, dig up or feed) opens a drawer.
//
// THE NOOKS. Ponds, beehives and compost stand in the strips between tiles,
// not on them. Tapping one opens its drawer; placing one (from the drawer, or
// moving one already out) lights every nook it could go in, and a tap anywhere
// near one puts it there.
//
// THE MOUNTAIN SCROLLS. Ten shelves do not fit a phone, so the canvas is a
// window onto a tall world: drag (or wheel) to move it, and a press that does
// not travel is a tap. The camera is session state — it is not saved, and a
// fresh visit frames the highest shelf you own with the next one above it.
//
// MOVING THINGS. Any plant or structure can be picked up and set down anywhere
// it fits, keeping everything it had grown. While something is being moved the
// farm shows, on every tile, how well it would do there (js/terrain.js) — the
// stars ARE the explanation of why the mountain is not six identical shelves.
//
// EVALUATE ON LOOK. There are no timers. Every read of the farm brings it up to
// date against wall time first, which is what makes closing the app for a week
// cost nothing and why this file never schedules anything but its own repaint.

import { WORLD, TUNING, FRUITS, MAX_LEVEL, STRUCTURES, STRUCTURE_KINDS, isStructure, spanOf, farmOf, radiusOf } from './constants.js';
import {
  evaluateFarm, eachPlot, plotAt, isRipe, isPlant, progressOf, needsWater,
  msUntilNextRipe, msUntilRipeAt, soonestRipening, anchorFor,
  plant, placeStructure, water, harvest, fertilize, dig, move,
  addTerrace, nextTerraceIndex, installSprinkler, installIrrigation,
  structureAt, canPlaceInNook, takeStructure, moveStructure,
  workGround, needsWork, tilesNeedingWork, groundAt, rockAt, isSowable, TILLED,
  installChannel, setChannel,
} from './farm.js';
import {
  fitOf, gradeInfo, likesOf, moistureAt, moistureFor, altitudeOf,
  ALTITUDE_NAMES, MOISTURE_NAMES, ALTITUDES, MOISTURES,
} from './terrain.js';
import { paintKitIcon } from './kit-art.js';
import { withChip, paintChip } from './chips.js';
import { paintFruit } from './fruit-art.js';
import { paintRoughGround, paintStone, paintChannel, paintSluice, paintNookTarget } from './ground-art.js';
import {
  spend, seedCount, takeSeed, addSeeds, harvestInto, crateSize,
  buyFarm, canBuyFarm, canGoToMarket, couldUseAHand,
  rankOfCampaign, seedLock, terraceLock, structureLock, equipmentLock,
  kitCount, addKit, takeKit, returnDug,
} from './campaign.js';
import { RANKS, MAX_RANK, rankInfo, progressOf as rankProgress, unlocksAt, rankForSeed, rankForTerrace, rankForStructure, rankForEquipment } from './rank.js';
import {
  canBuy, priceOfSeed, priceOfTerrace, priceOfEquipment, priceOfStructure, priceOfFertilizer,
} from './economy.js';
import {
  LAYOUT, groundYOf, groundYAt, tileGeom, plotGeom, tileAtPoint, forSaleBox,
  maxScroll, scrollToTerrace, NOOKS, nookExists, nookGeom, nookAtPoint, streamCrossing, SHELF_H,
} from './farm-layout.js';
import {
  farmThemeOf, paintFarmSky, paintSky, paintRidges, paintHillside, paintStream, paintTerrace,
  paintFoot, paintForSale, paintTerracePrice, paintAltitudeMarkers, paintFog, paintLanterns,
  paintFireflies, paintCart, cartBox,
} from './farm-scene.js';
import {
  paintPlant, paintSoil, paintStructure, paintGlint, paintFitBadge,
  paintProgressRing, paintCountdown, paintPlantHint, stageOf,
} from './plant-art.js';
import { countdown, money } from './format.js';
import { makeEffects, pruneEffects, resetEffects, dropletAt, floatAt, FX } from './effects.js';
import { fruitCard, lockedCard, paintCardsIn } from './cards.js';
import { sfx } from './sfx.js';

const $ = (id) => document.getElementById(id);
const COLS = TUNING.tilesPerTerrace;

// The watering can: a short arc of droplets over the plot, in the stream's own
// colour. Rate-limited to one pour per plot per second so a player tapping fast
// gets water, not a firehose.
const POUR_MS = 520;
const POUR_COOLDOWN_MS = 900;

// The one scripted camera move in the game: after the first appraisal the view
// starts at the top of the mountain — every shelf and its price in one sweep,
// the whole campaign at a glance — and comes down to the terrace that is for
// sale. Interruptible: a touch lands it at once.
const PAN_MS = 2600;

// A press that travels further than this (CSS px) is a drag, not a tap.
const DRAG_SLOP = 8;
// The flick: how fast a released drag keeps coasting, and how quickly it stops.
const COAST_DECAY = 0.0045;      // per ms
const COAST_MIN = 0.02;          // world units per ms below which it is still

// How far up the chain the shop lets you peer at seeds you have not met.
const LOCKED_PEEK = 3;

// Bulk verbs appear once there is more than one of the thing to do: one ripe
// plot is a tap, five are a chore.
const BULK_MIN = 2;

const STARS = (n) => '★'.repeat(n) + '☆'.repeat(4 - n);

export function makeFarmHost({ canvas, save, getSettings, wallNow, loop, rng, onFarmBought, onGoToMarket }) {
  const fx = makeEffects();
  const pouring = new Map();          // plot key → t0, for the pour arc
  let open = null;                    // { ti, col } while the plot sheet is up
  // What is being placed, if anything:
  //   { ti, col }            a plant being moved, by its tile
  //   { ti, k, nook: true }  a structure being moved out of nook k
  //   { kit: kind }          a structure out of the drawer, looking for a nook
  let moving = null;
  let scale = 1, offX = 0;
  let viewH = WORLD.height;           // world units the canvas shows top to bottom
  let scrollY = null;                 // world y at the top of the view (null: not framed yet)
  let coast = 0;                      // world units per ms, after a flick
  let lastFrame = null;
  let pan = null;                     // { t0, from, to } while the opening pan runs
  let live = false;
  // The little ceremonies: a sparkle running along a shelf that just got
  // something installed on it, and the pictures of what a new rank opened,
  // rising over the farm.
  const sweeps = [];                  // { ti, t0, ms }
  const unlockFlights = [];           // { keys, t0 }
  // Fruit on its way from a harvested plot down to the cart: { level, x, y, t0, ms }.
  // The cart shows the crate LESS what is still in the air, so the heap grows
  // as each one lands rather than before it has left the tree.
  const toCart = [];
  // What the last rank-up opened, as unlocksAt keys ('structure:beehive',
  // 'seed:4', 'channel:channel' …): those items wear a "new" sparkle in the
  // shop this session, and the Shop button a dot until the shop is opened.
  const fresh = new Set();
  // Pictures in the drawers, painted once their sheet is actually visible (a
  // display:none canvas measures 0). holder id → [{ el, paint }]
  const art = new Map();

  const ctx = canvas.getContext('2d');

  // ── the camera ─────────────────────────────────────────────────────────
  // Fit the world's WIDTH to the canvas — the shelves are the thing, and they
  // should fill the phone — but on a wide screen stop zooming once the view is
  // less than a few shelves tall.
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    scale = Math.min(canvas.width / LAYOUT.width, canvas.height / 520) || 1;
    offX = (canvas.width - LAYOUT.width * scale) / 2;
    viewH = canvas.height / scale;
    if (scrollY != null) scrollY = clampScroll(scrollY);
  }

  function clampScroll(y) { return Math.max(0, Math.min(maxScroll(viewH), y)); }

  function frameHome(c) {
    const owned = c.farm ? c.farm.terraces.length : 1;
    return scrollToTerrace(Math.max(0, owned - 1), viewH);
  }

  function cameraY(tMs) {
    if (pan) {
      const u = (tMs - pan.t0) / (pan.ms || PAN_MS);
      if (u >= 1) { scrollY = pan.to; pan = null; }
      else if (u > 0) {
        const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;   // ease in-out
        return pan.from + (pan.to - pan.from) * e;
      } else return pan.from;
    }
    return scrollY;
  }

  function landCamera() {
    if (pan) { scrollY = pan.to; pan = null; }
    coast = 0;
  }

  // Screen → world, at the camera's current resting place (taps land the
  // camera first, so a tap during a move hits what the player sees when it
  // stops).
  //
  // Each axis uses its OWN backing-to-CSS ratio. They are equal when the canvas
  // was sized for the box it is in — but if the box changed since (the rank
  // strip appearing above it, a sheet, the launcher's chrome), the browser
  // stretches the old backing store to fit, and a single ratio taken off the
  // width put every tap low by a distance that grew down the screen: a tap on
  // the cart at the foot of the mountain landed on the tree a shelf above it.
  function toWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const rx = canvas.width / (rect.width || 1);
    const ry = canvas.height / (rect.height || 1);
    return {
      x: ((clientX - rect.left) * rx - offX) / scale,
      y: ((clientY - rect.top) * ry) / scale + scrollY,
    };
  }

  function cssToWorld(px) {
    const rect = canvas.getBoundingClientRect();
    const ry = canvas.height / (rect.height || 1);
    return (px * ry) / scale;
  }

  // ── drawing ────────────────────────────────────────────────────────────

  function draw(tMs) {
    const c = save.get();
    const settings = getSettings();
    const th = farmThemeOf(settings);
    // Reduced motion stops everything on the mountain; the launcher's power
    // saver stops the same half of it. What carries information holds still at
    // full strength — the glint over a ripe crop, the 种 over ground you can
    // plant — and what is pure decoration is simply gone.
    const motion = settings.reducedMotion || settings.powerSaver ? 0 : 1;
    const owned = c.farm ? c.farm.terraces.length : 0;

    if (scrollY == null) scrollY = frameHome(c);
    // the flick coasts to a stop, closed-form per frame off the host clock
    if (coast && lastFrame != null) {
      const dt = Math.min(64, tMs - lastFrame);
      scrollY = clampScroll(scrollY + coast * dt);
      coast *= Math.exp(-COAST_DECAY * dt);
      if (Math.abs(coast) < COAST_MIN) coast = 0;
    }
    lastFrame = tMs;
    const camY = cameraY(tMs);
    const view = { top: camY - 40, bottom: camY + viewH + 40 };

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    paintFarmSky(ctx, th, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, offX, -camY * scale);

    paintSky(ctx, th, tMs, motion, view);
    paintRidges(ctx, th, view);
    paintHillside(ctx, th, view);
    paintStream(ctx, th, tMs, motion, view);

    const now = wallNow();
    const plots = c.farm ? eachPlot(c.farm) : [];
    const anyRipe = plots.some(({ plot }) => isRipe(plot));
    const canSowAny = c.farm ? holdsAnythingToPlace(c) : false;

    // Far shelves first: a tall tree on a lower shelf leans over the wall of
    // the one above it, and has to be drawn on top of it.
    for (let i = TUNING.terraceCosts.length - 1; i >= 0; i--) {
      const gy = groundYOf(i);
      if (gy - LAYOUT.treeH - 20 > view.bottom || gy + LAYOUT.wallH < view.top) continue;
      const terrace = c.farm && c.farm.terraces[i];
      paintTerrace(ctx, th, i, i < owned, {
        sprinkler: !!(terrace && terrace.sprinkler),
        irrigated: !!(c.farm && c.farm.irrigation),
        tMs, motion,
      });
      if (terrace) drawShelf(c, i, terrace, plots, tMs, motion, anyRipe, canSowAny, now);
    }
    paintFoot(ctx, th, tMs, motion, view);
    paintCart(ctx, th, cartShows(c, tMs), tMs, motion);
    paintAltitudeMarkers(ctx, th, view);

    if (c.farm && !moving) {
      const next = soonestRipening(c.farm, now);
      if (next) drawCountdown(c, next);
    }

    // Every shelf ABOVE the one for sale wears its price, small and unlit.
    const forSale = forSaleIndex(c);
    for (let i = (forSale ?? owned) + 1; i < TUNING.terraceCosts.length; i++) {
      paintTerracePrice(ctx, th, i, priceOfTerrace(i));
    }

    // One thing for sale at a time — the next shelf up the mountain, or, before
    // there is a farm at all, the bottom one with the whole farm attached.
    if (forSale != null && !moving) {
      const price = c.farm ? priceOfTerrace(forSale) : priceOfEquipment('farm');
      const lock = c.farm ? terraceLock(c, forSale) : null;
      const note = lock ? `Rank ${rankForTerrace(forSale)}` : null;
      paintForSale(ctx, th, forSale, price, tMs, motion, note);
      if (!lock && canBuy(c.cash, price)) {
        const box = forSaleBox(forSale);
        ctx.save();
        ctx.translate(box.x + box.w * 0.5, box.y + box.h);
        paintGlint(ctx, box.h, tMs, motion);
        ctx.restore();
      }
    }

    drawSweeps(tMs, motion);
    pruneEffects(fx, tMs);
    drawPour(tMs);
    paintFog(ctx, th, tMs, motion, view);
    paintFireflies(ctx, th, tMs, motion, view);
    paintLanterns(ctx, th, tMs, motion, view);
    drawToCart(tMs);
    drawFloats(tMs, settings);
    drawUnlockFlights(tMs, camY, motion);
  }

  // The crate as the cart should show it right now: everything picked, less
  // whatever is still flying down to it.
  function cartShows(c, tMs) {
    const shown = Object.assign(Object.create(null), c.crate || {});
    for (const f of toCart) if (tMs < f.t0 + f.ms && shown[f.level] > 0) shown[f.level]--;
    return shown;
  }

  // A few of a harvest's fruit, arcing down the mountain into the cart.
  function sendToCart(ti, col, span, level, count) {
    if (getSettings().reducedMotion) return;
    const g = plotGeom(ti, col, span);
    const box = cartBox();
    const t0 = performance.now();
    for (let i = 0; i < Math.min(count, 4); i++) {
      toCart.push({
        level, t0: t0 + i * 90, ms: 650 + Math.min(900, Math.abs(box.y - g.baseY) * 0.9),
        x: g.cx + (i - 1.5) * 6, y: g.baseY - g.h * 0.6,
        tx: box.x + box.w * 0.5 + (i - 1.5) * 4, ty: box.y + box.h * 0.45,
      });
    }
  }

  function drawToCart(tMs) {
    for (let i = toCart.length - 1; i >= 0; i--) {
      const f = toCart[i];
      const u = (tMs - f.t0) / f.ms;
      if (u >= 1) { toCart.splice(i, 1); continue; }
      if (u < 0) continue;
      // up out of the plant, then a long fall down the mountain
      const e = u * u * (3 - 2 * u);
      const x = f.x + (f.tx - f.x) * e;
      const y = f.y + (f.ty - f.y) * (u * u) - Math.sin(u * Math.PI) * 26;
      const r = 4.5 - u * 1.2;
      const worldR = radiusOf(f.level);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(r / worldR, r / worldR);
      paintFruit(ctx, f.level, worldR);
      ctx.restore();
    }
  }

  // A run of sparkles along a shelf's row of tiles, out from the stream: the
  // channel filling, the sprinkler's pipe going in, the new terrace being
  // pegged out. Under reduced motion there is no run — the thing is simply
  // there, and its float says so.
  function drawSweeps(tMs, motion) {
    for (let i = sweeps.length - 1; i >= 0; i--) {
      const s = sweeps[i];
      const u = (tMs - s.t0) / s.ms;
      if (u >= 1 || !motion) { sweeps.splice(i, 1); continue; }
      if (u < 0) continue;
      const a = tileGeom(s.ti, 0), b = tileGeom(s.ti, COLS - 1);
      const x0 = a.x, x1 = b.x + b.w;
      const head = x0 + (x1 - x0) * Math.min(1, u * 1.25);
      for (let k = 0; k < 7; k++) {
        const x = head - k * 9;
        if (x < x0) break;
        const y = groundYAt(s.ti, x) - LAYOUT.setback - 8 - Math.sin((x - x0) / 11 + k) * 3;
        ctx.globalAlpha = (1 - k / 7) * (1 - Math.max(0, u - 0.8) / 0.2);
        sparkleAt(x, y, 3.6 - k * 0.35);
      }
      ctx.globalAlpha = 1;
    }
  }

  function sparkleAt(x, y, r) {
    ctx.fillStyle = '#ffd97a';
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2, b = a + Math.PI / 4;
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      ctx.lineTo(x + Math.cos(b) * r * 0.28, y + Math.sin(b) * r * 0.28);
    }
    ctx.closePath();
    ctx.fill();
  }

  // What a new rank opened, as pictures: each pops in under the "Rank N!"
  // float, one after another, holds, and drifts up and away. The seed is the
  // real fruit and the kit is its own painting — the same pictures the shop
  // will show them under, so the player recognises them there.
  function drawUnlockFlights(tMs, camY, motion) {
    for (let i = unlockFlights.length - 1; i >= 0; i--) {
      const f = unlockFlights[i];
      const life = 3400;
      const u = (tMs - f.t0) / life;
      if (u >= 1) { unlockFlights.splice(i, 1); continue; }
      if (u < 0) continue;
      const n = f.keys.length;
      const gap = Math.min(64, (LAYOUT.width - 40) / Math.max(1, n));
      f.keys.forEach((key, j) => {
        const local = Math.max(0, Math.min(1, (u - 0.12 * j / Math.max(1, n)) / 0.9));
        if (local <= 0) return;
        const pop = local < 0.12 ? local / 0.12 : 1;
        const scale = motion ? 0.6 + 0.4 * Math.min(1, pop * 1.15) : 1;
        const rise = motion ? Math.max(0, local - 0.7) * 60 : 0;
        const alpha = local > 0.8 ? (1 - local) / 0.2 : Math.min(1, pop * 1.5);
        const x = LAYOUT.width / 2 + (j - (n - 1) / 2) * gap;
        const y = camY + viewH * 0.35 + 52 - rise;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.translate(x, y);
        ctx.scale(scale, scale);
        ctx.fillStyle = 'rgba(47, 38, 25, 0.82)';
        ctx.beginPath();
        ctx.arc(0, 0, 25, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffd97a';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (key.startsWith('seed:')) {
          const level = Number(key.slice(5));
          const r = radiusOf(level);
          const k = 13 / r;
          ctx.translate(0, 2);
          ctx.scale(k, k);
          paintFruit(ctx, level, r);
        } else {
          ctx.translate(0, 25 * 0.12);
          paintKitIcon(ctx, iconOfUnlock(key), 46);
        }
        ctx.restore();
      });
    }
  }

  function iconOfUnlock(key) {
    const [type, k] = key.split(':');
    if (type === 'structure') return k;
    if (type === 'terrace') return 'terrace';
    return k;                        // channel, sprinkler, irrigation
  }

  // One shelf's ground and everything standing on it, back to front: the
  // channel along the back of the shelf, then what stands in the nooks (it
  // leans in behind the plants either side), then the ground tile by tile,
  // then the plants.
  function drawShelf(c, ti, terrace, plots, tMs, motion, anyRipe, canSowAny, now) {
    const watered = !!(c.farm.irrigation || terrace.sprinkler);
    if (terrace.channel) drawChannel(terrace, ti, tMs, motion);
    for (let k = 0; k < NOOKS; k++) {
      const kind = terrace.nooks[k];
      if (kind) drawNook(ti, k, kind, tMs, motion);
    }
    // the ground — bare tiles get the lit rim that says "plant here", and
    // every tile shows how wet its soil is; ground not yet made shows how far
    // it has got
    for (let col = 0; col < COLS; col++) {
      const t = tileGeom(ti, col);
      const p = plotAt(c.farm, ti, col);
      if (p && p.span > 1 && col !== p.col) continue;      // drawn with its first tile
      const w = p ? plotGeom(ti, p.col, p.span).w : t.w;
      const cx = p ? plotGeom(ti, p.col, p.span).cx : t.cx;
      const wet = watered || (p && isPlant(p) && p.wateredUntilMs > now);
      const moisture = p ? moistureFor(terrace, ti, p.col, p.span) : moistureAt(terrace, ti, col);
      const ground = terrace.ground[col];
      ctx.save();
      ctx.translate(cx, groundYAt(ti, cx) - LAYOUT.setback);
      // the soil lies along the hill; the plants on it stand upright
      ctx.save();
      ctx.rotate(Math.atan2(groundYAt(ti, cx + w / 2) - groundYAt(ti, cx - w / 2), w));
      if (!p && ground < TILLED) {
        paintRoughGround(ctx, w, LAYOUT.soilH + 2, ground, { seed: seedOf(ti, col), moisture, tMs, motion });
      } else {
        paintSoil(ctx, w, LAYOUT.soilH + 2, { wet, bare: !p, moisture });
        if (!p && terrace.rocks[col]) {
          ctx.translate(0, -LAYOUT.soilH - 1);
          paintStone(ctx, w, seedOf(ti, col));
        }
      }
      ctx.restore();
      if (!p && canSowAny && !moving && isSowable(c.farm, ti, col)) paintPlantHint(ctx, LAYOUT.plantH, tMs, motion);
      ctx.restore();
    }
    for (const plot of terrace.plots) drawPlot(c, ti, plot, watered, tMs, motion, anyRipe, now);
    if (moving) drawMoveOverlay(c, ti, tMs, motion);
  }

  // The channel: a cut along the back of the shelf from the stream's bank out to
  // the end of the row, on whichever side(s) the shelf's tiles are, with its
  // gate at the water.
  function drawChannel(terrace, ti, tMs, motion) {
    const th = farmThemeOf(getSettings());
    const { lo, hi } = streamCrossing(ti);
    const back = -SHELF_H - 1.5;                    // the back edge of the shelf's earth
    const runs = [];
    const first = tileGeom(ti, 0), last = tileGeom(ti, COLS - 1);
    const trace = (a, b) => {
      const pts = [];
      const n = Math.max(2, Math.ceil(Math.abs(b - a) / 6));
      for (let i = 0; i <= n; i++) {
        const x = a + (b - a) * (i / n);
        pts.push([x, groundYAt(ti, x) + back]);
      }
      return pts;
    };
    if (first.x < lo) runs.push(trace(lo - 1, first.x + 2));
    if (last.x + last.w > hi) runs.push(trace(hi + 1, last.x + last.w - 2));
    paintChannel(ctx, runs, { open: terrace.channelOpen, tMs, motion, water: th.stream, light: th.streamLight });
    for (const pts of runs) {
      const [x, y] = pts[0];
      ctx.save();
      ctx.translate(x + (pts[1][0] > x ? 1.5 : -1.5), y + 2);
      paintSluice(ctx, terrace.channelOpen, pts[1][0] > x ? 1 : -1);
      ctx.restore();
    }
  }

  // What stands in nook k: set a little back and a little smaller than the
  // plants either side, which it stands between and behind.
  function drawNook(ti, k, kind, tMs, motion) {
    const n = nookGeom(ti, k);
    const isMoving = moving && moving.nook && moving.ti === ti && moving.k === k;
    ctx.save();
    ctx.translate(n.cx, n.baseY - LAYOUT.soilH * 0.55);
    if (isMoving) ctx.globalAlpha = 0.45 + 0.25 * Math.sin(tMs / 180);
    paintStructure(ctx, kind, LAYOUT.nookW, 48, { tMs, motion, seed: seedOf(ti, k) + 3 });
    ctx.restore();
  }

  // A plot's identity, as one integer: phases the sway and the blinks so a
  // shelf does not lean or wink in unison. Derived from the address, so it is
  // the same every frame.
  function seedOf(ti, col) { return ti * 31 + col * 7; }

  function drawPlot(c, ti, plot, watered, tMs, motion, anyRipe, now) {
    const g = plotGeom(ti, plot.col, plot.span);
    const isMoving = moving && !moving.nook && !moving.kit && moving.ti === ti && moving.col === plot.col;
    ctx.save();
    ctx.translate(g.cx, g.baseY);
    if (isMoving) ctx.globalAlpha = 0.45 + 0.25 * Math.sin(tMs / 180);
    const ripe = isRipe(plot);
    // the ring is a glance-at gauge: one size for every plot, however tall
    // the plant over it is allowed to grow
    if (!ripe) paintProgressRing(ctx, LAYOUT.plantH * 0.8, progressOf(plot));
    // A plant is drawn a little wider than its tiles — it leans out over half
    // of each nook beside it — so the shelf reads as a row of plants with
    // things tucked in between, not as plants in boxes.
    paintPlant(ctx, {
      kind: plot.kind, level: plot.level, progress: progressOf(plot),
      mature: plot.mature, ripe, span: plot.span, w: g.w + LAYOUT.tileGap * 0.5,
    }, g.h, { tMs, motion, seed: seedOf(ti, plot.col) });
    // Thirst glints only when nothing anywhere is ripe — the same "one tap,
    // here" as a ripe glint, kept from twinkling at a farm in full production.
    const wet = watered || plot.wateredUntilMs > now;
    if (!moving && !anyRipe && !wet && !ripe) paintGlint(ctx, g.h * 0.7, tMs, motion);
    ctx.restore();
  }

  // While a plant is being moved, every tile on every shelf you own says how it
  // would do there — or nothing, if it would not fit. While a structure is
  // being placed, every nook it could go in lights up instead.
  function drawMoveOverlay(c, ti, tMs, motion) {
    if (moving.nook || moving.kit) {
      for (let k = 0; k < NOOKS; k++) {
        const self = moving.nook && moving.ti === ti && moving.k === k;
        if (!self && !canPlaceInNook(c.farm, ti, k)) {         // null means it can go here
          const n = nookGeom(ti, k);
          const reach = (plotAt(c.farm, ti, k) ? 1 : 0) + (plotAt(c.farm, ti, k + 1) ? 1 : 0);
          ctx.save();
          ctx.translate(n.cx, n.baseY - LAYOUT.soilH * 0.5);
          paintNookTarget(ctx, 7, reach, tMs, motion);
          ctx.restore();
        }
      }
      return;
    }
    const from = plotAt(c.farm, moving.ti, moving.col);
    if (!from) return;
    // Badges sit on the face of the shelf's wall, under the tile they are
    // about, so they never hide the plants the player is arranging around.
    for (let col = 0; col < COLS; col++) {
      const anchor = anchorFor(c.farm, ti, col, from.level, ti === moving.ti ? from : null);
      if (anchor == null) continue;                       // would not fit: say nothing
      const t = tileGeom(ti, col);
      ctx.save();
      ctx.translate(t.cx, t.groundY + LAYOUT.wallH * 0.5);
      paintFitBadge(ctx, fitOf(c.farm, ti, anchor, from.level, from).grade, 15);
      ctx.restore();
    }
  }

  function drawCountdown(c, { ti, col, ms }) {
    const p = plotAt(c.farm, ti, col);
    const g = plotGeom(ti, col, p ? p.span : 1);
    ctx.save();
    ctx.translate(g.cx, g.baseY);
    paintCountdown(ctx, countdown(ms), LAYOUT.plantH * 0.8, { level: p ? p.level : null });
    ctx.restore();
  }

  function holdsAnythingToPlace(c) {
    for (let level = 1; level <= MAX_LEVEL; level++) if (seedCount(c, level) > 0) return true;
    return STRUCTURE_KINDS.some((k) => kitCount(c, k) > 0);
  }

  // Droplets and the pour arc, closed-form readers over the shared effects
  // machinery — no per-frame integration, so a dropped frame cannot desync.
  function drawPour(tMs) {
    for (const p of fx.droplets) {
      const s = dropletAt(p, tMs);
      if (s.alpha <= 0) continue;
      ctx.globalAlpha = s.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawFloats(tMs, settings) {
    if (!fx.floats.length) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const th = farmThemeOf(settings);
    for (const f of fx.floats) {
      const s = floatAt(f, tMs, !!settings.reducedMotion);
      if (s.alpha <= 0) continue;
      const size = 14 * f.scale * (settings.fontScale || 1);
      ctx.font = `800 ${size}px system-ui, sans-serif`;
      ctx.globalAlpha = s.alpha;
      ctx.lineWidth = Math.max(2, size * 0.16);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.strokeText(f.text, s.x, s.y);
      ctx.fillStyle = f.color || th.text;
      ctx.fillText(f.text, s.x, s.y);
    }
    ctx.globalAlpha = 1;
  }

  // ── the dig ────────────────────────────────────────────────────────────
  // A puff of earth (and for a stone, a few chips of it) off a worked tile.
  // Same droplet machinery as the pour, in the ground's own colours.
  function puff(ti, col, stone) {
    const t = tileGeom(ti, col);
    burst(t.cx, t.baseY - LAYOUT.soilH, stone ? ['#a59c8b', '#7b7366', '#cbc3b1'] : ['#9a7551', '#7a5c3c', '#c9b48a']);
  }

  function burst(x, y, colors, n = 12, speed = 26) {
    if (getSettings().reducedMotion) return;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * (0.15 + 0.7 * (i / (n - 1)));
      const sp = speed + (i * 37 % 19);
      fx.droplets.push({
        x: x + (i % 5 - 2) * 3, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        r: 0.9 + (i % 3) * 0.45,
        color: colors[i % 3],
        t0: t0 + (i % 4) * 25, life: 480,
      });
    }
  }

  // ── the pour ───────────────────────────────────────────────────────────
  // Reduced motion gets the soil darkening and nothing that flies.
  function pour(ti, col, span) {
    if (getSettings().reducedMotion) return;
    const g = plotGeom(ti, col, span);
    const th = farmThemeOf(getSettings());
    const t = performance.now();
    for (let i = 0; i < 10; i++) {
      const u = i / 10;
      fx.droplets.push({
        x: g.cx - g.w * 0.34, y: g.baseY - LAYOUT.plantH * 0.95,
        vx: 40 + u * 26, vy: -30 + u * 20,
        r: 1.1 + (i % 3) * 0.5,
        color: i % 3 === 0 ? th.shimmer : th.stream,
        t0: t + u * POUR_MS * 0.5, life: POUR_MS,
      });
    }
  }

  function float(ti, col, span, text, color, dy = 0) {
    const g = plotGeom(ti, col, span);
    fx.floats.push({
      x: g.cx, y: g.baseY - g.h * 0.8 - dy, t0: performance.now(), life: FX.floatMs * 1.3,
      text, scale: 1.05, color: color || null,
    });
  }

  // ── the one tap ────────────────────────────────────────────────────────

  // Which terrace wears the 出售 sign. Before the first appraisal there is no
  // farm and nothing is for sale; after it, the starter terrace is — and that
  // one sign IS the "buy the farm" beat.
  function forSaleIndex(c) {
    if (!c.farm) return c.phase === 'buy-farm' ? 0 : null;
    return nextTerraceIndex(c.farm);
  }

  function onTap(clientX, clientY) {
    if (!live) return;
    landCamera();
    const c = save.get();
    if (scrollY == null) scrollY = frameHome(c);
    if (c.farm) evaluateFarm(c.farm, wallNow());
    const { x, y } = toWorld(clientX, clientY);

    if (moving) { tapWhileMoving(c, x, y); return; }

    // the 出售 sign first: it hangs over the shelf it sells
    const forSale = forSaleIndex(c);
    if (forSale != null && inBox(forSaleBox(forSale), x, y)) { showTerrace(forSale); return; }

    // the cart at the foot of the mountain: the stall, stowed — it goes to market
    if (inBox(cartBox(), x, y)) { tapCart(c); return; }

    if (!c.farm) return;
    // What the player SEES under their finger wins. A plant first — a tree's
    // crown rises past its own shelf's band and over the shelf above, and a tap
    // on the fruit is a tap on the tree, not on the ground behind it — unless
    // a structure stands in a nook on the same shelf right there (tight reach,
    // so the plants either side keep their own taps). Then bare ground.
    const plantHit = plantAtPoint(c, x, y);
    const nook = nookAtPoint(x, y, c.farm.terraces.length, LAYOUT.nookTap);
    const nookHit = nook && structureAt(c.farm, nook.ti, nook.k) ? nook : null;
    if (nookHit && (!plantHit || plantHit.ti >= nookHit.ti)) { showNook(nookHit.ti, nookHit.k); return; }
    if (plantHit) { tapTile(plantHit.ti, plantHit.col); return; }
    const hit = tileAtPoint(x, y, c.farm.terraces.length);
    if (!hit) return;
    tapTile(hit.ti, hit.col);
  }

  // How much of its height budget a plant fills at each growth stage — the
  // part of the picture a finger can land on.
  const STAGE_REACH = { seed: 0.3, sprout: 0.55, sapling: 0.6, young: 0.8 };

  // The plant drawn under world point (x, y), or null: a box over its tiles
  // (and the half-nooks it leans over), from a little below its ground line up
  // to the top of what it currently is. Lower shelves are drawn over higher
  // ones, so they are asked first.
  function plantAtPoint(c, x, y) {
    for (let ti = 0; ti < c.farm.terraces.length; ti++) {
      for (const plot of c.farm.terraces[ti].plots) {
        const g = plotGeom(ti, plot.col, plot.span);
        const half = (g.w + LAYOUT.tileGap * 0.5) / 2;
        if (x < g.cx - half || x > g.cx + half) continue;
        const stage = stageOf({ kind: plot.kind, progress: progressOf(plot), mature: plot.mature, ripe: isRipe(plot) });
        const top = g.baseY - g.h * (STAGE_REACH[stage] ?? 1.05);
        if (y >= top && y <= g.groundY + LAYOUT.wallH * 0.5) return { ti, col: plot.col };
      }
    }
    return null;
  }

  function tapCart(c) {
    if (canGoToMarket(c)) {
      // the Market button's own handler if the host was given it; otherwise
      // press the button — a loaded cart must never claim to be empty
      if (onGoToMarket) onGoToMarket();
      else if (typeof $('to-market').click === 'function') $('to-market').click();
      return;
    }
    sfx('menu-click');
    const b = cartBox();
    fx.floats.push({
      x: b.x + b.w / 2, y: b.y - 4, t0: performance.now(), life: FX.floatMs,
      text: c.farm ? 'Empty — pick something 空' : 'Empty 空', scale: 0.85, color: null,
    });
  }

  function tapTile(ti, col) {
    const c = save.get();
    const plot = plotAt(c.farm, ti, col);
    if (plot && isRipe(plot)) { doHarvest(ti, plot.col); return; }
    if (plot && needsWater(c.farm, ti, plot.col, wallNow())) { doWater(ti, plot.col); return; }
    if (!plot && needsWork(c.farm, ti, col)) { doWork(ti, col); return; }
    showPlot(ti, col);
  }

  const WORK_WORDS = {
    stone: 'Stone off 捡石', cleared: 'Cleared 清理', conditioned: 'Conditioned 改土', tilled: 'Tilled 翻土',
  };

  function doWork(ti, col, quiet = false) {
    const c = save.get();
    const did = workGround(c.farm, ti, col, wallNow());
    if (!did) return null;
    puff(ti, col, did === 'stone' || did === 'cleared');
    if (!quiet) {
      sfx('till');
      float(ti, col, 1, WORK_WORDS[did], did === 'tilled' ? '#9fd36a' : null);
    }
    save.touch();
    if (!quiet) refresh();
    return did;
  }

  function doHarvest(ti, col, quiet = false) {
    const c = save.get();
    const plot = plotAt(c.farm, ti, col);
    const span = plot ? plot.span : 1;
    const picked = harvest(c.farm, ti, col, wallNow());
    if (!picked) return null;
    const got = harvestInto(c, picked, rng);
    if (!quiet) sfx('harvest', { level: picked.level });
    sendToCart(ti, col, span, picked.level, picked.count);
    float(ti, col, span, `+${picked.count} ${FRUITS[picked.level - 1].name}`);
    if (got && got.xp) float(ti, col, span, `+${got.xp} XP`, '#9fd36a', 16);
    if (got && got.bonusSeed != null) {
      // the pineapple's golden hour: a seed falls out of the crown
      sfx('discover');
      float(ti, col, span, `+1 ${FRUITS[got.bonusSeed - 1].name} seed`, '#f0a03c', 32);
    }
    if (got && got.rankUp) celebrateRank(got.rankUp);
    save.touch();
    if (!quiet) refresh();
    return got;
  }

  function doWater(ti, col, quiet = false) {
    const c = save.get();
    const key = `${ti}:${col}`;
    const t = performance.now();
    if (pouring.has(key) && t - pouring.get(key) < POUR_COOLDOWN_MS) return false;
    if (!water(c.farm, ti, col, wallNow())) return false;
    const plot = plotAt(c.farm, ti, col);
    pouring.set(key, t);
    pour(ti, col, plot ? plot.span : 1);
    if (!quiet) sfx('water');
    save.touch();
    if (!quiet) refresh();
    return true;
  }

  // The bulk verbs: everything ripe, picked; everything thirsty, watered. One
  // sound for the lot — ten harvest chimes on top of each other is noise.
  function harvestAll() {
    const c = save.get();
    evaluateFarm(c.farm, wallNow());
    let top = 0;
    for (const { ti, col, plot } of eachPlot(c.farm)) {
      if (!isRipe(plot)) continue;
      const got = doHarvest(ti, col, true);
      if (got) top = Math.max(top, got.level);
    }
    if (top) sfx('harvest', { level: top });
    refresh();
  }

  // One job on every tile that wants one: a new shelf is three presses — clear
  // it, condition it, till it — and the stones come off in the same sweep.
  function workAll() {
    const c = save.get();
    evaluateFarm(c.farm, wallNow());
    let any = false;
    for (const { ti, col } of tilesNeedingWork(c.farm)) {
      if (plotAt(c.farm, ti, col)) continue;
      any = !!doWork(ti, col, true) || any;
    }
    if (any) sfx('till');
    refresh();
  }

  function waterAll() {
    const c = save.get();
    const now = wallNow();
    evaluateFarm(c.farm, now);
    let any = false;
    for (const { ti, col } of eachPlot(c.farm)) {
      if (needsWater(c.farm, ti, col, now)) any = doWater(ti, col, true) || any;
    }
    if (any) sfx('water');
    refresh();
  }

  function celebrateRank(rank) {
    const info = rankInfo(rank);
    const keys = unlocksAt(rank).map((u) => `${u.type}:${u.key}`);
    for (const k of keys) fresh.add(k);
    if (keys.length) {
      unlockFlights.push({ keys, t0: performance.now() + 500 });
      $('to-shop').classList.add('fresh');
    }
    sfx('terrace-fanfare');
    fx.floats.push({
      x: LAYOUT.width / 2, y: (scrollY ?? 0) + viewH * 0.35, t0: performance.now(), life: FX.floatMs * 2.6,
      text: `Rank ${rank}! ${info.title} ${info.hanzi}`, scale: 1.6, color: '#ffd97a',
    });
    const el = $('farm-rank');
    if (el) {
      el.classList.remove('flash');
      void el.offsetWidth;
      el.classList.add('flash');
    }
  }

  // ── paying ─────────────────────────────────────────────────────────────
  // Every purchase on the farm goes through here, so every one of them is
  // FELT: the coin sound, the cash figure ticking with a flash, and the price
  // drifting off it. Returns false (and does nothing) if it cannot be paid.
  function pay(c, price) {
    if (!spend(c, price)) return false;
    sfx('coin');
    const el = $('farm-cash');
    el.textContent = money(c.cash);
    el.classList.remove('spent');
    void el.offsetWidth;
    el.classList.add('spent');
    fx.floats.push({
      x: LAYOUT.width * 0.16, y: (scrollY ?? 0) + 16, t0: performance.now(), life: FX.floatMs * 1.1,
      text: `−${money(price)}元`, scale: 0.9, color: '#f0a08f',
    });
    return true;
  }

  // Bring a shelf into view and run the sparkle along it — what an install
  // looks like.
  function showOff(ti, label) {
    const to = scrollToTerrace(ti, viewH);
    if (!getSettings().reducedMotion && scrollY != null && Math.abs(to - scrollY) > 4) {
      pan = { t0: performance.now(), from: scrollY, to, ms: 700 };
      scrollY = to;
    } else scrollY = to;
    sweeps.push({ ti, t0: performance.now() + 450, ms: 1100 });
    if (label) {
      const t = tileGeom(ti, 2);
      fx.floats.push({
        x: LAYOUT.width / 2, y: t.baseY - 40, t0: performance.now() + 450, life: FX.floatMs * 1.5,
        text: label, scale: 1.15, color: '#ffd97a',
      });
    }
  }

  // ── moving ─────────────────────────────────────────────────────────────

  function startMove(ti, col) {
    const c = save.get();
    const plot = plotAt(c.farm, ti, col);
    if (!plot) return;
    moving = { ti, col: plot.col };
    closeSheets();
    $('move-text').textContent = `Moving the ${FRUITS[plot.level - 1].name.toLowerCase()} — tap a spot. More stars, better growing.`;
    refresh();
  }

  // A structure is placed by nook: out of the drawer (`kind`) or out of the
  // nook it stands in (`ti`, `k`).
  function startPlacing(kind, ti = null, k = null) {
    moving = ti == null ? { kit: kind } : { ti, k, nook: true };
    closeSheets();
    const name = STRUCTURES[kind].name.toLowerCase();
    $('move-text').textContent = `Placing the ${name} — tap a lit nook between two plants`;
    refresh();
  }

  function endMove() {
    moving = null;
    refresh();
  }

  // A tap while placing a structure goes to the nearest nook it could stand in
  // on the shelf that was tapped — a generous reach, since nooks are the only
  // targets.
  function tapWhilePlacing(c, x, y) {
    const hit = nookAtPoint(x, y, c.farm.terraces.length, LAYOUT.tileW * 0.75);
    if (!hit) { sfx('menu-click'); return; }
    const now = wallNow();
    if (moving.nook) {
      if (hit.ti === moving.ti && hit.k === moving.k) { endMove(); return; }   // set it back down
      if (!moveStructure(c.farm, moving.ti, moving.k, hit.ti, hit.k, now)) { sfx('menu-click'); return; }
    } else {
      if (canPlaceInNook(c.farm, hit.ti, hit.k) || !takeKit(c, moving.kit)) { sfx('menu-click'); return; }
      if (!placeStructure(c.farm, hit.ti, hit.k, moving.kit, now)) { addKit(c, moving.kit, 1); sfx('menu-click'); return; }
    }
    sfx('buy');
    save.touch();
    moving = null;
    refresh();
  }

  function tapWhileMoving(c, x, y) {
    if (moving.nook || moving.kit) { tapWhilePlacing(c, x, y); return; }
    const hit = tileAtPoint(x, y, c.farm.terraces.length);
    if (!hit) return;
    if (hit.ti === moving.ti) {
      const here = plotAt(c.farm, hit.ti, hit.col);
      const from = plotAt(c.farm, moving.ti, moving.col);
      if (here && here === from) { endMove(); return; }   // set it back down
    }
    const landed = move(c.farm, moving.ti, moving.col, hit.ti, hit.col, wallNow());
    if (landed == null) { sfx('menu-click'); return; }  // doesn't fit there: keep holding it
    const plot = plotAt(c.farm, hit.ti, landed);
    sfx('plant', { level: plot ? plot.level : 1 });
    save.touch();
    moving = null;
    refresh();
  }

  // ── the drawers ────────────────────────────────────────────────────────

  function closeSheets() {
    open = null;
    for (const id of ['shop', 'plot', 'almanac']) if ($(id)) $(id).hidden = true;
  }

  function anySheetUp() {
    return ['shop', 'plot', 'almanac'].some((id) => $(id) && !$(id).hidden);
  }

  function showSheet(id) {
    for (const other of ['shop', 'plot', 'almanac']) if ($(other)) $(other).hidden = other !== id;
  }

  function showPlot(ti, col) {
    const c = save.get();
    open = { ti, col };
    showSheet('plot');
    buildPlotSheet(c, ti, col);
    paintCards();       // the sheet is up NOW, so its chips finally have a size
  }

  // A structure's drawer: what it does for whom, and the two things to do with
  // it.
  function showNook(ti, k) {
    const c = save.get();
    const kind = structureAt(c.farm, ti, k);
    if (!kind) return;
    open = null;
    showSheet('plot');
    const s = STRUCTURES[kind];
    $('plot-title').textContent = `${s.name} ${s.hanzi}`;
    $('plot-spot').hidden = true;
    const helps = [plotAt(c.farm, ti, k), plotAt(c.farm, ti, k + 1)].filter(Boolean)
      .map((p) => FRUITS[p.level - 1].name.toLowerCase());
    $('plot-note').textContent = `${s.note}. ${helps.length
      ? `Helping the ${[...new Set(helps)].join(' and the ')} beside it.`
      : 'Nothing planted beside it yet — it helps the tiles either side.'}`;
    $('plot-seeds').textContent = '';
    rows($('plot-rows'), [
      {
        label: 'Move it', hanzi: '移动', price: null, can: true, note: 'To any free nook on the mountain', icon: 'move',
        go: () => startPlacing(kind, ti, k),
      },
      {
        label: 'Take it up', hanzi: '收起', price: null, can: true, note: 'Back in the drawer', icon: 'dig',
        go: () => {
          const got = takeStructure(c.farm, ti, k, wallNow());
          if (got) addKit(c, got, 1);
          sfx('plant', { level: 1 });
          save.touch();
          closeSheets();
          refresh();
        },
      },
    ]);
  }

  // ── the spot panel ─────────────────────────────────────────────────────
  // What the plot sheet used to say in a sentence — "★☆☆☆ Poor spot: Valley ·
  // Wet soil. Likes hillside, dry soil. Bears 5, grows ×0.89 (variety +5%)" —
  // drawn instead: the plant as it stands, how far along it is, and two
  // three-step gauges, altitude and soil, with a dot on where it IS and a heart
  // on what it LIKES. A poor spot is a dot and a heart two cells apart; nobody
  // has to read "Valley" against "hillside" to see that.
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function gauge(icon, scale, here, likes, labels, names) {
    const g = el('div', 'gauge');
    g.appendChild(el('span', 'gauge-icon', icon));
    scale.forEach((step, i) => {
      const cls = ['gauge-cell'];
      if (step === here) cls.push('here');
      if (likes === step) cls.push('likes');
      if (likes === 'any') cls.push('likes-any');
      const cell = el('span', cls.join(' '), labels[i]);
      cell.setAttribute('title', names[i]);
      g.appendChild(cell);
    });
    return g;
  }

  function buildSpot(c, ti, col, plot) {
    const box = $('plot-spot');
    box.textContent = '';
    box.hidden = false;
    art.set('plot-spot', []);
    const terrace = c.farm.terraces[ti];
    const at = plot ? plot.col : col;
    const span = plot ? plot.span : 1;
    const altitude = altitudeOf(ti);
    const moisture = moistureFor(terrace, ti, at, span);
    const likes = plot ? farmOf(plot.level) : null;
    const now = wallNow();

    const portrait = sized(el('canvas', 'spot-art'), 5.2);
    portrait.setAttribute('role', 'img');
    withArt('plot-spot', portrait, (cv) => paintPortrait(cv, c, ti, at, plot));
    const body = el('div', 'spot-body');

    if (plot) {
      const fit = fitOf(c.farm, ti, plot.col, plot.level, plot);
      const info = gradeInfo(fit.grade);
      const left = msUntilRipeAt(c.farm, ti, plot.col, now);
      const ripe = isRipe(plot);
      const dry = needsWater(c.farm, ti, plot.col, now);
      const status = el('div', `spot-status${ripe ? ' ripe' : dry ? ' dry' : ''}`);
      status.appendChild(el('span', 'spot-time', ripe ? '✨ Ripe' : dry || left == null ? '💧 Thirsty' : `⏱ ${countdown(left)}`));
      const bar = el('span', 'spot-bar');
      const fill = el('i');
      fill.style.width = `${Math.round(progressOf(plot) * 100)}%`;
      bar.appendChild(fill);
      status.appendChild(bar);
      body.appendChild(status);
      const grade = el('div', `spot-grade g${fit.grade + 2}`);
      grade.appendChild(el('span', 'spot-stars', STARS(info.stars)));
      grade.appendChild(el('span', 'spot-grade-name', `${info.name} ${info.hanzi}`));
      body.appendChild(grade);
      body.appendChild(gauge('⛰', ALTITUDES, altitude, likes.alt, ['谷', '腰', '高'], ['Valley', 'Hillside', 'Ridge']));
      body.appendChild(gauge('💧', MOISTURES, moisture, likes.water, ['干', '润', '湿'], ['Dry', 'Damp', 'Wet']));
      // what it bears and how fast, and who is helping
      const yields = el('div', 'spot-yield');
      const chip = sized(el('canvas', 'spot-fruit'), 1.5);
      withArt('plot-spot', chip, (cv) => paintChip(cv, plot.level, 0.32));
      yields.appendChild(chip);
      yields.appendChild(el('b', null, `×${fit.yield}`));
      yields.appendChild(el('span', `spot-speed${fit.speed >= 1 ? ' up' : ' down'}`, `${fit.speed >= 1 ? '▲' : '▼'} ${Math.round(fit.speed * 100)}% speed`));
      const helpers = [];
      if (fit.bees) helpers.push(['beehive', `+${Math.round(TUNING.beeYieldBonus * 100)}%`]);
      if (fit.compost) helpers.push(['compost', `+${Math.round(TUNING.compostSpeed * 100)}%`]);
      if (terrace.channel && terrace.channelOpen) helpers.push(['channel', '💧']);
      for (const [key, text] of helpers) {
        const badge = el('span', 'spot-badge');
        const pic = sized(el('canvas', 'badge-art'), 1.4);
        withArt('plot-spot', pic, iconPainter(key));
        badge.append(pic, el('span', null, text));
        yields.appendChild(badge);
      }
      if (fit.variety) yields.appendChild(el('span', 'spot-badge text', `🌱 +${fit.variety * Math.round(TUNING.varietySpeed * 100)}%`));
      body.appendChild(yields);
      portrait.setAttribute('aria-label', FRUITS[plot.level - 1].name);
    } else {
      body.appendChild(gauge('⛰', ALTITUDES, altitude, null, ['谷', '腰', '高'], ['Valley', 'Hillside', 'Ridge']));
      body.appendChild(gauge('💧', MOISTURES, moisture, null, ['干', '润', '湿'], ['Dry', 'Damp', 'Wet']));
      box.setAttribute('aria-label', spotLine(terrace, ti, col, 1));
      portrait.setAttribute('aria-label', 'Bare ground');
    }
    box.append(portrait, body);
  }

  // The plant on its own bed, still, at the stage it is at — or the bare bed.
  function paintPortrait(cv, c, ti, col, plot) {
    withChip(cv, (cx, size) => {
      const terrace = c.farm.terraces[ti];
      const span = plot ? plot.span : 1;
      const g = plotGeom(ti, col, span);
      const w = g.w + LAYOUT.tileGap * 0.5;
      // framed on the plant as it is NOW: a seedling fills the frame as well
      // as a grown tree does
      const reach = plot ? (STAGE_REACH[stageOf({
        kind: plot.kind, progress: progressOf(plot), mature: plot.mature, ripe: isRipe(plot),
      })] ?? 1.05) : 0.3;
      // (a close-up of a young one may crop its bed at the sides; a grown one
      // fits whole)
      const k = Math.min((size * 0.82) / (g.h * reach + LAYOUT.soilH), reach >= 1 ? (size * 0.92) / w : Infinity);
      cx.translate(0, size * 0.4);
      cx.scale(k, k);
      paintSoil(cx, w * 0.9, LAYOUT.soilH + 2, {
        bare: !plot, moisture: moistureFor(terrace, ti, col, span),
        wet: !!plot && (plot.wateredUntilMs > wallNow() || !!(c.farm.irrigation || terrace.sprinkler)),
      });
      if (plot) {
        paintPlant(cx, {
          kind: plot.kind, level: plot.level, progress: progressOf(plot),
          mature: plot.mature, ripe: isRipe(plot), span: plot.span, w,
        }, g.h, { tMs: 0, motion: false, seed: seedOf(ti, plot.col) });
      }
    });
  }

  function spotLine(terrace, ti, col, span) {
    const alt = ALTITUDE_NAMES[altitudeOf(ti)];
    const wet = MOISTURE_NAMES[moistureFor(terrace, ti, col, span)];
    return `${alt} · ${wet} soil`;
  }

  // The 出售 sheet: the whole starter farm, or one more shelf up the mountain.
  function showTerrace(i) {
    const c = save.get();
    const first = !c.farm;
    const price = first ? priceOfEquipment('farm') : priceOfTerrace(i);
    const lock = first ? null : terraceLock(c, i);
    open = null;
    showSheet('plot');
    $('plot-spot').hidden = true;
    $('plot-title').textContent = first ? 'The farm 农场' : `Terrace ${i + 1} 梯田`;
    const alt = ALTITUDE_NAMES[altitudeOf(i)];
    $('plot-note').textContent = first
      ? 'A weedy terrace with a young cherry tree, a strawberry bed halfway up, and a packet of seeds thrown in.'
      : lock
        ? `A shelf of ${alt.split(' ')[0].toLowerCase()} ground. Reach rank ${rankForTerrace(i)} (${rankInfo(rankForTerrace(i)).title}) to farm this high.`
        : `Six more tiles of ${alt.split(' ')[0].toLowerCase()} ground, going cheap — gone wild, so it wants clearing, conditioning and tilling before it takes seed.`;
    $('plot-seeds').textContent = '';
    rows($('plot-rows'), [{
      label: first ? 'Buy the farm' : 'Buy this terrace', hanzi: '出售', price, icon: 'terrace',
      locked: lock ? rankForTerrace(i) : null,
      can: first ? canBuyFarm(c) : (!lock && canBuy(c.cash, price)),
      note: lock ? `Needs rank ${rankForTerrace(i)}` : '',
      go: () => {
        if (first) {
          if (!buyFarm(c, wallNow())) return;
        } else {
          if (terraceLock(c, i) || !pay(c, price)) return;
          addTerrace(c.farm, wallNow());
          fresh.delete(`terrace:${i}`);
          showOff(i, `Terrace ${i + 1} 梯田`);
        }
        sfx('terrace-fanfare');
        save.touch();
        save.flush();
        closeSheets();
        refresh();
        if (first && onFarmBought) onFarmBought();
      },
    }]);
  }

  // What one tile can have done to it right now.
  function buildPlotSheet(c, ti, col) {
    const terrace = c.farm.terraces[ti];
    const plot = plotAt(c.farm, ti, col);
    const seeds = $('plot-seeds');
    seeds.textContent = '';
    const options = [];
    buildSpot(c, ti, col, plot);

    if (!plot) {
      $('plot-title').textContent = 'Bare ground 空地';
      $('plot-note').textContent = 'The stars on each seed say how well it would grow here.';
      // Best spot first: the drawer is sorted by how well each seed would do
      // HERE, so the answer to "what should go on this tile" is the first card.
      const offers = [];
      for (let level = 1; level <= MAX_LEVEL; level++) {
        const held = seedCount(c, level);
        if (held <= 0) continue;
        const anchor = anchorFor(c.farm, ti, col, level);
        offers.push({ level, held, anchor, grade: anchor == null ? -9 : fitOf(c.farm, ti, anchor, level).grade });
      }
      offers.sort((a, b) => b.grade - a.grade || a.level - b.level);
      for (const { level, held, anchor } of offers) {
        if (anchor == null) {
          seeds.appendChild(fruitCard({ level, meta: 'No room', enabled: false, note: `Needs ${spanOf(level)} tiles · ×${held}` }));
          continue;
        }
        const fit = fitOf(c.farm, ti, anchor, level);
        const info = gradeInfo(fit.grade);
        seeds.appendChild(fruitCard({
          level, meta: STARS(info.stars), enabled: true,
          note: `${info.name} · ×${held}`,
          onPick: () => {
            if (!takeSeed(c, level)) return;
            plant(c.farm, ti, anchor, level, wallNow());
            sfx('plant', { level });
            save.touch();
            closeSheets();
            refresh();
          },
        }));
      }
      options.push(...placeRows(c));
      if (!seeds.children.length && !options.length) {
        $('plot-note').textContent = `${spotLine(terrace, ti, col, 1)}. Nothing in the drawer — the shop has seeds.`;
        options.push({ label: 'Open the shop', hanzi: '商店', price: null, can: true, go: () => showShop() });
      }
    } else {
      const fruit = FRUITS[plot.level - 1];
      const fit = fitOf(c.farm, ti, plot.col, plot.level, plot);
      const info = gradeInfo(fit.grade);
      $('plot-title').textContent = `${fruit.name} ${fruit.hanzi}`;
      const left = msUntilRipeAt(c.farm, ti, plot.col, wallNow());
      const dry = needsWater(c.farm, ti, plot.col, wallNow());
      const status = isRipe(plot) ? 'Ripe — tap to pick.'
        : dry || left == null ? 'Thirsty — tap it to water.'
          : `Ready in ${countdown(left)}.`;
      const extras = [];
      if (fit.bees) extras.push('bees +fruit');
      if (terrace.channel && terrace.channelOpen) extras.push('channel');
      if (fit.compost) extras.push('compost +speed');
      if (fit.variety) extras.push(`variety +${fit.variety * Math.round(TUNING.varietySpeed * 100)}%`);
      // The whole sentence stays, for anyone reading the sheet aloud; the
      // panel above it is the same facts as a picture.
      $('plot-spot').setAttribute('aria-label',
        `${status} ${info.name} spot: ${spotLine(terrace, ti, plot.col, plot.span)}. ` +
        `${likesOf(plot.level)}. Bears ${fit.yield}, grows ×${fit.speed.toFixed(2)}` +
        `${extras.length ? ` (${extras.join(', ')})` : ''}.`);
      $('plot-note').textContent = '';
      if (!isRipe(plot)) {
        const price = priceOfFertilizer(plot.level);
        options.push({
          label: 'Fertilize', hanzi: '肥料', price, can: canBuy(c.cash, price), icon: 'fertilize',
          note: 'Halves the time left', go: () => {
            if (!pay(c, price)) return;
            fertilize(c.farm, ti, plot.col, wallNow());
            sfx('plant', { level: plot.level });
            save.touch();
            closeSheets();
            const g = plotGeom(ti, plot.col, plot.span);
            burst(g.cx, g.baseY - g.h * 0.4, ['#ffd97a', '#d8bd72', '#9fd36a'], 16, 34);
            const left = msUntilRipeAt(c.farm, ti, plot.col, wallNow());
            float(ti, plot.col, plot.span, left ? `⏱ ${countdown(left)}` : 'Ripe!', '#ffd97a');
            refresh();
          },
        });
      }
      options.push(moveRow(ti, plot.col));
      options.push({
        label: 'Dig up', hanzi: '挖起', price: null, can: true, icon: 'dig',
        note: plot.kind === 'bed' ? 'Seed back in the drawer' : 'Back to a sapling, in the drawer',
        go: () => { digUp(ti, plot.col); },
      });
      options.push(...placeRows(c));
    }
    if (terrace.channel) {
      const shut = !terrace.channelOpen;
      options.push({
        label: shut ? 'Open channel' : 'Close channel', hanzi: '水渠', price: null, can: true,
        icon: shut ? 'channel-open' : 'channel-shut',
        note: shut ? 'Every tile on this shelf a step wetter' : 'Back to the soil the mountain gave it',
        go: () => {
          setChannel(c.farm, ti, shut, wallNow());
          sfx('water');
          save.touch();
          closeSheets();
          if (shut) showOff(ti, null);
          refresh();
        },
      });
    }
    const things = terrace.plots.length + terrace.nooks.filter(Boolean).length;
    if (things > 1 || (things === 1 && !plot)) {
      options.push({
        label: 'Clear shelf', hanzi: '清空', price: null, can: true, icon: 'clear',
        note: 'Everything back in the drawer — start the shelf over',
        go: () => clearTerrace(ti),
      });
    }
    rows($('plot-rows'), options, undefined, true);
  }

  // A row per kind of structure in the drawer: tap one, then tap a nook.
  function placeRows(c) {
    const out = [];
    for (const kind of STRUCTURE_KINDS) {
      const held = kitCount(c, kind);
      if (held <= 0) continue;
      const s = STRUCTURES[kind];
      out.push({
        label: `Place ${s.name.toLowerCase()}`, hanzi: s.hanzi, price: null, meta: `×${held}`, icon: kind,
        can: true, note: `${s.note} · goes between two tiles`,
        go: () => startPlacing(kind),
      });
    }
    return out;
  }

  function moveRow(ti, col) {
    return {
      label: 'Move', hanzi: '移栽', price: null, can: true, note: 'Keeps everything it has grown', icon: 'move',
      go: () => startMove(ti, col),
    };
  }

  function digUp(ti, col) {
    const c = save.get();
    const dug = dig(c.farm, ti, col, wallNow());
    if (!dug) return;
    if (dug.harvested) {
      const got = harvestInto(c, dug.harvested, rng);
      if (got && got.rankUp) celebrateRank(got.rankUp);
    }
    returnDug(c, dug);
    sfx('plant', { level: dug.level || 1 });
    save.touch();
    closeSheets();
    refresh();
  }

  function clearTerrace(ti) {
    const c = save.get();
    const terrace = c.farm.terraces[ti];
    const now = wallNow();
    while (terrace.plots.length) {
      const p = terrace.plots[0];
      const dug = dig(c.farm, ti, p.col, now);
      if (!dug) break;
      if (dug.harvested) {
        const got = harvestInto(c, dug.harvested, rng);
        if (got && got.rankUp) celebrateRank(got.rankUp);
      }
      returnDug(c, dug);
    }
    for (let k = 0; k < NOOKS; k++) {
      const kind = takeStructure(c.farm, ti, k, now);
      if (kind) addKit(c, kind, 1);
    }
    sfx('plant', { level: 1 });
    save.touch();
    closeSheets();
    refresh();
  }

  // ── the shop ───────────────────────────────────────────────────────────

  function showShop() {
    const c = save.get();
    $('to-shop').classList.remove('fresh');
    open = null;
    showSheet('shop');
    buildShop(c);
    paintCards();
  }

  function buildShop(c) {
    $('shop-cash').textContent = String(c.cash);
    if (!c.farm) {
      $('shop-seeds').textContent = '';
      rows($('shop-kit'), [], 'Nothing to sell you yet — buy the farm first.');
      $('shop-locked-hint').hidden = true;
      return;
    }
    const rank = rankOfCampaign(c);

    const grid = $('shop-seeds');
    grid.textContent = '';
    let peeked = 0;
    let anyRankLocked = false;
    for (let level = 1; level <= MAX_LEVEL; level++) {
      const lock = seedLock(c, level);
      const held = seedCount(c, level);
      if (lock === 'merge') {
        if (peeked < LOCKED_PEEK) { grid.appendChild(lockedCard(level, 'Locked seed — merge one at market to meet it')); peeked++; }
        continue;
      }
      if (lock === 'rank') {
        anyRankLocked = true;
        grid.appendChild(fruitCard({
          level, meta: `Rank ${rankForSeed(level)}`, enabled: false,
          note: held > 0 ? `×${held} held` : likesOf(level),
        }));
        continue;
      }
      const price = priceOfSeed(level);
      const card = fruitCard({
        level, meta: `${price}元`, enabled: canBuy(c.cash, price),
        note: held > 0 ? `×${held} held` : likesOf(level),
        onPick: () => {
          if (seedLock(c, level) || !pay(c, price)) return;
          addSeeds(c, level, 1);
          fresh.delete(`seed:${level}`);
          sfx('buy');
          save.touch();
          buildShop(c);
          paintCards();
          refresh();
        },
      });
      if (fresh.has(`seed:${level}`)) card.classList.add('fresh');
      grid.appendChild(card);
    }
    const hint = $('shop-locked-hint');
    hint.textContent = peeked
      ? 'Merge a fruit at the market to meet its seed.' + (anyRankLocked ? ' Rank up by harvesting to plant the bigger ones.' : '')
      : anyRankLocked ? 'Rank up by harvesting to plant the bigger ones.' : '';
    hint.hidden = !hint.textContent;
    showFarmStats();

    // Things that are not plants, then the things that stop the farm asking
    // anything of the player.
    const kit = [];
    for (const kind of STRUCTURE_KINDS) {
      const s = STRUCTURES[kind];
      const price = priceOfStructure(kind);
      const lock = structureLock(c, kind);
      const held = kitCount(c, kind);
      kit.push({
        label: s.name, hanzi: s.hanzi, price, can: !lock && canBuy(c.cash, price), icon: kind,
        locked: lock ? rankForStructure(kind) : null, fresh: fresh.has(`structure:${kind}`),
        note: `${s.note}${held ? ` · ×${held} in the drawer` : ''}`,
        // Bought straight into your hands: the shop closes and every nook it
        // could stand in lights up. A purchase you then have to go and find
        // in a drawer is a purchase that did not happen yet.
        go: () => {
          if (structureLock(c, kind) || !pay(c, price)) return;
          addKit(c, kind, 1);
          fresh.delete(`structure:${kind}`);
          sfx('buy');
          save.touch();
          startPlacing(kind);
        },
      });
    }
    const cLock = equipmentLock(c, 'channel');
    c.farm.terraces.forEach((terrace, ti) => {
      if (terrace.channel) return;
      const price = priceOfEquipment('channel');
      kit.push({
        label: `Channel — terrace ${ti + 1}`, hanzi: '水渠', price, icon: 'channel',
        can: !cLock && canBuy(c.cash, price),
        locked: cLock ? rankForEquipment('channel') : null, fresh: fresh.has('channel:channel'),
        note: 'Wets the whole shelf · a gate to shut it',
        go: () => {
          if (equipmentLock(c, 'channel') || !pay(c, price)) return;
          installChannel(c.farm, ti, wallNow());
          fresh.delete('channel:channel');
          sfx('water');
          save.touch();
          closeSheets();
          showOff(ti, 'Channel 水渠');
          refresh();
        },
      });
    });
    if (!c.farm.irrigation) {
      const sLock = equipmentLock(c, 'sprinkler');
      c.farm.terraces.forEach((terrace, ti) => {
        if (terrace.sprinkler) return;
        const price = priceOfEquipment('sprinkler');
        kit.push({
          label: `Sprinkler — terrace ${ti + 1}`, hanzi: '洒水器', price, icon: 'sprinkler',
          can: !sLock && canBuy(c.cash, price),
          locked: sLock ? rankForEquipment('sprinkler') : null, fresh: fresh.has('sprinkler:sprinkler'),
          note: 'Waters it forever',
          go: () => {
            if (equipmentLock(c, 'sprinkler') || !pay(c, price)) return;
            installSprinkler(c.farm, ti, wallNow());
            fresh.delete('sprinkler:sprinkler');
            sfx('water');
            save.touch();
            closeSheets();
            showOff(ti, 'Sprinkler 洒水器');
            refresh();
          },
        });
      });
      const price = priceOfEquipment('irrigation');
      const iLock = equipmentLock(c, 'irrigation');
      kit.push({
        label: 'Stream irrigation', hanzi: '灌溉', price, can: !iLock && canBuy(c.cash, price), icon: 'irrigation',
        locked: iLock ? rankForEquipment('irrigation') : null, fresh: fresh.has('irrigation:irrigation'),
        note: 'The whole mountain, forever',
        go: () => {
          if (equipmentLock(c, 'irrigation') || !pay(c, price)) return;
          installIrrigation(c.farm, wallNow());
          fresh.delete('irrigation:irrigation');
          sfx('terrace-fanfare');
          save.touch();
          closeSheets();
          // every shelf, top to bottom, one after another
          c.farm.terraces.forEach((_, ti) => sweeps.push({ ti, t0: performance.now() + 200 + ti * 160, ms: 1100 }));
          refresh();
        },
      });
    }
    rows($('shop-kit'), kit);
  }

  // The campaign's own record, quietly, at the bottom of the drawer.
  function showFarmStats() {
    const el = $('shop-stats');
    const s = Arcade.stats.get('farm');
    const days = (s && s.marketDays) || 0;
    if (!days) { el.hidden = true; el.textContent = ''; return; }
    const parts = [`Market days ${days}`, `Earned ${money((s && s.earned) || 0)}元`];
    if (s.soldOut > 0) parts.push(`Sold out ${s.soldOut}`);
    el.textContent = parts.join(' · ');
    el.hidden = false;
  }

  // ── the almanac ────────────────────────────────────────────────────────
  // Every rank, what it takes to reach it and what it opens. The whole
  // campaign arc on one page — the answer to "what am I working towards?"

  function showAlmanac() {
    const c = save.get();
    open = null;
    showSheet('almanac');
    const rank = rankOfCampaign(c);
    const p = rankProgress(c.xp);
    $('almanac-now').textContent = p.toNext == null
      ? `${money(c.xp)} XP — the top of the mountain.`
      : `${money(c.xp)} XP · ${money(p.toNext)} more to rank ${rank + 1}. Every fruit you pick earns its face value in XP.`;
    const list = $('almanac-list');
    list.textContent = '';
    for (let r = 1; r <= MAX_RANK; r++) {
      const info = rankInfo(r);
      const li = document.createElement('li');
      li.className = r < rank ? 'done' : r === rank ? 'here' : 'ahead';
      const head = document.createElement('div');
      head.className = 'almanac-head';
      head.innerHTML = '<b></b><span></span>';
      head.querySelector('b').textContent = `${r}. ${info.title} ${info.hanzi}`;
      head.querySelector('span').textContent = r === 1 ? 'start' : `${money(RANKS[r - 1].xp)} XP`;
      const body = document.createElement('div');
      body.className = 'almanac-unlocks';
      const unlocks = unlocksAt(r);
      body.textContent = unlocks.length
        ? unlocks.map((u) => `${u.name} ${u.hanzi}`).join(' · ')
        : (r === MAX_RANK ? 'The title, and the mountain' : '—');
      li.append(head, body);
      list.appendChild(li);
    }
  }

  // ── cards and rows ─────────────────────────────────────────────────────

  const CARD_GRIDS = [['shop', 'shop-seeds'], ['plot', 'plot-seeds']];
  const ART_HOLDERS = [['shop', 'shop-kit'], ['plot', 'plot-rows'], ['plot', 'plot-spot']];

  function paintCards() {
    for (const [sheet, grid] of CARD_GRIDS) {
      if ($(sheet).hidden) continue;
      paintCardsIn($(grid));
    }
    for (const [sheet, id] of ART_HOLDERS) {
      if ($(sheet).hidden) continue;
      for (const { el, paint } of art.get(id) || []) paint(el);
    }
  }

  // A drawer canvas carries its own size, not just the stylesheet's: a canvas
  // with no CSS size is 300 × 150 and its picture is painted to match, so a
  // stale or missing style.css turned every row into a poster.
  function sized(cv, rem) {
    cv.style.width = `${rem}rem`;
    cv.style.height = `${rem}rem`;
    return cv;
  }

  // A picture to paint into `el` once its sheet is up.
  function withArt(holderId, el, paint) {
    if (!art.has(holderId)) art.set(holderId, []);
    art.get(holderId).push({ el, paint });
  }

  function iconPainter(key) {
    return (el) => withChip(el, (cx, size) => paintKitIcon(cx, key, size));
  }

  // One row of a drawer: its picture, its name and note, and its price — or,
  // for something the player cannot have yet, the rank that opens it, and for
  // something they cannot AFFORD yet, how far along the way they are.
  //
  //   icon     a js/kit-art.js key
  //   locked   the rank it needs, when that is what stands in the way
  //   fresh    opened by the last rank-up: wears a sparkle
  //
  // `tiles` lays the rows out as a grid of picture buttons — the plot sheet's
  // verbs, which are few and known — instead of a column of full-width rows,
  // so the sheet fits a phone without scrolling. The note moves into the
  // button's title there.
  function rows(holder, list, emptyNote, tiles = false) {
    holder.textContent = '';
    holder.classList.toggle('tiles', tiles);
    art.set(holder.id, []);
    const cash = (save.get() || {}).cash || 0;
    if (!list.length) {
      if (!emptyNote) return;
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = emptyNote;
      holder.appendChild(p);
      return;
    }
    for (const row of list) {
      const el = document.createElement('button');
      el.type = 'button';
      const cls = ['shop-row'];
      if (!row.can) cls.push('off');
      if (row.locked) cls.push('locked');
      if (row.fresh && !row.locked) cls.push('fresh');
      if (!row.icon) cls.push('no-art');
      el.className = cls.join(' ');
      el.disabled = !row.can;
      const short = row.price != null && !row.can && !row.locked && cash < row.price;
      el.innerHTML = '<canvas class="row-art" role="img"></canvas><span class="row-name"></span>'
        + '<span class="row-note"></span><span class="row-price"></span>'
        + (short ? '<span class="row-meter"><i></i></span>' : '');
      el.querySelector('.row-name').textContent = row.hanzi ? `${row.label} ${row.hanzi}` : row.label;
      el.querySelector('.row-note').textContent = row.note || '';
      el.querySelector('.row-price').textContent = row.locked
        ? `🔒 Rank ${row.locked}`
        : row.price == null ? (row.meta || '') : `${money(row.price)}元`;
      if (short) el.querySelector('.row-meter i').style.width = `${Math.round(Math.min(1, cash / row.price) * 100)}%`;
      const pic = el.querySelector('.row-art');
      sized(pic, tiles ? 2.6 : 3);
      pic.setAttribute('aria-label', row.label);
      if (tiles && row.note) el.setAttribute('title', row.note);
      if (row.icon) withArt(holder.id, pic, iconPainter(row.icon));
      el.addEventListener('click', row.go);
      holder.appendChild(el);
    }
  }

  // ── the opening pan ────────────────────────────────────────────────────

  function panUp() {
    const c = save.get();
    if (getSettings().reducedMotion) { scrollY = null; return; }   // the farm is simply there
    // framed on the next draw if the canvas has not been sized yet
    if (!canvas.height) resize();
    const to = frameHome(c);
    pan = { t0: performance.now(), from: 0, to };
    scrollY = to;
  }

  function inBox(box, x, y) {
    return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  }

  // ── the HUD ────────────────────────────────────────────────────────────

  function refresh() {
    const c = save.get();
    const now = wallNow();
    if (c.farm) evaluateFarm(c.farm, now);
    $('farm-cash').textContent = money(c.cash);
    $('crate-count').textContent = String(crateSize(c));
    $('to-shop').disabled = !c.farm;
    const ready = canGoToMarket(c);
    $('to-market').classList.toggle('ready', ready);
    $('to-market').disabled = !ready;
    $('farm-badge').hidden = !couldUseAHand(c, now);

    // the rank strip: where you are, how far to the next, and what it opens
    const strip = $('farm-rank');
    strip.hidden = !c.farm;
    if (c.farm) {
      const p = rankProgress(c.xp);
      const info = rankInfo(p.rank);
      $('rank-title').textContent = `Rank ${p.rank} · ${info.title} ${info.hanzi}`;
      $('rank-fill').style.width = `${Math.round(p.fraction * 100)}%`;
      if (p.toNext == null) {
        $('rank-next').textContent = 'Top of the mountain';
      } else {
        const next = unlocksAt(p.rank + 1).map((u) => u.name);
        $('rank-next').textContent = `${money(p.toNext)} XP to rank ${p.rank + 1}${next.length ? `: ${next.slice(0, 3).join(', ')}` : ''}`;
      }
    }

    // the bulk verbs and the move banner, over the canvas
    let ripe = 0, thirsty = 0, work = 0;
    if (c.farm) {
      for (const { ti, col, plot } of eachPlot(c.farm)) {
        if (isRipe(plot)) ripe++;
        else if (needsWater(c.farm, ti, col, now)) thirsty++;
      }
      work = tilesNeedingWork(c.farm).length;
    }
    $('farm-tools').hidden = !live;
    $('harvest-all').hidden = !!moving || ripe < BULK_MIN;
    $('harvest-all').textContent = `Pick all ${ripe} 全收`;
    $('water-all').hidden = !!moving || thirsty < BULK_MIN;
    $('water-all').textContent = `Water all ${thirsty} 浇水`;
    $('work-all').hidden = !!moving || work < BULK_MIN;
    $('work-all').textContent = `Work all ${work} 整地`;
    $('move-banner').hidden = !moving;

    if (!$('shop').hidden) buildShop(c);
    paintCards();
    if (live) loop.kick();
  }

  // ── lifecycle ──────────────────────────────────────────────────────────

  function enter() {
    live = true;
    resetEffects(fx);
    pouring.clear();
    moving = null;
    coast = 0;
    closeSheets();
    const c = save.get();
    if (c.farm) {
      evaluateFarm(c.farm, wallNow());
      // A soft chime, once, for walking in on something ready to pick.
      if (eachPlot(c.farm).some(({ plot }) => isRipe(plot))) sfx('ripe-chime');
    }
    // The HUD first — the rank strip showing or not changes how much screen
    // the canvas gets — and only then measure the canvas for it.
    refresh();
    resize();
    loop.start();
  }

  function exit() {
    live = false;
    moving = null;
    closeSheets();
    $('farm-tools').hidden = true;
    loop.stop();
    save.flushIfDirty();
  }

  // ── wiring ─────────────────────────────────────────────────────────────
  // One pointer at a time. A press that stays put is a tap; one that travels
  // scrolls the mountain, and a release mid-travel coasts.

  let press = null;   // { id, x, y, scroll, t, moved, vy }

  canvas.addEventListener('pointerdown', (e) => {
    if (!live) return;
    if (press) return;
    if (pan) landCamera();
    coast = 0;
    if (scrollY == null) scrollY = frameHome(save.get());
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, scroll: scrollY, t: performance.now(), lastY: e.clientY, vy: 0, moved: false };
    if (canvas.setPointerCapture && e.pointerId != null) {
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!press || (e.pointerId != null && e.pointerId !== press.id)) return;
    const dy = e.clientY - press.y;
    if (!press.moved && Math.abs(dy) < DRAG_SLOP && Math.abs(e.clientX - press.x) < DRAG_SLOP) return;
    press.moved = true;
    const t = performance.now();
    const dt = Math.max(1, t - press.t);
    press.vy = -cssToWorld(e.clientY - press.lastY) / dt;
    press.t = t;
    press.lastY = e.clientY;
    scrollY = clampScroll(press.scroll - cssToWorld(dy));
    loop.kick();
  });

  function release(e) {
    if (!press || (e && e.pointerId != null && e.pointerId !== press.id)) return null;
    const was = press;
    press = null;
    return was;
  }

  canvas.addEventListener('pointerup', (e) => {
    if (!live) return;
    const was = release(e);
    if (was && was.moved) {
      if (performance.now() - was.t < 80) coast = was.vy;
      return;
    }
    if (anySheetUp()) { closeSheets(); return; }
    onTap(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointercancel', (e) => { release(e); });

  canvas.addEventListener('wheel', (e) => {
    if (!live) return;
    if (e.preventDefault) e.preventDefault();
    landCamera();
    if (scrollY == null) scrollY = frameHome(save.get());
    scrollY = clampScroll(scrollY + cssToWorld(e.deltaY || 0));
    loop.kick();
  }, { passive: false });

  $('to-shop').addEventListener('click', () => { sfx('menu-click'); showShop(); });
  $('shop-close').addEventListener('click', () => { sfx('menu-click'); closeSheets(); });
  $('shop-x').addEventListener('click', () => { sfx('menu-click'); closeSheets(); });
  $('plot-close').addEventListener('click', () => { sfx('menu-click'); closeSheets(); });
  $('plot-x').addEventListener('click', () => { sfx('menu-click'); closeSheets(); });
  $('farm-rank').addEventListener('click', () => { sfx('menu-click'); showAlmanac(); });
  $('almanac-close').addEventListener('click', () => { sfx('menu-click'); closeSheets(); });
  $('almanac-x').addEventListener('click', () => { sfx('menu-click'); closeSheets(); });
  $('harvest-all').addEventListener('click', () => { harvestAll(); });
  $('water-all').addEventListener('click', () => { waterAll(); });
  $('work-all').addEventListener('click', () => { workAll(); });
  $('move-cancel').addEventListener('click', () => { sfx('menu-click'); endMove(); });

  return {
    enter, exit, resize, draw, refresh, panUp,
    // The map's Seed Shop spot: walk to the farm, then open the drawer.
    openShop: showShop,
    isLive: () => live,
    nextRipeMs: () => {
      const c = save.get();
      return c.farm ? msUntilNextRipe(c.farm, wallNow()) : null;
    },
  };
}
