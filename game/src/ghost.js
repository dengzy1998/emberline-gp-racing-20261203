// Best-lap ghost: records the player's pose every step of the lap being
// driven (`current`) and keeps the best lap's frames apart in `frames`.
// Only a lap that beats the best replaces `frames` — starting the next lap
// clears `current` but never touches the stored best.
export function makeGhost() {
  return { frames: [], current: [], bestMs: null, active: false };
}

export function ghostBeginLap(ghost) {
  ghost.current = [];
  ghost.active = true;
}

export function ghostRecord(ghost, car, t) {
  if (!ghost.active) return;
  ghost.current.push({ t, x: car.x, y: car.y, angle: car.angle });
}

// A lap just finished in lapMs. Returns true when it is the new best.
export function ghostCommitLap(ghost, lapMs) {
  ghost.active = false;
  if (lapMs == null || !isFinite(lapMs) || lapMs <= 0) return false;
  if (ghost.bestMs != null && lapMs >= ghost.bestMs) return false;
  ghost.bestMs = lapMs;
  ghost.frames = ghost.current;
  ghost.current = [];
  return true;
}

// Ghost pose at lap-time t (seconds into the lap): interpolate between the
// recorded frames. Returns null when there is no best lap yet.
export function ghostPose(ghost, t) {
  const f = ghost.frames;
  if (!f || f.length < 2) return null;
  if (t <= f[0].t) return f[0];
  const last = f[f.length - 1];
  if (t >= last.t) return last;
  // Binary search for the frame just before t.
  let lo = 0;
  let hi = f.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (f[mid].t <= t) lo = mid; else hi = mid;
  }
  const a = f[lo];
  const b = f[hi];
  const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
  let da = b.angle - a.angle;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  return {
    x: a.x + (b.x - a.x) * k,
    y: a.y + (b.y - a.y) * k,
    angle: a.angle + da * k,
  };
}
