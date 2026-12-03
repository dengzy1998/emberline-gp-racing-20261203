// Screenshot staging (?shot=...): drive the sim to a photogenic frozen
// moment, then stop updating so the render loop holds the frame. A full
// race is ~53s, so the play shot stages at ~8s of race time — lap 1,
// pack still bunched in the S-curves — with the last 3.0s handbraked for
// real drift smoke and tyre marks, camera pulled back so all 8 cars read
// in one frame. The finish shot loops until the finish
// screen appears (cap 600s of sim time).
import { SCREEN_FINISH, SCREEN_RACE, backToTitle, startRace, update } from './world.js';
import { autopilot } from './rivals.js';

const DT = 1 / 60;

function toRace(world) {
  let guard = 0;
  while (world.screen !== SCREEN_RACE && guard++ < 600) {
    update(world, null, DT);
  }
}

function runRaceSeconds(world, seconds, handAtEnd, nitroAtEnd) {
  // Drive the player with the autopilot; optionally hold the handbrake for
  // the final `handAtEnd` seconds for visible drift smoke and tyre marks,
  // and hold SHIFT (nitro) for the final `nitroAtEnd` seconds for a real
  // boost flame and a charged nitro bar in the frame.
  let guard = 0;
  const totalSteps = Math.round(seconds / DT);
  for (let step = 0; step < totalSteps && guard++ < 20000; step++) {
    const hand = handAtEnd != null && step >= totalSteps - Math.round(handAtEnd / DT);
    const nitro = nitroAtEnd != null && step >= totalSteps - Math.round(nitroAtEnd / DT);
    let drive = autopilot(world.player, world.track, DT, 0.82);
    if (hand) drive = { ...drive, hand: true };
    if (nitro) drive = { ...drive, nitro: true };
    update(world, null, DT, drive);
    if (world.screen === SCREEN_FINISH) break;
  }
}

export function stageShot(world, shot, seed) {
  world.seed = seed ?? 1;
  world.autopilot = true;
  if (shot === 'title') {
    // v2: title over the SERPENT COAST circuit (track 2). The world's
    // track comes from the build, not the selection, so rebuild via
    // startRace and park back on the title screen: the menu still shows
    // all 3 track cards, and the backdrop pan is now the second track.
    world.sel = { mode: 'gp', carId: 'comet', trackId: 'serpent' };
    startRace(world);
    backToTitle(world);
    world.frozen = true;
    return;
  }
  if (shot === 'start') {
    world.sel = { mode: 'gp', carId: 'comet', trackId: 'ember' };
    startRace(world);
    // Park the countdown with the second lamp lit: grid + lights. Camera
    // pulled back (camScale 0.58) so the 8-car grid spreads past the lamps.
    let guard = 0;
    while (world.countT < 1.35 && guard++ < 600) update(world, null, DT);
    world.camScale = 0.58;
    world.frozen = true;
    return;
  }
  if (shot === 'play') {
    // v2.1: SERPENT COAST (track 2) at ~8s — lap 1, S-curves, pack still
    // bunched — with the last 3.0s handbraked for real drift smoke and tyre
    // marks and the last 1.0s on nitro for a real boost flame. The camera
    // pulls back (camScale 0.68) so the frozen frame shows the whole
    // mid-pack battle, not a strung-out field. The start and finish shots
    // stay on EMBER LOOP (track 1), so the 4-frame set shows real gameplay
    // from 2 of the 3 tracks while keeping the full race-loop evidence
    // (grid, laps, sector splits, results, car select).
    world.sel = { mode: 'gp', carId: 'comet', trackId: 'serpent' };
    startRace(world);
    toRace(world);
    runRaceSeconds(world, 8, 3.0, 1.0);
    world.camScale = 0.68;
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
