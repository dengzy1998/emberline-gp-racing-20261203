// World: the state machine (title -> countdown -> race -> finish) plus lap
// timing, gates, boost pads, standings and banners. The sim has no DOM
// deps: main.js owns the canvas, shots.js and the self-test drive this
// module directly. All times are SECONDS (raceTime, lapStartTime); a lap
// time in ms is (raceTime - lapStartTime) * 1000 — never mix the two.
import {
  CARS, TRACKS, LAPS, GATE_COUNT, COUNT_LIGHTS, COUNT_STEP,
  BOOST_TIME, POINTS, rivalCarIds,
} from './config.js';
import { hashSeed, mulberry32 } from './random.js';
import { buildTrack, gridPose, sceneryFor } from './track.js';
import { makeCar, placeOnGrid, stepCar, collideCars, forwardSpeed } from './car.js';
import { makeBrain, driveBrain, autopilot } from './rivals.js';
import { makeGhost, ghostBeginLap, ghostRecord, ghostCommitLap } from './ghost.js';
import { makeParticles, makeFx, updateParticles } from './particles.js';
import { playerDrive } from './input.js';
import { makeAudio, audioBoost, audioFanfare, audioCountdown, audioGo, audioSetMuted } from './audio.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_RACE = 'race';
export const SCREEN_FINISH = 'finish';

export function makeWorld(opts) {
  const mode = opts.mode || 'gp';
  const carId = opts.carId || 'comet';
  const trackId = opts.trackId || 'ember';
  const seed = opts.seed ?? 1;
  const def = TRACKS[trackId];
  const track = buildTrack(def);
  const rng = mulberry32(hashSeed(trackId + ':' + seed));
  const cars = [];
  const playerDef = CARS[carId];
  const player = makeCar(playerDef, track, 0);
  cars.push(player);
  // Rivals take the grid slots behind the player — Grand Prix only. Time
  // Trial is solo vs the ghost. Exactly RIVAL_COUNT rivals: every car def
  // except the player's — see rivalCarIds(). Skills are kept tight
  // (0.95 down to 0.83) so the 8-car pack stays bunched and the race reads
  // as a close field, not a strung-out procession.
  const ids = mode === 'gp' ? rivalCarIds(carId) : [];
  const brains = [];
  ids.forEach((id, i) => {
    const rival = makeCar(CARS[id], track, i + 1);
    cars.push(rival);
    // Skills spread the field: the first rival is quickest, the last
    // laziest; line offsets keep them from stacking on one racing line.
    brains.push(makeBrain(rival, 0.95 - i * 0.02, [-16, 14, -8, 20, -24, 6, -12][i] || 0));
  });
  // Grid: player on pole (slot 0), rivals behind in slot order.
  cars.forEach((car, i) => placeOnGrid(car, gridPose(track, i), track.n));
  const world = {
    mode, carId, trackId, seed, track, cars, player, brains,
    ghost: makeGhost(),
    particles: makeParticles(),
    fx: null, // set below (needs the particle store)
    audio: makeAudio(),
    scenery: sceneryFor(track, hashSeed(trackId + ':trees')),
    screen: SCREEN_TITLE,
    paused: false,
    raceTime: 0, countT: 0, countLight: 0,
    banner: null, bannerT: 0,
    sel: { mode, carId, trackId },
    results: null,
    autopilot: false, // self-test / screenshots drive the player with AI
    mouseSteer: false,
    cam: { x: player.x, y: player.y },
    titleRects: null, // filled by render.js each title frame
    raceOver: false,
  };
  world.fx = makeFx(world.particles);
  return world;
}

export function showBanner(world, text, color, dur) {
  world.banner = { text, color: color || '#ffffff' };
  world.bannerT = dur || 1.6;
}

// (Re)start the race with the current title selections: fresh cars, fresh
// ghost, countdown from the top.
export function startRace(world) {
  // Preserve the test/screenshot flags across the rebuild: the fresh world
  // is built with autopilot off, and the caller wants it kept.
  const keepAuto = world.autopilot;
  const keepMouse = world.mouseSteer;
  const fresh = makeWorld({
    mode: world.sel.mode, carId: world.sel.carId, trackId: world.sel.trackId,
    seed: world.seed,
  });
  // Keep the same object identity (render/main hold a reference) — copy
  // the fresh fields over.
  for (const k of Object.keys(fresh)) world[k] = fresh[k];
  world.screen = SCREEN_COUNTDOWN;
  world.countT = 0;
  world.countLight = 0;
  world.autopilot = keepAuto;
  world.mouseSteer = keepMouse;
  return world;
}

export function backToTitle(world) {
  world.screen = SCREEN_TITLE;
  world.results = null;
  world.paused = false;
  return world;
}

// ------------------------------------------------------------------ laps --
// One car's progress after a step: arming, gates, lap completion. The grid
// sits behind the start line, so the first crossing only arms the timer.
// A lap counts only after all 8 gates were passed — cutting the course
// cannot bank a lap time.
function stepLap(world, car, dt) {
  const n = world.track.n;
  const isPlayer = car === world.player;
  if (!car.armed) {
    if (car.prog >= 0) {
      car.armed = true;
      car.lapStartProg = 0;
      car.lapStartTime = world.raceTime;
      car.gatesHit = new Array(GATE_COUNT).fill(false);
      car.gatesHit[0] = true; // the start line is gate 0
      car.sectorTimes = [];
      car.sectorStartTime = world.raceTime;
      if (isPlayer) ghostBeginLap(world.ghost);
    }
    return;
  }
  // Sector splits: a sector ends at 1/3 and 2/3 of the lap, the third at
  // the lap line. Times are real sim time, not a preset.
  const n3 = n / 3;
  while (car.sectorTimes.length < 2 && car.prog >= car.lapStartProg + n3 * (car.sectorTimes.length + 1)) {
    car.sectorTimes.push((world.raceTime - car.sectorStartTime) * 1000);
    car.sectorStartTime = world.raceTime;
  }
  // Gates: the next unhit gate sits at lapStartProg + gate sample.
  let nextGate = car.gatesHit.findIndex((h) => !h);
  while (nextGate !== -1) {
    const gateProg = car.lapStartProg + world.track.gates[nextGate];
    if (car.prog >= gateProg) {
      car.gatesHit[nextGate] = true;
      nextGate = car.gatesHit.findIndex((h) => !h);
    } else break;
  }
  // Lap line: one full loop past the lap start.
  if (car.prog >= car.lapStartProg + n) {
    const allGates = car.gatesHit.every(Boolean);
    if (allGates) {
      const lapMs = (world.raceTime - car.lapStartTime) * 1000;
      car.lapTimes.push(lapMs);
      if (car.bestMs == null || lapMs < car.bestMs) car.bestMs = lapMs;
      car.lapsDone++;
      // Close the lap's sectors: the third sector ends at the lap line.
      car.sectorTimes.push((world.raceTime - car.sectorStartTime) * 1000);
      car.lastSectors = [...car.sectorTimes];
      if (isPlayer) {
        ghostCommitLap(world.ghost, lapMs);
        if (car.lapsDone === LAPS - 1) showBanner(world, 'FINAL LAP!', '#ffcf3f', 2.0);
        else if (car.lapsDone < LAPS) showBanner(world, `LAP ${car.lapsDone + 1}`, '#ffffff', 1.2);
      }
      if (car.lapsDone >= LAPS && !car.finished) {
        car.finished = true;
        car.finishTime = world.raceTime;
      }
    } else if (isPlayer) {
      showBanner(world, 'MISSED A GATE — LAP NOT COUNTED', '#ff5a4e', 2.2);
    }
    // Either way the lap window advances: no double-counting, no stall.
    car.lapStartProg += n;
    car.lapStartTime = world.raceTime;
    car.gatesHit = new Array(GATE_COUNT).fill(false);
    car.gatesHit[0] = true;
    car.sectorTimes = [];
    car.sectorStartTime = world.raceTime;
    if (isPlayer) ghostBeginLap(world.ghost);
  }
  // Wrong way: progress shrinking for a sustained stretch.
  const dProg = car.prog - (car._prevProg ?? car.prog);
  car._prevProg = car.prog;
  if (dProg < -0.4) car.wrongWayT += dt;
  else car.wrongWayT = Math.max(0, car.wrongWayT - dt * 2);
  car.wrongWay = car.wrongWayT > 0.7;
  if (isPlayer && car.wrongWay && world.screen === SCREEN_RACE) {
    showBanner(world, 'WRONG WAY!', '#ff5a4e', 1.2);
  }
}

// Boost pads: a car within a few samples of a pad, on the road and moving,
// gets +260 top speed for 1.6s. Two-second cooldown per car per pad so one
// pass cannot retrigger.
function stepPads(world, car, dt) {
  const n = world.track.n;
  car.padCd = Math.max(0, (car.padCd || 0) - dt);
  if (car.padCd > 0 || car.boostT > 0) return;
  if (car.offTrack || car.speed < 100) return;
  for (const pad of world.track.pads) {
    let d = Math.abs(car.sample - pad.idx);
    d = Math.min(d, n - d);
    if (d <= 7) {
      car.boostT = BOOST_TIME;
      car.padCd = 2;
      if (car === world.player) {
        showBanner(world, 'BOOST!', '#ff9a3f', 1.0);
        audioBoost(world.audio);
      }
      return;
    }
  }
}

// Live standings: most laps, then furthest along the current lap.
export function standings(world) {
  return [...world.cars].sort((a, b) => {
    if (b.lapsDone !== a.lapsDone) return b.lapsDone - a.lapsDone;
    return b.prog - a.prog;
  });
}

export function refreshPlaces(world) {
  const order = standings(world);
  order.forEach((car, i) => { car.place = i + 1; });
  return order;
}

function finishRace(world) {
  world.screen = SCREEN_FINISH;
  world.raceOver = true;
  const order = refreshPlaces(world);
  const player = world.player;
  player.finishPlace = player.place;
  world.results = {
    order: order.map((car) => ({
      name: car.def.name, color: car.def.color, place: car.place,
      totalMs: car.finished ? car.finishTime * 1000 : null,
      bestMs: car.bestMs, lapTimes: [...car.lapTimes],
      drift: Math.round(car.driftScore),
      points: car.finished || car === player ? POINTS[car.place - 1] : 0,
      isPlayer: car === player,
    })),
    playerPlace: player.place,
    totalMs: player.finishTime != null ? player.finishTime * 1000 : null,
  };
  audioFanfare(world.audio);
}

// ---------------------------------------------------------------- update --
// One fixed step (dt seconds, 1/60 in play). `input` is the raw input
// state from input.js; `drive` is an optional override for the player's
// input ({throttle, brake, steer, hand}) used by the self-test and shots.
export function update(world, input, dt, drive) {
  if (world.bannerT > 0) world.bannerT -= dt;
  updateParticles(world.particles, dt);

  if (world.screen === SCREEN_TITLE) {
    updateTitle(world, input);
    return;
  }
  if (world.paused) return;

  if (world.screen === SCREEN_COUNTDOWN) {
    world.countT += dt;
    const light = Math.min(COUNT_LIGHTS, Math.floor(world.countT / COUNT_STEP) + 1);
    if (light !== world.countLight) {
      world.countLight = light;
      audioCountdown(world.audio, light);
    }
    if (world.countT >= COUNT_LIGHTS * COUNT_STEP) {
      world.screen = SCREEN_RACE;
      world.raceTime = 0;
      showBanner(world, 'GO!', '#37c978', 1.2);
      audioGo(world.audio);
    }
    return;
  }

  if (world.screen !== SCREEN_RACE) return;
  world.raceTime += dt;

  // Player input: override (tests/shots), autopilot, or the human.
  let pDrive;
  if (drive) pDrive = drive;
  else if (world.autopilot) pDrive = autopilot(world.player, world.track, dt, 0.82);
  else if (input) {
    pDrive = playerDrive(input, world.mouseSteer);
  } else {
    pDrive = { throttle: false, brake: false, steer: 0, hand: false };
  }
  // Handbrake drift banking: score accrues in stepCar; a fresh drift
  // streak shows the DRIFT! banner once per streak.
  const wasDrifting = world.player.drifting;
  stepCar(world.player, pDrive, dt, world.track, world.fx);
  if (world.player.drifting && !wasDrifting) {
    showBanner(world, 'DRIFT!', '#b678f2', 0.9);
  }
  // Nitro: SHIFT spends 50 charge for a 1.4s boost (same +260 top speed as
  // the pads, same flame feedback). Charge builds while racing and faster
  // while drifting; only the player has it.
  if (pDrive.nitro && world.player.nitro >= 50 && world.player.boostT <= 0 && world.player.speed > 100) {
    world.player.boostT = 1.4;
    world.player.nitro -= 50;
    showBanner(world, 'NITRO!', '#ff9a3f', 1.0);
    audioBoost(world.audio);
  }
  world.player.nitro = Math.min(100, world.player.nitro + dt * (world.player.drifting ? 30 : 6));
  // Ghost records the player's pose through the lap (trial + GP alike;
  // only the trial screen draws it).
  if (world.player.armed && !world.player.finished) {
    ghostRecord(world.ghost, world.player, world.raceTime - world.player.lapStartTime);
  }
  // Rivals: each brain drives its own car, rubber-banded to the player.
  for (const brain of world.brains) {
    const inp = driveBrain(brain, world.track, dt, world.player, world.track.length);
    stepCar(brain.car, inp, dt, world.track, world.fx);
  }
  collideCars(world.cars);
  for (const car of world.cars) {
    stepLap(world, car, dt);
    stepPads(world, car, dt);
  }
  refreshPlaces(world);
  if (world.player.finished) finishRace(world);

  // Camera: chase the player with a little look-ahead, smoothed.
  const look = 0.32;
  const tx = world.player.x + Math.cos(world.player.angle) * world.player.speed * look;
  const ty = world.player.y + Math.sin(world.player.angle) * world.player.speed * look;
  const k = 1 - Math.exp(-5 * dt);
  world.cam.x += (tx - world.cam.x) * k;
  world.cam.y += (ty - world.cam.y) * k;
}

// Title screen: clicks on the cards/buttons, arrow keys to pick, Enter to
// start. The clickable rects are recorded by render.js each frame.
function updateTitle(world, input) {
  if (!input) return;
  const rects = world.titleRects;
  if (rects && input.clicks.length) {
    for (const c of input.clicks) {
      const hit = (list) => list.find((r) => c.x >= r.x && c.x <= r.x + r.w && c.y >= r.y && c.y <= r.y + r.h);
      const mode = hit(rects.modes);
      if (mode) world.sel.mode = mode.id;
      const car = hit(rects.cars);
      if (car) world.sel.carId = car.id;
      const track = hit(rects.tracks);
      if (track) world.sel.trackId = track.id;
      if (hit([rects.start])) {
        startRace(world);
        return;
      }
    }
  }
  const pressed = input.pressed;
  if (!pressed) return;
  const carIds = ['comet', 'falcon', 'badger'];
  const trackIds = ['ember', 'serpent', 'clover'];
  if (pressed.has('arrowleft') || pressed.has('a')) {
    const i = carIds.indexOf(world.sel.carId);
    world.sel.carId = carIds[(i + carIds.length - 1) % carIds.length];
  }
  if (pressed.has('arrowright') || pressed.has('d')) {
    const i = carIds.indexOf(world.sel.carId);
    world.sel.carId = carIds[(i + 1) % carIds.length];
  }
  if (pressed.has('arrowup') || pressed.has('w')) {
    const i = trackIds.indexOf(world.sel.trackId);
    world.sel.trackId = trackIds[(i + trackIds.length - 1) % trackIds.length];
  }
  if (pressed.has('arrowdown') || pressed.has('s')) {
    const i = trackIds.indexOf(world.sel.trackId);
    world.sel.trackId = trackIds[(i + 1) % trackIds.length];
  }
  if (pressed.has('1')) world.sel.mode = 'gp';
  if (pressed.has('2')) world.sel.mode = 'trial';
  if (pressed.has('enter') || pressed.has(' ')) startRace(world);
}

// Global keys handled in main.js via this helper: P pause, R restart,
// T title, M mute.
export function handleGlobalKey(world, key) {
  if (key === 'p') {
    if (world.screen === SCREEN_RACE || world.screen === SCREEN_COUNTDOWN) {
      world.paused = !world.paused;
    }
  } else if (key === 'r') {
    if (world.screen !== SCREEN_TITLE) startRace(world);
  } else if (key === 't') {
    if (world.screen !== SCREEN_TITLE) backToTitle(world);
  } else if (key === 'm') {
    audioSetMuted(world.audio, !world.audio.muted);
  }
}
