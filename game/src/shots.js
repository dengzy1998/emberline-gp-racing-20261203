// Screenshot staging (?shot=...): drive the sim to a photogenic frozen
// moment, then stop updating so the render loop holds the frame. A full
// race is ~53s, so the play shot stages at ~12s of race time — lap 1,
// pack still bunched at the hairpin — with the last 2.5s handbraked for
// real drift smoke and tyre marks. The finish shot loops until the finish
// screen appears (cap 600s of sim time).
import { SCREEN_FINISH, SCREEN_RACE, startRace, update } from './world.js';
import { autopilot } from './rivals.js';

const DT = 1 / 60;

function toRace(world) {
  let guard = 0;
  while (world.screen !== SCREEN_RACE && guard++ < 600) {
    update(world, null, DT);
  }
}

function runRaceSeconds(world, seconds, handAtEnd) {
  // Drive the player with the autopilot; optionally hold the handbrake for
  // the final `handAtEnd` seconds for visible drift smoke and tyre marks.
  let guard = 0;
  const totalSteps = Math.round(seconds / DT);
  for (let step = 0; step < totalSteps && guard++ < 20000; step++) {
    const hand = handAtEnd != null && step >= totalSteps - Math.round(handAtEnd / DT);
    let drive = autopilot(world.player, world.track, DT, 0.82);
    if (hand) drive = { ...drive, hand: true };
    update(world, null, DT, drive);
    if (world.screen === SCREEN_FINISH) break;
  }
}

export function stageShot(world, shot, seed) {
  world.seed = seed ?? 1;
  world.autopilot = true;
  if (shot === 'title') {
    return;
  }
  if (shot === 'start') {
    world.sel = { mode: 'gp', carId: 'comet', trackId: 'ember' };
    startRace(world);
    // Park the countdown with the second lamp lit: grid + lights.
    let guard = 0;
    while (world.countT < 1.35 && guard++ < 600) update(world, null, DT);
    world.frozen = true;
    return;
  }
  if (shot === 'play') {
    world.sel = { mode: 'gp', carId: 'comet', trackId: 'ember' };
    startRace(world);
    toRace(world);
    runRaceSeconds(world, 12, 2.5);
    world.frozen = true;
    return;
  }
  if (shot === 'finish' || shot === 'end') {
    world.sel = { mode: 'gp', carId: 'comet', trackId: 'ember' };
    startRace(world);
    toRace(world);
    // Loop until the results screen (cap 600s of sim time).
    let sim = 0;
    while (world.screen !== SCREEN_FINISH && sim < 600) {
      const drive = autopilot(world.player, world.track, DT, 0.82);
      update(world, null, DT, drive);
      sim += DT;
    }
    world.frozen = true;
    return;
  }
}
