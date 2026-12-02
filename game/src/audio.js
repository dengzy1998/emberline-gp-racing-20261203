// Synthesized sound: no audio files, everything is WebAudio oscillators
// and filtered noise, built lazily on the first user gesture (browsers block
// audio before one). Mute (M) silences the master gain.
export function makeAudio() {
  const audio = {
    ctx: null, master: null, engineOsc: null, engineOsc2: null,
    engineGain: null, engineFilter: null, noiseSrc: null, noiseGain: null,
    muted: false, started: false,
  };
  return audio;
}

function ensureCtx(audio) {
  if (audio.ctx) return true;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    audio.ctx = new AC();
    audio.master = audio.ctx.createGain();
    audio.master.gain.value = audio.muted ? 0 : 0.5;
    audio.master.connect(audio.ctx.destination);
    // Engine: two detuned saws through a low-pass, pitch follows speed.
    audio.engineOsc = audio.ctx.createOscillator();
    audio.engineOsc.type = 'sawtooth';
    audio.engineOsc.frequency.value = 55;
    audio.engineOsc2 = audio.ctx.createOscillator();
    audio.engineOsc2.type = 'square';
    audio.engineOsc2.frequency.value = 28;
    audio.engineFilter = audio.ctx.createBiquadFilter();
    audio.engineFilter.type = 'lowpass';
    audio.engineFilter.frequency.value = 700;
    audio.engineGain = audio.ctx.createGain();
    audio.engineGain.gain.value = 0;
    audio.engineOsc.connect(audio.engineFilter);
    audio.engineOsc2.connect(audio.engineFilter);
    audio.engineFilter.connect(audio.engineGain);
    audio.engineGain.connect(audio.master);
    audio.engineOsc.start();
    audio.engineOsc2.start();
    // Skid: looped white noise through a band-pass, gain follows drifting.
    const len = audio.ctx.sampleRate;
    const buf = audio.ctx.createBuffer(1, len, audio.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    audio.noiseSrc = audio.ctx.createBufferSource();
    audio.noiseSrc.buffer = buf;
    audio.noiseSrc.loop = true;
    const bp = audio.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.8;
    audio.noiseGain = audio.ctx.createGain();
    audio.noiseGain.gain.value = 0;
    audio.noiseSrc.connect(bp);
    bp.connect(audio.noiseGain);
    audio.noiseGain.connect(audio.master);
    audio.noiseSrc.start();
    audio.started = true;
    return true;
  } catch (err) {
    return false;
  }
}

export function audioUnlock(audio) {
  if (!ensureCtx(audio)) return;
  if (audio.ctx.state === 'suspended') audio.ctx.resume();
}

export function audioSetMuted(audio, muted) {
  audio.muted = muted;
  if (audio.master) audio.master.gain.value = muted ? 0 : 0.5;
}

// Called every frame while racing: engine pitch from speed, skid from drift.
export function audioEngine(audio, speedFrac, drifting, racing) {
  if (!audio.ctx || !audio.started) return;
  const t = audio.ctx.currentTime;
  const target = racing ? 0.05 + speedFrac * 0.06 : 0;
  audio.engineGain.gain.setTargetAtTime(target, t, 0.08);
  const freq = 52 + speedFrac * 165;
  audio.engineOsc.frequency.setTargetAtTime(freq, t, 0.06);
  audio.engineOsc2.frequency.setTargetAtTime(freq * 0.5, t, 0.06);
  audio.engineFilter.frequency.setTargetAtTime(500 + speedFrac * 1500, t, 0.1);
  audio.noiseGain.gain.setTargetAtTime(drifting && racing ? 0.05 : 0, t, 0.05);
}

function beep(audio, freq, dur, when, type) {
  if (!audio.ctx || !audio.started) return;
  const t = audio.ctx.currentTime + (when || 0);
  const o = audio.ctx.createOscillator();
  const g = audio.ctx.createGain();
  o.type = type || 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.22, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g);
  g.connect(audio.master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export function audioCountdown(audio, light) {
  audioUnlock(audio);
  beep(audio, light >= 3 ? 880 : 440, 0.22, 0);
}

export function audioGo(audio) {
  audioUnlock(audio);
  beep(audio, 880, 0.5, 0, 'square');
}

export function audioBoost(audio) {
  audioUnlock(audio);
  if (!audio.ctx || !audio.started) return;
  const t = audio.ctx.currentTime;
  const o = audio.ctx.createOscillator();
  const g = audio.ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(220, t);
  o.frequency.exponentialRampToValueAtTime(880, t + 0.45);
  g.gain.setValueAtTime(0.16, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  o.connect(g);
  g.connect(audio.master);
  o.start(t);
  o.stop(t + 0.55);
}

export function audioFanfare(audio) {
  audioUnlock(audio);
  if (!audio.ctx || !audio.started) return;
  const notes = [523, 659, 784, 1047, 784, 1047];
  notes.forEach((f, i) => beep(audio, f, 0.34, i * 0.14, 'triangle'));
}

export function audioGateMiss(audio) {
  audioUnlock(audio);
  beep(audio, 180, 0.3, 0, 'square');
}
