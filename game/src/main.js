// Boot + fixed-step loop + self-test entry point.
// ?selftest=1 runs the 13 checks and reports SELFTEST PASS n/13.
// ?shot=title|start|play|finish stages a frozen frame for screenshots.
// ?seed=N picks the deterministic seed (default 1).
import { VIEW_W, VIEW_H } from './config.js';
import { makeWorld, update, startRace, backToTitle, handleGlobalKey, SCREEN_TITLE } from './world.js';
import { render } from './render.js';
import { makeInput, endFrame, keyPressed } from './input.js';
import { audioUnlock, audioEngine, audioSetMuted } from './audio.js';
import { stageShot } from './shots.js';

const DT = 1 / 60;

function query() {
  return new URLSearchParams(window.location.search);
}

export function boot() {
  const canvas = document.getElementById('game');
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;
  const ctx = canvas.getContext('2d');
  const q = query();
  const seed = parseInt(q.get('seed') || '1', 10) || 1;
  const world = makeWorld({ mode: 'gp', carId: 'comet', trackId: 'ember', seed });
  // Exposed for headless verification (self-test / shot staging checks).
  window.__world = world;
  const input = makeInput(canvas);

  window.addEventListener('keydown', (e) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    audioUnlock(world.audio);
    if (['p', 'r', 't', 'm'].includes(k)) handleGlobalKey(world, k);
  });
  canvas.addEventListener('mousedown', () => audioUnlock(world.audio));

  const shot = q.get('shot');
  if (shot) {
    stageShot(world, shot, seed);
  }

  if (q.get('selftest') === '1') {
    runSelfTest(world, seed);
    return { world, input };
  }

  // Fixed-step 60 Hz loop with an accumulator; rendering every frame.
  let last = performance.now();
  let acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    let elapsed = (now - last) / 1000;
    last = now;
    if (elapsed > 0.25) elapsed = 0.25;
    acc += elapsed;
    let steps = 0;
    while (acc >= DT && steps < 5) {
      if (!world.frozen && !document.hidden) update(world, input, DT);
      acc -= DT;
      steps++;
    }
    if (steps === 5) acc = 0;
    // Engine hum follows the player's speed; skid when drifting.
    const p = world.player;
    audioEngine(world.audio, Math.min(1, p.speed / (p.def.topSpeed + 260)), p.drifting, world.screen === 'race');
    render(ctx, world);
    endFrame(input);
  }
  requestAnimationFrame(frame);
  return { world, input };
}

// ---------------------------------------------------------------- selftest --
// Headless checks (?selftest=1): drive the sim with the autopilot and
// assert the game behaves. Results go to the console, the document title
// and the #status line, so a headless run can read them without a console.
import { CARS, TRACKS } from './config.js';
import { autopilot } from './rivals.js';
import { makeCar, placeOnGrid, stepCar, forwardSpeed } from './car.js';
import { gridPose, sampleAt } from './track.js';

function freshRace(mode, carId, trackId, seed) {
  const world = makeWorld({ mode, carId, trackId, seed: seed ?? 1 });
  world.sel = { mode, carId, trackId };
  world.autopilot = true;
  startRace(world);
  let guard = 0;
  while (world.screen !== 'race' && guard++ < 600) update(world, null, DT);
  return world;
}

function driveSeconds(world, seconds) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const drive = autopilot(world.player, world.track, DT, 0.82);
    update(world, null, DT, drive);
    if (world.screen === 'finish') break;
  }
}

function finishRace(world, capSeconds) {
  let sim = 0;
  while (world.screen !== 'finish' && sim < (capSeconds || 300)) {
    const drive = autopilot(world.player, world.track, DT, 0.82);
    update(world, null, DT, drive);
    sim += DT;
  }
  return world.screen === 'finish';
}

export function runSelfTest(_world, seed) {
  const checks = [];
  const check = (name, ok, detail) => {
    checks.push({ name, ok: !!ok, detail: detail || '' });
    console.log(`SELFTEST ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  };
  try {
    // 1. The game starts on the title screen.
    const w0 = makeWorld({ mode: 'gp', carId: 'comet', trackId: 'ember', seed });
    check('starts-on-title', w0.screen === 'title', `screen=${w0.screen}`);

    // 2. A Grand Prix grid has exactly eight cars.
    check('grid-has-eight-cars', w0.cars.length === 8, `cars=${w0.cars.length}`);

    // 3. The countdown lights run and the race starts.
    const w3 = makeWorld({ mode: 'gp', carId: 'comet', trackId: 'ember', seed });
    w3.sel = { mode: 'gp', carId: 'comet', trackId: 'ember' };
    startRace(w3);
    let guard = 0;
    while (w3.screen !== 'race' && guard++ < 600) update(w3, null, DT);
    check('countdown-starts-race', w3.screen === 'race', `screen=${w3.screen}`);

    // 4. The car moves and accelerates under autopilot.
    const w4 = freshRace('gp', 'comet', 'ember', seed);
    const prog0 = w4.player.prog;
    driveSeconds(w4, 3);
    check('car-moves-and-accelerates',
      w4.player.speed > 200 && w4.player.prog > prog0 + 50,
      `speed=${Math.round(w4.player.speed)} progGain=${Math.round(w4.player.prog - prog0)}`);

    // 5–8. A full race finishes with a position, three lap times and a best.
    const w5 = freshRace('gp', 'comet', 'ember', seed);
    const finished = finishRace(w5, 300);
    check('race-finishes', finished, `screen=${w5.screen} raceTime=${w5.raceTime.toFixed(1)}s`);
    check('finish-has-position',
      finished && w5.results && w5.results.playerPlace >= 1 && w5.results.playerPlace <= 8,
      `place=${w5.results ? w5.results.playerPlace : 'none'}`);
    check('finish-has-lap-times',
      finished && w5.player.lapTimes.length === 3,
      `laps=${w5.player.lapTimes.map((t) => (t / 1000).toFixed(2)).join(',')}`);
    check('best-lap-recorded',
      finished && w5.player.bestMs > 0 && w5.player.bestMs === Math.min(...w5.player.lapTimes),
      `best=${w5.player.bestMs}`);

    // 9. Restart returns to the title screen.
    backToTitle(w5);
    check('restart-returns-to-title', w5.screen === 'title', `screen=${w5.screen}`);

    // 10. Off the asphalt the same car is slower (45% accel + drag).
    // Both cars drive a straight section with the wheel held straight, so
    // the only difference is the surface under the tyres.
    const track = w0.track;
    let bestStart = 0, bestLen = 0, run = 0, runStart = 0;
    for (let i = 0; i < track.n * 2; i++) {
      if (track.curv[i % track.n] < 0.0008) {
        if (run === 0) runStart = i;
        run++;
        if (run > bestLen) { bestLen = run; bestStart = runStart; }
      } else run = 0;
    }
    const midSample = (bestStart + Math.floor(bestLen / 2)) % track.n;
    const straight = sampleAt(track, midSample);
    const mk = (lateral) => {
      const car = makeCar(CARS.comet, track, 0);
      const nx = -Math.sin(straight.angle);
      const ny = Math.cos(straight.angle);
      car.x = straight.x + nx * lateral;
      car.y = straight.y + ny * lateral;
      car.angle = straight.angle;
      car.sample = midSample;
      car._prevSample = midSample;
      car.prog = midSample;
      return car;
    };
    const onRoad = mk(0);
    const offRoad = mk(220);
    const fx = { smoke() {}, mark() {}, flame() {}, sparks() {} };
    for (let i = 0; i < 72; i++) {
      stepCar(onRoad, { throttle: true, brake: false, steer: 0, hand: false }, DT, track, fx);
      stepCar(offRoad, { throttle: true, brake: false, steer: 0, hand: false }, DT, track, fx);
    }
    check('off-track-is-slower',
      forwardSpeed(onRoad) > forwardSpeed(offRoad) * 1.15,
      `on=${Math.round(forwardSpeed(onRoad))} off=${Math.round(forwardSpeed(offRoad))}`);

    // 11. Handbrake drifting banks score while keeping most of the speed.
    // Real gameplay case: the player holds the handbrake through the
    // hairpin with the autopilot steering, sliding instead of gripping.
    const w11 = freshRace('gp', 'comet', 'ember', seed);
    const p11 = w11.player;
    const hair = sampleAt(w11.track, Math.floor(0.8 * w11.track.n));
    p11.x = hair.x;
    p11.y = hair.y;
    p11.angle = hair.angle;
    p11.vx = Math.cos(hair.angle) * 350;
    p11.vy = Math.sin(hair.angle) * 350;
    p11.sample = Math.floor(0.8 * w11.track.n);
    p11._prevSample = p11.sample;
    p11.prog = p11.sample;
    p11.armed = true;
    p11.lapStartProg = 0;
    p11.lapStartTime = w11.raceTime;
    const score0 = p11.driftScore;
    let minSpeed = Infinity;
    for (let i = 0; i < 90; i++) {
      const d = autopilot(p11, w11.track, DT, 0.82);
      update(w11, null, DT, { ...d, hand: true });
      minSpeed = Math.min(minSpeed, p11.speed);
    }
    check('drift-banks-score',
      p11.driftScore > score0 + 20 && minSpeed > 150,
      `score ${Math.round(score0)} -> ${Math.round(p11.driftScore)} minSpeed ${Math.round(minSpeed)}`);

    // 12. A time trial records the best-lap ghost.
    const w12 = freshRace('trial', 'comet', 'ember', seed);
    const tFinished = finishRace(w12, 300);
    check('trial-records-ghost',
      tFinished && w12.ghost.bestMs != null && w12.ghost.frames.length > 10,
      `best=${w12.ghost.bestMs} frames=${w12.ghost.frames.length}`);

    // 13. Every track x car combination builds and runs.
    let built = 0;
    let failed = null;
    for (const trackId of Object.keys(TRACKS)) {
      for (const carId of ['comet', 'falcon', 'badger']) {
        try {
          const w = freshRace('gp', carId, trackId, seed);
          driveSeconds(w, 1);
          built++;
        } catch (err) {
          failed = `${trackId}/${carId}: ${err.message}`;
        }
      }
    }
    check('all-tracks-and-cars-build', failed == null && built === 9, failed || `built ${built}/9`);
  } catch (err) {
    checks.push({ name: 'selftest-crashed', ok: false, detail: String(err && err.stack || err) });
    console.log(`SELFTEST FAIL selftest-crashed — ${err && err.stack || err}`);
  }
  const passed = checks.filter((c) => c.ok).length;
  const total = checks.length;
  const summary = `SELFTEST ${passed === total ? 'PASS' : 'FAIL'} ${passed}/${total}`;
  console.log(summary);
  document.title = summary;
  const status = document.getElementById('status');
  if (status) {
    status.textContent = summary + ' — ' + checks.map((c) => `${c.ok ? 'PASS' : 'FAIL'} ${c.name}`).join(' | ');
  }
  window.__selftest = { passed, total, checks };
  return { passed, total, checks };
}

boot();
