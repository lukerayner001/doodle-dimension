// Pen-on-paper sounds, made in code (no audio files):
// a tap when the pen goes down, a scratch while it moves (louder/brighter when faster),
// and a little lift when it comes up. Each hand's sound comes from where the brush is.

let ctx = null;
let master = null;
let noise = null;

function makeNoise(c) {
  // 2 s of grainy noise: mostly soft hiss with occasional little crackles (paper grain)
  const len = c.sampleRate * 2;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  let grain = 0;
  for (let i = 0; i < len; i++) {
    if (Math.random() < 0.004) grain = 1;
    grain *= 0.985;
    d[i] = (Math.random() * 2 - 1) * (0.35 + grain * 0.9);
  }
  return buf;
}

// browsers only allow sound after a tap/click, so start on the first one (e.g. Enter VR)
export function unlockAudio() {
  const go = () => {
    try {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        master = ctx.createGain();
        master.gain.value = 1.3;
        master.connect(ctx.destination);
        noise = makeNoise(ctx);
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch {}
  };
  window.addEventListener('pointerdown', go, true);
  window.addEventListener('click', go, true);
  window.addEventListener('keydown', go, true);
}

// for testing: lets a test record what the sounds sound like
window.__soundDebug = { get ctx() { return ctx; }, get master() { return master; } };

class Hand {
  constructor() {
    this.ready = false;
  }
  build() {
    if (this.ready || !ctx) return;
    this.panner = ctx.createPanner();
    this.panner.panningModel = 'HRTF';
    this.panner.distanceModel = 'inverse';
    this.panner.refDistance = 0.4;
    this.panner.connect(master);

    // continuous scratch: looping noise -> two band-pass filters -> volume
    this.src = ctx.createBufferSource();
    this.src.buffer = noise;
    this.src.loop = true;
    this.bp = ctx.createBiquadFilter();
    this.bp.type = 'bandpass';
    this.bp.Q.value = 0.9;
    this.bp.frequency.value = 3000;
    this.hi = ctx.createBiquadFilter();
    this.hi.type = 'highpass';
    this.hi.frequency.value = 600;
    this.vol = ctx.createGain();
    this.vol.gain.value = 0;
    this.src.connect(this.hi).connect(this.bp).connect(this.vol).connect(this.panner);
    this.src.start(0, Math.random() * 1.5);
    this.ready = true;
  }
}

export class DrawSound {
  constructor() {
    this.hands = [new Hand(), new Hand()];
    window.__drawSound = this; // for testing
  }

  // brush size index 0..3: thin = pencil (bright), thick = marker (softer, lower)
  tone(sizeIdx) {
    return [4200, 3200, 2300, 1600][sizeIdx] || 3000;
  }

  // one-off noise burst (pen down / pen up)
  burst(hand, { dur, freq, q, gain, type = 'bandpass' }) {
    if (!ctx || ctx.state !== 'running') return;
    const h = this.hands[hand];
    h.build();
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(h.panner);
    s.start(t, Math.random() * 1.5, dur + 0.05);
  }

  down(hand, sizeIdx) {
    // soft "tap" of the pen meeting the paper: a low thud plus a tiny click
    this.burst(hand, { dur: 0.06, freq: 900, q: 0.7, gain: 0.55, type: 'lowpass' });
    this.burst(hand, { dur: 0.025, freq: this.tone(sizeIdx) + 800, q: 1.2, gain: 0.25 });
  }

  up(hand, sizeIdx) {
    // quick light "flick" as the pen lifts off
    this.burst(hand, { dur: 0.045, freq: this.tone(sizeIdx) + 1500, q: 1.5, gain: 0.18 });
    this.stopScratch(hand);
  }

  // call every frame while the pen is down: speed in metres/second
  scratch(hand, speed, sizeIdx) {
    if (!ctx || ctx.state !== 'running') return;
    const h = this.hands[hand];
    h.build();
    const t = ctx.currentTime;
    const s = Math.min(speed / 0.8, 1); // 0..1
    const loud = s < 0.03 ? 0 : Math.pow(s, 0.7) * (0.55 - sizeIdx * 0.05);
    h.vol.gain.setTargetAtTime(loud, t, 0.03);
    h.bp.frequency.setTargetAtTime(this.tone(sizeIdx) + s * 1800, t, 0.05);
  }

  stopScratch(hand) {
    const h = this.hands[hand];
    if (h.ready) h.vol.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  }

  // where the brush tip and your head are, so each sound comes from your hand
  place(hand, p) {
    const h = this.hands[hand];
    if (!h.ready) return;
    const t = ctx.currentTime;
    if (h.panner.positionX) {
      h.panner.positionX.setTargetAtTime(p.x, t, 0.01);
      h.panner.positionY.setTargetAtTime(p.y, t, 0.01);
      h.panner.positionZ.setTargetAtTime(p.z, t, 0.01);
    } else h.panner.setPosition(p.x, p.y, p.z);
  }

  listener(pos, fwd, up) {
    if (!ctx) return;
    const l = ctx.listener;
    if (l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setTargetAtTime(pos.x, t, 0.01);
      l.positionY.setTargetAtTime(pos.y, t, 0.01);
      l.positionZ.setTargetAtTime(pos.z, t, 0.01);
      l.forwardX.setTargetAtTime(fwd.x, t, 0.01);
      l.forwardY.setTargetAtTime(fwd.y, t, 0.01);
      l.forwardZ.setTargetAtTime(fwd.z, t, 0.01);
      l.upX.setTargetAtTime(up.x, t, 0.01);
      l.upY.setTargetAtTime(up.y, t, 0.01);
      l.upZ.setTargetAtTime(up.z, t, 0.01);
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
  }
}
