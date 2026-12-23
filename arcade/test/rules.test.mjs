// Tests for the v0.2/v0.3 rules: combo meter, ACE / CLUTCH callouts, clutch event, grade, rank, bot, day key, balance.
import assert from 'assert';
import * as C from '../src/core.js';

const cloud = (id, x, t = 0) => ({ id, kind: 'cloud', r: 40, x, y: 300, born: t, life: 1e9 });
function fresh(seed = 1) { const g = C.createGame({ width: 1280, height: 720, seed }); g.nextSpawn = 1e12; return g; }
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('  ok -', name); };

ok('combo meter charges 0 -> 0.8 then wraps at each multiplier level', () => {
  const g = fresh();
  const seen = [];
  for (let i = 0; i < 6; i++) { g.targets = [cloud(i + 1, 100)]; C.click(g, 100, 300); seen.push(C.comboCharge(g)); }
  assert.deepStrictEqual(seen, [0.2, 0.4, 0.6, 0.8, 0, 0.2]);
  assert.strictEqual(C.multiplier(g), 2);
});

ok('combo meter stays full at max multiplier and empties on a whiff', () => {
  const g = fresh(); g.streak = 20; assert.strictEqual(C.comboCharge(g), 1);
  g.streak = 23; assert.strictEqual(C.comboCharge(g), 1);
  const ev = C.click(g, 5, 5); assert.strictEqual(ev.type, 'whiff'); assert.strictEqual(ev.lost, 23);
  assert.strictEqual(C.comboCharge(g), 0);
});

ok('ACE on the 5th pop in a row, DOUBLE ACE on the 10th, counted in summary', () => {
  const g = fresh(); const hypes = [];
  for (let i = 0; i < 10; i++) { g.targets = [cloud(i + 1, 100)]; hypes.push(C.click(g, 100, 300).hype); }
  assert.strictEqual(hypes[3], null);
  assert.strictEqual(hypes[4].text, 'ACE!'); assert.strictEqual(hypes[4].id, 'ace');
  assert.strictEqual(hypes[9].text, 'DOUBLE ACE!');
  assert.strictEqual(g.aces, 2); assert.strictEqual(C.summary(g).aces, 2);
});

ok('a broken streak needs 5 fresh pops for the next ACE', () => {
  const g = fresh();
  for (let i = 0; i < 4; i++) { g.targets = [cloud(i + 1, 100)]; C.click(g, 100, 300); }
  C.click(g, 5, 5); // whiff
  for (let i = 0; i < 4; i++) { g.targets = [cloud(i + 10, 100)]; assert.strictEqual(C.click(g, 100, 300).hype, null); }
  g.targets = [cloud(20, 100)]; assert.strictEqual(C.click(g, 100, 300).hype.text, 'ACE!');
});

ok('beyond QUADRA the callout is UNSTOPPABLE', () => {
  const g = fresh(); g.streak = 24; g.targets = [cloud(1, 100)];
  assert.strictEqual(C.click(g, 100, 300).hype.text, 'UNSTOPPABLE!');
});

ok('gold in clutch is CLUTCH!, gold outside clutch is GOLDEN!, ace in clutch is CLUTCH ACE!', () => {
  const g = fresh(); g.targets = [{ ...cloud(1, 100), kind: 'gold' }];
  assert.strictEqual(C.click(g, 100, 300).hype.text, 'GOLDEN!');
  const k = fresh(); k.t = 52000; k.targets = [{ ...cloud(1, 100, 52000), kind: 'gold' }];
  const ev = C.click(k, 100, 300);
  assert.strictEqual(ev.hype.text, 'CLUTCH!'); assert.strictEqual(ev.pts, 1200); // (100+500) x1 x2
  const a = fresh(); a.t = 55000; a.streak = 4; a.targets = [cloud(1, 100, 55000)];
  assert.strictEqual(C.click(a, 100, 300).hype.text, 'CLUTCH ACE!');
});

ok('a pop in the final second is a BUZZER BEATER', () => {
  const g = fresh(); g.t = 59500; g.targets = [cloud(1, 100, 59400)];
  assert.strictEqual(C.click(g, 100, 300).hype.id, 'buzzer');
});

ok('storm hit reports the streak it broke and a negative callout', () => {
  const g = fresh(); g.streak = 9; g.score = 1000;
  g.targets = [{ ...cloud(1, 100), kind: 'storm' }];
  const ev = C.click(g, 100, 300);
  assert.strictEqual(ev.lost, 9); assert.strictEqual(ev.hype.id, 'storm'); assert.strictEqual(ev.hype.tier, -1);
  assert.strictEqual(g.score, 800);
});

ok('clutch event fires exactly once, then an end event', () => {
  const g = fresh(); let clutch = 0, end = 0;
  while (!g.over) { C.step(g, 16); for (const e of g.events.splice(0)) { if (e.type === 'clutch') { clutch++; assert.ok(g.t >= 50000); } if (e.type === 'end') end++; } }
  assert.strictEqual(clutch, 1); assert.strictEqual(end, 1);
});

ok('grade thresholds (v0.3, scaled for the denser sky)', () => {
  assert.strictEqual(C.grade(0), 'D'); assert.strictEqual(C.grade(6999), 'D'); assert.strictEqual(C.grade(7000), 'C');
  assert.strictEqual(C.grade(17000), 'B'); assert.strictEqual(C.grade(35000), 'A'); assert.strictEqual(C.grade(55000), 'S');
});

ok('rankOf matches where addScore actually puts the entry', () => {
  let lb = []; for (let i = 1; i <= 10; i++) lb = C.addScore(lb, { initials: 'X', score: i * 1000, at: i }).list;
  assert.strictEqual(C.rankOf(lb, 10500), 1);
  assert.strictEqual(C.rankOf(lb, 5000), 7); // tie goes after the earlier 5000
  assert.strictEqual(C.rankOf(lb, 500), null);
  assert.strictEqual(C.rankOf([], 0), null);
  const r = C.addScore(lb, { initials: 'NEW', score: 5000, at: 99 });
  assert.strictEqual(r.rank, 7);
});

ok('bot is deterministic for a seed and plays a believable round', () => {
  const run = seed => { const g = C.createGame({ width: 1280, height: 720, seed }); while (!g.over) { C.step(g, 16); C.botAct(g); } return C.summary(g); };
  const a = run(11), b = run(11);
  assert.deepStrictEqual(a, b);
  assert.ok(a.score > 5000 && a.misses > 0 && a.aces > 0, JSON.stringify(a));
});

ok('combo meter display lights 1..5 segments and is never empty mid-streak (combo 10 at x3 shows full)', () => {
  const g = fresh(); const seen = [];
  for (let i = 0; i < 11; i++) { g.targets = [cloud(i + 1, 100)]; C.click(g, 100, 300); seen.push(C.comboLit(g)); }
  assert.deepStrictEqual(seen, [1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1]);
  g.streak = 10; assert.strictEqual(C.multiplier(g), 3); assert.strictEqual(C.comboLit(g), 5);
  g.streak = 23; assert.strictEqual(C.comboLit(g), 5);
  C.click(g, 5, 5); assert.strictEqual(C.comboLit(g), 0);
});

// ---- v0.3 balance: denser sky, but still fair ----
const SEEDS = [11, 12, 13, 2027, 5];
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
ok('density: an idle sky shows 3-5 targets almost all the time (v0.2 averaged 2.3)', () => {
  const rs = SEEDS.map(s => C.densityOf(s, null));
  const avg = mean(rs.map(r => r.avg)), band = mean(rs.map(r => r.band));
  assert.ok(avg >= 4 && avg <= 5.5, 'avg ' + avg); assert.ok(band >= 0.9, 'band ' + band);
});
ok('density: with a human-paced player (one tap per 450 ms) 3-5 targets are usually visible', () => {
  const rs = SEEDS.map(s => C.densityOf(s, { reactMs: 640, skipMod: 6, gapMs: 450 }));
  const avg = mean(rs.map(r => r.avg)), band = mean(rs.map(r => r.band));
  assert.ok(avg >= 2.7 && avg <= 4.5, 'avg ' + avg); assert.ok(band >= 0.6, 'band ' + band);
});
ok('fairness: targets never overlap, never exceed maxAlive and every cloud lives >= 1.3 s', () => {
  let spawns = 0, overlaps = 0, most = 0, minLife = Infinity;
  for (const seed of SEEDS) {
    const g = C.createGame({ width: 1280, height: 720, seed }); const seen = new Set();
    while (!g.over) {
      C.step(g, 16);
      for (const t of g.targets) if (!seen.has(t.id)) {
        seen.add(t.id); spawns++; if (t.kind !== 'gold') minLife = Math.min(minLife, t.life);
        if (g.targets.some(o => o !== t && Math.hypot(t.x - o.x, t.y - o.y) - t.r - o.r < g.cfg.spawnGap)) overlaps++;
      }
      most = Math.max(most, g.targets.length);
      C.botAct(g, { reactMs: 640, skipMod: 6, gapMs: 450 });
    }
  }
  assert.ok(spawns > 500); assert.strictEqual(overlaps, 0);
  assert.ok(most <= C.CONFIG.maxAlive, 'most ' + most); assert.ok(minLife >= 1300, 'minLife ' + minLife);
});
ok('fairness: storms stay a minority and the round is winnable (human-paced bot reaches grade B+)', () => {
  const g = C.createGame({ width: 1280, height: 720, seed: 2027 }); let storms = 0, total = 0; const seen = new Set();
  while (!g.over) { C.step(g, 16); for (const t of g.targets) if (!seen.has(t.id)) { seen.add(t.id); total++; if (t.kind === 'storm') storms++; } C.botAct(g, { reactMs: 450, skipMod: 9, gapMs: 420 }); }
  assert.ok(storms / total < 0.25, 'storm share ' + storms / total);
  assert.ok(['B', 'A', 'S'].includes(C.summary(g).grade), JSON.stringify(C.summary(g)));
});
ok('botAct gapMs limits the bot to one tap per gap', () => {
  const g = fresh(); g.t = 1000; g.targets = [cloud(1, 100), cloud(2, 300), cloud(3, 500)];
  assert.strictEqual(C.botAct(g, { reactMs: 0, skipMod: 0, gapMs: 300 }).length, 1);
  g.t = 1200; assert.strictEqual(C.botAct(g, { reactMs: 0, skipMod: 0, gapMs: 300 }).length, 0);
  g.t = 1300; assert.strictEqual(C.botAct(g, { reactMs: 0, skipMod: 0, gapMs: 300 }).length, 1);
});

ok('dayKey is local YYYY-MM-DD', () => {
  assert.strictEqual(C.dayKey(new Date(2027, 0, 5, 23, 59)), '2027-01-05');
  assert.strictEqual(C.dayKey(new Date(2026, 11, 22, 0, 1)), '2026-12-22');
});

console.log(`rules tests passed (${n})`);
