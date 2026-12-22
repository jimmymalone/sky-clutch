import assert from 'assert';
import * as C from '../src/core.js';
const g = C.createGame({ width: 1280, height: 720, seed: 42 });
C.step(g, 10);
assert.ok(g.targets.length >= 1, 'spawns immediately');
const t = g.targets[0];
// hit it
let ev = C.click(g, t.x, t.y);
assert.strictEqual(ev.type, 'hit');
if (t.kind === 'cloud') assert.strictEqual(g.score, 100);
// whiff resets streak
g.streak = 7; ev = C.click(g, 1, 1); assert.strictEqual(ev.type, 'whiff'); assert.strictEqual(g.streak, 0);
// multiplier
g.streak = 12; assert.strictEqual(C.multiplier(g), 3); g.streak = 99; assert.strictEqual(C.multiplier(g), 5);
// storm penalty never below 0
const h = C.createGame({ width: 800, height: 600, seed: 1 });
h.targets.push({ id: 99, kind: 'storm', r: 40, x: 400, y: 300, born: 0, life: 1e9 });
h.score = 50; h.streak = 4; C.click(h, 400, 300);
assert.strictEqual(h.score, 0); assert.strictEqual(h.streak, 0); assert.strictEqual(h.storms, 1);
// clutch doubling
const k = C.createGame({ width: 800, height: 600, seed: 2 });
k.t = 55000; k.targets = [{ id: 1, kind: 'cloud', r: 40, x: 100, y: 200, born: 55000, life: 1e9 }];
C.click(k, 100, 200); assert.strictEqual(k.score, 200);
// expiry counts a miss, storms don't
const e = C.createGame({ width: 800, height: 600, seed: 3 });
e.nextSpawn = 1e12;
e.targets = [{ id: 1, kind: 'cloud', r: 40, x: 100, y: 200, born: 0, life: 100 }, { id: 2, kind: 'storm', r: 40, x: 300, y: 200, born: 0, life: 100 }];
e.streak = 3; C.step(e, 150); assert.strictEqual(e.misses, 1); assert.strictEqual(e.streak, 0); assert.strictEqual(e.targets.length, 0);
// full simulated round with a perfect bot ends and is sane
const s = C.createGame({ width: 1280, height: 720, seed: 7 });
while (!s.over) { C.step(s, 16); for (const tg of [...s.targets]) if (tg.kind !== 'storm' && s.t - tg.born > 300) C.click(s, tg.x, tg.y); }
const sum = C.summary(s);
// v0.3 balance: denser sky -> a perfect player pops 110+ clouds and lands an S grade
assert.ok(s.over && sum.hits > 110 && sum.accuracy === 100 && sum.score > 55000 && sum.grade === 'S', JSON.stringify(sum));
// targets stay on screen
// leaderboard
let lb = []; for (let i = 0; i < 12; i++) lb = C.addScore(lb, { initials: 'ab' + i, score: i * 10, at: i }).list;
assert.strictEqual(lb.length, 10); assert.strictEqual(lb[0].score, 110); assert.strictEqual(lb[0].initials, 'AB1');
assert.ok(!C.qualifies(lb, 15)); assert.ok(C.qualifies(lb, 500)); assert.ok(!C.qualifies([], 0));
console.log('core tests passed', JSON.stringify(sum));
