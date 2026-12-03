// The campaign's market day: the same board, the same physics, the same fruit —
// fed from a finite crate instead of the rng, with a way to stop on purpose and
// an appraisal at the end.
//
// It reuses js/render.js and js/game.js untouched. The only two things a
// campaign run needs that free play does not are a crate-backed spawn source
// (injected, js/game.js §drawFruit) and a held fruit that fits in the dropper
// when it is the size of a watermelon — both handled here, in the host, which
// is where the plan puts render configuration.
//
// EVERY ENDING IS A SALE. Toppling, packing up and selling out all land on the
// same appraisal sheet; the only difference is that the two deliberate ones
// earn the Tidy Stall bonus. There is no lose state on this screen.

import { FRUITS, MAX_LEVEL, PHYS } from './constants.js';
import {
  makeGame, start, tick, drop, aim, serialize, restore, inDanger, finish,
  isSoldOut, isSettled,
} from './game.js';
import { makeRenderer } from './render.js';
import { makeEffects, pushEvent, pruneEffects, resetEffects, isQuiet } from './effects.js';
import { deepestChain } from './progress.js';
import {
  drawFromCrate, crateSize, levelsIn, countOf, makeRunTally, noteMerges, rollSeedDrip,
  finishFirstRun, earn, canGoToMarket, returnToCrate,
} from './campaign.js';
import { appraise, tidyBonusPercent, mergeValue, annihilateValue } from './economy.js';
import { paintChip, withChip } from './chips.js';
import { paintStreetCanvas, paintDish } from './street-art.js';
import { renderQueue } from './queue.js';
import { sfx } from './sfx.js';

const $ = (id) => document.getElementById(id);

// How long the host waits for the pile to stop rolling after the last fruit is
// dropped before it calls the day. `isSettled` usually fires long before this;
// the cap is for a pile that found a way to jiggle forever.
const SOLD_OUT_GRACE_MS = 4000;

// The appraisal lands its lines one at a time. Slow enough to read, fast enough
// that nobody taps through it — and under reduced motion they all simply arrive.
const LINE_MS = 420;
const COIN_MS = 900;

// Big fruit in the dropper (a crate may hold anything up to a watermelon) is
// drawn scaled-to-fit over a true-size ring, so a held pear does not read as a
// board already lost. That lives in js/render.js — it is a drawing rule, and
// free play can never reach it.

export function makeMarketHost({ canvas, router, save, getSettings, rng, loop, session, onDone }) {
  const R = makeRenderer(canvas);
  const fx = makeEffects();

  let g = null;
  let tally = makeRunTally();
  // The till, in 元, as opposed to `g.score`, which stays the engine's own
  // arcade counter and is simulation state rather than money. Every 元 in here
  // came out of js/economy.js — this host adds them up and does nothing else
  // with them.
  let runEarnings = 0;
  let saveDirty = false;
  let saveTimer = null;
  let soldOutAt = null;
  let wasInDanger = false;
  let live = false;
  // How big today's crate was when the stall opened, so the street's light can
  // follow the day: 0 at the first fruit, 1 when the last one is sold.
  let dayTotal = 0;
  // Free play's discipline, on the market's own board (js/main.js §the loop):
  // under power saver the loop stops itself once nothing is left to move, so
  // it is started and stopped through wake()/rest() and anything that can move
  // the board again wakes it. loop.start() resets the frame clock, so calling
  // it twice in a row would hand the physics a delta of 0.
  let looping = false;

  function wake() { if (!looping) { looping = true; loop.start(); } }
  function rest() { if (looping) { looping = false; loop.stop(); } }

  // Physics at rest, the dropper off cooldown, nothing over the line, no juice
  // still fading — GAME_INTEGRATION §6d's "visible but idle", exactly.
  function boardIsIdle(tNow) {
    return !!g && g.state === 'playing' && g.canDrop
      && isSettled(g) && !inDanger(g) && isQuiet(fx, tNow);
  }

  // ── the crate-backed dropper ───────────────────────────────────────────
  // One draw function for the life of the host; it reads whatever crate the
  // campaign currently has, so a restored run picks up the crate its save
  // carried without rebuilding the game.
  function drawFruit() {
    return drawFromCrate(save.get().crate, rng);
  }

  function ensureGame() {
    if (!g) g = makeGame({ rng, now: () => performance.now(), drawFruit, crated: true });
    return g;
  }

  // ── starting and resuming ──────────────────────────────────────────────

  function begin() {
    const c = save.get();
    if (!canGoToMarket(c)) return false;
    ensureGame();
    resetEffects(fx);
    tally = makeRunTally();
    runEarnings = 0;
    soldOutAt = null;
    wasInDanger = false;
    dayTotal = 0;
    start(g);
    g.events.length = 0;
    save.touch();
    saveDirty = true;
    return true;
  }

  // A mid-run board out of `market-save`. The crate is already in the campaign
  // state (it was decremented at draw time), so all that rides here is the
  // board and the run's own tally.
  function resume() {
    const raw = save.readMarket();
    if (!raw || !raw.board) return false;
    ensureGame();
    resetEffects(fx);
    if (!restore(g, raw.board)) { save.clearMarket(); return false; }
    tally = restoreTally(raw.tally);
    // The till out of a save. Hostile-save discipline as everywhere: anything we
    // cannot believe is 0, so a doctored save resumes with the board intact and
    // the earnings of the part of the run it can prove — none. Stingy rather
    // than generous, and deliberately so: this is the one field in the campaign
    // where believing a save would be minting money.
    runEarnings = Number.isInteger(raw.earnings) && raw.earnings >= 0 ? raw.earnings : 0;
    // a resumed day: what is left plus what is already on the counter is as
    // near as the save can say to how big the crate was this morning
    dayTotal = remaining() + g.bodies.length;
    soldOutAt = null;
    wasInDanger = inDanger(g);
    return true;
  }

  function restoreTally(raw) {
    const t = makeRunTally();
    if (!raw || typeof raw !== 'object') return t;
    if (Array.isArray(raw.unlockedThisRun)) {
      for (const level of raw.unlockedThisRun) {
        if (Number.isInteger(level) && level >= 2 && level <= MAX_LEVEL) t.unlockedThisRun.push(level);
      }
    }
    if (raw.dripEligible && typeof raw.dripEligible === 'object') {
      for (const key of Object.keys(raw.dripEligible)) {
        const level = Number(key);
        const n = raw.dripEligible[key];
        if (Number.isInteger(level) && level >= 2 && level <= MAX_LEVEL
          && Number.isInteger(n) && n > 0 && n <= 99999) t.dripEligible[level] = n;
      }
    }
    return t;
  }

  function packTally() {
    const out = { unlockedThisRun: tally.unlockedThisRun.slice(), dripEligible: {} };
    for (const level of levelsIn(tally.dripEligible)) out.dripEligible[level] = countOf(tally.dripEligible, level);
    return out;
  }

  function flushBoard() {
    if (!g || g.state !== 'playing') return;
    save.writeMarket({ v: 1, board: serialize(g), tally: packTally(), earnings: runEarnings });
    saveDirty = false;
  }

  // ── the HUD ────────────────────────────────────────────────────────────

  // What is still to be sold: the crate, plus what is in hand and queued.
  function remaining() {
    if (!g) return 0;
    return crateSize(save.get()) + g.queue.filter((l) => l != null).length + (g.current != null ? 1 : 0);
  }

  function dayProgress() {
    const left = remaining();
    dayTotal = Math.max(dayTotal, left);
    return dayTotal > 0 ? 1 - left / dayTotal : 0;
  }

  // The street, the dish, the chalkboard and the best day: the fascia's
  // pictures, repainted whenever the numbers on them change.
  function paintFascia() {
    const settings = getSettings();
    paintStreetCanvas($('m-street'), { theme: settings.theme, progress: dayProgress() });
    withChip($('m-dish'), (ctx, size) => { ctx.translate(0, -size * 0.06); paintDish(ctx, size, runEarnings); });
  }

  // Today's prices, chalked up: what making each fruit fetches at one merge,
  // for a window of the chain around the next fruit worth making — one past
  // the biggest anywhere on the stall right now — which is ringed.
  function buildPrices() {
    const board = $('m-prices');
    const top = Math.max(1, ...g.bodies.map((b) => b.level), g.current || 1, ...g.queue.filter(Boolean));
    const next = Math.min(MAX_LEVEL, top + 1);
    const lo = Math.max(2, Math.min(next - 2, MAX_LEVEL - 3));
    const key = `${lo}:${next}`;
    if (board.dataset.key === key) return;
    board.dataset.key = key;
    board.textContent = '';
    const head = document.createElement('span');
    head.className = 'price-head';
    head.textContent = 'Prices 价目';
    const list = document.createElement('div');
    list.className = 'price-list';
    for (let level = lo; level <= Math.min(MAX_LEVEL, lo + 3); level++) {
      const item = document.createElement('span');
      item.className = level === next ? 'price next' : 'price';
      item.setAttribute('role', 'listitem');
      item.setAttribute('aria-label', `${FRUITS[level - 1].name} ${mergeValue(level, 1)}元`);
      const art = document.createElement('canvas');
      art.style.width = '1.15rem';
      art.style.height = '1.15rem';
      const v = document.createElement('span');
      v.textContent = `${mergeValue(level, 1)}`;
      item.append(art, v);
      list.appendChild(item);
      paintChip(art, level, 0.3);
    }
    board.append(head, list);
  }

  function showBest() {
    const best = Arcade.scores && typeof Arcade.scores.best === 'function' ? Arcade.scores.best('campaign') : null;
    $('m-best').textContent = best && best.score > 0 ? `Best day ${best.score}` : '';
  }

  // A coin or three, from where the merge happened up into the dish. DOM, on
  // the Web Animations API; skipped under reduced motion, and wherever the
  // platform has no animate() (the tests' stub DOM).
  function flyCoins(x, y, paid) {
    const settings = getSettings();
    if (settings.reducedMotion || typeof document === 'undefined') return;
    const dish = $('m-dish');
    if (!dish.getBoundingClientRect || !document.body) return;
    const from = R.worldToClient(x, y);
    const d = dish.getBoundingClientRect();
    const to = { x: d.left + d.width / 2, y: d.top + d.height * 0.45 };
    const n = 1 + (paid >= 40 ? 1 : 0) + (paid >= 200 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const coin = document.createElement('div');
      if (typeof coin.animate !== 'function') return;
      coin.className = 'coin-fly';
      coin.style.left = `${from.x}px`;
      coin.style.top = `${from.y}px`;
      document.body.appendChild(coin);
      const dx = to.x - from.x, dy = to.y - from.y;
      const lift = -40 - i * 12;
      const anim = coin.animate([
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${dx * 0.45}px, ${dy * 0.45 + lift}px) scale(1.15)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.7)`, opacity: 0.9 },
      ], { duration: 620 + i * 90, delay: i * 70, easing: 'cubic-bezier(.4,.1,.6,1)', fill: 'backwards' });
      anim.onfinish = () => {
        coin.remove();
        if (i === n - 1) {
          dish.classList.remove('clink');
          void dish.offsetWidth;
          dish.classList.add('clink');
        }
      };
    }
  }

  function refreshHud() {
    if (!g) return;
    $('m-score').textContent = String(runEarnings);
    buildPrices();
    paintFascia();
    // What is coming, along the rail. An empty queue with an empty crate is
    // the end of the day and says so; an empty queue with fruit still in the
    // crate cannot happen, but says nothing rather than lying about it.
    renderQueue($('m-queue-chips'), g.queue, $('m-next-label'));
    if (g.queue.length === 0 && crateSize(save.get()) === 0) {
      $('m-next-label').textContent = 'Sold out 卖完了';
    }
    buildCrateStrip();
    refreshPackUp();
  }

  // "Pack up 收摊" is the smart play and reads as the cowardly one, so once
  // there is a bonus to be had the button says what it pays. Asked of the same
  // appraisal that will pay it, rather than of a rule written twice — a run
  // worth nothing yet advertises nothing.
  function refreshPackUp() {
    const earned = appraise({
      earnings: runEarnings,
      boardLevels: g.bodies.map((b) => b.level),
      reason: 'packed',
    }).tidyBonus;
    $('pack-up').textContent = earned > 0
      ? `Pack up 收摊 +${tidyBonusPercent()}%`
      : 'Pack up 收摊';
  }

  // What is left to sell, as chips with counts. It is the run's whole clock:
  // the crate emptying IS the timer, and it has to be legible at a glance.
  function buildCrateStrip() {
    const holder = $('crate-strip');
    const crate = save.get().crate;
    holder.textContent = '';
    for (const level of levelsIn(crate)) {
      const cell = document.createElement('figure');
      cell.className = 'crate-chip';
      const art = document.createElement('canvas');
      art.className = 'chip-art';
      art.setAttribute('role', 'img');
      art.setAttribute('aria-label', FRUITS[level - 1].name);
      const cap = document.createElement('figcaption');
      cap.textContent = `×${countOf(crate, level)}`;
      cell.append(art, cap);
      holder.appendChild(cell);
      paintChip(art, level, 0.3);
    }
  }

  // ── the run ────────────────────────────────────────────────────────────

  function frame(deltaMs) {
    if (!g) return;
    const settings = getSettings();
    const FIXED = 1 / 60 / PHYS.substeps;
    let acc = Math.min(deltaMs / 1000, PHYS.maxDt);
    while (acc > 0) { tick(g, FIXED); acc -= FIXED; }

    const tNow = performance.now();
    let hudStale = false;
    let ended = null;
    for (const ev of g.events) {
      // What this event was worth, in 元, or null for the events that are not
      // worth anything. It is banked and shown from the SAME figure, so the sum
      // of every float the player watched is the appraisal's Merges line by
      // construction rather than by coincidence.
      let paid = null;
      if (ev.type === 'drop') { sfx('drop', { level: ev.level }); hudStale = true; saveDirty = true; }
      else if (ev.type === 'merge') {
        sfx(ev.level === MAX_LEVEL ? 'watermelon' : 'merge', { level: ev.level });
        if (ev.chain > 1) sfx('chain', { chain: ev.chain });
        paid = mergeValue(ev.level, ev.chain);
        runEarnings += paid;
        flyCoins(ev.x, ev.y, paid);
        hudStale = true; saveDirty = true;
      } else if (ev.type === 'annihilate') {
        sfx('annihilate');
        paid = annihilateValue(ev.chain);
        runEarnings += paid;
        hudStale = true; saveDirty = true;
      }
      else if (ev.type === 'gameover') { ended = ev.reason || 'toppled'; }
      pushEvent(fx, ev, tNow, settings.reducedMotion || settings.powerSaver,
        paid == null ? null : `+${paid}元`);
    }

    const chain = deepestChain(g.events);
    if (chain >= 3) onChain(chain);
    // First campaign make of a level: the right to plant it, celebrated with
    // the discovery-card idiom and a different kicker. Detected live so the
    // card lands on the merge, not at the till.
    const unlocked = noteMerges(save.get(), tally, g.events);
    if (unlocked.length) { save.touch(); onUnlock(unlocked); }
    g.events.length = 0;

    const danger = g.state === 'playing' && inDanger(g);
    if (danger && !wasInDanger) sfx('warning');
    wasInDanger = danger;

    // Sold out: the crate and both hands are empty. Wait for the pile to stop
    // rolling — a fruit still in the air might yet merge, and closing the stall
    // mid-chain would rob the player of the score.
    if (g.state === 'playing' && isSoldOut(g)) {
      if (soldOutAt == null) soldOutAt = tNow;
      if (isSettled(g) || tNow - soldOutAt > SOLD_OUT_GRACE_MS) finish(g, 'sold-out');
    } else {
      soldOutAt = null;
    }

    if (hudStale) refreshHud();
    if (ended) { closeStall(ended); return; }

    if (saveDirty && !saveTimer) {
      saveTimer = session.setTimeout(() => { saveTimer = null; flushBoard(); }, 1000);
    }

    pruneEffects(fx, tNow);
    R.draw(g, settings, tNow, fx);

    // Nothing left moving on the stall: this frame drew the settled board and
    // the next would draw it again unchanged. Under power saver that is where
    // the frames stop (§6d) until something wakes them.
    if (settings.powerSaver && boardIsIdle(tNow)) rest();
  }

  // ── the appraisal ──────────────────────────────────────────────────────

  function closeStall(reason) {
    live = false;
    rest();
    if (saveTimer) { saveTimer.cancel(); saveTimer = null; }
    save.clearMarket();

    const c = save.get();
    // Whatever is still in the player's hands goes back in the crate — see
    // js/campaign.js §returnToCrate. It is not a sale (it never reached the
    // counter), it is simply not a loss either: the harvest is still theirs and
    // it can go to market again tomorrow.
    returnToCrate(c, [g.current, ...g.queue].filter((level) => level != null));
    const isFirstRun = c.phase === 'gift-run';
    const bill = appraise({
      earnings: runEarnings,
      boardLevels: g.bodies.map((b) => b.level),
      reason,
      isFirstRun,
    });

    // Seeds found in the till: the run's drip, rolled once, here, so it batches
    // into one line instead of dribbling out mid-run.
    const found = rollSeedDrip(c, tally, rng);
    if (isFirstRun) finishFirstRun(c, bill.total);
    else earn(c, bill.total);
    save.touch();
    save.flush();

    if (runEarnings > 0) {
      // The campaign's own lane, and it posts 元. That lane has always been
      // campaign-scoped, and 元 is the campaign's number — a market day is
      // measured in takings, not in arcade points nobody can spend.
      Arcade.scores.add('campaign', { score: runEarnings });
    }
    Arcade.stats.update('farm', (prev) => {
      const p = prev || {};
      return {
        marketDays: (p.marketDays || 0) + 1,
        earned: (p.earned || 0) + bill.total,
        packedUp: (p.packedUp || 0) + (reason === 'packed' ? 1 : 0),
        soldOut: (p.soldOut || 0) + (reason === 'sold-out' ? 1 : 0),
      };
    });

    sfx(reason === 'toppled' ? 'game-over' : 'pack-up');
    router.route('appraisal');
    showAppraisal(bill, reason, found);
  }

  function showAppraisal(bill, reason, found) {
    const settings = getSettings();
    const still = !!settings.reducedMotion;
    const dl = $('appraisal-lines');
    dl.textContent = '';
    $('appraisal-total').textContent = '0';

    const lines = [['Merges 合并', bill.runEarnings]];
    if (bill.boardValue > 0) lines.push(['On the counter 摊上', bill.boardValue]);
    if (bill.tidyBonus > 0) lines.push(['Tidy stall 收摊整齐', bill.tidyBonus]);
    if (bill.floorTopUp > 0) lines.push(['A good start 开门红', bill.floorTopUp]);

    lines.forEach(([label, value], i) => {
      const row = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = `+${value}`;
      row.append(dt, dd);
      if (!still) {
        row.classList.add('landing');
        row.style.animationDelay = `${i * LINE_MS}ms`;
      }
      dl.appendChild(row);
    });

    const seedLevels = levelsIn(found);
    $('appraisal-seeds').hidden = seedLevels.length === 0;
    const chips = $('appraisal-seed-chips');
    chips.textContent = '';
    for (const level of seedLevels) {
      const cell = document.createElement('figure');
      cell.className = 'seed-card';
      const art = document.createElement('canvas');
      art.className = 'chip-art';
      art.setAttribute('role', 'img');
      art.setAttribute('aria-label', FRUITS[level - 1].name);
      const cap = document.createElement('figcaption');
      cap.textContent = `×${countOf(found, level)}`;
      cell.append(art, cap);
      chips.appendChild(cell);
      paintChip(art, level, 0.3);
    }

    countTo(bill.total, still ? 0 : lines.length * LINE_MS + COIN_MS);
  }

  // The total counts up with the coin cue rather than appearing — the one
  // number the whole run was for.
  function countTo(total, ms) {
    const el = $('appraisal-total');
    if (ms <= 0) { el.textContent = String(total); sfx('till'); return; }
    const t0 = performance.now();
    let last = -1;
    const stepTimer = { cancelled: false };
    const step = () => {
      if (stepTimer.cancelled) return;
      const u = Math.min(1, (performance.now() - t0) / ms);
      const value = Math.round(total * (1 - (1 - u) * (1 - u)));
      if (value !== last) {
        el.textContent = String(value);
        if (value > last) sfx('coin');
        last = value;
      }
      if (u < 1) session.setTimeout(step, 60);
      else sfx('till');
    };
    session.setTimeout(step, 60);
  }

  // ── celebration hooks (filled in by the boot wiring) ───────────────────
  let onChain = () => {};
  let onUnlock = () => {};

  // ── lifecycle ──────────────────────────────────────────────────────────

  function enter() {
    live = true;
    R.resize();
    showBest();
    refreshHud();
    wake();
    canvas.focus();
  }

  function exit() {
    live = false;
    rest();
    if (saveDirty) flushBoard();
    if (saveTimer) { saveTimer.cancel(); saveTimer = null; }
  }

  // Input: the same gestures as free play, on the same canvas. Bound by the
  // boot wiring through js/input.js so both modes cannot disagree about what a
  // drag means.
  function game() { return g; }

  return {
    begin, resume, enter, exit, game, frame, refreshHud,
    resize: () => { R.resize(); if (g && live) paintFascia(); },
    // The counter bar floats over the foot of the board on this screen too, and
    // it is the same bar — so it is the same reservation (js/render.js).
    setBottomInset: (px) => R.setBottomInset(px),
    flush: () => { if (saveDirty) flushBoard(); },
    isLive: () => live,
    setHooks(h) { onChain = h.onChain || onChain; onUnlock = h.onUnlock || onUnlock; },
    // Each of these changes the board, so each has to be sure there is a frame
    // coming to notice — the gameover event in particular is drained by the
    // loop, and a stopped loop would never see the run end. `rest` is the
    // other half: the boot wiring parks every loop on suspend, and parking
    // this one behind the host's back would leave it unable to wake again.
    wake, rest,
    finishRun: (reason) => { if (g && g.state === 'playing') { wake(); finish(g, reason); } },
    hasResumableRun: () => !!save.readMarket(),
    done: () => onDone && onDone(),
    aimAt: (x) => { if (g) { wake(); aim(g, x); } },
    dropAt: (x) => { if (!g) return false; wake(); return drop(g, x); },
  };
}
