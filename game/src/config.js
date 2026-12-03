// EMBERLINE GP — tuning, cars, tracks.
// Plain data + tiny helpers. No DOM, no network. Speeds are world units/s;
// the speedometer shows km/h = units * 0.35.

export const VIEW_W = 1280;
export const VIEW_H = 720;
export const LAPS = 3;
export const GATE_COUNT = 8;
export const RIVAL_COUNT = 7;
export const HALF_WIDTH = 78;
export const RUNOFF = 46;
export const BOOST_TOP = 260; // extra top speed while a boost pad is active
export const BOOST_TIME = 1.6; // seconds of boost per pad
export const OFFTRACK_ACCEL = 0.45; // accel multiplier off the asphalt
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4]; // GP points by finishing place (8-car field)
export const KMH = 0.35; // world units/s -> km/h on the speedometer

// How hard a car can corner: target speed through a bend of curvature k is
// min(top, sqrt(LAT_A / k)). Tuned so hairpins sit near 0.38x top speed and
// medium bends near 0.75x. See track.js cornerSpeed().
export const LAT_A = 150;

// Rubber band: rivals gain up to +55 top speed when behind the player and
// lose up to -45 when ahead, inside a 420-unit window along the track.
export const RUBBER_BEHIND = 55;
export const RUBBER_AHEAD = -45;
export const RUBBER_WINDOW = 420;

// The countdown: one lamp per second, then GO.
export const COUNT_LIGHTS = 3;
export const COUNT_STEP = 0.9;

// A car definition. Named fields on purpose: every car is a dict, never a
// positional list, so a rival list can never silently drop a field.
export const CARS = {
  comet: {
    id: 'comet', name: 'COMET GT', blurb: 'Balanced coupe — easy to drive fast',
    color: '#ffcf3f', accent: '#8a6d00', body: 'coupe',
    topSpeed: 620, accel: 430, grip: 1.0, steer: 2.9,
  },
  falcon: {
    id: 'falcon', name: 'FALCON R', blurb: 'Open-wheel rocket — fastest, twitchiest',
    color: '#ff5a4e', accent: '#7d150e', body: 'formula',
    topSpeed: 705, accel: 365, grip: 0.82, steer: 3.2,
  },
  badger: {
    id: 'badger', name: 'BADGER X', blurb: 'Grippy hatch — brakes late, turns in',
    color: '#37c978', accent: '#0d5c31', body: 'hatch',
    topSpeed: 565, accel: 490, grip: 1.22, steer: 2.6,
  },
  orbit: {
    id: 'orbit', name: 'ORBIT S', blurb: 'AI rival — smooth violet tourer',
    color: '#b678f2', accent: '#4a2a7d', body: 'coupe',
    topSpeed: 600, accel: 410, grip: 0.95, steer: 2.9,
  },
  vanta: {
    id: 'vanta', name: 'VANTA GT', blurb: 'AI rival — silver all-rounder',
    color: '#9aa7b5', accent: '#3d4750', body: 'hatch',
    topSpeed: 590, accel: 440, grip: 1.05, steer: 2.8,
  },
  ember: {
    id: 'ember', name: 'EMBER X', blurb: 'AI rival — orange ember coupe',
    color: '#ff7a1a', accent: '#7d3a00', body: 'coupe',
    topSpeed: 610, accel: 420, grip: 1.0, steer: 2.9,
  },
  nova: {
    id: 'nova', name: 'NOVA S', blurb: 'AI rival — cyan open-wheeler',
    color: '#22d3ee', accent: '#0b5a6b', body: 'formula',
    topSpeed: 680, accel: 380, grip: 0.9, steer: 3.1,
  },
  rush: {
    id: 'rush', name: 'RUSH GT', blurb: 'AI rival — pink grippy hatch',
    color: '#ff4d8d', accent: '#7d1038', body: 'hatch',
    topSpeed: 580, accel: 460, grip: 1.12, steer: 2.7,
  },
};

export const PLAYER_CAR_IDS = ['comet', 'falcon', 'badger'];

// Exactly RIVAL_COUNT rivals: every car except the player's. With eight car
// defs this always yields seven — never build the list by hand.
export function rivalCarIds(playerId) {
  return Object.keys(CARS).filter((id) => id !== playerId);
}

export function fmtTime(ms) {
  if (ms == null || !isFinite(ms)) return '--:--.---';
  const total = Math.max(0, Math.round(ms));
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const r = total % 1000;
  return `${m}:${String(s).padStart(2, '0')}.${String(r).padStart(3, '0')}`;
}

export function kmh(unitsPerSec) {
  return Math.round(Math.abs(unitsPerSec) * KMH);
}

// ---------------------------------------------------------------- tracks --
// Control points are [x, y] in world units, y down. The loop runs through
// them in order (Catmull-Rom, closed). 12 points x 60 subdivisions = 720
// centreline samples. `scale` stretches the whole loop so the lap length
// lands near the par length; measure with the probe, then set it.
// pads: lap fractions where the two boost pads sit.
// hairpinFrac: lap fraction of the signature corner (for the cover shot).

export const TRACKS = {
  ember: {
    id: 'ember', name: 'EMBER LOOP', blurb: 'Fast sweepers, one nasty hairpin',
    par: 'par lap ~18s', scale: 0.652, pads: [0.22, 0.68], hairpinFrac: 0.86,
    points: [
      [420, 1750], [1150, 2080], [2100, 2100], [2950, 1950],
      [3350, 1500], [3300, 950], [2850, 560], [2000, 430],
      [1150, 470], [640, 640], [480, 1050], [700, 1450],
    ],
  },
  serpent: {
    id: 'serpent', name: 'SERPENT COAST', blurb: 'Flowing S-curves, no rest',
    par: 'par lap ~21s', scale: 0.944, pads: [0.3, 0.74], hairpinFrac: 0.5,
    points: [
      [400, 1200], [900, 780], [1500, 960], [1950, 580],
      [2550, 760], [2950, 1120], [2700, 1620], [2100, 1780],
      [1580, 1520], [1080, 1780], [680, 1620], [430, 1400],
    ],
  },
  clover: {
    id: 'clover', name: 'CLOVER BOWL', blurb: 'Four lobes, tight 270-degree turns',
    par: 'par lap ~21s', scale: 1.412, pads: [0.18, 0.62], hairpinFrac: 0.38,
    // Four-lobed ring: radius 560 + 300*cos(2*angle) around (1700, 1150),
    // sampled every 30 degrees. Valleys between lobes are the tight turns.
    points: [
      [2560, 1150], [2315, 1505], [1905, 1505], [1700, 1410],
      [1495, 1505], [1085, 1505], [840, 1150], [1085, 795],
      [1495, 795], [1700, 890], [1905, 795], [2315, 795],
    ],
  },
};

export const TRACK_IDS = ['ember', 'serpent', 'clover'];

export const MODES = {
  gp: { id: 'gp', name: 'GRAND PRIX', blurb: '3 laps vs 7 rivals — points for places' },
  trial: { id: 'trial', name: 'TIME TRIAL', blurb: '3 laps solo vs your best-lap ghost' },
};
