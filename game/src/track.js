// Track geometry: a closed Catmull-Rom loop sampled into ~720 points, with
// gates, boost pads, curvature and grid slots derived from the samples.
// No DOM here — the probe script imports this in plain Node.
import { GATE_COUNT, HALF_WIDTH } from './config.js';
import { clamp, wrapIndex } from './random.js';

const SUBDIV = 60; // samples per control-point segment

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Build the sampled centreline for a track definition from config.js.
// Returns plain arrays plus derived tables; `n` is the sample count.
export function buildTrack(def) {
  const pts = def.points.map(([x, y]) => [x * def.scale, y * def.scale]);
  const m = pts.length;
  const n = m * SUBDIV;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  let k = 0;
  for (let i = 0; i < m; i++) {
    const p0 = pts[(i - 1 + m) % m];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % m];
    const p3 = pts[(i + 2) % m];
    for (let j = 0; j < SUBDIV; j++) {
      const [x, y] = catmull(p0, p1, p2, p3, j / SUBDIV);
      xs[k] = x;
      ys[k] = y;
      k++;
    }
  }
  // Cumulative arc length and per-sample tangents.
  const cum = new Float64Array(n + 1);
  const tx = new Float64Array(n);
  const ty = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = xs[j] - xs[i];
    const dy = ys[j] - ys[i];
    cum[i + 1] = cum[i] + Math.hypot(dx, dy);
  }
  const length = cum[n];
  for (let i = 0; i < n; i++) {
    const a = wrapIndex(i - 2, n);
    const b = wrapIndex(i + 2, n);
    let dx = xs[b] - xs[a];
    let dy = ys[b] - ys[a];
    const len = Math.hypot(dx, dy) || 1;
    tx[i] = dx / len;
    ty[i] = dy / len;
  }
  // Curvature from the turn of the tangent, smoothed over a small window so
  // a single noisy sample cannot fake a hairpin. Units: 1 / world unit.
  const curv = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a0 = Math.atan2(ty[wrapIndex(i - 3, n)], tx[wrapIndex(i - 3, n)]);
    const a1 = Math.atan2(ty[wrapIndex(i + 3, n)], tx[wrapIndex(i + 3, n)]);
    let d = a1 - a0;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    // Arc between the two tangent samples: 6 sample steps along the loop.
    const arc = Math.max(1, (6 * length) / n);
    curv[i] = Math.abs(d) / arc;
  }
  // Smooth curvature once more (3-tap) so cornerSpeed() is stable.
  const smooth = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    smooth[i] = (curv[wrapIndex(i - 1, n)] + curv[i] * 2 + curv[wrapIndex(i + 1, n)]) / 4;
  }
  // Gates: 8 evenly spaced by arc length, gate 0 on the start line.
  const gates = [];
  for (let g = 0; g < GATE_COUNT; g++) {
    gates.push(Math.floor((g * n) / GATE_COUNT));
  }
  // Boost pads: lap fractions -> nearest sample + world pose.
  const pads = def.pads.map((frac) => {
    const idx = Math.floor(frac * n) % n;
    return { frac, idx, x: xs[idx], y: ys[idx], angle: Math.atan2(ty[idx], tx[idx]) };
  });
  // Bounds for the camera / minimap.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    if (xs[i] < minX) minX = xs[i];
    if (xs[i] > maxX) maxX = xs[i];
    if (ys[i] < minY) minY = ys[i];
    if (ys[i] > maxY) maxY = ys[i];
  }
  return {
    def, n, xs, ys, cum, tx, ty, curv: smooth, length,
    gates, pads, halfWidth: HALF_WIDTH,
    bounds: { minX, minY, maxX, maxY },
  };
}

// Interpolated centreline pose at a fractional sample index (wraps).
export function sampleAt(track, fi) {
  const n = track.n;
  const i = Math.floor(fi);
  const f = fi - i;
  const a = wrapIndex(i, n);
  const b = wrapIndex(i + 1, n);
  const x = track.xs[a] + (track.xs[b] - track.xs[a]) * f;
  const y = track.ys[a] + (track.ys[b] - track.ys[a]) * f;
  const angle = Math.atan2(
    track.ty[a] + (track.ty[b] - track.ty[a]) * f,
    track.tx[a] + (track.tx[b] - track.tx[a]) * f,
  );
  const curv = track.curv[a] + (track.curv[b] - track.curv[a]) * f;
  return { x, y, angle, curv, idx: a };
}

// Nearest centreline sample to (x, y), searching a window around a hint
// index (the car's last known sample) so it stays O(1) per step. Falls back
// to a full scan when the hint is stale (first call, teleports).
export function nearestSample(track, x, y, hint) {
  const n = track.n;
  let best = -1;
  let bestD = Infinity;
  const scan = (from, to) => {
    for (let i = from; i < to; i++) {
      const idx = wrapIndex(i, n);
      const dx = track.xs[idx] - x;
      const dy = track.ys[idx] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = idx; }
    }
  };
  if (hint == null || hint < 0) {
    scan(0, n);
  } else {
    scan(hint - 48, hint + 48);
    // If the best hit sits on the window edge, the hint was wrong: rescan.
    if (Math.abs(best - wrapIndex(hint, n)) >= 46) {
      bestD = Infinity;
      scan(0, n);
    }
  }
  const dx = x - track.xs[best];
  const dy = y - track.ys[best];
  // Signed lateral offset: positive = left of the driving direction.
  const lat = dx * -track.ty[best] + dy * track.tx[best];
  return { idx: best, dist: Math.sqrt(bestD), lat, along: best / n };
}

// Target speed through the bend at fractional sample fi: physics says
// v = sqrt(LAT_A / curvature), capped at the car's top speed and floored so
// even a hairpin never asks for a crawl. The AI brakes toward this; a
// player who brakes early wins time, one who does not slides wide.
export function cornerSpeed(track, fi, topSpeed, latA) {
  const { curv } = sampleAt(track, fi);
  const v = Math.sqrt(latA / Math.max(curv, 0.00012));
  return clamp(v, topSpeed * 0.3, topSpeed);
}

// Grid pose for slot 0..4. The grid sits BEHIND the start line (sample 0),
// so the first line crossing only arms the lap timer — it is not a lap.
// Two rows: slots 0/1 front row, 2/3 second row, 4 third row; left/right
// stagger keeps the cars from touching at the start.
export function gridPose(track, slot) {
  const n = track.n;
  const row = Math.floor(slot / 2);
  const side = slot % 2 === 0 ? -1 : 1;
  // Rows 52 apart: the cars are ~51 long at v2.1 scale, so a row gap of 52
  // keeps the 8-car grid from overlapping nose-to-tail at the start.
  const back = 46 + row * 52;
  const idx = wrapIndex(-back, n);
  const s = sampleAt(track, idx);
  const nx = -Math.sin(s.angle);
  const ny = Math.cos(s.angle);
  const latOff = side * 34;
  return {
    x: s.x + nx * latOff,
    y: s.y + ny * latOff,
    angle: s.angle,
    sample: idx,
  };
}

// Deterministic scenery: trees scattered off the asphalt, grandstand blocks
// along the main straight (near sample 0). Positions are fixed per track so
// screenshots are reproducible; the renderer only draws the ones on screen.
export function sceneryFor(track, seed) {
  const trees = [];
  const rng = (typeof seed === 'function') ? seed : null;
  let s = seed >>> 0 || 1;
  const next = () => {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rand = rng || next;
  for (let i = 0; i < 260; i++) {
    const idx = Math.floor(rand() * track.n);
    const side = rand() < 0.5 ? -1 : 1;
    const off = track.halfWidth + 60 + rand() * 420;
    const x = track.xs[idx] + -track.ty[idx] * side * off;
    const y = track.ys[idx] + track.tx[idx] * side * off;
    trees.push({ x, y, r: 14 + rand() * 16, shade: rand() });
  }
  // Grandstands: 3 blocks on the outside of the main straight.
  const stands = [];
  for (let b = 0; b < 3; b++) {
    const idx = wrapIndex(Math.floor(track.n * 0.02) + b * 26, track.n);
    const x = track.xs[idx] + -track.ty[idx] * -(track.halfWidth + 150);
    const y = track.ys[idx] + track.tx[idx] * -(track.halfWidth + 150);
    stands.push({ x, y, angle: Math.atan2(track.ty[idx], track.tx[idx]), w: 190, h: 64 });
  }
  return { trees, stands };
}
