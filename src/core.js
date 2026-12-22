// Sky Clutch: game rules, independent of rendering (unit-tested in Node).
export const CONFIG = {
  roundMs: 60000,
  clutchMs: 10000,          // final 10 s score x2
  hitBase: 100,
  goldBonus: 500,
  stormPenalty: 200,
  streakPerLevel: 5,
  maxMultiplier: 5,
  spawnEveryStartMs: 480,   // v0.3: denser sky, so 3-5 clouds are usually on screen
  spawnEveryEndMs: 280,
  lifeStartMs: 2400,        // ...and each cloud stays a little longer, so it stays fair
  lifeEndMs: 1300,
  maxAlive: 7,              // never more than this many targets at once
  spawnGap: 30,             // min clear gap between targets (incl. life rings), so taps are never ambiguous
  radiusStart: 46,
  radiusEnd: 30,
  goldChance: 0.05,
  stormChanceStart: 0.08,
  stormChanceEnd: 0.25,
  acePer: 5,                // ACE = 5 pops in a row (and every 5 after that)
  buzzerMs: 1000,           // a pop in the final second is a buzzer beater
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lerp = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t));

export function createGame({ width, height, seed = Date.now(), config = CONFIG } = {}) {
  return {
    cfg: config, width, height, rand: mulberry32(seed),
    t: 0, nextSpawn: 0, nextId: 1, targets: [],
    score: 0, streak: 0, bestStreak: 0, hits: 0, clicks: 0, misses: 0, storms: 0, golds: 0,
    reactionSum: 0, aces: 0, events: [], over: false, clutchFired: false,
  };
}

export const progress = g => Math.min(1, g.t / g.cfg.roundMs);
export const timeLeft = g => Math.max(0, g.cfg.roundMs - g.t);
export const inClutch = g => timeLeft(g) <= g.cfg.clutchMs && !g.over;
export const multiplier = g => Math.min(g.cfg.maxMultiplier, 1 + Math.floor(g.streak / g.cfg.streakPerLevel));
// Combo meter: 0..1 charge towards the next multiplier level; stays full at max multiplier.
export function comboCharge(g) {
  const per = g.cfg.streakPerLevel;
  if (multiplier(g) >= g.cfg.maxMultiplier) return 1;
  return (g.streak % per) / per;
}

// Combo meter segments to light (v0.3). A pop always lights at least one segment, and the bar shows
// full on the pop that earns the next multiplier, so the meter never reads empty mid-streak (e.g. combo 10, x3).
export function comboLit(g) {
  const per = g.cfg.streakPerLevel;
  if (g.streak <= 0) return 0;
  if (multiplier(g) >= g.cfg.maxMultiplier) return per;
  return ((g.streak - 1) % per) + 1;
}

// Caster-style callout for a hit event. Pure function of the game state right after the hit.
const ACE_NAMES = ['ACE!', 'DOUBLE ACE!', 'TRIPLE ACE!', 'QUADRA ACE!'];
export function hypeFor(g, kind) {
  const clutch = inClutch(g);
  if (kind === 'storm') return { id: 'storm', text: 'STORM HIT!', tier: -1 };
  if (clutch && timeLeft(g) <= g.cfg.buzzerMs) return { id: 'buzzer', text: 'BUZZER BEATER!', tier: 3 };
  if (g.streak > 0 && g.streak % g.cfg.acePer === 0) {
    const n = g.streak / g.cfg.acePer;
    const name = n <= ACE_NAMES.length ? ACE_NAMES[n - 1] : 'UNSTOPPABLE!';
    return { id: 'ace', n, text: clutch ? 'CLUTCH ' + name : name, tier: Math.min(3, n) };
  }
  if (kind === 'gold') return clutch ? { id: 'clutch', text: 'CLUTCH!', tier: 3 } : { id: 'gold', text: 'GOLDEN!', tier: 2 };
  return null;
}

function spawn(g) {
  const p = progress(g), c = g.cfg, r = lerp(c.radiusStart, c.radiusEnd, p);
  const roll = g.rand();
  let kind = 'cloud';
  if (roll < c.goldChance) kind = 'gold';
  else if (roll < c.goldChance + lerp(c.stormChanceStart, c.stormChanceEnd, p)) kind = 'storm';
  const margin = r + 10, top = 90; // keep clear of HUD
  // v0.3: try a few spots and keep the one with the most clearance, so targets don't overlap
  let best = null;
  for (let i = 0; i < 10; i++) {
    const x = margin + g.rand() * (g.width - 2 * margin);
    const y = top + margin + g.rand() * (g.height - top - 2 * margin);
    let clear = Infinity;
    for (const o of g.targets) clear = Math.min(clear, Math.hypot(x - o.x, y - o.y) - o.r - r);
    if (!best || clear > best.clear) best = { x, y, clear };
    if (clear >= (c.spawnGap ?? 0)) break;
  }
  g.targets.push({
    id: g.nextId++, kind, r, x: best.x, y: best.y,
    born: g.t, life: lerp(c.lifeStartMs, c.lifeEndMs, p) * (kind === 'gold' ? 0.7 : 1),
  });
}

function breakStreak(g) { g.streak = 0; }

export function step(g, dtMs) {
  if (g.over) return g;
  g.t += dtMs;
  // expire
  const alive = [];
  for (const tg of g.targets) {
    if (g.t - tg.born >= tg.life) {
      if (tg.kind !== 'storm') { g.misses++; breakStreak(g); g.events.push({ type: 'expire', id: tg.id }); }
    } else alive.push(tg);
  }
  g.targets = alive;
  // spawn
  while (g.t >= g.nextSpawn && g.t < g.cfg.roundMs) {
    if (g.targets.length < (g.cfg.maxAlive ?? Infinity)) spawn(g);
    g.nextSpawn += lerp(g.cfg.spawnEveryStartMs, g.cfg.spawnEveryEndMs, progress(g));
  }
  if (!g.clutchFired && inClutch(g)) { g.clutchFired = true; g.events.push({ type: 'clutch' }); }
  if (g.t >= g.cfg.roundMs) { g.over = true; g.targets = []; g.events.push({ type: 'end' }); }
  return g;
}

export function click(g, x, y) {
  if (g.over) return null;
  g.clicks++;
  // topmost (newest) target first
  for (let i = g.targets.length - 1; i >= 0; i--) {
    const tg = g.targets[i];
    if ((x - tg.x) ** 2 + (y - tg.y) ** 2 <= tg.r ** 2) {
      g.targets.splice(i, 1);
      const clutchMul = inClutch(g) ? 2 : 1;
      let pts; const lost = g.streak;
      if (tg.kind === 'storm') {
        pts = -g.cfg.stormPenalty; g.storms++; breakStreak(g);
      } else {
        g.hits++; g.streak++; g.bestStreak = Math.max(g.bestStreak, g.streak);
        g.reactionSum += g.t - tg.born;
        pts = (g.cfg.hitBase + (tg.kind === 'gold' ? g.cfg.goldBonus : 0)) * multiplier(g) * clutchMul;
        if (tg.kind === 'gold') g.golds++;
      }
      g.score = Math.max(0, g.score + pts);
      const hype = hypeFor(g, tg.kind);
      if (hype && hype.id === 'ace') g.aces++;
      const ev = { type: 'hit', kind: tg.kind, pts, x: tg.x, y: tg.y, r: tg.r, streak: g.streak, mult: multiplier(g), hype, lost: tg.kind === 'storm' ? lost : 0 };
      g.events.push(ev);
      return ev;
    }
  }
  const lost = g.streak;
  breakStreak(g);
  const ev = { type: 'whiff', x, y, lost };
  g.events.push(ev);
  return ev;
}

export function summary(g) {
  return {
    score: g.score,
    accuracy: g.clicks ? Math.round((g.hits / g.clicks) * 100) : 0,
    avgReactionMs: g.hits ? Math.round(g.reactionSum / g.hits) : null,
    bestStreak: g.bestStreak, hits: g.hits, golds: g.golds, storms: g.storms, misses: g.misses, aces: g.aces,
    grade: grade(g.score),
  };
}

// Results-screen grade from score.
// v0.3: scaled ~1.4x with the denser sky (more clouds per round means higher scores).
export const GRADES = [[55000, 'S'], [35000, 'A'], [17000, 'B'], [7000, 'C'], [0, 'D']];
export const grade = score => GRADES.find(([min]) => score >= min)[1];

// Deterministic demo bot (attract mode, ?sim= screenshots). Pops non-storm targets after a
// reaction delay and deliberately lets every skipMod-th target expire so the demo looks human.
// gapMs (v0.3) limits it to one tap per gapMs, like a real hand (0 = no limit).
export function botAct(g, { reactMs = 350, skipMod = 7, gapMs = 0 } = {}) {
  const out = [];
  for (const tg of [...g.targets]) {
    if (tg.kind === 'storm' || g.t - tg.born <= reactMs) continue;
    if (skipMod && tg.id % skipMod === 0) continue;
    if (!g.targets.includes(tg)) continue;
    if (gapMs && g.t - (g.botLastTap ?? -Infinity) < gapMs) break;
    const ev = click(g, tg.x, tg.y);
    g.botLastTap = g.t;
    if (ev) out.push(ev);
  }
  return out;
}

// Average number of targets on screen over a round (balance metric, used by the tests).
export function densityOf(seed, bot, config = CONFIG, dt = 16) {
  const g = createGame({ width: 1280, height: 720, seed, config });
  let sum = 0, n = 0, band = 0;
  while (!g.over) { step(g, dt); if (bot) botAct(g, bot); const c = g.targets.length; sum += c; n++; if (c >= 3 && c <= 5) band++; }
  return { avg: sum / n, band: band / n, summary: summary(g) };
}

// Local calendar day, used to key "Today's top 10".
export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Leaderboard (storage injected so it can be tested).
export function addScore(list, entry, max = 10) {
  const initials = String(entry.initials || 'AAA').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3).padEnd(3, '-');
  const next = [...list, { ...entry, initials }].sort((a, b) => b.score - a.score || a.at - b.at).slice(0, max);
  return { list: next, rank: next.findIndex(e => e === next.find(n => n.at === entry.at && n.score === entry.score)) + 1 };
}
// Where a score would land if saved now (ties go after earlier entries); null if outside the top max.
export function rankOf(list, score, max = 10) {
  if (score <= 0) return null;
  const r = 1 + list.filter(e => e.score >= score).length;
  return r <= max ? r : null;
}
export const qualifies = (list, score, max = 10) => score > 0 && (list.length < max || score > list[list.length - 1].score);
