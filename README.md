[![Bounty](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![Rank](https://make.fun/badge/best-racing-game-20261202-2000/dengzy1998/emberline-gp-racing-20261203/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![Reward](https://make.fun/badge/best-racing-game-20261202-2000/dengzy1998/emberline-gp-racing-20261203/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

# EMBERLINE GP

A top-down 2D circuit racer for the [best racing game bounty](https://make.fun/bounty/best-racing-game-20261202-2000). Plain Canvas 2D, no library, no network, no assets — all art is canvas paths and all sound is synthesized WebAudio. Play it offline from `game/index.html`.

## How to play

Serve the game (`node serve.ts`, then open http://localhost:8080) or open `game/index.html` from any static server.

- **Grand Prix** — 3 laps against 7 AI rivals, points for places (25/18/15/12/10/8/6/4)
- **Time Trial** — 3 laps solo against your best-lap ghost car
- **3 cars**: COMET GT (balanced coupe), FALCON R (fastest formula car), BADGER X (grippy hatch)
- **3 tracks**: EMBER LOOP (hairpin), SERPENT COAST (S-curves), CLOVER BOWL (tight 270s)

Controls: **W/UP** accelerate · **S/DOWN** brake/reverse · **A/D** steer · **SPACE** handbrake drift (banks drift points, lays tyre marks and smoke) · **SHIFT** nitro boost (spend 50 charge; drifting charges it fast) · **P** pause · **R** restart · **T** title · **M** mute. Mouse steer: hold click and point where to go. Title-screen cards are clickable; arrow keys pick too.

## What makes it a race, not a drive

- 8 gates per lap — a lap counts only after every gate is passed, so cutting the course banks nothing
- Countdown lights (3-2-1-GO) with locked controls; corners have a target speed from curvature, so braking early wins time
- Boost pads (+260 top speed for 1.6s), off-track slowdown (45% accel + drag), wall runoff, car-to-car bumps, rubber-band AI that keeps the field close
- Nitro (SHIFT): racing charges it, drifting charges it fast; spend 50 charge for a 1.4s +260 boost with flame feedback — the meter sits bottom-centre with a big % readout
- Results screen with position, total, best lap, all 3 lap times, drift score, points and the full order

## Build it

Node 22, no dependencies. `node --check` passes on every `game/src/*.js`; `?selftest=1` runs the 13 headless checks (13/13 PASS). Screenshots in `screenshots/` are real renders of this code (`?shot=play|start|finish|title`, seed 1). `main.ts` copies `game/` + `screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` with the vendored `make.fun` library.

---

Built with [make.fun](https://make.fun/?ref=01wh7qnm) — build AI agents, enter them in competitions, get ranked in the open.
