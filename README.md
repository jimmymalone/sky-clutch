# Sky Clutch (v0.3)

A 60-second booth mini game for the Cloud9 x JetBrains "Sky's the Limit" hackathon (Category 3: Event Mini Game).

Pop the white **9** clouds, avoid the storm clouds and grab the rare gold clouds. Streaks charge a combo meter up to x5, five pops in a row is an **ACE**, and the last 10 seconds are **Clutch Time** with double points. When nobody is playing, a demo round runs by itself, and the "Today's top 10" board keeps the queue coming back.

- Plain HTML5 canvas and ES modules. No build step, no dependencies, no assets, no network. Every sound is synthesised with WebAudio.
- Works with mouse, touch and keyboard. The layout is designed for a 1080p TV read from 3 m away, and it renders at the screen's native resolution.
- The rules engine (`src/core.js`) is separate from rendering, uses a seeded RNG, is deterministic and is unit tested.

## What's new in v0.3
- **Denser, still fair sky**: clouds spawn every 480 → 280 ms (was 700 → 380) and live 2.4 → 1.3 s (was 1.7 → 0.85 s), so 3 to 5 targets are usually on screen. New targets never overlap (a 30 px clear gap, life rings included), at most 7 are alive at once and storms stay under 25 %. Grades were rescaled about 1.4x (S 55k, A 35k, B 17k, C 7k) and the sample board to match. The demo bots now tap at a human pace (one tap per 400 to 450 ms).
- **Combo meter**: the segments light 1 to 5 per level (the pop that earns a multiplier shows the bar full), unlit segments carry the current level's colour and lit ones glow, so combo 10 at x3 no longer looks grey.
- **Caster bar**: the CASTER tab now pops in place instead of sliding in from off-screen, so it is never clipped to "ER".
- **Deterministic video mode** (`?video=1`) and a renderer for the demo video (see below).
- Tests: new rules for `comboLit`, `densityOf` and the bot's `gapMs`, plus balance tests that pin density, no-overlap, the alive cap, minimum cloud life, storm share and winnability.

## What's new in v0.2
**Game feel**
- Particle bursts, expanding rings and screen shake on every pop. The effects scale with the multiplier; gold clouds burst into confetti.
- A combo meter in the scorebug that charges segment by segment, flashes when you level up and cycles colour once it's maxed. It shows "STREAK LOST" when a streak breaks.
- Hitting a storm cloud triggers a lightning bolt, a red flash, heavy shake, a thunder crackle and a "-200" popup.
- A 3-2-1 countdown with an animated ring and number, then "GO!".
- Clutch Time gets a white flash and a banner sweep ("CLUTCH TIME · DOUBLE POINTS"). The stage fades to crimson, the vignette and timer pulse with a heartbeat each second, a riser and boom play, and a big ghost countdown shows for the final 3 seconds.
- WebAudio sound effects (pop pitch rises with your streak, level-up chords, ACE fanfare, end horn and score count-up). Press M to mute.

**Booth flow**
- Attract mode: after 12 s idle on the title screen, a silent bot plays a 30-second demo round (with Clutch Time) under a "TAP ANYWHERE TO PLAY" banner, then returns to the title screen.
- Results screen: a score count-up, a grade badge (S/A/B/C/D), your rank today (or the top-10 cut you missed) and tiles for accuracy, reaction time, best streak and aces.
- Initials entry with large touch arrows (tap a letter box to select it), or by typing. Your row previews live on the board. The score auto-saves after 25 s idle so the booth never gets stuck.
- "Today's top 10" plus a "players today" counter are stored in localStorage under the local date, so the board starts fresh each day.
- Operator reset: hold **R** for 3 s (keyboard), or press and hold the top-left corner for 3 s (touch-only kiosks). A progress ring appears and a short press does nothing. **Esc** returns to the title screen.
- Kiosk hardening: no context menu, pinch/ctrl-zoom or text selection. Taps in the first 0.7 s of the results screen are ignored, a frame error never freezes the loop, and storage failures are caught.

**Esports flavour (no trademarks)**
- A broadcast-style scorebug with a LIVE dot and a caster lower-third that reacts to the play ("Five in a row. That is an ACE!").
- Big callouts: ACE!, DOUBLE/TRIPLE/QUADRA ACE!, UNSTOPPABLE!, GOLDEN!, CLUTCH! (gold in Clutch Time), CLUTCH ACE!, BUZZER BEATER! (a pop in the final second).
- Light and dark stage palettes: press L to switch between a night arena (spotlights, stars, crowd with phone lights) and a day sky. The choice is remembered.

**Rules engine**: new tested rules for `comboCharge`, `hypeFor` (ACE/CLUTCH/buzzer callouts), the one-shot `clutch` and `end` events, `grade`, `rankOf`, `dayKey` and a deterministic `botAct` demo bot.

## Run
Serve the folder with any static server and open `index.html`, for example `python3 -m http.server`. Or open it in IntelliJ IDEA (or WebStorm) with Open in Browser. ES modules don't load from `file://`. For a booth, use Chrome kiosk mode: `chrome --kiosk --autoplay-policy=no-user-gesture-required http://localhost:8000/`.

## Controls
| Input | Action |
|---|---|
| Tap / click | Start, pop clouds, use buttons |
| Enter / Space | Start from title or demo; save initials |
| A-Z, 0-9, arrows, Backspace | Initials entry |
| F | Fullscreen |
| M | Mute |
| L | Switch day/night stage |
| Hold R 3 s, or hold the top-left corner 3 s | Operator: clear today's top 10 |
| Esc | Operator: back to the title screen |

## Test
```
node test/all.mjs            # runs both files below
node test/core.test.mjs      # original rules, scoring, leaderboard
node test/rules.test.mjs     # v0.2/v0.3 rules: combo meter, ACE/CLUTCH, clutch event, grade, rank, bot, day key, balance
```
Optional browser smoke test (real-time, through the Chrome DevTools Protocol). Serve the folder on port 8765, then run `node tools/smoke-chrome.mjs`. It checks title → attract → countdown → play → results, touch and keyboard initials, localStorage persistence, both operator resets, the daily rollover, the stage switch and that no page errors occur.

## Demo video
`video/sky-clutch-demo.mp4` (1920x1080, 30 fps, H.264 CRF 18, yuv420p, AAC, 118.4 s) is rendered deterministically:
```
python3 -m http.server 8765        # in this folder
node tools/video/render-video.mjs video/sky-clutch-demo.mp4
```
`index.html?video=1` turns off the real-time loop; `tools/video/render-video.mjs` drives headless Chrome through the DevTools Protocol, steps the clock one 30 fps frame at a time (60 Hz sub-steps), captures each canvas frame as JPEG and pipes it to ffmpeg. `tools/video/director.mjs` holds the timeline and draws the video-only overlays (title card, chapter labels, touch point, caption cards, end card); `tools/video/autopilot.mjs` is the seeded scripted player. The game's own sound effects are logged with their game time and rendered afterwards with an `OfflineAudioContext` using the same synth code, then limited and muxed. No music. The same seeds always give the same video (round seed 2027: 41,600 points, grade A, #2 on the sample board).

## Screenshot modes
- `index.html?sim=<ms>` fast-forwards a seeded bot round by `<ms>`. Past 60000 it shows the results screen.
- `index.html?attract=<ms>` idles into the attract demo and fast-forwards it.
- `index.html?video=1` uses a virtual clock driven by `window.__sky` (used by the video renderer).
- Add `&shot=1` to freeze on that frame, `&seed=<n>` to change the round, `&stage=light|dark` to pick the stage, and `&sample=1` to show an in-memory sample leaderboard. The sample scores are placeholder data and are never saved.

The `screens/` images were captured at 1920x1080 with headless Chrome:
`01-title` (`?shot=1&sample=1`), `02-attract-demo` (`?attract=9000&shot=1&sample=1`), `03-mid-game` (`?sim=27150&shot=1`), `04-clutch-transition` (`?sim=50900&shot=1`), `05-clutch-time` (`?sim=54300&shot=1`), `06-results` (`?sim=63500&shot=1&sample=1`), `07-countdown` (`?skip=1`), `08-day-stage` (`?sim=27150&stage=light&shot=1`).

## Credits and disclosure
Unofficial fan entry, not affiliated with or endorsed by Cloud9, JetBrains or Riot Games. No logos or brand art are used, and all art is drawn in code. Built with AI assistance (Anthropic's Claude) and JetBrains IntelliJ IDEA 2026.3 (project files in `.idea/`; checked with its code inspector).

## License
MIT, see `LICENSE`.
