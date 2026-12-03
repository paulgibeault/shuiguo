// The market street behind the board's fascia (js/street-art.js): a pure
// painter, so it is tested against a stub context — that it paints in both
// themes at any point in the day, leaves the context as it found it, and never
// trusts a nonsense progress figure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paintStreet, paintDish, streetThemeOf } from '../js/street-art.js';
import { makeCtx } from './fake-dom.js';

function ctx() {
  const c = makeCtx();
  let depth = 0;
  c.save = () => { depth++; };
  c.restore = () => { depth--; };
  Object.defineProperty(c, 'depth', { get: () => depth });
  return c;
}

test('the street paints in either theme, at any hour, balanced', () => {
  for (const theme of ['light', 'dark']) {
    for (const progress of [0, 0.5, 0.8, 1, -3, 9, NaN, undefined]) {
      const c = ctx();
      paintStreet(c, 360, 140, { theme, progress });
      assert.equal(c.depth, 0, `${theme} @ ${progress} left a save() open`);
      assert.ok(c.calls.includes('fill'), 'nothing was painted');
    }
  }
});

test('the dish holds more coins the more is earned, and none at all for nothing', () => {
  const fills = (earned) => {
    const c = ctx();
    paintDish(c, 40, earned);
    assert.equal(c.depth, 0);
    return c.calls.filter((k) => k === 'fill').length;
  };
  const empty = fills(0);
  assert.ok(fills(10) > empty, 'the first merge added no coin');
  assert.ok(fills(500) > fills(10));
  assert.equal(fills(1e9), fills(1e12), 'the dish overflowed instead of topping out');
});

test('each theme has its own street', () => {
  assert.notEqual(streetThemeOf({ theme: 'dark' }), streetThemeOf({ theme: 'light' }));
  assert.equal(streetThemeOf(null), streetThemeOf({ theme: 'light' }));
});
