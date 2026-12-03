// Car physics: one step of a top-down arcade model. Velocity is a world
// vector; forward speed is its projection on the car's nose. The order in
// stepCar matters (see the comment inside): engine push FIRST, then re-read
// forward/lateral speed, then damp the slide. Damping the pre-push values
// throws the engine push away and the car never moves.
import { OFFTRACK_ACCEL, BOOST_TOP, BOOST_TIME } from './config.js';
import { clamp } from './random.js';
import { nearestSample, sampleAt } from './track.js';

export function makeCar(def, track, slot) {
  const pose = { x: 0, y: 0, angle: 0, sample: 0 };
  // gridPose is imported lazily here through track.js to keep this module
  // free of the grid math; callers pass the pose in via placeOnGrid.
  return {
    def,
    x: pose.x, y: pose.y, angle: pose.angle,
    vx: 0, vy: 0,
    sample: 0, prog: 0, // prog: unwrapped sample progress along the loop
    lapStartProg: 0, lapStartTime: 0,
    armed: false, lapsDone: 0, lapTimes: [], bestMs: null,
    // Sector splits (3 per lap, by lap fraction): times in ms for the
    // current lap so far, and the last completed lap's three sectors.
    // sectorStartTime is raceTime at the current sector's start.
    sectorTimes: [], sectorStartTime: 0, lastSectors: null,
    gatesHit: new Array(8).fill(false),
    finished: false, finishTime: null, finishPlace: null,
    driftScore: 0, drifting: false, boostT: 0, offTrack: false,
    // Nitro charge 0..100 (player only): racing charges it slowly,
    // drifting charges it fast; SHIFT spends 50 for a 1.4s boost.
    nitro: 50,
    wrongWay: false, wrongWayT: 0,
    speed: 0, latSpeed: 0,
    slot: slot || 0,
    place: 0, // live standing, recomputed by world.js
    lastMarkX: 0, lastMarkY: 0,
  };
}

export function placeOnGrid(car, pose, trackN) {
  car.x = pose.x;
  car.y = pose.y;
  car.angle = pose.angle;
  car.sample = pose.sample;
  car._prevSample = pose.sample;
  // Progress starts behind the line: sample is near n-back, so prog is a
  // small negative number. Crossing sample 0 the first time only arms the
  // lap timer (see world.js) — it is not a lap.
  car.prog = pose.sample - trackN;
  car.vx = 0;
  car.vy = 0;
}

// Forward speed (along the nose) right now, in world units/s.
export function forwardSpeed(car) {
  return car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
}

export function stepCar(car, inp, dt, track, fx) {
  const def = car.def;
  const fxDir = Math.cos(car.angle);
  const fyDir = Math.sin(car.angle);
  // --- 1. Engine / brake push, applied to the velocity VECTOR first. ---
  let fSpeed = forwardSpeed(car);
  const top = def.topSpeed + (car.boostT > 0 ? BOOST_TOP : 0);
  const onRoad = car.offTrack === false;
  const accelMul = onRoad ? 1 : OFFTRACK_ACCEL;
  if (inp.throttle) {
    const push = def.accel * accelMul * dt;
    // Only push while under the (possibly boosted) top speed.
    if (fSpeed < top) {
      const add = Math.min(push, top - fSpeed);
      car.vx += fxDir * add;
      car.vy += fyDir * add;
    }
  }
  if (inp.brake) {
    if (fSpeed > 12) {
      const dec = def.accel * 1.35 * dt;
      const cut = Math.min(dec, fSpeed - 12);
      car.vx -= fxDir * cut;
      car.vy -= fyDir * cut;
    } else {
      // Stopped-ish: brake becomes a slow reverse.
      const rev = Math.min(def.accel * 0.45 * dt, 120 + fSpeed);
      car.vx -= fxDir * rev;
      car.vy -= fyDir * rev;
    }
  }
  // --- 2. Steering: the nose turns, but the velocity vector does NOT
  // turn with it. Only tyre grip drags the velocity around (step 3): the
  // gap between nose and velocity IS the slide, and the handbrake is what
  // lets it grow into a drift. (Rotating the velocity with the car would
  // make the car follow its nose exactly and kill every drift.)
  const steerAuthority = clamp(Math.abs(fSpeed) / 260, 0, 1) * (fSpeed < 0 ? -1 : 1);
  const driftSteer = inp.hand ? 1.45 : 1;
  car.angle += inp.steer * def.steer * driftSteer * steerAuthority * dt;
  // --- 3. Re-read forward / lateral speed in the NEW frame, then damp
  // the slide with grip. Handbrake loosens the grip: the car keeps its
  // speed but slides, which is exactly what a drift is. ---------------
  fSpeed = forwardSpeed(car);
  const rx = -Math.sin(car.angle);
  const ry = Math.cos(car.angle);
  let latSpeed = car.vx * rx + car.vy * ry;
  const gripRate = def.grip * (inp.hand ? 1.15 : 6.2);
  const damp = Math.exp(-gripRate * dt);
  latSpeed *= damp;
  // Rebuild the velocity vector from the (possibly steered) forward axis.
  const nx = Math.cos(car.angle);
  const ny = Math.sin(car.angle);
  const nrx = -ny;
  const nry = nx;
  car.vx = nx * fSpeed + nrx * latSpeed;
  car.vy = ny * fSpeed + nry * latSpeed;
  // --- 4. Drag: rolling drag always, extra drag off the asphalt. -------
  // The drag is sized per car so its terminal velocity sits just above its
  // top speed (accel / (1.15 * top)): a car takes seconds, not instants,
  // to reach top speed, so acceleration out of corners matters and the
  // top-speed stat still binds. Boost raises `top`, which lowers the drag
  // and lets the car run up to the boosted cap.
  const dragBase = def.accel / (1.15 * top);
  const drag = onRoad ? dragBase : dragBase + 0.7;
  const dragF = Math.exp(-drag * dt);
  car.vx *= dragF;
  car.vy *= dragF;
  if (car.boostT > 0) car.boostT -= dt;
  // --- 5. Integrate, then find where we are on the track. --------------
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  const near = nearestSample(track, car.x, car.y, car.sample);
  car.sample = near.idx;
  car.offTrack = near.dist > track.halfWidth;
  // Wall clamp: the runoff ends at halfWidth + RUNOFF; clamp the car to it
  // and kill the outward velocity so it slides along the wall, not through.
  const maxDist = track.halfWidth + 46;
  if (near.dist > maxDist) {
    const s = sampleAt(track, near.idx);
    const ox = car.x - s.x;
    const oy = car.y - s.y;
    const d = Math.hypot(ox, oy) || 1;
    car.x = s.x + (ox / d) * maxDist;
    car.y = s.y + (oy / d) * maxDist;
    const outX = ox / d;
    const outY = oy / d;
    const outV = car.vx * outX + car.vy * outY;
    if (outV > 0) {
      car.vx -= outX * outV * 1.4;
      car.vy -= outY * outV * 1.4;
    }
    if (fx && Math.abs(outV) > 60) fx.sparks(car.x, car.y, 3);
  }
  // Progress along the loop, unwrapped so laps are just +n samples.
  // Seam-aware delta: a jump from sample 719 to 2 is +3, not -717.
  const prev = car._prevSample ?? near.idx;
  let delta = near.idx - prev;
  const nn = track.n;
  if (delta > nn / 2) delta -= nn;
  if (delta < -nn / 2) delta += nn;
  car._prevSample = near.idx;
  car.prog += delta;
  // Drift state: handbrake + speed + real sideways slide.
  car.speed = Math.hypot(car.vx, car.vy);
  car.latSpeed = Math.abs(latSpeed);
  car.drifting = inp.hand && car.speed > 170 && car.latSpeed > 55;
  if (car.drifting) {
    car.driftScore += car.latSpeed * dt * 0.9;
    if (fx) {
      fx.mark(car);
      fx.smoke(car);
    }
  }
  if (car.boostT > 0 && fx) fx.flame(car);
  return car;
}

// Car-to-car bumps: overlapping cars push apart along the line between
// them and swap a little of their velocity, so the pack can jostle without
// cars ever occupying the same spot.
export function collideCars(cars) {
  const R = 30; // sum of the two cars' bump radii, roughly (cars are ~1.25x v2)
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= R * R || d2 < 0.01) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const ny = dy / d;
      const overlap = (R - d) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
      // Exchange the closing velocity along the normal, damped.
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const push = -rel * 0.45;
        a.vx -= nx * push;
        a.vy -= ny * push;
        b.vx += nx * push;
        b.vy += ny * push;
      }
    }
  }
}
