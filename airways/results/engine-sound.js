// Jet engine sound: spatial (left/right), take-off spool-up, reverse thrust on landing.
// Deep and bassy — no high-frequency hiss.
(() => {
  const layout = document.querySelector('.study-session-layout');
  const icon = document.getElementById('play-icon');
  if (!layout || !icon || window.StudyQEngineSound) return;
  window.StudyQEngineSound = true;

  const KEY = 'studyq.airways.engine-sound';
  const VOLUME = 0.32;
  let muted = false;
  try { muted = localStorage.getItem(KEY) === 'off'; } catch {}
  const running = () => Boolean(icon.querySelector('rect'));
  const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
  const smooth = x => { const t = clamp(x); return t * t * (3 - 2 * t); };

  let context, master, tone, distance, stereo, panner;
  let rumble, sub, air, airFilter, roar, cabin;
  let humA, humB, humGain;
  let throttleSmoothed = 0.2;
  let boomGain, boomFilter;

  function build() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0;

    tone = context.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 780;
    tone.Q.value = 0.55;

    distance = context.createGain();
    distance.gain.value = 1;

    stereo = context.createStereoPanner ? context.createStereoPanner() : null;
    if (context.createPanner) {
      panner = context.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'linear';
      panner.refDistance = 1;
      panner.maxDistance = 10000;
      panner.rolloffFactor = 0;
      panner.coneInnerAngle = 360;
      if (panner.positionZ) panner.positionZ.value = -0.5;
      else if (panner.setPosition) panner.setPosition(0, 0, -0.5);
    }

    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 12;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.25;
    limiter.connect(context.destination);

    master.connect(tone).connect(distance);
    if (stereo && panner) {
      distance.connect(stereo).connect(panner).connect(limiter);
    } else if (stereo) {
      distance.connect(stereo).connect(limiter);
    } else if (panner) {
      distance.connect(panner).connect(limiter);
    } else {
      distance.connect(limiter);
    }

    // Brown noise. The end of the buffer is cross-faded into its start so the loop has no seam:
    // a hard seam is a click that repeats every few seconds.
    const length = context.sampleRate * 6;
    const fade = Math.floor(context.sampleRate * 1.5);
    const raw = new Float32Array(length + fade);
    let last = 0;
    for (let i = 0; i < raw.length; i += 1) {
      last = (last + 0.006 * (Math.random() * 2 - 1)) / 1.006;
      raw[i] = last * 2.4;
    }
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const samples = buffer.getChannelData(0);
    samples.set(raw.subarray(0, length));
    for (let i = 0; i < fade; i += 1) {
      const t = i / fade;
      samples[i] = raw[i] * t + raw[length + i] * (1 - t);
    }
    const noise = context.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const path = (source, type, frequency, q = 0.7) => {
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(master);
      return { filter, gain };
    };

    rumble = path(noise, 'lowpass', 130, 0.85).gain;
    sub = path(noise, 'lowpass', 48, 1.0).gain;
    ({ gain: air, filter: airFilter } = path(noise, 'bandpass', 240, 0.5));
    roar = path(noise, 'lowpass', 160, 0.75).gain;
    cabin = path(noise, 'lowpass', 180, 0.45).gain;
    noise.start();

    const makeHum = (freq, level) => {
      const osc = context.createOscillator();
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      filter.type = 'lowpass';
      filter.frequency.value = 160;
      gain.gain.value = level;
      osc.connect(filter).connect(gain).connect(master);
      osc.start();
      return { osc, gain };
    };
    ({ osc: humA, gain: humGain } = makeHum(46, 0.04));
    humB = makeHum(69, 0.025).osc;

    boomFilter = context.createBiquadFilter();
    boomFilter.type = 'lowpass';
    boomFilter.frequency.value = 90;
    boomGain = context.createGain();
    boomGain.gain.value = 0;
    boomFilter.connect(boomGain).connect(master);
  }

  function fireBoom(strength = 1) {
    if (!context) return;
    const now = context.currentTime;
    const len = Math.floor(context.sampleRate * 0.55);
    const buf = context.createBuffer(1, len, context.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i += 1) {
      const env = Math.exp(-i / (context.sampleRate * 0.22));
      last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04;
      data[i] = last * 4 * env;
    }
    const src = context.createBufferSource();
    src.buffer = buf;
    src.connect(boomFilter);
    boomGain.gain.cancelScheduledValues(now);
    boomGain.gain.setValueAtTime(0, now);
    boomGain.gain.linearRampToValueAtTime(0.85 * strength, now + 0.04);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    src.start(now);
    src.stop(now + 0.6);
  }

  function calm(d, f) {
    const climb = Math.max(1, f.dD - f.dLift);
    const cruise = Math.max(1, f.dE - f.dD);
    const settle = smooth((d - (f.dD - climb * 0.25)) / (climb * 0.25 + cruise * 0.1 + 1));
    const wake = smooth((d - (f.dE - cruise * 0.05)) / (cruise * 0.1 + (f.dTouch - f.dE) * 0.2 + 1));
    return settle * (1 - wake);
  }

  function stage(d, f) {
    if (d < f.dLift) {
      const u = d / Math.max(1, f.dLift);
      let t;
      if (u < 0.12) t = 0.12 + 0.18 * smooth(u / 0.12);
      else if (u < 0.55) t = 0.3 + 0.7 * smooth((u - 0.12) / 0.43);
      else t = 1;
      return { t, rev: 0, phase: 'takeoff' };
    }
    if (d < f.dD) {
      const u = (d - f.dLift) / Math.max(1, f.dD - f.dLift);
      return {
        t: u < 0.45 ? 1 - 0.22 * smooth(u / 0.45) : 0.78 - 0.22 * smooth((u - 0.45) / 0.55),
        rev: 0,
        phase: 'climb'
      };
    }
    if (d < f.dE) return { t: 0.5, rev: 0, phase: 'cruise' };
    if (d < f.dTouch) {
      const u = (d - f.dE) / Math.max(1, f.dTouch - f.dE);
      return {
        t: 0.5 - 0.32 * smooth(u / 0.3) + 0.18 * smooth((u - 0.65) / 0.35),
        rev: 0,
        phase: 'descent'
      };
    }
    const rollout = Math.max(1, f.end - f.dTouch);
    const u = (d - f.dTouch) / rollout;
    const rev = u < 0.12 ? smooth(u / 0.12) : 1 - smooth((u - 0.12) / 0.5);
    return { t: 0.18 + 0.62 * rev, rev: clamp(rev), phase: 'landing' };
  }

  let lastPhase = '';
  let lastDist = -1;
  let panSmoothed = 0;      // follows the plane's screen position without jumps
  let panApplied = null;
  let nearApplied = null;

  function place() {
    if (!context) return;
    const now = context.currentTime;
    const view = window.StudyQPlaneView?.();

    let near = 0.5;
    let c = 0.65;
    let t = 0.5;
    let rev = 0;
    let phase = 'cruise';
    let pan = 0;

    if (view && view.flight) {
      near = clamp((view.zoom - 3) / 10);
      c = calm(view.dist, view.flight);
      ({ t, rev, phase } = stage(view.dist, view.flight));
      pan = clamp(view.pan ?? 0, -1, 1);

      if (phase === 'takeoff' && lastDist >= 0 && lastDist < view.flight.dLift * 0.5 && view.dist >= view.flight.dLift * 0.5) {
        fireBoom(0.7);
      }
      if (phase === 'climb' && lastPhase === 'takeoff') {
        fireBoom(0.55);
      }
      if (phase === 'landing' && lastPhase !== 'landing') {
        fireBoom(1);
      }
      lastPhase = phase;
      lastDist = view.dist;
    }

    const attack = phase === 'takeoff' ? 0.12 : phase === 'landing' ? 0.18 : 0.55;
    throttleSmoothed += (t - throttleSmoothed) * Math.min(1, (1 / 10) / Math.max(0.05, attack));
    const ts = throttleSmoothed;

    // One-pole smoothing in JS plus slow time constants: raw per-frame map positions jump around, and
    // every jump makes the HRTF panner cross-fade between filters, which is heard as crackle on the sides.
    panSmoothed += (pan - panSmoothed) * 0.18;
    if (panApplied === null || Math.abs(panSmoothed - panApplied) > 0.004 || Math.abs(near - nearApplied) > 0.01) {
      panApplied = panSmoothed;
      nearApplied = near;
      if (stereo) stereo.pan.setTargetAtTime(panSmoothed * 0.95, now, 0.2);
      if (panner) {
        const x = panSmoothed * 4;
        if (panner.positionX) {
          panner.positionX.setTargetAtTime(x, now, 0.2);
          if (panner.positionY) panner.positionY.setTargetAtTime(0, now, 0.2);
          if (panner.positionZ) panner.positionZ.setTargetAtTime(-0.5 - (1 - near) * 2, now, 0.3);
        } else if (panner.setPosition) {
          panner.setPosition(x, 0, -0.5);
        }
      }
    }

    tone.frequency.setTargetAtTime(480 + 420 * near * (1 - 0.45 * c), now, 0.4);
    distance.gain.setTargetAtTime(0.16 * Math.pow(7, near), now, 0.35);

    const power = 1 - 0.5 * c;
    const lag = phase === 'takeoff' ? 0.15 : 0.55;

    rumble.gain.setTargetAtTime((0.4 + 0.95 * ts) * power, now, lag);
    sub.gain.setTargetAtTime((0.32 + 0.7 * ts) * power, now, lag);
    air.gain.setTargetAtTime((0.03 + 0.2 * ts * ts) * (1 - 0.65 * c), now, lag);
    airFilter.frequency.setTargetAtTime(200 + 140 * ts, now, lag);
    roar.gain.setTargetAtTime(rev * 1.05, now, 0.2);
    cabin.gain.setTargetAtTime(c * 0.45, now, 1.2);

    humA.frequency.setTargetAtTime(40 + 40 * ts, now, lag);
    humB.frequency.setTargetAtTime(60 + 52 * ts, now, lag);
    humGain.gain.setTargetAtTime((0.035 + 0.08 * ts) * power, now, lag);
  }
  setInterval(place, 80);

  const button = document.createElement('button');
  button.type = 'button';
  button.append(document.createElement('span'));
  button.addEventListener('click', () => {
    muted = !muted;
    try { localStorage.setItem(KEY, muted ? 'off' : 'on'); } catch {}
    sync();
  });

  function sync() {
    const on = running() && !muted;
    if (on && !context) build();
    if (context) {
      if (on) context.resume().catch(() => {});
      place();
      master.gain.setTargetAtTime(on ? VOLUME : 0, context.currentTime, on ? 0.35 : 0.25);
    }
    button.firstChild.textContent = muted ? 'Sound off' : 'Sound on';
    button.setAttribute('aria-pressed', String(!muted));
  }

  function dock() {
    const immersive = layout.classList.contains('is-immersive');
    const parent = layout.querySelector(immersive ? '.hud-top-right' : '.globe-actions');
    if (!parent || button.parentElement === parent) return;
    button.className = `engine-sound-btn glass-button${immersive ? ' hud-btn' : ''}`;
    parent.prepend(button);
  }

  const fit = element => element.style.setProperty('--len', Math.max(5, element.textContent.trim().length));
  let hudReady = false;
  function setupHud() {
    const time = layout.querySelector('[data-hud="time"]');
    const actions = layout.querySelector('.hud-top-right');
    if (hudReady || !time || !actions) return;
    hudReady = true;
    fit(time);
    new MutationObserver(() => fit(time)).observe(time, { childList: true, characterData: true, subtree: true });
    dock();
  }

  new MutationObserver(dock).observe(layout, { attributes: true, attributeFilter: ['class'] });
  dock();
  new MutationObserver(sync).observe(icon, { childList: true });
  new MutationObserver(setupHud).observe(layout, { childList: true, subtree: true });
  setupHud();
  ['pointerup', 'keyup'].forEach(type => addEventListener(type, () => setTimeout(sync, 0)));
  sync();
})();