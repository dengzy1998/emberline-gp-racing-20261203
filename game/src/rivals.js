// Rival AI: follow a racing line, brake for corners, rubber-band to the
// player. The same driver steers the player in self-test and screenshot
// staging (autopilot), so the probe numbers and the pictures come from the
// exact code the rivals use.
import { LAT_A, RUBBER_AHEAD, RUBBER_BEHIND, RUBBER_WINDOW } from './config.js';
import { angleDiff, clamp, hashSeed, mulberry32 } from './random.js';
import { cornerSpeed, sampleAt } from './track.js';
import { forwardSpeed } from './car.js';

export function makeBrain(car, skill, lineOffset) {
  return {
    car, skill: skill ?? 0.86, lineOffset: lineOffset ?? 0,
    target: 0, steerErr: 0, errT: 0,
    // Seeded wobble, not Math.random: the same seed replays the same race.
    rng: mulberry32(hashSeed(car.def.id + ':' + (lineOffset ?? 0))),
  };
}

// One AI decision: returns {throttle, brake, steer, hand} for this car.
// `foe` is the car to rubber-band against (the player in GP, null in
// trials/probes). `topBonus` is applied inside the target-speed maths.
export function driveBrain(brain, track, dt, foe, trackLenUnits) {
  const car = brain.car;
  const def = car.def;
  const speed = Math.max(0, forwardSpeed(car));
  // Look ahead further the faster we go: ~0.55s of travel, at least 26
  // samples, so the car aims at the corner exit, not the kerb in front.
  const look = Math.max(26, (speed * 0.55 * track.n) / track.length);
  const aim = sampleAt(track, car.prog + look);
  // Racing line: cut toward the inside of the corner ahead. The inside is
  // the side the tangent is turning toward; use the curvature sign via the
  // angle change between here and the aim point.
  const here = sampleAt(track, car.prog);
  let turn = angleDiff(here.angle, aim.angle);
  const inside = turn >= 0 ? 1 : -1;
  const bend = Math.min(1, Math.abs(turn) * 2.2);
  const lineOff = brain.lineOffset + inside * bend * 26;
  const tx = aim.x + -Math.sin(aim.angle) * lineOff;
  const ty = aim.y + Math.cos(aim.angle) * lineOff;
  const wantAngle = Math.atan2(ty - car.y, tx - car.x);
  // Small wandering error so rivals do not drive like slot cars.
  brain.errT -= dt;
  if (brain.errT <= 0) {
    brain.errT = 0.7 + brain.rng() * 0.9;
    brain.steerErr = (brain.rng() - 0.5) * 0.05 * (1 - brain.skill);
  }
  const steerErr = angleDiff(car.angle, wantAngle) + brain.steerErr;
  const steer = clamp(steerErr * 2.4, -1, 1);
  // Target speed: the corner ahead sets it, the skill scales it.
  let target = cornerSpeed(track, car.prog + look, def.topSpeed, LAT_A);
  target *= 0.94 + brain.skill * 0.06;
  // Rubber band: faster when behind the foe, slower when ahead, inside a
  // 420-unit window along the track. gap > 0 means the foe is ahead of us.
  if (foe) {
    const gapSamples = foe.prog - car.prog;
    const gapUnits = (gapSamples / track.n) * track.length;
    const g = clamp(gapUnits, -RUBBER_WINDOW, RUBBER_WINDOW);
    const adj = g >= 0
      ? (g / RUBBER_WINDOW) * RUBBER_BEHIND
      : (g / RUBBER_WINDOW) * -RUBBER_AHEAD;
    target += adj;
  }
  target = Math.min(target, def.topSpeed + 60);
  brain.target = target;
  const throttle = speed < target;
  const brake = speed > target * 1.06;
  return { throttle, brake, steer, hand: false };
}

// Autopilot for the player car during tests and screenshot staging: same
// brain, no rubber band (the player IS the reference).
export function autopilot(car, track, dt, skill) {
  if (!car._autoBrain) car._autoBrain = makeBrain(car, skill ?? 0.82, 0);
  return driveBrain(car._autoBrain, track, dt, null, track.length);
}
