// Canvas renderer for shuǐ guǒ tān — the fruit stall and everything in it.
// Pure drawing; reads game state, never mutates it. Honors the launcher
// settings snapshot it is handed ({ theme, fontScale, reducedMotion }).
//
// This file is now composition, not artwork. The fruit come from
// js/fruit-art.js (the single painter shared with the NEXT preview and the
// menu chart) and the stall from js/scene.js; what lives here is the draw
// ORDER, the world↔canvas transform, and the game-state readings that pick a
// fruit's expression and the danger feedback.
//
// Ephemeral juice (merge pops, droplets, score floats, landing squash) lives
// in the host-owned effects list from js/effects.js and is read here through
// closed-form helpers — nothing in this file mutates it either.

import { WORLD, RULES, radiusOf } from './constants.js';
import { inDanger } from './game.js';
import { dropletAt, floatAt, isCheering, popScale, squashAmount } from './effects.js';
import { paintFruit, expressionFor } from './fruit-art.js';
import {
  SCENE, PERCH_R, perchAt, themeOf,
  paintSky, paintSkyline, paintStall, paintAwning, paintLanterns, paintLeaf,
} from './scene.js';

const EMPTY_FX = { droplets: [], floats: [], pops: new Map(), squashes: new Map(), cheeredAt: null };

// A held fruit whose radius reaches the dropper's own height would be drawn
// crossing the deadline before it was dropped. See drawHeld().
const CRATED_R = WORLD.dropperY;

// A portrait viewport is taller than the world's own aspect, so the fit leaves
// slack above and below the world. It used to be split evenly, and both halves
// were dead sky. Both are STALL now — canopy above (paintAwning runs up to the
// canvas edge), apron below (paintStall fills under the counter) — and the
// split is weighted to the apron, because the canopy is the designed shape and
// stretching it to a third of a phone screen makes the stall all hat.
const TOP_SHARE = 0.34;

// The pile shivers over the last second before the line claims it.
const TREMBLE_MS = 1000;
const TREMBLE_MAX = 1;          // world units — deliberately barely-there

// A perched fruit is scenery, not a body, but the blink machinery keys off an
// id — so it gets a fixed synthetic one. Fixed, so its blinks are the same
// every session; distinctive, so it never shares a phase with a real body.
// Built once: the perch is at the same place, at the same size, on every frame
// of every session, and rebuilding it 60 times a second would be 60 objects a
// second of pure garbage.
const PERCHED = { id: 0x9e3779b9 };
const PERCH = perchAt(PERCH_R);

export function makeRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let scale = 1, offX = 0, offY = 0;
  // Who, if anyone, is sitting on the plank watching. HOST CONFIGURATION, not
  // a mode: this file has no idea what a friend or a campaign is, only that it
  // has been asked to draw a fruit on the scene's perch. Null draws nothing,
  // which is every board that has nobody minding it.
  //
  // Their MOOD is not here — it decays over time, so it lives on the effects
  // list with every other decaying visual and arrives through draw().
  let perchLevel = null;
  // One options object, mutated in place. drawPerched runs every frame and this
  // is the only field that ever changes.
  const perchOpts = { expression: 'neutral' };

  // The view is fitted to the world PLUS the stall's side planks, which live
  // just outside it (x < 0 and x > WORLD.width). Fitting the bare world hid
  // them on any viewport where width is the binding dimension — which is every
  // phone in portrait, i.e. the way the game is actually played.
  const VIEW_W = WORLD.width + 2 * SCENE.wall;

  // A band along the foot of the canvas that the WORLD may not use, in CSS px.
  // The counter (the crate and Pack up) floats over it, and the alternative is
  // what the host cannot fix from CSS: on a window whose leftover height is
  // thinner than that bar, the bar stands on the pile. The band is not
  // letterboxed away — paintStall's apron runs on under it — so on the tall
  // viewports where width binds the fit anyway, reserving it costs nothing at
  // all. HOST CONFIGURATION, like the perch: this file is told the number.
  let bottomInset = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    // Floored at half the canvas: the band is a measurement of the DOM, and a
    // measurement taken mid-layout (or against a stub) must not be able to
    // squeeze the board down to nothing.
    const usable = Math.max(canvas.height / 2, canvas.height - bottomInset * dpr);
    scale = Math.min(canvas.width / VIEW_W, usable / WORLD.height);
    offX = (canvas.width - VIEW_W * scale) / 2 + SCENE.wall * scale;
    offY = (usable - WORLD.height * scale) * TOP_SHARE;
  }

  // canvas-space x for a world x (used by input to invert)
  function toWorldX(clientX) {
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / rect.width;
    return ((clientX - rect.left) * dpr - offX) / scale;
  }

  // client (CSS px) position of a world point — where on the screen a merge
  // happened, for anything the DOM wants to fly from it
  function worldToClient(x, y) {
    const rect = canvas.getBoundingClientRect();
    const rx = (rect.width || 1) / (canvas.width || 1);
    const ry = (rect.height || 1) / (canvas.height || 1);
    return { x: rect.left + (x * scale + offX) * rx, y: rect.top + (y * scale + offY) * ry };
  }

  function draw(g, settings, tMs, fx = EMPTY_FX) {
    const th = themeOf(settings);
    const motion = settings.reducedMotion ? 0 : 1;
    // TWO LEVERS, NOT ONE. `motion` is reduced motion's blanket answer — may
    // anything on this canvas move at all. `ambient` is the discretionary half
    // of it: the lanterns' sway, the drifting leaf, the idle blinks, the
    // deadline's pulse. Power saver puts that half out (GAME_INTEGRATION §6d)
    // and leaves everything the board's own state is written in — a fruit's
    // roll, the tremble before the line claims it, the vignette, a worried
    // face — exactly where it was. Nothing that says something goes quiet;
    // what goes quiet is the scenery.
    const ambient = motion && !settings.powerSaver ? 1 : 0;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    paintSky(ctx, th, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, offX, offY);

    // the world, back to front: far rooftops, the stall itself, the canopy and
    // its lanterns, then one drifting leaf — all of it behind every fruit.
    paintSkyline(ctx, th);
    paintStall(ctx, th);
    // The canopy hangs from the top of the CANVAS, not from the top of the
    // world: a portrait viewport letterboxes the world vertically, and a band
    // of awning floating on the leftover sky read as a seam under the header.
    paintAwning(ctx, th, -offY / scale);
    paintLanterns(ctx, th, tMs, ambient);
    paintLeaf(ctx, th, tMs, ambient);
    // On the front apron below the counter — outside the field of play, so
    // never in the drop path and never something the pile can land on.
    drawPerched(fx, tMs, !ambient);

    drawDeadline(g, th, tMs, ambient);
    if (g.state === 'playing' && g.current != null) drawGhost(g, th);

    // the pile — trembles as a whole once the line is about to claim it
    const overMs = worstOverMs(g, tMs);
    const shake = motion ? TREMBLE_MAX * clamp01((overMs - (RULES.overLineMs - TREMBLE_MS)) / TREMBLE_MS) : 0;
    ctx.save();
    if (shake > 0) ctx.translate(Math.sin(tMs / 37) * shake, Math.cos(tMs / 29) * shake);
    for (const b of g.bodies) {
      const born = fx.pops.get(b.id);
      const sq = fx.squashes.get(b.id);
      drawBody(b, tMs, motion, ambient, {
        scale: born != null ? popScale(born, tMs) : 1,
        squash: sq ? squashAmount(sq, tMs) : 0,
      });
    }
    ctx.restore();

    drawDroplets(fx, tMs);
    drawFloats(fx, tMs, th, settings);

    // dropper: held fruit + aim guide. `current` is null in a campaign run
    // whose crate has run out — the dropper simply isn't there any more.
    if (g.state === 'playing' && g.current != null) {
      const r = radiusOf(g.current);
      ctx.strokeStyle = th.guide;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 8]);
      ctx.beginPath();
      ctx.moveTo(g.dropX, WORLD.dropperY + Math.min(r, CRATED_R));
      ctx.lineTo(g.dropX, WORLD.floorY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = heldAlpha(g, tMs);
      drawHeld(th, g.current, r, g.dropX);
      ctx.globalAlpha = 1;
    }

    drawVignette(overMs);
  }

  // Whoever is minding the stall, on the perch js/scene.js picked. THE
  // ONE-PAINTER RULE: this is paintFruit like every other fruit in the game,
  // at the perch's scale, wearing an expression out of expressionFor's own
  // vocabulary — no second drawing of anything.
  //
  // With the ambient half off — reduced motion, or the launcher's power saver —
  // they are simply present and neutral: expressionFor already refuses to
  // blink, and js/effects.js refuses to record a cheer at all. A face that
  // changes is motion however briefly it lasts, and it is turned away at the
  // same door as everything else that is only there to be charming.
  function drawPerched(fx, tMs, still) {
    if (perchLevel == null) return;
    perchOpts.expression = isCheering(fx, tMs)
      ? 'happy'
      : expressionFor(PERCHED, tMs, still);
    ctx.save();
    ctx.translate(PERCH.x, PERCH.y);
    paintFruit(ctx, perchLevel, PERCH_R, perchOpts);
    ctx.restore();
  }

  // One body: the caller's pop/squash transform, then the shared painter.
  // Squash is applied in world-vertical, BEFORE the roll, so a landing
  // flattens against the floor rather than against the fruit's own spin. The
  // pre-translate anchors it to the fruit's bottom edge — scaling about the
  // centre would lift a squashed fruit off the very floor it just hit.
  function drawBody(b, tMs, motion, ambient, t) {
    ctx.save();
    ctx.translate(b.x, b.y);
    const e = t.squash || 0;
    if (e !== 0) {
      ctx.translate(0, b.r * e);
      ctx.scale(1 + e * 0.8, 1 - e);
    }
    if (t.scale !== 1) ctx.scale(t.scale, t.scale);
    paintFruit(ctx, b.level, b.r, {
      // The roll is the simulation showing its work, so it rides on `motion`.
      // The blink is a fruit being cute at nobody, so it rides on `ambient` —
      // 'worried' and 'happy' come out of expressionFor ahead of the blink
      // either way, which is how the states keep reading with it off.
      angle: motion ? b.angle : 0,
      expression: expressionFor(b, tMs, !ambient),
    });
    ctx.restore();
  }

  // The held fruit, at the size the dropper zone can actually hold it.
  //
  // A watermelon is 90 world units across and the dropper hangs 52 above the
  // floor of the danger zone, so anything from a pear up would be drawn ACROSS
  // the deadline while merely being held — the board would look lost before the
  // player had done anything. Big fruit are therefore drawn CRATED: scaled to
  // fit, over a true-size dashed ring so the player can still read how much
  // board the thing is about to take. Physics spawns it at its real size.
  //
  // Free play can never reach this: MAX_SPAWN_LEVEL is 5, whose radius is 39.
  // Only a campaign crate carries fruit this big to a stall.
  function drawHeld(th, level, r, x) {
    const crated = r >= CRATED_R;
    if (crated) {
      ctx.save();
      ctx.strokeStyle = th.ghost;
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, WORLD.dropperY, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(x, WORLD.dropperY);
    if (crated) ctx.scale(CRATED_R / r, CRATED_R / r);
    paintFruit(ctx, level, r);
    ctx.restore();
  }

  // The held fruit dims while input is locked and eases back in over the last
  // stretch of the cooldown — the cooldown's only UI, and it wants to read as
  // "almost ready" rather than a hard on/off blink.
  function heldAlpha(g, tMs) {
    if (g.canDrop || g.lockedAt == null) return 1;
    const left = RULES.dropCooldownMs - (tMs - g.lockedAt);
    if (left > 100) return 0.45;
    return 0.45 + 0.55 * clamp01((100 - left) / 100);
  }

  function drawDeadline(g, th, tMs, ambient) {
    const danger = g.state === 'playing' && inDanger(g);
    // Pulses when a fruit is over the line. With the ambient half off — reduced
    // motion, or power saver — it holds at full strength instead of going out:
    // the pulse is emphasis, but the LINE is the state, and §6d's rule is that
    // what an animation was saying must still be legible once it settles. The
    // thicker stroke says it too, and says it in both cases.
    const pulse = danger ? (ambient ? 0.55 + 0.45 * Math.sin(tMs / 120) : 1) : 0.5;
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = th.deadline;
    ctx.lineWidth = danger ? 3 : 2;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(0, WORLD.deadlineY);
    ctx.lineTo(WORLD.width, WORLD.deadlineY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  // Where the held fruit would first touch down. Honest but simple: it finds
  // the highest contact in the drop column, not where the fruit finally rolls
  // to rest. Pure geometry against the current board — no simulation.
  function drawGhost(g, th) {
    const r = radiusOf(g.current);
    let restY = WORLD.floorY - r;
    for (const b of g.bodies) {
      const dx = Math.abs(b.x - g.dropX);
      const rs = r + b.r;
      if (dx >= rs) continue;
      restY = Math.min(restY, b.y - Math.sqrt(rs * rs - dx * dx));
    }
    if (restY < WORLD.dropperY + r) return;   // column already full to the top
    ctx.strokeStyle = th.ghost;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(g.dropX, restY, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawDroplets(fx, tMs) {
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

  function drawFloats(fx, tMs, th, settings) {
    if (!fx.floats.length) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of fx.floats) {
      const s = floatAt(f, tMs, !!settings.reducedMotion);
      if (s.alpha <= 0) continue;
      const size = 15 * f.scale * (settings.fontScale || 1);
      ctx.font = `${f.bold ? '800' : '700'} ${size}px system-ui, sans-serif`;
      ctx.globalAlpha = s.alpha;
      ctx.lineWidth = Math.max(2, size * 0.16);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.strokeText(f.text, s.x, s.y);
      ctx.fillStyle = f.color || th.text;
      ctx.fillText(f.text, s.x, s.y);
    }
    ctx.globalAlpha = 1;
  }

  // Red creeps in from the edges as the deadline clock runs down. A fade, not
  // a motion effect, so it stays on under reduced motion.
  function drawVignette(overMs) {
    if (overMs <= 0) return;
    const a = 0.42 * clamp01(overMs / RULES.overLineMs);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const cx = canvas.width / 2, cy = canvas.height / 2;
    const outer = Math.hypot(cx, cy);
    const grad = ctx.createRadialGradient(cx, cy, outer * 0.45, cx, cy, outer);
    grad.addColorStop(0, 'rgba(210,60,80,0)');
    grad.addColorStop(1, `rgba(210,60,80,${a})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  return {
    resize, draw, toWorldX, worldToClient,
    // Who is watching. The host's to decide, and it teaches this file nothing
    // about modes — their mood rides in on the effects list like every other
    // decaying visual, so there is no second channel to keep in step.
    setPerch(level) { perchLevel = level == null ? null : level; },
    // How much of the foot of the canvas the host's own chrome is standing on.
    // Takes effect at the next resize(), which is where every other measurement
    // of the box is taken.
    setBottomInset(cssPx) { bottomInset = cssPx > 0 ? cssPx : 0; },
  };
}

// Longest continuous time any fruit has spent over the line, in ms.
function worstOverMs(g, tMs) {
  let worst = 0;
  for (const b of g.bodies) {
    if (b.overSince == null) continue;
    worst = Math.max(worst, tMs - b.overSince);
  }
  return worst;
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
