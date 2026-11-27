// Tiny synthesized sound effects (no audio files). iOS requires a user
// gesture before audio can play, so call unlock() from a tap handler.
let ctx = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem('hollow-orbit-muted') === '1'; } catch (_) { /* ignore */ }

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem('hollow-orbit-muted', m ? '1' : '0'); } catch (_) { /* ignore */ }
  if (master) master.gain.value = m ? 0 : 0.5;
}

function tone(freq, dur, { type = 'sine', vol = 0.2, slide = 0, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}

function noise(dur, { vol = 0.15, freq = 1800, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const filter = ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = 0.8;
  const gain = ctx.createGain(); gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

export const sfx = {
  introCruise: () => { tone(110,.6,{vol:.035,slide:24});tone(220,.5,{vol:.025,delay:.1}); },
  introFailure: () => { noise(.24,{vol:.13,freq:850});tone(105,.55,{type:'triangle',vol:.10,slide:-65});tone(480,.22,{type:'square',vol:.045,delay:.27}); },
  introRadio: () => { noise(.21,{vol:.08,freq:2900});tone(670,.10,{type:'triangle',vol:.055,delay:.22});noise(.32,{vol:.045,freq:1800,delay:.28}); },
  introImpact: () => { noise(.55,{vol:.16,freq:340});tone(66,.60,{type:'triangle',vol:.16,slide:-30});noise(.27,{vol:.08,freq:1300,delay:.13}); },
  introAftermath: () => { tone(180,.40,{vol:.035,slide:-30});tone(640,.12,{vol:.045,delay:.4}); },
  tap: () => tone(660, 0.05, { type: 'triangle', vol: 0.06 }),
  step: () => tone(120, 0.04, { type: 'sine', vol: 0.03 }),
  work: () => noise(0.08, { vol: 0.07, freq: 2600 }),
  gain: () => { tone(880, 0.08, { type: 'triangle', vol: 0.12 }); tone(1320, 0.12, { type: 'triangle', vol: 0.1, delay: 0.06 }); },
  part: () => { tone(520, 0.08, { type: 'square', vol: 0.05 }); tone(780, 0.14, { type: 'triangle', vol: 0.1, delay: 0.07 }); },
  drone: () => { tone(988, 0.06, { type: 'sine', vol: 0.05 }); tone(1318, 0.08, { type: 'sine', vol: 0.04, delay: 0.05 }); },
  zap: () => { noise(0.07, { vol: 0.06, freq: 4200 }); tone(1600, 0.06, { type: 'square', vol: 0.03, slide: -900 }); },
  alarm: () => { [0, 0.35, 0.7].forEach(d => tone(440, 0.25, { type: 'square', vol: 0.06, slide: -120, delay: d })); },
  error: () => tone(180, 0.18, { type: 'sawtooth', vol: 0.06, slide: -60 }),
  door: () => { noise(0.5, { vol: 0.12, freq: 500 }); tone(90, 0.5, { type: 'sine', vol: 0.12, slide: 40 }); },
  restore: () => { [523, 659, 784].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.12, delay: i * 0.08 })); },
  power: () => { tone(60, 1.2, { type: 'sawtooth', vol: 0.08, slide: 160 }); [392, 523, 659, 1046].forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.11, delay: 0.35 + i * 0.1 })); },
  complete: () => { [392, 494, 587, 784, 988].forEach((f, i) => tone(f, 0.5, { type: 'sine', vol: 0.12, delay: i * 0.16 })); },
};
