// Sky Clutch, arcade edition: rendering, effects, audio and game flow. Rules live in core.js.
import * as C from './core.js';

const W = 1280, H = 720;
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const params = new URLSearchParams(location.search);

const LB_KEY = 'skyclutch.arcade.today.v1';
const STAGE_KEY = 'skyclutch.arcade.stage';
const ATTRACT_AFTER_MS = 12000;   // title idle -> demo round
const RESULTS_IDLE_MS = 25000;    // results idle -> auto-save initials, back to title
const RESET_HOLD_MS = 3000;       // operator: hold R (or the top-left corner) to clear today's board
const DEMO_CONFIG = { ...C.CONFIG, roundMs: 30000, clutchMs: 8000 };
// ?video=1 (v0.3): deterministic clock for frame-by-frame capture. Nothing runs on its own; tools/video
// drives it through window.__sky. Sound effects are logged with their game time and rendered offline.
const VIDEO = params.get('video') === '1';
let vnow = 0;
const now = () => (VIDEO ? vnow : performance.now());
const FONT = 'Inter, "Segoe UI", system-ui, -apple-system, Roboto, sans-serif';

// ---------- stage palettes (light / dark) ----------
const STAGES = {
  dark: { name: 'NIGHT STAGE', top: '#050a22', bottom: '#183a8f', accent: '#36b3ff', hud: 'rgba(3,8,28,.78)', panel: 'rgba(3,8,28,.62)', sub: '#b9d4ff', beams: true, stars: true, haze: 0.07, crowd: 'rgba(0,0,0,.55)' },
  light: { name: 'DAY STAGE', top: '#0b56c4', bottom: '#8fd0ff', accent: '#ffffff', hud: 'rgba(4,30,80,.62)', panel: 'rgba(4,30,80,.48)', sub: '#e4f2ff', beams: false, stars: false, haze: 0.2, crowd: 'rgba(4,30,80,.35)' },
};
const CLUTCH_SKY = { top: '#1c0420', bottom: '#a3103c' };
let stageName = params.get('stage') || safeGet(STAGE_KEY) || 'dark';
if (!STAGES[stageName]) stageName = 'dark';
const pal = () => STAGES[stageName];

function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k, v) { try { localStorage.setItem(k, v); } catch { /* kiosk storage may be locked */ } }

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const A = hex(a), B = hex(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`; };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const easeOut = t => 1 - (1 - t) ** 3;
const easeOutBack = t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

// ---------- layout (crisp at any resolution) ----------
let k = 1, scale = 1, turned = false;
// A phone held upright gets the picture turned a quarter, so it fills the screen even when rotation is locked.
function fit() {
  turned = innerHeight > innerWidth * 1.15 && matchMedia('(pointer: coarse)').matches;
  const w = turned ? innerHeight : innerWidth, h = turned ? innerWidth : innerHeight, dpr = window.devicePixelRatio || 1;
  scale = Math.min(w / W, h / H);
  cv.style.width = W * scale + 'px'; cv.style.height = H * scale + 'px';
  cv.style.left = (innerWidth - W * scale) / 2 + 'px'; cv.style.top = (innerHeight - H * scale) / 2 + 'px';
  cv.style.transform = turned ? 'rotate(90deg)' : 'none';
  cv.width = Math.round(W * scale * dpr); cv.height = Math.round(H * scale * dpr); k = cv.width / W;
}
addEventListener('resize', fit); fit();
function toGame(e) {
  const dx = (e.clientX - innerWidth / 2) / scale, dy = (e.clientY - innerHeight / 2) / scale;
  return turned ? { x: W / 2 + dy, y: H / 2 - dx } : { x: W / 2 + dx, y: H / 2 + dy };
}

// ---------- audio: WebAudio synth only, no files ----------
let ac = null, master = null, noiseBuf = null, muted = false, quiet = false;
let offline = false, sfxAt = 0; const sfxLog = []; // video mode: [fn, args, seconds]
function makeMaster(c) { // everything runs through a limiter, so stacked effects never clip
  const g = c.createGain(), l = c.createDynamicsCompressor();
  g.gain.value = 1.35; l.threshold.value = -10; l.knee.value = 6; l.ratio.value = 12; l.attack.value = 0.002; l.release.value = 0.12;
  g.connect(l).connect(c.destination); return g;
}
function unlockAudio() {
  if (VIDEO) return;
  try {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = makeMaster(ac);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
  } catch { ac = null; }
}
const canPlay = () => offline || (!muted && !quiet && scene !== 'attract' && (VIDEO || (ac && ac.state === 'running')));
const audioNow = () => (offline ? sfxAt : ac.currentTime);
function tone(f, dur = 0.08, type = 'sine', vol = 0.2, f2 = 0, delay = 0) {
  if (!canPlay()) return;
  if (VIDEO && !offline) { sfxLog.push(['tone', [f, dur, type, vol, f2, delay], vnow / 1000]); return; }
  const t = audioNow() + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.03);
}
function noise(dur = 0.2, vol = 0.2, freq = 1000, type = 'bandpass', delay = 0) {
  if (!canPlay()) return;
  if (VIDEO && !offline) { sfxLog.push(['noise', [dur, vol, freq, type, delay], vnow / 1000]); return; }
  const t = audioNow() + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; f.type = type; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + dur + 0.03);
}
const PENTA = [69, 72, 74, 76, 79, 81, 84, 86, 88, 91];
const keyUp = () => (game && C.inClutch(game) ? 2 : 0);
const SFX = {
  pop: s => { tone(520 + Math.min(s, 25) * 28, 0.09, 'triangle', 0.22, 780 + Math.min(s, 25) * 40); noise(0.05, 0.08, 3200); },
  gold: () => [81, 84, 88, 93].forEach((n, i) => tone(hz(n + keyUp()), 0.12, 'triangle', 0.18, 0, i * 0.05)),
  storm: () => { noise(0.45, 0.45, 600, 'lowpass'); tone(130, 0.35, 'sawtooth', 0.2, 50); noise(0.08, 0.3, 4000, 'highpass', 0.05); },
  whiff: () => tone(240, 0.05, 'square', 0.04, 180),
  expire: () => tone(300, 0.08, 'sine', 0.05, 200),
  tick: () => { tone(440, 0.16, 'square', 0.12); },
  go: () => { tone(880, 0.3, 'sawtooth', 0.14); tone(1320, 0.35, 'triangle', 0.14, 0, 0.04); noise(0.3, 0.12, 5000, 'highpass'); },
  level: m => [0, 1, 2].forEach(i => tone(hz(PENTA[m + i] + keyUp()), 0.12, 'square', 0.08, 0, i * 0.04)),
  ace: tier => { [72, 76, 79, 84].forEach((n, i) => tone(hz(n + keyUp()), 0.18, 'sawtooth', 0.11, 0, i * 0.06)); if (tier >= 2) noise(0.4, 0.15, 6000, 'highpass', 0.2); },
  clutch: () => { tone(160, 0.75, 'sawtooth', 0.16, 1500); noise(0.75, 0.1, 2000, 'bandpass'); tone(70, 0.8, 'sine', 0.55, 35, 0.75); noise(0.6, 0.35, 220, 'lowpass', 0.75); },
  beat: () => { tone(62, 0.14, 'sine', 0.5, 45); tone(55, 0.12, 'sine', 0.35, 40, 0.17); },
  final: () => tone(hz(86), 0.08, 'square', 0.12),
  horn: () => { tone(220, 0.7, 'sawtooth', 0.2, 196); tone(330, 0.7, 'sawtooth', 0.12, 294); noise(0.7, 0.12, 800); },
  count: () => tone(1500, 0.02, 'square', 0.03),
  save: () => [0, 4, 7, 12, 16].forEach((st, i) => tone(660 * 2 ** (st / 12), 0.12, 'triangle', 0.16, 0, i * 0.06)),
  select: () => tone(700, 0.04, 'square', 0.06),
  reset: () => tone(600, 0.4, 'sawtooth', 0.12, 150),
};

// ---------- music: an original loop at 120 BPM, so each second of the round is exactly two beats ----------
const STEP_MS = 125; // one sixteenth note
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G, as MIDI notes
const ARP = [0, 1, 2, 1, 0, 2, 1, 2, 0, 1, 2, 1, 2, 1, 0, 2];
const LEAD = [{ 0: 76, 3: 74, 6: 72, 8: 69, 11: 72, 14: 74 }, { 0: 72, 3: 72, 6: 69, 8: 72, 12: 74 }, { 0: 76, 3: 79, 6: 76, 8: 74, 11: 72, 14: 74 }, { 0: 74, 4: 71, 8: 74, 10: 76, 12: 79 }];
const hz = m => 440 * 2 ** ((m - 69) / 12);
const mus = { on: false, next: 0, step: 0 };
function startMusic() { mus.on = true; mus.next = clock; mus.step = 0; }
function stopMusic() { mus.on = false; }
function updateMusic() {
  if (!mus.on) return;
  if (clock - mus.next > 250) { const skip = Math.ceil((clock - mus.next) / STEP_MS); mus.step += skip; mus.next += skip * STEP_MS; } // after a stall, rejoin in time
  while (mus.next < clock + 110) { playStep(mus.step++, Math.max(0, mus.next - clock) / 1000); mus.next += STEP_MS; }
}
function playStep(n, d) {
  // 30 bars a round. Bar 0 is a pickup on G, so Clutch Time (bar 25) lands on the home chord, a tone higher.
  const bar = Math.floor(n / 16), s = n % 16, c = (bar + 3) % 4, hot = bar >= 25, up = hot ? 2 : 0;
  if (bar >= 30) return stopMusic();
  const ch = CHORDS[c], root = hz(ch[0] - 12 + up);
  if ([0, 3, 6, 8, 11, 14].includes(s)) tone(root, 0.2, 'sawtooth', 0.055, 0, d), tone(root, 0.2, 'triangle', 0.2, 0, d);
  if (bar >= 1) tone(hz(ch[ARP[s]] + 12 + up + (hot && s % 2 ? 12 : 0)), 0.07, 'square', s % 4 ? 0.028 : 0.04, 0, d);
  if (bar >= 1 && s % 4 === 0) tone(125, 0.15, 'sine', 0.42, 44, d);
  if (bar >= 5 && (s === 4 || s === 12)) noise(0.13, 0.13, 1900, 'bandpass', d);
  if (bar >= 3 && (hot || s % 4 === 2)) noise(0.035, s % 4 === 2 ? 0.07 : 0.035, 7500, 'highpass', d);
  if (bar >= 9 && LEAD[c][s]) tone(hz(LEAD[c][s] + up), 0.22, 'triangle', 0.1, 0, d);
}

// ---------- today's leaderboard (localStorage, keyed by local day) ----------
const SAMPLE = params.has('sample'); // in-memory sample board for screenshots; never saved
function loadBoard() {
  if (SAMPLE) return { day: C.dayKey(), players: 23, list: [['ZEN', 43700], ['ACE', 38400], ['KAI', 33700], ['MOM', 27700], ['JJS', 24300], ['SKY', 22300], ['LUX', 17600], ['B0B', 13700], ['RIO', 10400], ['NIA', 5900]].map(([initials, score], i) => ({ initials, score, at: i })) };
  try { const o = JSON.parse(safeGet(LB_KEY)); if (o && o.day === C.dayKey() && Array.isArray(o.list)) return o; } catch { /* corrupt -> fresh */ }
  return { day: C.dayKey(), list: [], players: 0 };
}
function saveBoard() { if (!SAMPLE) safeSet(LB_KEY, JSON.stringify(board)); }
let board = loadBoard();
function rollDay() { if (board.day !== C.dayKey()) { board = { day: C.dayKey(), list: [], players: 0 }; saveBoard(); } }

// ---------- background ----------
const rnd = C.mulberry32(9);
const bgClouds = Array.from({ length: 14 }, () => ({ x: rnd() * W, y: 120 + rnd() * (H - 260), s: 0.4 + rnd() * 0.9, v: 6 + rnd() * 18 }));
const stars = Array.from({ length: 90 }, () => ({ x: rnd() * W, y: rnd() * H * 0.7, r: 0.6 + rnd() * 1.6, p: rnd() * 6 }));
const crowd = Array.from({ length: 44 }, (_, i) => ({ x: i * 30 + rnd() * 14, r: 20 + rnd() * 12, light: rnd() < 0.18, p: rnd() * 6 }));
function drawSky(t, ct) {
  const P = pal(), g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, mix(P.top, CLUTCH_SKY.top, ct)); g.addColorStop(1, mix(P.bottom, CLUTCH_SKY.bottom, ct));
  ctx.fillStyle = g; ctx.fillRect(-40, -40, W + 80, H + 80); // overscan so screen shake never shows an edge
  if (P.stars) for (const s of stars) {
    ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t / 600 + s.p);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (P.beams || ct > 0) beams(t, ct);
  ctx.globalAlpha = P.haze;
  for (const c of bgClouds) puff(((c.x + (t / 1000) * c.v) % (W + 300)) - 150, c.y, 60 * c.s, '#ffffff');
  ctx.globalAlpha = 1;
  // crowd silhouette with phone lights: it's a stage
  ctx.fillStyle = P.crowd;
  for (const c of crowd) { ctx.beginPath(); ctx.arc(c.x, H + 8 - Math.abs(Math.sin(t / 380 + c.p)) * 5 * (1 + ct * 2), c.r, 0, 7); ctx.fill(); }
  for (const c of crowd) if (c.light) {
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t / 250 + c.p); ctx.fillStyle = '#fff8c8';
    ctx.fillRect(c.x - 3, H - c.r - 18 - Math.abs(Math.sin(t / 380 + c.p)) * 8, 6, 9);
  }
  ctx.globalAlpha = 1;
}
function beams(t, ct) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const col = ct > 0 ? `rgba(255,60,120,${0.05 + 0.09 * ct})` : 'rgba(80,170,255,.06)';
  for (let i = 0; i < 4; i++) {
    const bx = W * (0.12 + i * 0.25), a = -Math.PI / 2 + Math.sin(t / (1700 + i * 300) + i * 1.7) * 0.45;
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(bx, H + 20);
    ctx.lineTo(bx + Math.cos(a - 0.09) * 1100, H + Math.sin(a - 0.09) * 1100);
    ctx.lineTo(bx + Math.cos(a + 0.09) * 1100, H + Math.sin(a + 0.09) * 1100); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
function puff(x, y, r, fill) {
  r = Math.max(0.5, r); // easeOutBack starts at -1e-15: never pass a negative radius to arc()
  ctx.fillStyle = fill; ctx.beginPath();
  for (const [dx, dy, kk] of [[-0.55, 0.15, 0.55], [0.55, 0.2, 0.5], [0, -0.2, 0.7], [0, 0.25, 0.6]]) {
    ctx.moveTo(x + dx * r + kk * r, y + dy * r); ctx.arc(x + dx * r, y + dy * r, kk * r, 0, Math.PI * 2);
  }
  ctx.fill();
}

// ---------- text helpers ----------
function text(s, x, y, size = 32, color = '#fff', align = 'center', weight = 800, stroke = 0, spacing = 0) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = spacing + 'px';
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  if (stroke) { ctx.lineJoin = 'round'; ctx.lineWidth = stroke; ctx.strokeStyle = 'rgba(0,8,30,.85)'; ctx.strokeText(s, x, y); }
  ctx.fillStyle = color; ctx.fillText(s, x, y);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}
function fitText(s, x, y, size, maxW, color, align, weight, stroke, spacing) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  const w = ctx.measureText(s).width + s.length * (spacing || 0);
  text(s, x, y, w > maxW ? Math.floor(size * maxW / w) : size, color, align, weight, stroke, spacing);
}
function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
function button(label, x, y, w, h, primary, size = 36) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
  ctx.fillStyle = primary ? '#ffd84d' : 'rgba(255,255,255,.16)'; roundRect(x - w / 2, y - h / 2, w, h, 18); ctx.fill();
  ctx.restore();
  if (!primary) { ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 3; roundRect(x - w / 2, y - h / 2, w, h, 18); ctx.stroke(); }
  text(label, x, y + 2, size, primary ? '#10204a' : '#fff', 'center', 900);
  return { x: x - w / 2, y: y - h / 2, w, h };
}
const inside = (p, b) => b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

// ---------- effects ----------
const fx = { parts: [], pops: [], callout: null, caster: null, flash: 0, flashColor: '255,255,255', trauma: 0, clutchAt: -1, ct: 0, beat: 0, multPulse: 0, lost: 0, bolts: [], toast: null, shownScore: 0 };
const fxRand = C.mulberry32(77);
function resetFx() { Object.assign(fx, { parts: [], pops: [], callout: null, caster: null, flash: 0, trauma: 0, clutchAt: -1, ct: 0, beat: 0, multPulse: 0, lost: 0, bolts: [], shownScore: 0 }); }
function burst(x, y, color, n, speed, size, life, grav = 0, shape = 'dot') {
  for (let i = 0; i < n; i++) {
    const a = fxRand() * Math.PI * 2, v = speed * (0.35 + fxRand() * 0.65);
    fx.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: size * (0.5 + fxRand() * 0.7), color, life, max: life, grav, shape, rot: fxRand() * 6 });
  }
  if (fx.parts.length > 700) fx.parts.splice(0, fx.parts.length - 700);
}
const ring = (x, y, r, color, life = 380) => fx.parts.push({ x, y, ring: true, r0: r, r1: r * 2.4, color, life, max: life });
const kick = v => { fx.trauma = Math.min(1, fx.trauma + v); };
const flash = (a, color = '255,255,255') => { fx.flash = Math.max(fx.flash, a); fx.flashColor = color; };
const addPop = (txt, x, y, color, size = 34) => fx.pops.push({ txt, x, y, color, size, t: 0 });
function bolt(x, y) {
  const pts = [[x + (fxRand() - 0.5) * 120, 80]];
  for (let i = 1; i <= 6; i++) pts.push([x + (fxRand() - 0.5) * 70 * (1 - i / 7), 80 + (y - 80) * i / 6]);
  fx.bolts.push({ pts, life: 260 });
}

const CASTER = {
  go: ['And we are LIVE! Sixty seconds on the clock!', 'Round start. Let\u2019s see what this player has got!', 'Here we go. Eyes on the sky!'],
  ace: ['Five in a row. That is an ACE!', 'Clean, clean, clean. ACE on the board!', 'Not a single miss. ACE!'],
  ace2: ['Ten straight! The crowd is on its feet!', 'DOUBLE ACE! They are cooking!'],
  ace3: ['This player cannot miss!', 'Someone check their settings, that is inhuman!', 'UNREAL consistency from this player!'],
  gold: ['Golden cloud secured. Huge points!', 'They spotted the gold. Big brain play!'],
  clutch: ['Golden cloud in Clutch Time?! Are you kidding me?!', 'THAT is a clutch play!'],
  clutchTime: ['TEN SECONDS LEFT. Double points. This is where legends are made!', 'CLUTCH TIME! Every pop counts double!'],
  storm: ['Ooh, straight into the storm. That\u2019s going to hurt.', 'Storm cloud! There goes the streak!', 'Thunder strikes! Shake it off!'],
  buzzer: ['AT THE BUZZER! Unbelievable!', 'Last-second pop! The arena goes wild!'],
  end: ['And that\u2019s the round! What a performance!', 'Time! Let\u2019s check the scoreboard!'],
};
const casterN = {};
function cast(key) {
  const hot = ['clutch', 'clutchTime', 'buzzer', 'ace3'].includes(key);
  if (!hot && fx.caster && fx.caster.hot && fx.caster.t < 2000) return; // don't talk over a big moment
  const lines = CASTER[key]; casterN[key] = (casterN[key] || 0) + 1;
  fx.caster = { text: lines[casterN[key] % lines.length], t: 0, hot };
}
function callout(textStr, tier) { fx.callout = { text: textStr, tier, t: 0 }; }

function updateFx(dt) {
  const s = dt / 1000;
  fx.parts = fx.parts.filter(p => (p.life -= dt) > 0);
  for (const p of fx.parts) if (!p.ring) { p.vy += p.grav * s; p.vx *= 1 - 1.8 * s; p.vy *= 1 - 1.8 * s; p.x += p.vx * s; p.y += p.vy * s; p.rot += s * 6; }
  fx.pops = fx.pops.filter(p => (p.t += dt) < 850);
  for (const p of fx.pops) { p.y = Math.max(150, p.y); p.x = clamp(p.x, 110, W - 110); }
  fx.bolts = fx.bolts.filter(b => (b.life -= dt) > 0);
  const banner = fx.clutchAt >= 0 && clock - fx.clutchAt < 1800; // hold callouts while the CLUTCH TIME banner sweeps
  if (fx.callout && !banner && (fx.callout.t += dt) > 1150) fx.callout = null;
  if (game && (scene === 'play' || scene === 'attract')) { fx.shownScore += (game.score - fx.shownScore) * Math.min(1, dt / 45); if (Math.abs(game.score - fx.shownScore) < 1) fx.shownScore = game.score; }
  if (fx.caster && (fx.caster.t += dt) > 2800) fx.caster = null;
  if (fx.toast && (fx.toast.t += dt) > 2600) fx.toast = null;
  fx.trauma = Math.max(0, fx.trauma - 1.7 * s);
  fx.flash = Math.max(0, fx.flash - 2.4 * s);
  fx.beat = Math.max(0, fx.beat - 2.5 * s);
  fx.multPulse = Math.max(0, fx.multPulse - 2.2 * s);
  fx.lost = Math.max(0, fx.lost - 0.9 * s);
  fx.ct = fx.clutchAt >= 0 ? Math.min(1, fx.ct + s / 0.8) : Math.max(0, fx.ct - s / 0.5);
}

// ---------- game events -> juice ----------
function onEvent(ev) {
  if (ev.type === 'hit') {
    if (ev.kind === 'storm') {
      burst(ev.x, ev.y, '#2b2f3a', 16, 420, 18, 600, 300); burst(ev.x, ev.y, '#ffe14d', 22, 700, 5, 450);
      ring(ev.x, ev.y, ev.r, '255,80,80'); bolt(ev.x, ev.y);
      flash(0.5, '255,40,60'); kick(0.65); addPop(`${ev.pts}`, ev.x, ev.y, '#ff6b6b', 44);
      if (ev.lost >= 3) fx.lost = 1;
      SFX.storm(); cast('storm');
    } else {
      const gold = ev.kind === 'gold';
      burst(ev.x, ev.y, '#ffffff', gold ? 16 : 10, 300, 14, 520, 60);
      burst(ev.x, ev.y, gold ? '#ffd84d' : pal().accent === '#ffffff' ? '#bfe6ff' : '#36b3ff', gold ? 40 : 16, gold ? 900 : 620, gold ? 7 : 5, gold ? 900 : 480, gold ? 500 : 0, gold ? 'confetti' : 'dot');
      ring(ev.x, ev.y, ev.r, gold ? '255,216,77' : '255,255,255');
      kick(gold ? 0.35 : 0.08 + 0.025 * ev.mult);
      if (gold) { flash(0.22, '255,216,77'); SFX.gold(); } else SFX.pop(ev.streak);
      addPop(`+${ev.pts}`, ev.x, ev.y - 10, gold ? '#ffd84d' : '#ffffff', Math.min(60, 32 + ev.pts / 60));
      if (ev.streak > 0 && ev.streak % C.CONFIG.streakPerLevel === 0 && ev.mult <= C.CONFIG.maxMultiplier && ev.streak / C.CONFIG.streakPerLevel < C.CONFIG.maxMultiplier) { fx.multPulse = 1; SFX.level(ev.mult); }
    }
    const h = ev.hype;
    if (h && h.id !== 'storm') {
      callout(h.text, h.tier); kick(0.12 * h.tier);
      if (h.id === 'ace') { SFX.ace(h.tier); cast(h.n === 1 ? 'ace' : h.n === 2 ? 'ace2' : 'ace3'); }
      else cast(h.id);
    }
  } else if (ev.type === 'whiff') {
    burst(ev.x, ev.y, 'rgba(255,255,255,.7)', 5, 160, 4, 260);
    if (ev.lost >= 5) fx.lost = 1;
    SFX.whiff();
  } else if (ev.type === 'expire') {
    SFX.expire();
  } else if (ev.type === 'clutch') {
    fx.clutchAt = clock; flash(0.75); kick(0.8); SFX.clutch(); cast('clutchTime');
  } else if (ev.type === 'end') {
    SFX.horn(); flash(0.5); kick(0.4);
  }
}

// ---------- state machine ----------
let scene = 'title', game = null, countdown = 0, result = null, idle = 0, initials = ['A', 'A', 'A'], slot = 0, btns = {};
let last = performance.now(), clock = 0, sceneT = 0, botPlays = false, demoN = 0, lastSecond = 99;
let frameErrors = 0;
let hold = null; // operator reset: { since, by }
const SHOT = params.get('shot') === '1';

function setScene(s) { scene = s; sceneT = 0; idle = 0; }
function toTitle() { rollDay(); stopMusic(); game = null; resetFx(); setScene('title'); }
function startCountdown() { stopMusic(); resetFx(); game = null; setScene('countdown'); countdown = 3000; SFX.tick(); }
function startGame(seed = VIDEO ? (Number(params.get('seed')) || 2027) : Date.now(), config = C.CONFIG) {
  game = C.createGame({ width: W, height: H, seed, config }); resetFx(); lastSecond = 99;
}
function beginPlay() { startGame(); setScene('play'); callout('GO!', 3); cast('go'); SFX.go(); flash(0.35); startMusic(); }
function startAttract() { startGame(1000 + demoN++, DEMO_CONFIG); setScene('attract'); fx.caster = null; }
function finish() {
  stopMusic(); result = C.summary(game); setScene('results'); initials = ['A', 'A', 'A']; slot = 0;
  result.qualifies = C.qualifies(board.list, result.score); result.rank = C.rankOf(board.list, result.score);
  result.cut = board.list.length >= 10 ? board.list[board.list.length - 1].score : null;
  board.players++; saveBoard(); fx.shownScore = 0; fx.clutchAt = -1; cast('end');
}
function saveInitials() {
  const r = C.addScore(board.list, { initials: initials.join(''), score: result.score, at: Date.now() });
  board.list = r.list; saveBoard(); result.rank = r.rank; result.qualifies = false; result.saved = true; idle = 0;
  SFX.save(); burst(W - 230, 130 + (r.rank - 1) * 50, '#ffd84d', 40, 700, 6, 900, 400, 'confetti');
}
function operatorReset() {
  board = { day: C.dayKey(), list: [], players: 0 }; saveBoard();
  fx.toast = { text: 'Operator reset: today\u2019s top 10 cleared', t: 0 }; SFX.reset();
  if (scene === 'results' && result) { result.qualifies = C.qualifies(board.list, result.score); result.rank = C.rankOf(board.list, result.score); result.saved = false; }
}

function stepRound(dt) {
  const wasOver = game.over;
  C.step(game, dt);
  if (botPlays || scene === 'attract') C.botAct(game, scene === 'attract' ? { reactMs: 640, skipMod: 6, gapMs: 450 } : { reactMs: 550, skipMod: 7, gapMs: 400 }); // human-paced taps
  for (const ev of game.events.splice(0)) onEvent(ev);
  if (C.inClutch(game)) {
    const sec = Math.ceil(C.timeLeft(game) / 1000);
    if (sec !== lastSecond) { lastSecond = sec; fx.beat = 1; SFX.beat(); if (sec <= 3) SFX.final(); }
  }
  return !wasOver && game.over;
}

function update(dt) {
  clock += dt; sceneT += dt; idle += dt;
  updateFx(dt); updateMusic();
  if (scene === 'title' && idle > ATTRACT_AFTER_MS) startAttract();
  else if (scene === 'attract') { if (stepRound(dt)) toTitle(); }
  else if (scene === 'countdown') {
    const before = Math.ceil(countdown / 1000); countdown -= dt;
    if (countdown <= 0) beginPlay(); else if (Math.ceil(countdown / 1000) !== before) SFX.tick();
  } else if (scene === 'play') { if (stepRound(dt)) finish(); }
  else if (scene === 'results') {
    const before = Math.floor(fx.shownScore / 997);
    fx.shownScore = Math.min(result.score, fx.shownScore + Math.max(40, result.score / 1.3) * dt / 1000);
    if (Math.floor(fx.shownScore / 997) !== before) SFX.count();
    if (idle > RESULTS_IDLE_MS) { if (result.qualifies) saveInitials(); toTitle(); }
  }
  if (hold && now() - hold.since >= RESET_HOLD_MS) { hold = null; operatorReset(); }
}

// ---------- drawing: targets ----------
function drawTarget(tg, now) {
  const age = clamp((now - tg.born) / tg.life);
  const r = tg.r * easeOutBack(clamp((now - tg.born) / 180)) * (1 + 0.03 * Math.sin(now / 160 + tg.id));
  const y = tg.y + Math.sin(now / 420 + tg.id) * 4;
  let x = tg.x;
  ctx.save();
  if (tg.kind === 'gold') {
    ctx.shadowColor = '#ffd84d'; ctx.shadowBlur = 34; puff(x, y, r * 1.05, '#ffd84d'); ctx.shadowBlur = 0;
    star(x, y + 1, r * 0.38, '#fff7d0', now / 400);
  } else if (tg.kind === 'storm') {
    x += Math.sin(now / 30 + tg.id) * 1.5;
    ctx.shadowColor = 'rgba(255,60,60,.6)'; ctx.shadowBlur = 18; puff(x, y, r, '#2b2f3a'); ctx.shadowBlur = 0;
    puff(x - r * 0.1, y - r * 0.12, r * 0.7, '#3a3f4d');
    if (Math.sin(now / 90 + tg.id * 3) > -0.6) {
      ctx.fillStyle = '#ffe14d'; ctx.beginPath();
      const s = r / 46;
      ctx.moveTo(x + 4 * s, y - 6 * s); ctx.lineTo(x - 10 * s, y + 14 * s); ctx.lineTo(x, y + 12 * s);
      ctx.lineTo(x - 6 * s, y + 30 * s); ctx.lineTo(x + 12 * s, y + 6 * s); ctx.lineTo(x + 2 * s, y + 8 * s); ctx.closePath(); ctx.fill();
    }
  } else {
    ctx.shadowColor = 'rgba(160,220,255,.9)'; ctx.shadowBlur = 16; puff(x, y, r, '#ffffff'); ctx.shadowBlur = 0;
    face(x, y + r * 0.02, r, age);
  }
  ctx.restore();
  // life ring: white -> red as it runs out
  ctx.strokeStyle = tg.kind === 'storm' ? 'rgba(255,80,80,.85)' : age > 0.7 ? 'rgba(255,110,110,.95)' : 'rgba(255,255,255,.9)';
  ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.beginPath();
  ctx.arc(x, y, tg.r + 11, -Math.PI / 2, -Math.PI / 2 + (1 - age) * Math.PI * 2); ctx.stroke(); ctx.lineCap = 'butt';
}
function face(x, y, r, age) {
  if (r < 4) return; // the first frame of a new cloud has no size yet
  const worried = age > 0.7; ctx.fillStyle = ctx.strokeStyle = '#0a5fd6';
  for (const side of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + side * r * 0.2, y - r * 0.04, r * 0.065, r * (worried ? 0.12 : 0.1), 0, 0, 7); ctx.fill(); }
  ctx.lineWidth = Math.max(2.5, r * 0.075); ctx.lineCap = 'round'; ctx.beginPath();
  if (worried) ctx.arc(x, y + r * 0.22, r * 0.075, 0, 7); else ctx.arc(x, y + r * 0.08, r * 0.19, 0.18 * Math.PI, 0.82 * Math.PI);
  ctx.stroke(); ctx.lineCap = 'butt';
}
function star(x, y, r, color, rot = 0) {
  ctx.fillStyle = color; ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = rot + i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath(); ctx.fill();
}

// ---------- drawing: effects ----------
function drawParts() {
  for (const p of fx.parts) {
    const a = p.life / p.max;
    if (p.ring) {
      const t = 1 - a; ctx.strokeStyle = `rgba(${p.color},${a * 0.9})`; ctx.lineWidth = 6 * a + 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r0 + (p.r1 - p.r0) * easeOut(t), 0, 7); ctx.stroke(); continue;
    }
    ctx.globalAlpha = Math.min(1, a * 1.5); ctx.fillStyle = p.color;
    if (p.shape === 'confetti') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.size, -p.size / 2.5, p.size * 2, p.size / 1.25); ctx.restore(); }
    else { ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * a), 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
  for (const b of fx.bolts) {
    ctx.strokeStyle = `rgba(255,240,150,${b.life / 260})`; ctx.lineWidth = 6; ctx.shadowColor = '#fff'; ctx.shadowBlur = 20;
    ctx.beginPath(); b.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); ctx.shadowBlur = 0;
  }
  for (const p of fx.pops) {
    const t = p.t / 850;
    ctx.globalAlpha = 1 - t * t;
    text(p.txt, p.x, p.y - easeOut(t) * 60, Math.round(p.size * (t < 0.12 ? 0.6 + t * 3.3 : 1)), p.color, 'center', 900, 7);
  }
  ctx.globalAlpha = 1;
}
function drawCallout() {
  const c = fx.callout; if (!c || (fx.clutchAt >= 0 && clock - fx.clutchAt < 1800)) return;
  const t = c.t, s = t < 160 ? 1.9 - 0.9 * easeOut(t / 160) : 1 + Math.max(0, 0.04 * Math.sin(t / 60)) * (t < 500 ? 1 : 0);
  const a = t > 850 ? 1 - (t - 850) / 300 : 1;
  const col = c.tier >= 3 ? '#ffd84d' : c.tier === 2 ? '#ffe98a' : '#ffffff';
  ctx.save(); ctx.globalAlpha = clamp(a); ctx.translate(W / 2, H * 0.44); ctx.scale(s, s); ctx.rotate(-0.04);
  if (c.tier >= 2) { ctx.shadowColor = c.tier >= 3 ? '#ff3d7f' : '#36b3ff'; ctx.shadowBlur = 40; }
  fitText(c.text, 0, 0, c.tier >= 3 ? 124 : 104, 1100, col, 'center', 900, 14, 2);
  ctx.restore();
}
function drawCaster() {
  // v0.3: the CASTER tab never slides off-screen (it used to be clipped to "ER" mid-slide).
  // The tab pops in place, then the line wipes open to its right; on exit the whole bar fades.
  const c = fx.caster; if (!c) return;
  const tabT = easeOutBack(clamp(c.t / 200)), wipe = easeOut(clamp((c.t - 80) / 320));
  const fade = c.t > 2500 ? 1 - clamp((c.t - 2500) / 300) : 1, y = H - 74;
  ctx.save(); ctx.globalAlpha = fade;
  if (wipe > 0) {
    ctx.save(); ctx.beginPath(); ctx.rect(24, y - 4, 150 + 850 * wipe, 62); ctx.clip();
    ctx.fillStyle = 'rgba(3,8,28,.82)'; roundRect(24, y, 1000, 54, 10); ctx.fill();
    ctx.beginPath(); ctx.rect(184, y, 830, 54); ctx.clip();
    fitText(c.text, 196, y + 28, 28, 810, '#fff', 'left', 700);
    ctx.restore();
  }
  ctx.save(); ctx.translate(99, y + 27); ctx.scale(Math.max(0.01, tabT), Math.max(0.01, tabT));
  ctx.fillStyle = c.hot ? '#ff3d7f' : '#36b3ff'; roundRect(-75, -27, 150, 54, 10); ctx.fill();
  text('CASTER', 0, 1, 22, '#fff', 'center', 900, 0, 2);
  ctx.restore(); ctx.restore();
}

// ---------- drawing: HUD scorebug ----------
function drawHud(g, demo) {
  const P = pal(), ct = fx.ct, left = C.timeLeft(g) / 1000, clutch = C.inClutch(g);
  ctx.fillStyle = P.hud; ctx.fillRect(0, 0, W, 88);
  ctx.fillStyle = clutch ? '#ff3d7f' : P.accent === '#ffffff' ? '#ffd84d' : P.accent;
  ctx.fillRect(0, 84, W * (left / (g.cfg.roundMs / 1000)), 5);
  // score
  text('SCORE', 30, 22, 18, P.sub, 'left', 800, 0, 3);
  text(Math.round(fx.shownScore).toLocaleString('en-US'), 30, 58, 50, '#fff', 'left', 900);
  // timer, centre
  const tStr = clutch ? left.toFixed(1) : String(Math.ceil(left));
  const ts = clutch ? 1 + 0.12 * fx.beat : 1;
  ctx.save(); ctx.translate(W / 2, 46); ctx.scale(ts, ts);
  text(tStr, 0, 0, 62, clutch ? '#ff6b8f' : '#fff', 'center', 900);
  ctx.restore();
  ctx.fillStyle = '#ff3d3d'; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(clock / 200);
  ctx.beginPath(); ctx.arc(W / 2 - 128, 46, 8, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  text(demo ? 'DEMO' : 'LIVE', W / 2 - 114, 47, 20, '#fff', 'left', 900, 0, 2);
  // combo meter + multiplier, right
  // v0.3: segments use comboLit (a pop always lights one; the earning pop shows the bar full), unlit
  // segments carry a tint of the current level colour, and lit ones glow, so x3 at combo 10 reads clearly.
  const m = C.multiplier(g), maxed = m >= g.cfg.maxMultiplier;
  const levelCol = ['#36b3ff', '#36e0ff', '#7cff9e', '#ffd84d', '#ff8a3d'][Math.min(4, m - 1)];
  text(maxed ? 'COMBO MAXED' : `COMBO  ${g.streak}`, 860, 22, 18, maxed ? '#ffd84d' : P.sub, 'left', 800, 0, 3);
  const segs = g.cfg.streakPerLevel, lit = C.comboLit(g);
  for (let i = 0; i < segs; i++) {
    const sx = 860 + i * 52, on = i < lit;
    ctx.fillStyle = 'rgba(255,255,255,.14)'; roundRect(sx, 42, 46, 26, 6); ctx.fill();
    if (m > 1 && !on) { ctx.globalAlpha = 0.28; ctx.fillStyle = levelCol; roundRect(sx, 42, 46, 26, 6); ctx.fill(); ctx.globalAlpha = 1; }
    if (on) {
      const hue = maxed ? `hsl(${(clock / 4 + i * 40) % 360},100%,62%)` : levelCol;
      ctx.save(); ctx.shadowColor = hue; ctx.shadowBlur = 14;
      ctx.fillStyle = hue; roundRect(sx, 42, 46, 26, 6); ctx.fill(); ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,.35)'; roundRect(sx + 4, 45, 38, 7, 3); ctx.fill();
    }
    if (fx.multPulse > 0) { ctx.fillStyle = `rgba(255,255,255,${fx.multPulse * 0.8})`; roundRect(sx, 42, 46, 26, 6); ctx.fill(); }
  }
  if (fx.lost > 0) {
    ctx.fillStyle = `rgba(255,60,80,${fx.lost * 0.7})`; roundRect(856, 38, 52 * segs + 2, 34, 8); ctx.fill();
    ctx.globalAlpha = clamp(fx.lost * 1.4); text('STREAK LOST', 856 + 26 * segs, 108, 22, '#ff8095', 'center', 900, 6, 2); ctx.globalAlpha = 1;
  }
  const ms = 1 + fx.multPulse * 0.45;
  ctx.save(); ctx.translate(1205, 46); ctx.scale(ms, ms);
  text(`x${m}`, 0, 0, 52, m > 1 ? '#ffd84d' : '#fff', 'center', 900, fx.multPulse > 0 ? 6 : 0);
  ctx.restore();
  // clutch pill under the timer
  if (clutch) {
    const pulse = 0.85 + 0.15 * fx.beat;
    ctx.fillStyle = `rgba(255,61,127,${pulse})`; roundRect(W / 2 - 150, 98, 300, 40, 20); ctx.fill();
    text('CLUTCH TIME  \u00b7  x2', W / 2, 119, 22, '#fff', 'center', 900, 0, 2);
  }
  // big ghost countdown for the last 3 s
  if (clutch && left <= 3 && left > 0) {
    ctx.globalAlpha = 0.16 + 0.1 * fx.beat;
    text(String(Math.ceil(left)), W / 2, H / 2 + 30, 380 * (1 + 0.08 * fx.beat), '#fff', 'center', 900);
    ctx.globalAlpha = 1;
  }
  void ct;
}
function drawClutchOverlay() {
  if (fx.ct <= 0) return;
  // pulsing vignette
  const a = fx.ct * (0.28 + 0.3 * fx.beat);
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
  g.addColorStop(0, 'rgba(255,30,90,0)'); g.addColorStop(1, `rgba(255,30,90,${a})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // banner sweep for the first 1.8 s
  const t = clock - fx.clutchAt;
  if (fx.clutchAt >= 0 && t < 1800) {
    const inX = t < 260 ? (1 - easeOut(t / 260)) * W : 0, outX = t > 1450 ? -easeOut((t - 1450) / 350) * W * 1.2 : 0;
    ctx.save(); ctx.translate(inX + outX, 0);
    ctx.fillStyle = 'rgba(10,0,20,.78)'; ctx.beginPath();
    ctx.moveTo(-40, H / 2 - 70); ctx.lineTo(W + 40, H / 2 - 110); ctx.lineTo(W + 40, H / 2 + 70); ctx.lineTo(-40, H / 2 + 110); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ff3d7f'; ctx.fillRect(-40, H / 2 + 104, W + 80, 6);
    ctx.save(); ctx.translate(W / 2, H / 2 - 12); ctx.rotate(-0.03);
    ctx.shadowColor = '#ff3d7f'; ctx.shadowBlur = 40;
    text('CLUTCH TIME', 0, 0, 120, '#ffd84d', 'center', 900, 12, 4);
    ctx.restore();
    text('DOUBLE POINTS  \u00b7  10 SECONDS', W / 2, H / 2 + 72, 32, '#fff', 'center', 800, 0, 4);
    ctx.restore();
  }
}

// ---------- drawing: panels ----------
function drawBoard(x, y, w, h, pending) {
  const P = pal();
  ctx.fillStyle = P.panel; roundRect(x, y, w, h, 22); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 2; roundRect(x, y, w, h, 22); ctx.stroke();
  text('TODAY\u2019S TOP 10', x + w / 2, y + 42, 32, '#ffd84d', 'center', 900, 0, 3);
  let list = board.list.map(e => ({ ...e }));
  if (pending) { list.splice(pending.rank - 1, 0, { initials: pending.initials, score: pending.score, pending: true }); list = list.slice(0, 10); }
  if (!list.length) {
    text('No scores yet.', x + w / 2, y + 200, 30, '#fff', 'center', 700);
    text('Be the first on the board!', x + w / 2, y + 245, 26, P.sub, 'center', 600);
  }
  const medal = ['#ffd84d', '#dfe8f5', '#e8a66a'];
  list.forEach((e, i) => {
    const ry = y + 96 + i * 49;
    if (e.pending || (result && result.saved && scene === 'results' && i + 1 === result.rank)) {
      ctx.fillStyle = `rgba(255,216,77,${0.25 + 0.15 * Math.sin(clock / 150)})`; roundRect(x + 10, ry - 22, w - 20, 44, 10); ctx.fill();
    }
    text(String(i + 1), x + 46, ry, 28, medal[i] || P.sub, 'center', 900);
    text(e.initials, x + 84, ry, 32, '#fff', 'left', 900, 0, 4);
    text(e.score.toLocaleString('en-US'), x + w - 26, ry, 30, i === 0 ? '#ffd84d' : '#fff', 'right', 800);
  });
  if (board.players) text(`${board.players} player${board.players === 1 ? '' : 's'} today`, x + w / 2, y + h - 26, 20, P.sub, 'center', 700);
}
function howIcon(kind, x, y, label, pts, col) {
  const tg = { kind, x, y, r: 34, born: -1e6, life: 1e9, id: kind.length };
  drawTarget(tg, clock);
  text(label, x, y + 66, 22, '#fff', 'center', 900, 0, 2);
  text(pts, x, y + 96, 28, col, 'center', 900);
}

// ---------- scenes ----------
function drawTitle() {
  const P = pal(), cx = 420;
  const bob = Math.sin(clock / 700) * 6;
  ctx.save(); ctx.shadowColor = P.accent === '#ffffff' ? '#0a3a8a' : '#36b3ff'; ctx.shadowBlur = 36;
  fitText('SKY CLUTCH', cx, 128 + bob, 116, 760, '#fff', 'center', 900, 0, 2);
  ctx.restore();
  text('THE 60-SECOND ARCADE CHALLENGE', cx, 205, 26, '#ffd84d', 'center', 900, 0, 5);
  howIcon('cloud', cx - 230, 290, 'POP', '+100', '#fff');
  howIcon('gold', cx, 290, 'GOLD', '+500', '#ffd84d');
  howIcon('storm', cx + 230, 290, 'AVOID', '\u2212200', '#ff6b8f');
  text('5 in a row = ACE  \u00b7  streaks build x5  \u00b7  last 10 s score DOUBLE', cx, 438, 23, P.sub, 'center', 700);
  const s = 1 + 0.04 * Math.sin(clock / 180);
  ctx.save(); ctx.translate(cx, 540); ctx.scale(s, s);
  btns.play = button('TAP TO PLAY', 0, 0, 460, 106, true, 48);
  ctx.restore();
  btns.play = { x: cx - 230, y: 487, w: 460, h: 106 };
  drawBoard(850, 40, 400, 600, null);
  text(`F fullscreen \u00b7 M mute \u00b7 L ${stageName === 'dark' ? 'day' : 'night'} stage`, W / 2, H - 22, 17, 'rgba(255,255,255,.75)', 'center', 600);
}
function drawCountdown() {
  const n = Math.max(1, Math.ceil(countdown / 1000)), p = 1 - (countdown % 1000 || 1000) / 1000;
  const s = 1.7 - 0.7 * easeOutBack(clamp(p * 3.5)), a = p > 0.8 ? 1 - (p - 0.8) / 0.2 : 1;
  text('GET READY', W / 2, 150, 40, '#ffd84d', 'center', 900, 0, 8);
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 12; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(W / 2, H / 2 + 20, 170, -Math.PI / 2, -Math.PI / 2 + (1 - p) * Math.PI * 2); ctx.stroke(); ctx.lineCap = 'butt';
  ctx.save(); ctx.globalAlpha = clamp(a); ctx.translate(W / 2, H / 2 + 28); ctx.scale(s, s);
  ctx.shadowColor = '#36b3ff'; ctx.shadowBlur = 40;
  text(String(n), 0, 0, 230, '#fff', 'center', 900, 14);
  ctx.restore();
  text('Pop the smiles  \u00b7  Avoid storms  \u00b7  Gold = +500', W / 2, H - 70, 30, '#fff', 'center', 800, 6);
}
function drawRound(demo) {
  for (const tg of game.targets) drawTarget(tg, game.t);
  drawParts();
  drawClutchOverlay();
  drawHud(game, demo);
  drawCallout();
  if (demo) {
    const a = 0.75 + 0.25 * Math.sin(clock / 220);
    ctx.fillStyle = 'rgba(3,8,28,.7)'; roundRect(W / 2 - 330, H - 168, 660, 76, 38); ctx.fill();
    text('TAP ANYWHERE TO PLAY', W / 2, H - 129, 44, `rgba(255,216,77,${a})`, 'center', 900, 0, 3);
  }
  drawCaster();
}
function drawResults() {
  const r = result, P = pal(), cx = 420;
  text('ROUND OVER', cx, 52, 30, P.sub, 'center', 900, 0, 8);
  // grade badge + score
  const gc = { S: '#ffd84d', A: '#7cff9e', B: '#36e0ff', C: '#ffffff', D: '#b9c4d8' }[r.grade];
  const gs = easeOutBack(clamp((sceneT - 1300) / 400));
  if (gs > 0) {
    ctx.save(); ctx.translate(108, 150); ctx.scale(gs, gs); ctx.rotate(-0.12);
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.arc(0, 0, 66, 0, 7); ctx.fill();
    ctx.strokeStyle = gc; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, 0, 66, 0, 7); ctx.stroke();
    text(r.grade, 0, 4, 84, gc, 'center', 900); text('GRADE', 0, 88, 18, gc, 'center', 900, 0, 3);
    ctx.restore();
  }
  ctx.save(); ctx.shadowColor = 'rgba(255,216,77,.6)'; ctx.shadowBlur = 30;
  text(Math.round(fx.shownScore).toLocaleString('en-US'), cx + 60, 134, 110, '#ffd84d', 'center', 900);
  ctx.restore();
  if (r.rank) text(r.saved ? `YOU\u2019RE #${r.rank} TODAY` : `#${r.rank} TODAY`, cx + 60, 230, 46, '#fff', 'center', 900, 0, 2);
  else text(r.cut != null ? `Top-10 cut today: ${r.cut.toLocaleString('en-US')}. So close!` : 'Score some points to make the board!', cx + 60, 222, 30, '#fff', 'center', 800);
  const tiles = [['ACCURACY', `${r.accuracy}%`], ['REACTION', r.avgReactionMs != null ? `${r.avgReactionMs}ms` : '-'], ['BEST STREAK', String(r.bestStreak)], ['ACES', String(r.aces)]];
  tiles.forEach(([lab, val], i) => {
    const tx = 40 + i * 192;
    ctx.fillStyle = P.panel; roundRect(tx, 268, 180, 106, 16); ctx.fill();
    text(val, tx + 90, 308, 42, '#fff', 'center', 900);
    text(lab, tx + 90, 352, 18, P.sub, 'center', 800, 0, 2);
  });
  if (r.qualifies) {
    text('NEW HIGH SCORE! ENTER YOUR INITIALS', cx, 412, 28, '#ffd84d', 'center', 900, 0, 1);
    for (let i = 0; i < 3; i++) {
      const x = 180 + i * 130;
      btns['up' + i] = button('\u25b2', x, 466, 104, 60, false, 30);
      const sel = i === slot;
      ctx.fillStyle = sel ? '#ffffff' : 'rgba(255,255,255,.16)'; roundRect(x - 54, 504, 108, 108, 16); ctx.fill();
      if (sel) { ctx.strokeStyle = '#ffd84d'; ctx.lineWidth = 5; roundRect(x - 54, 504, 108, 108, 16); ctx.stroke(); }
      btns['box' + i] = { x: x - 54, y: 504, w: 108, h: 108 };
      text(initials[i], x, 562, 78, sel ? '#10204a' : '#fff', 'center', 900);
      btns['dn' + i] = button('\u25bc', x, 658, 104, 60, false, 30);
    }
    btns.save = button('SAVE', 660, 562, 200, 108, true, 46);
    text(`auto-saves in ${Math.max(0, Math.ceil((RESULTS_IDLE_MS - idle) / 1000))}s`, 660, 646, 18, P.sub, 'center', 700);
    drawBoard(850, 40, 400, 600, { rank: r.rank, initials: initials.join(''), score: r.score });
  } else {
    if (r.saved) text('Saved! Show your friends the board \u2192', cx, 430, 28, '#ffd84d', 'center', 800);
    btns.again = button('PLAY AGAIN', cx - 165, 530, 300, 100, true, 38);
    btns.home = button('HOME', cx + 165, 530, 300, 100, false, 38);
    text(`back to the title in ${Math.max(0, Math.ceil((RESULTS_IDLE_MS - idle) / 1000))}s`, cx, 630, 20, P.sub, 'center', 700);
    drawBoard(850, 40, 400, 600, null);
  }
  drawParts();
}
function drawOperator() {
  if (fx.toast) {
    const a = fx.toast.t > 2200 ? 1 - (fx.toast.t - 2200) / 400 : 1;
    ctx.globalAlpha = clamp(a); ctx.fillStyle = 'rgba(0,0,0,.8)'; roundRect(W / 2 - 330, H / 2 - 40, 660, 80, 16); ctx.fill();
    text(fx.toast.text, W / 2, H / 2, 28, '#fff', 'center', 800); ctx.globalAlpha = 1;
  }
  if (!hold) return;
  const p = clamp((now() - hold.since) / RESET_HOLD_MS);
  if (p < 0.08) return;
  ctx.fillStyle = 'rgba(0,0,0,.75)'; roundRect(W / 2 - 260, H / 2 - 120, 520, 240, 20); ctx.fill();
  ctx.strokeStyle = '#ff3d7f'; ctx.lineWidth = 12; ctx.beginPath(); ctx.arc(W / 2, H / 2 - 20, 56, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); ctx.stroke();
  text(String(Math.ceil((1 - p) * 3)), W / 2, H / 2 - 18, 48, '#fff', 'center', 900);
  text('OPERATOR RESET: keep holding', W / 2, H / 2 + 76, 26, '#fff', 'center', 800);
}

function draw() {
  ctx.setTransform(k, 0, 0, k, 0, 0);
  const sh = fx.trauma * fx.trauma * 16;
  ctx.save();
  if (sh > 0.2) ctx.translate(Math.sin(clock * 0.091) * sh, Math.cos(clock * 0.113) * sh);
  ctx.fillStyle = '#000'; ctx.fillRect(-30, -30, W + 60, H + 60);
  drawSky(clock, fx.ct);
  btns = {};
  if (scene === 'title') drawTitle();
  else if (scene === 'countdown') drawCountdown();
  else if (scene === 'play') drawRound(false);
  else if (scene === 'attract') drawRound(true);
  else if (scene === 'results') drawResults();
  ctx.restore();
  if (fx.flash > 0) { ctx.fillStyle = `rgba(${fx.flashColor},${fx.flash * 0.6})`; ctx.fillRect(0, 0, W, H); }
  if (muted) text('\u{1F507} MUTED (M)', W - 16, H - 22, 18, 'rgba(255,255,255,.8)', 'right', 800);
  drawOperator();
  if (VIDEO && window.__sky.overlay) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); window.__sky.overlay(ctx, cv, vnow); ctx.restore(); }
  document.body.style.background = pal().top;
}

function frame(now) {
  const dt = Math.min(50, now - last); last = now;
  // Kiosk safety: one bad frame must never freeze the game. Log it and keep the loop alive.
  try { if (!SHOT) update(dt); draw(); } catch (err) { console.error('frame error', err); if (++frameErrors > 50) { frameErrors = 0; toTitle(); } }
  requestAnimationFrame(frame);
}

// ---------- screenshot / smoke modes ----------
// ?sim=<ms>      seeded bot round fast-forwarded by <ms> of wall time (past 60000 -> results)
// ?attract=<ms>  title idles into the attract demo, fast-forwarded by <ms>
// &shot=1        freeze on that frame;  &seed=<n>  round seed;  &sample=1  in-memory sample board;  &stage=light|dark
function fastForward(ms) { quiet = true; for (let el = 0; el < ms; el += 16) update(16); quiet = false; }
if (params.has('sim')) {
  botPlays = true; resetFx(); startGame(Number(params.get('seed')) || 2027); setScene('play');
  fastForward(Number(params.get('sim')) || 20000);
} else if (params.has('attract')) {
  fastForward(ATTRACT_AFTER_MS + 16 + (Number(params.get('attract')) || 0));
} else if (params.has('skip')) setTimeout(() => startCountdown(), 50);
window.__state = () => ({ clock, scene, score: game?.score, t: game?.t, targets: game?.targets.length, result, board, stage: stageName });
window.__game = () => game; // test hook (read-only use in tools/smoke)
if (!VIDEO) requestAnimationFrame(frame);

// ---------- input (mouse, touch, keyboard; kiosk-safe) ----------
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const shift = (i, d) => { initials[i] = ALPHA[(ALPHA.indexOf(initials[i]) + d + ALPHA.length) % ALPHA.length]; slot = i; SFX.select(); };
const CORNER = { x: 0, y: 0, w: 90, h: 90 }; // hidden operator hotspot (title and results only)
cv.addEventListener('pointerdown', e => { e.preventDefault(); unlockAudio(); pointerAt(toGame(e)); });
function pointerAt(p) {
  idle = 0;
  if ((scene === 'title' || scene === 'results') && inside(p, CORNER)) { hold = { since: now(), by: 'touch' }; return; }
  if (scene === 'title' || scene === 'attract') return startCountdown();
  if (scene === 'play') { C.click(game, p.x, p.y); return; }
  if (scene === 'results') {
    if (sceneT < 700) return; // swallow frantic last-second taps
    if (result.qualifies) {
      for (let i = 0; i < 3; i++) {
        if (inside(p, btns['up' + i])) return shift(i, 1);
        if (inside(p, btns['dn' + i])) return shift(i, -1);
        if (inside(p, btns['box' + i])) { slot = i; return SFX.select(); }
      }
      if (inside(p, btns.save)) return saveInitials();
    } else {
      if (inside(p, btns.again)) return startCountdown();
      if (inside(p, btns.home)) return toTitle();
    }
  }
}
const endHold = () => { if (hold && hold.by === 'touch') hold = null; };
cv.addEventListener('pointerup', endHold); cv.addEventListener('pointercancel', endHold); cv.addEventListener('pointerleave', endHold);
for (const ev of ['contextmenu', 'gesturestart', 'dblclick', 'selectstart']) addEventListener(ev, e => e.preventDefault());
addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
addEventListener('keydown', e => { unlockAudio(); onKey(e.key, e.repeat); });
function onKey(rawKey, repeat = false) {
  idle = 0;
  const key = rawKey.length === 1 ? rawKey.toLowerCase() : rawKey;
  const typing = scene === 'results' && result && result.qualifies;
  if (key === 'r' && !repeat && !typing) { hold = { since: now(), by: 'key' }; return; }
  if (repeat) return;
  if (key === 'Escape') return toTitle();
  if (!typing && key === 'f') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); return; }
  if (!typing && key === 'm') { muted = !muted; return; }
  if (!typing && key === 'l') { stageName = stageName === 'dark' ? 'light' : 'dark'; safeSet(STAGE_KEY, stageName); return; }
  if ((scene === 'title' || scene === 'attract') && (key === 'Enter' || key === ' ')) return startCountdown();
  if (typing) {
    if (/^[a-z0-9]$/.test(key)) { initials[slot] = key.toUpperCase(); slot = Math.min(2, slot + 1); SFX.select(); }
    else if (key === 'Backspace') slot = Math.max(0, slot - 1);
    else if (key === 'ArrowUp') shift(slot, 1); else if (key === 'ArrowDown') shift(slot, -1);
    else if (key === 'ArrowLeft') slot = Math.max(0, slot - 1); else if (key === 'ArrowRight') slot = Math.min(2, slot + 1);
    else if (key === 'Enter') saveInitials();
  } else if (scene === 'results' && key === 'Enter' && sceneT > 700) startCountdown();
}
addEventListener('keyup', e => { if (e.key.toLowerCase() === 'r' && hold && hold.by === 'key') hold = null; });

// ---------- video mode API (?video=1): used by tools/video/render-video.mjs ----------
if (VIDEO) {
  const SUB = 1000 / 60;
  window.__sky = {
    overlay: null,
    W, H,
    // Advance the virtual clock by ms in 60 Hz sub-steps (onSub runs before each step), then draw once.
    advance(ms, onSub, noDraw) { for (let el = 0; el < ms - 1e-6; el += SUB) { const d = Math.min(SUB, ms - el); if (onSub) onSub(d); vnow += d; update(d); } if (!noDraw) draw(); },
    draw,
    state: () => ({ clock, scene, sceneT, idle, game, result, board, stage: stageName, initials: initials.join(''), slot, btns, hold }),
    tap: p => pointerAt(p), release: () => { if (hold && hold.by === 'touch') hold = null; },
    key: k => onKey(k), keyUp: k => { if (k.toLowerCase() === 'r' && hold && hold.by === 'key') hold = null; },
    startAttract, toTitle, clearToast: () => { fx.toast = null; },
    // Jump straight to a results screen with a given score (used for the touch-initials caption card).
    resultsWith(score) { startGame(); Object.assign(game, { score, hits: 60, clicks: 64, reactionSum: 60 * 420, bestStreak: 18, aces: 5, over: true }); finish(); },
    sfxCount: () => sfxLog.length,
    // Render every logged sound effect with an OfflineAudioContext; returns mono float32 samples (base64 chunks).
    async renderAudio(seconds, sr = 48000) {
      const oc = new OfflineAudioContext(1, Math.ceil(seconds * sr), sr);
      ac = oc; master = makeMaster(oc);
      noiseBuf = oc.createBuffer(1, sr, sr); const nr = C.mulberry32(4242), nd = noiseBuf.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = nr() * 2 - 1;
      offline = true;
      for (const [fn, args, at] of sfxLog) { if (at >= seconds) continue; sfxAt = at; (fn === 'tone' ? tone : noise)(...args); }
      offline = false;
      const buf = await oc.startRendering(); const data = buf.getChannelData(0);
      const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength), chunks = [];
      for (let i = 0; i < bytes.length; i += 3 * (1 << 20)) { let bin = ''; const part = bytes.subarray(i, i + 3 * (1 << 20)); for (let j = 0; j < part.length; j += 8192) bin += String.fromCharCode.apply(null, part.subarray(j, j + 8192)); chunks.push(btoa(bin)); }
      window.__audioChunks = chunks; return { chunks: chunks.length, samples: data.length, sr };
    },
  };
  draw();
}
