// The terraced hillside: what stands where, how far along it got while the app
// was closed, and every verb that changes it.
//
// Pure module — no DOM, no Arcade, no clock of its own. The host injects wall
// time (`wallNow`, absolute ms epochs) because the farm's whole point is that
// it advances between sessions; the board sim's performance.now() clock is
// useless here and js/game.js is never imported from this side of the game.
//
// NO TIMERS RUN ANYWHERE. A plot stores when it was last looked at and how much
// growth it has banked; growth is evaluated against the clock whenever the host
// looks. That makes offline growth free rather than simulated, and makes every
// rule in this file testable by handing it a number.
//
// THE GROUND IS FREE-FORM. A terrace is a row of TUNING.tilesPerTerrace tiles
// and any plant can stand on any of them: a bed on one tile, a tree across
// two. Between each two tiles is a NOOK (js/farm-layout.js), and that is where
// the things that are not plants go — a pond, a beehive, a compost bin — so
// they never cost a planting tile, and they help both plants beside them.
// Nothing is fixed — every plant can be moved with its growth intact, or dug
// up back into the drawer, and the whole mountain can be cleared and laid out
// again. Where things stand matters (js/terrain.js), which is the reason to
// want to.
//
// THE GROUND HAS TO BE MADE. A shelf bought off the mountain is wild: brush
// and stones. Each tile is cleared, conditioned and tilled before it will take
// a seed — three taps, each one a small satisfying job, and a bulk verb for
// the whole shelf. Once tilled, a tile stays tilled. Stones work their way up
// through bare earth over time (frost heave, the way every hill farm knows
// it) and a stone has to be picked off before anything is sown there — but
// only ever on BARE ground: nothing surfaces under a growing plant, so a stone
// is a thing found, never a thing that spoils.
//
// Money lives in js/campaign.js. Nothing here charges for anything: verbs do
// the deed, the host does the paying, and digging up hands back WHAT was dug
// rather than its price. Keeping the two apart is why a hostile save can
// corrupt a farm but never mint 元.
//
// What the farm deliberately does NOT have: pests, crop failure, rot, wilting.
// Water is a growth GATE, never a health stat — dry soil pauses growth and
// nothing else — and ripe fruit waits indefinitely for someone to come pick it.

import {
  TUNING, MAX_LEVEL, MAX_TERRACES,
  farmOf, growthOf, cycleOf, isPerennial, spanOf, isStructure,
} from './constants.js';
import { fitOf } from './terrain.js';
import { tilesBeforeStream, nookExists, NOOKS } from './farm-layout.js';

const SAVE_VERSION = 3;
const COLS = TUNING.tilesPerTerrace;

// How far along a tile of ground is, from the mountain's own scrub to a bed
// ready for seed. Only TILLED ground takes a plant.
export const GROUND = ['wild', 'cleared', 'conditioned', 'tilled'];
export const WILD = 0;
export const TILLED = GROUND.length - 1;

// ── shape ──────────────────────────────────────────────────────────────────
//
// A plot is a plant standing on the terrace: `col` is its leftmost tile and
// `span` how many it covers, and it carries its level and its growth.
// Structures are not plots: they are just a kind, in one of the terrace's
// nooks.

function makePlantPlot(col, level, wallNow) {
  return {
    col,
    span: spanOf(level),
    kind: farmOf(level).kind,     // 'bed' | 'tree' | 'vine'
    level,
    progressMs: 0,                // growth banked toward the current stage, in TABLE ms
    lastEvalMs: wallNow,          // when this plot was last brought up to date
    wateredUntilMs: 0,            // growth accrues only up to this epoch
    mature: false,                // perennials: the first ripening is done
  };
}

// A terrace: its plants, what stands in each nook, how far each tile's ground
// has been worked and whether a stone sits on it, and its two pieces of
// equipment — a sprinkler (waters it, so the player never has to) and a
// channel (a runnel led off the stream along the back of the shelf, which
// wets the soil wherever its gate is open).
function makeTerrace(ground = WILD) {
  return {
    plots: [],
    nooks: new Array(NOOKS).fill(null),
    ground: new Array(COLS).fill(ground),
    rocks: new Array(COLS).fill(false),
    sprinkler: false,
    channel: false,
    channelOpen: false,
  };
}

// `rockCheckMs` is the last moment stones were given their chance to surface;
// null means "never yet", and the first look starts the clock rather than
// backdating a mountain of stones.
export function makeFarm() {
  return { terraces: [makeTerrace(TILLED)], irrigation: false, rockCheckMs: null };
}

export function isPlant(plot) { return !!plot && !!plot.level && !isStructure(plot.kind); }

// The ground a tile is in, 0..TILLED, and whether a stone has come up on it.
export function groundAt(farm, ti, col) {
  const t = farm && farm.terraces[ti];
  return t && Number.isInteger(col) && col >= 0 && col < COLS ? t.ground[col] : null;
}
export function rockAt(farm, ti, col) {
  const t = farm && farm.terraces[ti];
  return !!(t && t.rocks[col]);
}
// Ready for seed: tilled and stone-free.
export function isSowable(farm, ti, col) {
  return groundAt(farm, ti, col) === TILLED && !rockAt(farm, ti, col);
}
// Does this tile want a job doing before anything can grow on it?
export function needsWork(farm, ti, col) {
  const g = groundAt(farm, ti, col);
  return g != null && (g < TILLED || rockAt(farm, ti, col));
}

// The farm the first appraisal buys: one terrace with a young cherry tree
// standing in the middle of it, dry, and one bed by the stream already half
// grown and watered.
//
// The tree is the guaranteed-generosity engine (a fat crate every few minutes,
// forever) and it is deliberately handed over THIRSTY — watering is the farm's
// one ritual, and the opening teaches it by making the player's first tap the
// thing that starts their first crop. It stands mid-shelf, not by the water,
// because the first thing the mountain should say is that a tree can go
// anywhere.
//
// The bed is the answer to what happens next: a crop already halfway up pays
// off while the feeling of planting is still warm.
export function makeStarterFarm(wallNow) {
  const farm = makeFarm();
  plant(farm, 0, TUNING.starterTreeCol, TUNING.starterTree, wallNow);
  const tree = plotAt(farm, 0, TUNING.starterTreeCol);
  tree.progressMs = stageMsOf(tree) * TUNING.starterTreeProgress;
  const col = TUNING.starterCropCol;
  plant(farm, 0, col, TUNING.starterCrop, wallNow);
  const plot = plotAt(farm, 0, col);
  plot.progressMs = stageMsOf(plot) * TUNING.starterCropProgress;
  water(farm, 0, col, wallNow);                  // and it sees the rest through
  return farm;
}

// ── growth ─────────────────────────────────────────────────────────────────

// How long the CURRENT stage takes, in table ms — before the ground's speed is
// applied. A perennial's first ripening is its whole growthMs; after that it
// re-fruits on cycleMs, forever.
export function stageMsOf(plot) {
  if (!isPlant(plot)) return 0;
  if (!isPerennial(plot.level)) return growthOf(plot.level);
  return plot.mature ? cycleOf(plot.level) : growthOf(plot.level);
}

export function isRipe(plot) {
  return isPlant(plot) && plot.progressMs >= stageMsOf(plot);
}

// Is this ground watered no matter what? A sprinkler covers its terrace and
// stream irrigation covers the mountain — both are permanent.
function alwaysWatered(farm, terrace) {
  return !!(farm.irrigation || terrace.sprinkler);
}

// How fast this plot grows where it stands: the terrain's multiplier.
export function speedOf(farm, ti, plot) {
  if (!isPlant(plot)) return 0;
  return fitOf(farm, ti, plot.col, plot.level, plot).speed;
}

// Bring one plot up to date at `speed`. Growth accrues only over the part of
// the elapsed window that was actually watered, and stops dead at ripe — a tree
// holds its fruit rather than banking a second crop behind the first, so a
// week away leaves everything ripe and nothing hoarded.
//
// Clock-skew posture (single-player, generosity-first): a backward jump earns
// nothing and cannot rewind the plot's own bookkeeping, while a forward jump is
// simply free growth.
export function evaluatePlot(plot, wallNow, watered, speed = 1) {
  if (!Number.isFinite(wallNow)) return plot;
  if (isPlant(plot)) {
    const until = watered ? wallNow : Math.min(wallNow, plot.wateredUntilMs);
    const gain = Math.max(0, until - plot.lastEvalMs) * speed;
    plot.progressMs = Math.min(plot.progressMs + gain, stageMsOf(plot));
  }
  plot.lastEvalMs = Math.max(plot.lastEvalMs, wallNow);
  return plot;
}

// Evaluate-on-look: the host calls this before it reads or draws anything, and
// every verb below that changes the layout calls it first — speeds depend on
// neighbours, so growth up to NOW has to be banked at the old speeds before
// anything moves.
export function evaluateFarm(farm, wallNow) {
  farm.terraces.forEach((terrace, ti) => {
    const watered = alwaysWatered(farm, terrace);
    const speeds = terrace.plots.map((p) => speedOf(farm, ti, p));
    terrace.plots.forEach((p, i) => evaluatePlot(p, wallNow, watered, speeds[i]));
  });
  surfaceRocks(farm, wallNow);
  return farm;
}

// ── stones ─────────────────────────────────────────────────────────────────
//
// Time is cut into windows of TUNING.rockWindowMs, and in each one every bare,
// tilled, stone-free tile has a TUNING.rockChance of turning up a stone. Which
// tiles do is a hash of the tile and the window — not an rng — so the same
// farm looked at twice is the same farm, the rule is testable with a number,
// and no save can be re-rolled. A long absence is capped at
// TUNING.rockCatchUp windows: a month away finds some stones, not a quarry.
function rockHash(ti, col, w) {
  const v = Math.sin((ti + 1) * 127.1 + (col + 1) * 311.7 + w * 74.7) * 43758.5453;
  return v - Math.floor(v);
}

function surfaceRocks(farm, wallNow) {
  if (!Number.isFinite(wallNow)) return;
  if (!isEpoch(farm.rockCheckMs)) { farm.rockCheckMs = wallNow; return; }
  const W = TUNING.rockWindowMs;
  const from = Math.floor(farm.rockCheckMs / W);
  const to = Math.floor(wallNow / W);
  if (to <= from) { farm.rockCheckMs = Math.max(farm.rockCheckMs, wallNow); return; }
  for (let w = Math.max(from + 1, to - TUNING.rockCatchUp + 1); w <= to; w++) {
    farm.terraces.forEach((terrace, ti) => {
      for (let col = 0; col < COLS; col++) {
        if (terrace.ground[col] !== TILLED || terrace.rocks[col]) continue;
        if (plotAt(farm, ti, col)) continue;
        if (rockHash(ti, col, w) < TUNING.rockChance) terrace.rocks[col] = true;
      }
    });
  }
  farm.rockCheckMs = wallNow;
}

// How much of the current stage is done, 0..1 — the painter's growth stage.
export function progressOf(plot) {
  const stage = stageMsOf(plot);
  if (!isPlant(plot) || stage <= 0) return 0;
  return Math.min(1, plot.progressMs / stage);
}

// Wall-clock ms until this plot is ripe: 0 if it already is, null if it never
// will be on its own (bare earth, a structure, or planted and dry with no
// sprinkler — dry soil doesn't count down, which is the whole point of
// watering).
export function msUntilRipe(plot, wallNow, watered, speed = 1) {
  if (!isPlant(plot)) return null;
  const left = stageMsOf(plot) - plot.progressMs;
  if (left <= 0) return 0;
  if (!(speed > 0)) return null;
  const wall = left / speed;
  if (watered) return wall;
  const wateredLeft = plot.wateredUntilMs - wallNow;
  return wateredLeft >= wall ? wall : null;
}

// The same question by address, so a host never has to know about sprinklers
// or terrain — those are rules, and rules live here.
export function msUntilRipeAt(farm, ti, col, wallNow) {
  const plot = plotAt(farm, ti, col);
  const terrace = farm.terraces[ti];
  if (!plot || !terrace) return null;
  return msUntilRipe(plot, wallNow, alwaysWatered(farm, terrace), speedOf(farm, ti, plot));
}

// ── where things are ───────────────────────────────────────────────────────

// Whatever stands on tile `col` of terrace `ti` — the plot covering it, whether
// or not this is its leftmost tile — or null for bare ground.
export function plotAt(farm, ti, col) {
  const terrace = farm && farm.terraces[ti];
  if (!terrace) return null;
  for (const p of terrace.plots) if (col >= p.col && col < p.col + p.span) return p;
  return null;
}

function spanOfThing(what) {
  if (Number.isInteger(what) && what >= 1 && what <= MAX_LEVEL) return spanOf(what);
  return 0;
}

// Are tiles [col, col+span) all on the terrace and bare (or held by `ignore`)?
// …and, on terrace `ti`, not straddling the stream: the row parts around the
// water (js/farm-layout.js), and a tree cannot stand with a foot in each bank.
// …and not standing over anything in a nook: a tree spread across two tiles
// covers the nook between them, and will not be planted on top of a beehive.
// `ground` asks the soil question too — tilled and stone-free — which is what
// planting and moving need and a save being restored does not (the ground
// array is restored after the plants on it).
function isClear(terrace, col, span, ignore, ti, ground = true) {
  if (!Number.isInteger(col) || col < 0 || col + span > COLS) return false;
  if (span > 1 && ti != null) {
    const split = tilesBeforeStream(ti);
    if (col < split && col + span > split) return false;
  }
  for (let k = col; k < col + span - 1; k++) if (terrace.nooks[k]) return false;
  if (ground) {
    for (let c = col; c < col + span; c++) {
      if (terrace.ground[c] !== TILLED || terrace.rocks[c]) return false;
    }
  }
  for (const p of terrace.plots) {
    if (p === ignore) continue;
    if (p.col < col + span && col < p.col + p.span) return false;
  }
  return true;
}

// Where a plant of level `what` would stand if the player tapped tile `col`:
// that tile if it fits there, otherwise the nearest leftward start that still
// covers the tapped tile. null if it fits nowhere that covers it. A tap is a
// request to put a thing HERE, and a two-tile tree tapped onto the last tile of
// a shelf grows leftward rather than refusing.
export function anchorFor(farm, ti, col, what, ignore = null) {
  const terrace = farm && farm.terraces[ti];
  const span = spanOfThing(what);
  if (!terrace || !span) return null;
  for (let start = col; start > col - span; start--) {
    if (isClear(terrace, start, span, ignore, ti)) return start;
  }
  return null;
}

// null when plant `what` can go in at exactly `col`, otherwise a short reason
// the UI can show.
export function canPlace(farm, ti, col, what) {
  const terrace = farm && farm.terraces[ti];
  if (!terrace) return 'no such terrace';
  const span = spanOfThing(what);
  if (!span) return 'no such seed';
  if (!Number.isInteger(col) || col < 0 || col >= COLS) return 'no such tile';
  if (col + span > COLS) return 'not enough room';
  for (let c = col; c < col + span; c++) {
    if (terrace.ground[c] !== TILLED) return 'not tilled yet';
    if (terrace.rocks[c]) return 'a stone in the way';
  }
  if (!isClear(terrace, col, span, null, ti)) return 'not enough room';
  return null;
}

// Kept under its old name: plants are the common case.
export const canPlant = canPlace;

// ── the nooks ──────────────────────────────────────────────────────────────

export function structureAt(farm, ti, k) {
  const t = farm && farm.terraces[ti];
  return t && Number.isInteger(k) && k >= 0 && k < NOOKS ? t.nooks[k] : null;
}

// Is nook k of terrace ti somewhere a structure could go right now? It has to
// exist (not in the stream), be empty (or hold `ignore`, the thing being moved
// out of it), and not be under a plant — a nook between two tiles of the same
// tree is under its crown.
export function canPlaceInNook(farm, ti, k, ignoreSelf = false) {
  const terrace = farm && farm.terraces[ti];
  if (!terrace) return 'no such terrace';
  if (!nookExists(ti, k)) return 'no such nook';
  if (terrace.nooks[k] && !ignoreSelf) return 'taken';
  const left = plotAt(farm, ti, k);
  if (left && left === plotAt(farm, ti, k + 1)) return 'under a plant';
  return null;
}

export function placeStructure(farm, ti, k, kind, wallNow) {
  if (!isStructure(kind) || canPlaceInNook(farm, ti, k)) return false;
  evaluateFarm(farm, wallNow);
  farm.terraces[ti].nooks[k] = kind;
  return true;
}

// Take whatever stands in a nook back up. Returns its kind, or null.
export function takeStructure(farm, ti, k, wallNow) {
  const kind = structureAt(farm, ti, k);
  if (!kind) return null;
  evaluateFarm(farm, wallNow);
  farm.terraces[ti].nooks[k] = null;
  return kind;
}

// Move a structure from one nook to another. Banks growth at the old layout's
// speeds first, for the same reason move() does.
export function moveStructure(farm, ti, k, toTi, toK, wallNow) {
  const kind = structureAt(farm, ti, k);
  if (!kind) return false;
  if (ti === toTi && k === toK) return false;
  if (canPlaceInNook(farm, toTi, toK)) return false;
  evaluateFarm(farm, wallNow);
  farm.terraces[ti].nooks[k] = null;
  farm.terraces[toTi].nooks[toK] = kind;
  return true;
}

// ── working the ground ─────────────────────────────────────────────────────

// One job on one tile: pick off a stone if there is one, otherwise take the
// ground one step further — wild → cleared → conditioned → tilled. Returns
// what was done ('stone', 'cleared', 'conditioned', 'tilled') or null if the
// tile needed nothing.
export function workGround(farm, ti, col, wallNow) {
  const terrace = farm && farm.terraces[ti];
  if (!terrace || !Number.isInteger(col) || col < 0 || col >= COLS) return null;
  evaluateFarm(farm, wallNow);
  if (terrace.rocks[col]) { terrace.rocks[col] = false; return 'stone'; }
  if (terrace.ground[col] >= TILLED) return null;
  terrace.ground[col] += 1;
  return GROUND[terrace.ground[col]];
}

// Every tile on the farm with a job waiting, as { ti, col } — what the bulk
// verb works through and what its button counts.
export function tilesNeedingWork(farm) {
  const out = [];
  farm.terraces.forEach((terrace, ti) => {
    for (let col = 0; col < COLS; col++) {
      if (terrace.ground[col] < TILLED || terrace.rocks[col]) out.push({ ti, col });
    }
  });
  return out;
}

function insert(terrace, plot) {
  terrace.plots.push(plot);
  terrace.plots.sort((a, b) => a.col - b.col);
}

// ── the verbs ──────────────────────────────────────────────────────────────

export function plant(farm, ti, col, level, wallNow) {
  if (canPlace(farm, ti, col, level)) return false;
  evaluateFarm(farm, wallNow);
  insert(farm.terraces[ti], makePlantPlot(col, level, wallNow));   // planted thirsty
  return true;
}

// The ritual.
//
// One watering always sees the CURRENT STAGE through — `TUNING.waterMs` is the
// floor, not the ceiling. A watermelon needs ten hours and a pineapple a day,
// and a fixed can would mean coming back to top them up or losing the wait.
// That is a retention mechanic with a watering can on it, and this game does
// not have those. Tap it once and the thing you planted will be there when you
// get back, however long you are gone.
//
// Watering early never shortens an existing window; it can only extend it.
export function water(farm, ti, col, wallNow) {
  const plot = plotAt(farm, ti, col);
  if (!isPlant(plot)) return false;
  const terrace = farm.terraces[ti];
  if (alwaysWatered(farm, terrace)) return false;   // the sprinkler has it
  if (isRipe(plot)) return false;                   // nothing left to grow
  evaluateFarm(farm, wallNow);
  const speed = speedOf(farm, ti, plot) || 1;
  const remaining = (stageMsOf(plot) - plot.progressMs) / speed;
  plot.wateredUntilMs = Math.max(plot.wateredUntilMs, wallNow + Math.max(TUNING.waterMs, Math.ceil(remaining)));
  return true;
}

// Does this plot want water right now? What the glint keys off.
export function needsWater(farm, ti, col, wallNow) {
  const plot = plotAt(farm, ti, col);
  if (!isPlant(plot) || isRipe(plot)) return false;
  if (alwaysWatered(farm, farm.terraces[ti])) return false;
  return plot.wateredUntilMs <= wallNow;
}

// Harvest → { level, count } for the crate, or null if there was nothing to
// take. The count is what the plot bears WHERE IT STANDS — an ideal spot or a
// beehive next door adds to it (js/terrain.js). An annual is gone at its
// harvest and leaves bare earth; a perennial is marked mature and starts its
// next cycle from this moment.
export function harvest(farm, ti, col, wallNow) {
  const plot = plotAt(farm, ti, col);
  if (!plot || !isRipe(plot)) return null;
  const level = plot.level;
  const count = fitOf(farm, ti, plot.col, level, plot).yield;
  evaluateFarm(farm, wallNow);
  if (isPerennial(level)) {
    plot.mature = true;
    plot.progressMs = 0;
    plot.lastEvalMs = wallNow;
  } else {
    removePlot(farm.terraces[ti], plot);
  }
  return { level, count };
}

// Halve what is LEFT of the current stage. Stackable by construction — two
// doses halve twice — and useless on bare earth or on fruit already ripe.
export function fertilize(farm, ti, col, wallNow) {
  const plot = plotAt(farm, ti, col);
  if (!isPlant(plot)) return false;
  evaluateFarm(farm, wallNow);
  if (isRipe(plot)) return false;
  plot.progressMs = (plot.progressMs + stageMsOf(plot)) / 2;
  return true;
}

function removePlot(terrace, plot) {
  const i = terrace.plots.indexOf(plot);
  if (i >= 0) terrace.plots.splice(i, 1);
}

// Dig up the plant on this tile and hand it back. Nothing is lost: its seed or
// sapling goes back in the drawer, and if it was carrying ripe fruit that is
// picked first (`harvested`).
//
// Returns { kind, level, harvested }, or null if the tile was bare. The CALLER
// puts things back in the drawer; the farm has no drawer. (Structures come up
// out of their nooks with takeStructure.)
//
// A dug-up tree is a sapling again. Moving it (below) is how to keep a grown
// tree; digging it up is starting over, which is what makes the two different
// verbs rather than one.
export function dig(farm, ti, col, wallNow) {
  const plot = plotAt(farm, ti, col);
  if (!plot) return null;
  evaluateFarm(farm, wallNow);
  const harvested = isRipe(plot) ? harvest(farm, ti, col, wallNow) : null;
  removePlot(farm.terraces[ti], plot);
  return { kind: plot.kind, level: plot.level || 0, harvested };
}

// Move whatever stands on (ti, col) so that it stands at (toTi, toCol) — the
// destination col is a REQUEST, resolved the same way a planting tap is (see
// anchorFor). Everything it was carrying comes along: a grown tree stays
// grown, a crop keeps its progress and its watering. Returns the anchor it
// landed on, or null if it would not fit there.
//
// The whole farm is brought up to date first, at the old layout's speeds:
// moving a plant changes its neighbours' bonuses as well as its own, and none
// of that may apply retroactively.
export function move(farm, ti, col, toTi, toCol, wallNow) {
  const plot = plotAt(farm, ti, col);
  const from = farm.terraces[ti];
  const to = farm.terraces[toTi];
  if (!plot || !to) return null;
  const anchor = anchorFor(farm, toTi, toCol, plot.level, toTi === ti ? plot : null);
  if (anchor == null) return null;
  if (toTi === ti && anchor === plot.col) return null;           // nowhere new
  evaluateFarm(farm, wallNow);
  removePlot(from, plot);
  plot.col = anchor;
  insert(to, plot);
  return anchor;
}

// ── the mountainside ───────────────────────────────────────────────────────
// None of these charge; the host checks js/economy.js and debits campaign cash.

export function nextTerraceIndex(farm) {
  return farm.terraces.length < MAX_TERRACES ? farm.terraces.length : null;
}

// A new shelf comes as the mountain had it: wild.
export function addTerrace(farm, wallNow) {
  if (nextTerraceIndex(farm) == null) return false;
  evaluateFarm(farm, wallNow);
  farm.terraces.push(makeTerrace(WILD));
  return true;
}

// The channel: dug once, then its gate is opened and closed at will. It goes
// in OPEN — the player bought it to wet something — and opening or closing it
// banks growth at the old moisture first, since soil is part of speed.
export function installChannel(farm, ti, wallNow) {
  const terrace = farm.terraces[ti];
  if (!terrace || terrace.channel) return false;
  evaluateFarm(farm, wallNow);
  terrace.channel = true;
  terrace.channelOpen = true;
  return true;
}

export function setChannel(farm, ti, open, wallNow) {
  const terrace = farm.terraces[ti];
  if (!terrace || !terrace.channel || terrace.channelOpen === !!open) return false;
  evaluateFarm(farm, wallNow);
  terrace.channelOpen = !!open;
  return true;
}

export function installSprinkler(farm, ti, wallNow) {
  const terrace = farm.terraces[ti];
  if (!terrace || terrace.sprinkler || farm.irrigation) return false;
  // Bring the plots up to date under the OLD rules first, or the dry stretch
  // before the sprinkler arrived would be retroactively watered.
  evaluateFarm(farm, wallNow);
  terrace.sprinkler = true;
  return true;
}

export function installIrrigation(farm, wallNow) {
  if (farm.irrigation) return false;
  evaluateFarm(farm, wallNow);
  farm.irrigation = true;
  return true;
}

// ── what the host asks the farm ────────────────────────────────────────────

// Every plot, flattened with its address — what the farm screen draws and what
// "is anything ready?" is counted over. `col` is the plot's leftmost tile.
export function eachPlot(farm) {
  const out = [];
  farm.terraces.forEach((terrace, ti) => {
    for (const plot of terrace.plots) {
      out.push({ ti, col: plot.col, plot, terrace, watered: alwaysWatered(farm, terrace) });
    }
  });
  return out;
}

export function ripeCount(farm) {
  return eachPlot(farm).filter(({ plot }) => isRipe(plot)).length;
}

// Tiles ready for seed and empty — what the 种 hint and "room to grow" are
// about. Wild ground and stones are jobs, not room.
export function bareTiles(farm) {
  const out = [];
  farm.terraces.forEach((terrace, ti) => {
    for (let col = 0; col < COLS; col++) {
      if (!plotAt(farm, ti, col) && isSowable(farm, ti, col)) out.push({ ti, col });
    }
  });
  return out;
}

// WHICH plot is next to ripen, and when — { ti, col, ms } — or null if nothing
// on the mountain is on its way anywhere. Already-ripe plots are not "next":
// the glint on a ripe plot is the loudest thing on the screen without help.
// Ties go to the first plot in eachPlot order, so a countdown drawn from it
// does not hop between two plots that happen to finish together.
export function soonestRipening(farm, wallNow) {
  let soonest = null;
  for (const { ti, col, plot, watered } of eachPlot(farm)) {
    const ms = msUntilRipe(plot, wallNow, watered, speedOf(farm, ti, plot));
    if (ms == null || ms <= 0) continue;
    if (soonest == null || ms < soonest.ms) soonest = { ti, col, ms };
  }
  return soonest;
}

// When the next thing ripens, in ms from now — 0 if something already has, null
// if nothing is on its way.
export function msUntilNextRipe(farm, wallNow) {
  let soonest = null;
  for (const { ti, plot, watered } of eachPlot(farm)) {
    const ms = msUntilRipe(plot, wallNow, watered, speedOf(farm, ti, plot));
    if (ms == null) continue;
    if (soonest == null || ms < soonest) soonest = ms;
  }
  return soonest;
}

// ── save / restore ─────────────────────────────────────────────────────────
// Same discipline as js/game.js: a version field, field-by-field validation,
// and hostile-save posture — an out-of-range value is DISCARDED, not clamped.
// A save we don't believe becomes bare earth, never a plot growing something
// impossible at a speed the table never allowed.

export function serialize(farm) {
  return {
    v: SAVE_VERSION,
    irrigation: !!farm.irrigation,
    rockCheckMs: isEpoch(farm.rockCheckMs) ? Math.round(farm.rockCheckMs) : null,
    terraces: farm.terraces.map((t) => ({
      sprinkler: !!t.sprinkler,
      channel: !!t.channel,
      channelOpen: !!t.channelOpen,
      ground: t.ground.slice(),
      rocks: t.rocks.map((r) => (r ? 1 : 0)),
      nooks: t.nooks.slice(),
      plots: t.plots.map((p) => ({
        col: p.col,
        kind: p.kind,
        level: p.level,
        progressMs: Math.round(p.progressMs),
        lastEvalMs: Math.round(p.lastEvalMs),
        wateredUntilMs: Math.round(p.wateredUntilMs),
        mature: !!p.mature,
      })),
    })),
  };
}

function isEpoch(v) { return typeof v === 'number' && isFinite(v) && v >= 0; }

// One plot out of a save, or null if we don't believe it. Placement is checked
// against what has already been restored on the same terrace, so two saved
// plots claiming the same tile keep the first and lose the second.
function restorePlot(raw, terrace, ti) {
  if (!raw || typeof raw !== 'object') return null;
  const col = raw.col;
  if (!Number.isInteger(col) || col < 0 || col >= COLS) return null;

  const level = raw.level;
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) return null;
  // The kind is the TABLE's, not the save's — a save claiming a watermelon tree
  // is describing a plant that has never existed.
  if (raw.kind !== farmOf(level).kind) return null;
  if (!isClear(terrace, col, spanOf(level), null, ti, false)) return null;

  const plot = makePlantPlot(col, level, isEpoch(raw.lastEvalMs) ? raw.lastEvalMs : 0);
  plot.mature = raw.mature === true && isPerennial(level);
  plot.wateredUntilMs = isEpoch(raw.wateredUntilMs) ? raw.wateredUntilMs : 0;
  // Progress past the stage is just ripe, so it is capped rather than dropped —
  // but a negative or nonsense value is a plot we don't believe, back to zero.
  const p = raw.progressMs;
  plot.progressMs = isEpoch(p) ? Math.min(p, stageMsOf(plot)) : 0;
  return plot;
}

// A version-1 farm: four fixed plots a terrace, the first of them a tree bench.
// Its plants are re-laid on the new six-tile shelf in the same left-to-right
// order — the bench's tree across the first two tiles, the three beds after it
// — so a returning player finds their farm where they left it, with growth,
// watering and maturity intact. Trellises are part of the vine now and need
// no carrying across.
function upgradeV1(save) {
  return {
    v: 2,
    irrigation: save.irrigation,
    terraces: (Array.isArray(save.terraces) ? save.terraces : []).map((t) => {
      if (!t || typeof t !== 'object') return t;
      const plots = [];
      let col = 0;
      for (const raw of Array.isArray(t.plots) ? t.plots : []) {
        const slotSpan = raw && raw.slot === 'tree' ? 2 : 1;
        if (raw && typeof raw === 'object' && Number.isInteger(raw.level) && raw.level >= 1) {
          plots.push({ ...raw, col });
        }
        col += slotSpan;
      }
      return { sprinkler: t.sprinkler, plots };
    }),
  };
}

// A version-2 farm stood its structures on tiles. Version 3 puts them in the
// nooks between tiles, so each one is moved into the nearest free nook on its
// own shelf — the one either side of the tile it stood on, by preference, so it
// keeps helping at least one of the plants it was helping. Its old tile is
// left as ground to plant. Every tile on a v2 farm was already planted or
// plantable, so all of them come across tilled; a returning player is never
// sent back to clear land they already farm.
//
// A structure with no free nook anywhere on its shelf is not lost: it comes
// back in `displaced`, and js/campaign.js puts it back in the drawer.
function upgradeV2(save) {
  const displaced = [];
  const terraces = (Array.isArray(save.terraces) ? save.terraces : []).map((t) => {
    if (!t || typeof t !== 'object') return t;
    const all = Array.isArray(t.plots) ? t.plots : [];
    const plants = all.filter((p) => p && typeof p === 'object' && !isStructure(p.kind));
    const structures = all.filter((p) => p && typeof p === 'object' && isStructure(p.kind)
      && Number.isInteger(p.col) && p.col >= 0 && p.col < COLS);
    return {
      sprinkler: t.sprinkler,
      ground: new Array(COLS).fill(TILLED),
      plots: plants,
      _structures: structures,
    };
  });
  return { save: { v: SAVE_VERSION, irrigation: save.irrigation, rockCheckMs: null, terraces }, displaced };
}

// Seat v2's tile-standing structures in nooks, once the plants are restored
// (a nook under a tree is not free).
function seatDisplaced(farm, ti, structures, displaced) {
  for (const s of structures) {
    const order = [];
    for (let k = 0; k < NOOKS; k++) order.push(k);
    // nooks either side of the old tile first (k = col−1 and k = col), then by distance
    order.sort((a, b) => Math.min(Math.abs(a - (s.col - 1)), Math.abs(a - s.col))
      - Math.min(Math.abs(b - (s.col - 1)), Math.abs(b - s.col)) || a - b);
    const k = order.find((n) => !canPlaceInNook(farm, ti, n));
    if (k == null) displaced.push(s.kind);
    else farm.terraces[ti].nooks[k] = s.kind;
  }
}

function restoreFlags(raw, n, test) {
  const out = new Array(n).fill(false);
  if (Array.isArray(raw)) for (let i = 0; i < n; i++) out[i] = test(raw[i]);
  return out;
}

export function restore(save) {
  if (save && save.v === 1) save = upgradeV1(save);
  let displaced = [];
  if (save && save.v === 2) ({ save, displaced } = upgradeV2(save));
  if (!save || save.v !== SAVE_VERSION || !Array.isArray(save.terraces)) return null;
  if (save.terraces.length < 1 || save.terraces.length > MAX_TERRACES) return null;

  const farm = {
    terraces: [],
    irrigation: save.irrigation === true,
    rockCheckMs: isEpoch(save.rockCheckMs) ? save.rockCheckMs : null,
  };
  for (const [ti, rawTerrace] of save.terraces.entries()) {
    // Ground we cannot read is ground nobody has worked: wild. (A save with no
    // ground array at all is not one this version wrote.)
    const terrace = makeTerrace(WILD);
    farm.terraces.push(terrace);
    if (!rawTerrace || typeof rawTerrace !== 'object') continue;
    terrace.sprinkler = rawTerrace.sprinkler === true;
    terrace.channel = rawTerrace.channel === true;
    terrace.channelOpen = terrace.channel && rawTerrace.channelOpen === true;
    for (const raw of Array.isArray(rawTerrace.plots) ? rawTerrace.plots : []) {
      const plot = restorePlot(raw, terrace, ti);
      if (plot) insert(terrace, plot);
    }
    terrace.ground = restoreFlags(rawTerrace.ground, COLS, (g) => g).map((g) => (
      Number.isInteger(g) && g >= WILD && g <= TILLED ? g : WILD));
    // A plant stands in tilled ground, whatever the save says about the soil.
    for (const p of terrace.plots) for (let c = p.col; c < p.col + p.span; c++) terrace.ground[c] = TILLED;
    terrace.rocks = restoreFlags(rawTerrace.rocks, COLS, (r) => r === 1 || r === true)
      .map((r, c) => r && terrace.ground[c] === TILLED && !plotAt(farm, ti, c));
    if (Array.isArray(rawTerrace._structures)) {
      seatDisplaced(farm, ti, rawTerrace._structures, displaced);
    } else if (Array.isArray(rawTerrace.nooks)) {
      for (let k = 0; k < NOOKS; k++) {
        const kind = rawTerrace.nooks[k];
        if (isStructure(kind) && !canPlaceInNook(farm, ti, k)) terrace.nooks[k] = kind;
      }
    }
  }
  if (displaced.length) farm.displaced = displaced;
  return farm;
}
