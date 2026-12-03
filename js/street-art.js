// The market street, behind the stall's fascia.
//
// The band above the awning used to be a plain timber gradient with two numbers
// in it — the stall with nothing around it. A stall is never on its own: it is
// one in a row, on a street, under a string of lanterns. This paints that
// street behind the HUD, so the numbers and the queue sit IN the market rather
// than on a lid over it.
//
// No people. The street is told by its things: neighbouring stalls under their
// own striped awnings with their own goods in crates, rooftops beyond, a string
// of lanterns across, and the light. The light is the day: in the morning
// theme the sun climbs across the sky as the crate empties (`progress`, 0 at
// the first fruit, 1 at the last), and the lanterns come on for the end of the
// day; in the evening theme they are lit from the start.
//
// Pure painter, same contract as everything under js/*-art.js: a 2D context
// and a size in, nothing kept, and painted once per HUD refresh rather than
// per frame — the street does not move, so it costs nothing while the board is
// being played.

const STREET = {
  light: {
    sky: ['#fdf3dc', '#e6eef0'],
    sun: 'rgba(255, 214, 120, 0.85)', sunGlow: 'rgba(255, 226, 160, 0.35)',
    roofs: ['#cdb9a0', '#bda88f'], roofEdge: '#a8927a',
    walls: '#efe3cf', wallShade: '#dccbb0',
    awnings: [['#3f8f8c', '#f4ead6'], ['#e0a93a', '#fbf3df'], ['#6f9a4c', '#f4ead6'], ['#c4663f', '#f6e7cf']],
    counter: '#b8935e', counterDark: '#8a6742',
    goods: ['#e85d4a', '#f2b13a', '#8fbf52', '#a86fc4', '#f08a3a'],
    cord: 'rgba(90, 70, 50, 0.55)',
    lantern: '#d9534f', lanternLit: '#ffb45a', lanternGlow: 'rgba(255, 190, 110, 0.35)',
    haze: 'rgba(253, 243, 220, 0.35)',
    street: '#d9c4a0', cobble: 'rgba(150, 120, 85, 0.35)',
    floorWash: ['rgba(253, 243, 220, 0.45)', 'rgba(253, 243, 220, 0.75)'],
  },
  dark: {
    sky: ['#2c2443', '#3a2b44'],
    sun: 'rgba(251, 235, 200, 0.9)', sunGlow: 'rgba(251, 235, 200, 0.18)',
    roofs: ['#3a3048', '#30283c'], roofEdge: '#4a3e58',
    walls: '#4a3f4c', wallShade: '#3d3340',
    awnings: [['#2f6664', '#3b2b23'], ['#9a7428', '#3b2b23'], ['#4d6a36', '#3b2b23'], ['#8a4630', '#3b2b23']],
    counter: '#6b543a', counterDark: '#3c2d1d',
    goods: ['#c24a3c', '#d09a30', '#6f9a42', '#8a5aa2', '#d0742e'],
    cord: 'rgba(240, 220, 190, 0.35)',
    lantern: '#a83a36', lanternLit: '#ffb45a', lanternGlow: 'rgba(255, 180, 96, 0.4)',
    haze: 'rgba(44, 36, 67, 0.25)',
    street: '#3c3240', cobble: 'rgba(20, 14, 24, 0.4)',
    floorWash: ['rgba(23, 19, 38, 0.35)', 'rgba(23, 19, 38, 0.7)'],
  },
};

export function streetThemeOf(settings) {
  return STREET[settings && settings.theme === 'dark' ? 'dark' : 'light'];
}

// A fixed per-street hash, so the rooftops are the same rooftops every paint.
function rnd(seed) {
  let s = (seed * 2654435761) >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * Paint the street into a `w` × `h` box (CSS pixels; the caller sets up any
 * device-pixel scaling). opts: { theme: 'light'|'dark', progress: 0..1 }
 */
export function paintStreet(ctx, w, h, opts) {
  const o = opts || {};
  const S = STREET[o.theme === 'dark' ? 'dark' : 'light'];
  const p = Math.max(0, Math.min(1, Number.isFinite(o.progress) ? o.progress : 0));
  const dark = o.theme === 'dark';
  ctx.save();

  // the sky
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, S.sky[0]);
  g.addColorStop(1, S.sky[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // the sun crossing the day (or the moon, standing, in the evening)
  const sx = dark ? w * 0.82 : w * (0.12 + 0.76 * p);
  const sy = dark ? h * 0.2 : h * (0.32 - 0.22 * Math.sin(p * Math.PI));
  const sr = Math.min(w, h) * 0.09;
  ctx.fillStyle = S.sunGlow;
  ctx.beginPath();
  ctx.arc(sx, sy, sr * 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = S.sun;
  ctx.beginPath();
  ctx.arc(sx, sy, sr, 0, Math.PI * 2);
  ctx.fill();

  // The street is laid out in three bands, top to bottom, so the things the
  // HUD puts over it each have a calm place to sit: sky and lanterns behind
  // the plaques; rooftops and the neighbouring stalls through the middle; and
  // the cobbles of the street itself along the bottom, muted, where the queue's
  // shelf stands — the fruit read against plain ground, not against somebody
  // else's awning.
  const floor = h * 0.66;

  // rooftops along the far side of the street: tiled roofs over pale walls,
  // each wall with a window — lit at dusk, shuttered by day
  const r = rnd(7);
  for (const [band, tone, base] of [[0, S.roofs[1], h * 0.5], [1, S.roofs[0], h * 0.58]]) {
    let x = -10 - band * 22;
    while (x < w + 10) {
      const bw = 46 + r() * 40;
      const top = base - (12 + r() * 14) - band * 3;
      ctx.fillStyle = band ? S.walls : S.wallShade;
      ctx.fillRect(x + 4, top + 7, bw - 8, floor - top - 7);
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.moveTo(x - 3, top + 9);
      ctx.quadraticCurveTo(x + bw * 0.2, top + 2, x + bw * 0.3, top);
      ctx.lineTo(x + bw * 0.7, top);
      ctx.quadraticCurveTo(x + bw * 0.8, top + 2, x + bw + 3, top + 9);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = S.roofEdge;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + bw * 0.28, top + 0.5);
      ctx.lineTo(x + bw * 0.72, top + 0.5);
      ctx.stroke();
      if (band && r() < 0.75) {
        const wx = x + bw * (0.3 + r() * 0.3), wy = top + 12;
        ctx.fillStyle = S.roofEdge;
        ctx.fillRect(wx - 1, wy - 1, 9, 8);
        ctx.fillStyle = dark || p > 0.8 ? S.lanternLit : S.wallShade;
        ctx.fillRect(wx, wy, 7, 6);
      }
      x += bw + 2;
    }
  }

  // the neighbouring stalls, in front of the houses: an awning in their own
  // colours, scalloped like ours, over a counter of crated goods
  const stalls = Math.max(3, Math.round(w / 120));
  for (let i = 0; i < stalls; i++) {
    const cw = w / stalls;
    const x = i * cw + 8;
    const aw = cw - 16;
    const top = h * 0.44;
    const [stripe, cloth] = S.awnings[i % S.awnings.length];
    // posts, counter and goods
    ctx.fillStyle = S.counterDark;
    ctx.fillRect(x + 3, top + 6, 2, floor - top - 6);
    ctx.fillRect(x + aw - 5, top + 6, 2, floor - top - 6);
    ctx.fillStyle = S.counter;
    ctx.fillRect(x + 2, floor - 7, aw - 4, 7);
    ctx.fillStyle = S.counterDark;
    ctx.fillRect(x + 2, floor - 7, aw - 4, 1.5);
    const gr = rnd(31 + i);
    for (let k = 0; k < Math.floor((aw - 8) / 8); k++) {
      ctx.fillStyle = S.goods[Math.floor(gr() * S.goods.length)];
      ctx.beginPath();
      ctx.arc(x + 8 + k * 8, floor - 8.5, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    const stripes = 6;
    const sw = aw / stripes;
    for (let k = 0; k < stripes; k++) {
      ctx.fillStyle = k % 2 ? cloth : stripe;
      ctx.fillRect(x + k * sw, top, sw + 0.5, 7);
    }
    for (let k = 0; k < stripes; k++) {
      ctx.fillStyle = k % 2 ? cloth : stripe;
      ctx.beginPath();
      ctx.arc(x + k * sw + sw / 2, top + 7, sw / 2, 0, Math.PI);
      ctx.fill();
    }
  }

  // the street itself: cobbles, muted under a wash, where the queue stands
  ctx.fillStyle = S.street;
  ctx.fillRect(0, floor, w, h - floor);
  ctx.fillStyle = S.cobble;
  for (let row = 0; row < 4; row++) {
    const y = floor + 3 + row * ((h - floor) / 4);
    for (let x = (row % 2) * 7 - 4; x < w; x += 14) {
      ctx.beginPath();
      ctx.ellipse(x, y, 5.5, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const wash = ctx.createLinearGradient(0, floor, 0, h);
  wash.addColorStop(0, S.floorWash[0]);
  wash.addColorStop(1, S.floorWash[1]);
  ctx.fillStyle = wash;
  ctx.fillRect(0, floor, w, h - floor);

  // haze over the far street, so the near things read first
  ctx.fillStyle = S.haze;
  ctx.fillRect(0, 0, w, h * 0.5);

  // a string of lanterns across the street, lit for the end of the day
  const lit = dark || p >= 0.75;
  const n = Math.max(5, Math.round(w / 56));
  const y0 = h * 0.06, sag = h * 0.12;
  const yAt = (x) => y0 + sag * Math.sin((x / w) * Math.PI);
  ctx.strokeStyle = S.cord;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 6) (x ? ctx.lineTo(x, yAt(x)) : ctx.moveTo(x, yAt(x)));
  ctx.stroke();
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n) * w;
    const y = yAt(x) + 7;
    if (lit) {
      ctx.fillStyle = S.lanternGlow;
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = S.cord;
    ctx.beginPath();
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x, y - 4);
    ctx.stroke();
    ctx.fillStyle = lit ? S.lanternLit : S.lantern;
    ctx.beginPath();
    ctx.ellipse(x, y, 4, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fillRect(x - 2.6, y - 5.4, 5.2, 1.2);
    ctx.fillRect(x - 2.6, y + 4.2, 5.2, 1.2);
  }
  ctx.restore();
}

/**
 * Size a street canvas to its own box (at device resolution) and paint it.
 * Cheap enough to call on every HUD refresh; does nothing while the canvas has
 * no box yet (its header hidden).
 */
export function paintStreetCanvas(el, opts) {
  if (!el || !el.getContext) return;
  const w = el.clientWidth || 0, h = el.clientHeight || 0;
  if (!w || !h) return;
  const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (el.width !== pw) el.width = pw;
  if (el.height !== ph) el.height = ph;
  const ctx = el.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintStreet(ctx, w, h, opts);
}

/**
 * The till: a shallow wooden dish with coins in it, more of them the more has
 * been earned (on a log scale — the first few merges should visibly add coins,
 * and a long day should not overflow the dish). Origin at the canvas centre.
 */
export function paintDish(ctx, size, earned) {
  const s = size / 40;
  ctx.save();
  ctx.scale(s, s);
  const coins = earned > 0 ? Math.min(11, 1 + Math.floor(Math.log2(1 + earned / 6))) : 0;
  // the dish
  ctx.fillStyle = '#7d6041';
  ctx.beginPath();
  ctx.ellipse(0, 8, 16, 6, 0, 0, Math.PI);
  ctx.lineTo(-16, 8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#a9835a';
  ctx.beginPath();
  ctx.ellipse(0, 8, 16, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5e4630';
  ctx.beginPath();
  ctx.ellipse(0, 8, 13, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  // the coins, heaped: a bottom layer spread wide, then rising
  const spots = [[-7, 7], [0, 7.5], [7, 7], [-3.5, 4.6], [3.5, 4.6], [-9, 4.8], [9, 4.8], [0, 2.2], [-5, 1.8], [5, 1.8], [0, -0.6]];
  for (let i = 0; i < coins; i++) {
    const [x, y] = spots[i];
    ctx.fillStyle = '#b8862a';
    ctx.beginPath();
    ctx.ellipse(x, y + 0.9, 4.2, 2.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f0c24a';
    ctx.beginPath();
    ctx.ellipse(x, y, 4.2, 2.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff2b0';
    ctx.fillRect(x - 1.6, y - 0.6, 3.2, 0.7);
  }
  ctx.restore();
}
