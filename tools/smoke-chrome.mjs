// Real-time smoke test of the live loop through the Chrome DevTools Protocol.
// Usage: serve this folder (python3 -m http.server 8765), then: node tools/smoke-chrome.mjs   (CHROME=/path/to/chrome to override)
import { spawn } from 'child_process';
const chrome = spawn(process.env.CHROME || '/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9333', '--window-size=1920,1080', '--user-data-dir=/tmp/cdp-prof-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const logs = [];
async function connect() {
  for (let i = 0; i < 40; i++) { try { const l = await (await fetch('http://127.0.0.1:9333/json')).json(); const p = l.find(t => t.type === 'page'); if (p) return p.webSocketDebuggerUrl; } catch {} await sleep(250); }
  throw new Error('no chrome');
}
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.result?.value;
let R = null;
const click = async (x, y) => { R = R || await ev("(() => { const r = document.getElementById('c').getBoundingClientRect(); return { l: r.left, t: r.top, s: r.width / 1280 }; })()"); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: R.l + x * R.s, y: R.t + y * R.s, button: 'left', clickCount: 1 }); };
const key = (type, k, code) => send('Input.dispatchKeyEvent', { type, key: k, code, text: type === 'keyDown' && k.length === 1 ? k : undefined, windowsVirtualKeyCode: k.length === 1 ? k.toUpperCase().charCodeAt(0) : 13 });
const fails = []; const check = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
try {
  ws = new WebSocket(await connect());
  await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } if (d.method === 'Runtime.exceptionThrown') logs.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') logs.push(JSON.stringify(d.params.args.map(a => a.value))); };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: '' + (process.env.SKY_URL || 'http://localhost:8765/index.html') + '' }); await sleep(1500);
  await ev("localStorage.clear(), 1");
  await send('Page.reload'); await sleep(1500);
  check((await ev('__state().scene')) === 'title', 'boots to title');
  await sleep(12500);
  check((await ev('__state().scene')) === 'attract', 'idle title -> attract demo after 12 s');
  await sleep(4000);
  const s1 = await ev('__state()'); check(s1.scene === 'attract' && s1.score > 0, `demo bot is scoring (${s1.score})`);
  await click(640, 400);
  check((await ev('__state().scene')) === 'countdown', 'tap during demo -> countdown');
  await sleep(3400);
  check((await ev('__state().scene')) === 'play', 'countdown -> play');
  // play for real: click on targets for ~2 s
  for (let i = 0; i < 40; i++) {
    const t = await ev("(() => { const g = window.__game && window.__game(); return g && g.targets.find(t => t.kind !== 'storm'); })()");
    if (t) await click(t.x, t.y); await sleep(50);
  }
  const s2 = await ev('__state()'); check(s2.score > 0, `real clicks score points (${s2.score})`);
  // whiff + storm path
  await click(5, 700);
  await ev("(() => { const g = __game(); g.targets.push({ id: 9999, kind: 'storm', r: 40, x: 640, y: 400, born: g.t, life: 1e6 }); })()");
  await click(640, 400); await sleep(100);
  check((await ev('__game().storms')) === 1, 'storm hit registered via pointer');
  // jump to the end of the round
  await ev("__game().t = 59000, 1"); await sleep(1500);
  const s3 = await ev('__state()'); check(s3.scene === 'results' && s3.result.qualifies, `round ends -> results, qualifies (rank ${s3.result?.rank})`);
  await sleep(800);
  // initials: up on slot 0 twice (A->C), type via keys for slots 1,2
  await click(180, 466); await click(180, 466);
  await click(310, 562); // select slot 1
  await key('keyDown', 'x', 'KeyX'); await key('keyUp', 'x', 'KeyX'); await key('keyDown', 'y', 'KeyY'); await key('keyUp', 'y', 'KeyY');
  await click(660, 562); await sleep(200);
  const s4 = await ev('__state()');
  check(s4.result.saved && s4.board.list[0].initials === 'CXY', `initials saved by touch+keys: ${s4.board.list[0]?.initials}`);
  check((await ev("JSON.parse(localStorage.getItem('skyclutch.today.v2')).list.length")) === 1, 'leaderboard persisted to localStorage (today key)');
  // operator reset: hold R 3 s
  await key('keyDown', 'r', 'KeyR'); await sleep(1500); await key('keyUp', 'r', 'KeyR'); await sleep(100);
  check((await ev('__state().board.list.length')) === 1, 'short R press does not reset');
  await key('keyDown', 'r', 'KeyR'); await sleep(3300); await key('keyUp', 'r', 'KeyR');
  check((await ev('__state().board.list.length')) === 0, 'hold R 3 s clears today\u2019s board');
  // touch hotspot reset: press and hold the top-left corner for 3 s
  await ev("__state().board.list.push({ initials: 'TCH', score: 10, at: 1 }), 1");
  R = R || await ev("(() => { const r = document.getElementById('c').getBoundingClientRect(); return { l: r.left, t: r.top, s: r.width / 1280 }; })()");
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: R.l + 20 * R.s, y: R.t + 20 * R.s, button: 'left', clickCount: 1 });
  await sleep(3300);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: R.l + 20 * R.s, y: R.t + 20 * R.s, button: 'left', clickCount: 1 });
  check((await ev('__state().board.list.length')) === 0, 'holding the top-left corner 3 s clears the board (touch-only kiosks)');
  await ev("localStorage.setItem('skyclutch.today.v2', JSON.stringify({day: '2000-01-01', list: [{initials:'OLD',score:5,at:1}], players: 3})), 1");
  await send('Page.reload'); await sleep(1500);
  check((await ev('__state().board.list.length')) === 0, 'yesterday\u2019s board is not shown today');
  // stage toggle + mute keys don't crash
  await key('keyDown', 'l', 'KeyL'); await key('keyUp', 'l', 'KeyL'); await sleep(200);
  check((await ev('__state().stage')) === 'light', 'L toggles the stage palette');
  await key('keyDown', 'm', 'KeyM'); await key('keyUp', 'm', 'KeyM');
  check(logs.length === 0, 'no page errors' + (logs.length ? ': ' + logs.join(' | ') : ''));
} catch (e) { console.error(e); fails.push(String(e)); }
finally { chrome.kill('SIGKILL'); console.log(fails.length ? `SMOKE FAILED (${fails.length})` : 'SMOKE PASSED'); process.exit(fails.length ? 1 : 0); }
