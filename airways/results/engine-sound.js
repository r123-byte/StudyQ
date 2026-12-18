// Jet engine sound that follows the flight: throttle stages from take-off to reverse thrust,
// distance from the map zoom and direction from where the plane is on screen.
// Tuned for a deep, bassy engine tone — no high-frequency hiss.
(() => {
  const layout = document.querySelector('.study-session-layout');
  const icon = document.getElementById('play-icon');
  if (!layout || !icon || window.StudyQEngineSound) return; // never set up twice
  window.StudyQEngineSound = true;

  const KEY = 'studyq.airways.engine-sound';
  const VOLUME = 0.28; // overall loudness, 0 to 1
  let muted = false;
  try { muted = localStorage.getItem(KEY) === 'off'; } catch {}
  const running = () => Boolean(icon.querySelector('rect')); // pause bars = flying
  const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
  const smooth = x => { const t = clamp(x); return t * t * (3 - 2 * t); };

  let context, master, tone, distance, panner;
  let rumble, sub, air, airFilter, roar, cabin;
  let humA, humB, humGain;

  // Everything is generated in the browser, so there is no audio file to add.
  function build() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0;

    // Hard low-pass on the whole mix so nothing hissy escapes.
    tone = context.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 900;
    tone.Q.value = 0.6;

    distance = context.createGain();
    if (context.createPanner) {
      panner = context.createPanner();
      panner.panningModel = 'HRTF';
      panner.rolloffFactor = 0;
      panner.positionZ.value = -1;
    }
    master.connect(tone).connect(distance);
    if (panner) distance.connect(panner).connect(context.destination);
    else distance.connect(context.destination);

    // Soft brown-ish noise: heavy smoothing keeps energy in the lows.
    const buffer = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
    const samples = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < samples.length; i += 1) {
      last = (last + 0.008 * (Math.random() * 2 - 1)) / 1.008;
      samples[i] = last * 2.2;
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

    // Deep body rumble (main engine mass)
    rumble = path(noise, 'lowpass', 140, 0.8).gain;
    // Sub bass under the rumble
    sub = path(noise, 'lowpass', 55, 0.9).gain;
    // Soft mid air/fan — kept low and muted
    ({ gain: air, filter: airFilter } = path(noise, 'bandpass', 280, 0.55));
    // Reverse-thrust growl (also low)
    roar = path(noise, 'lowpass', 180, 0.7).gain;
    // Quiet cabin hush in cruise
    cabin = path(noise, 'lowpass', 200, 0.5).gain;
    noise.start();

    // Slow, warm harmonic hums — no high turbine whistle
    const makeHum = (freq, level) => {
      const osc = context.createOscillator();
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      filter.type = 'lowpass';
      filter.frequency.value = 180;
      gain.gain.value = level;
      osc.connect(filter).connect(gain).connect(master);
      osc.start();
      return { osc, gain };
    };
    ({ osc: humA, gain: humGain } = makeHum(48, 0.05));
    humB = makeHum(72, 0.03).osc;
  }

  // How "cruise-like" the flight is, 0 to 1.
  function calm(d, f) {
    const climb = f.dD - f.dLift;
    const cruise = f.dE - f.dD;
    const settle = smooth((d - (f.dD - climb * 0.25)) / (climb * 0.25 + cruise * 0.1 + 1));
    const wake = smooth((d - (f.dE - cruise * 0.05)) / (cruise * 0.1 + (f.dTouch - f.dE) * 0.2 + 1));
    return settle * (1 - wake);
  }

  function stage(d, f) {
    if (d < f.dLift) return { t: 0.22 + 0.78 * smooth(d / (f.dLift * 0.12)), rev: 0 };
    if (d < f.dD) {
      const u = (d - f.dLift) / (f.dD - f.dLift);
      return { t: u < 0.5 ? 1 - 0.28 * smooth(u * 2) : 0.72 - 0.2 * smooth((u - 0.5) * 2), rev: 0 };
    }
    if (d < f.dE) return { t: 0.52, rev: 0 };
    if (d < f.dTouch) {
      const u = (d - f.dE) / (f.dTouch - f.dE);
      return { t: 0.52 - 0.3 * smooth(u / 0.25) + 0.14 * smooth((u - 0.7) / 0.3), rev: 0 };
    }
    const rev = 1 - smooth((d - f.dTouch) / ((f.end - f.dTouch) * 0.45));
    return { t: 0.2 + 0.55 * rev, rev };
  }

  function place() {
    if (!context) return;
    const now = context.currentTime;
    const view = window.StudyQPlaneView?.();

    // Fallback when the map has not published plane position yet: steady cruise tone.
    let near = 0.45;
    let c = 0.7;
    let t = 0.52;
    let rev = 0;
    let lag = 0.8;
    if (view && view.flight) {
      near = clamp((view.zoom - 3) / 10);
      c = calm(view.dist, view.flight);
      ({ t, rev } = stage(view.dist, view.flight));
      lag = view.dist < view.flight.dLift ? 0.25 : 0.8;
      if (panner) {
        const x = (view.pan || 0) * 3;
        if (panner.positionX) panner.positionX.setTargetAtTime(x, now, 0.1);
        else panner.setPosition(x, 0, -1);
      }
    }

    // Keep the master filter dark; open a little only when very close.
    tone.frequency.setTargetAtTime(520 + 480 * near * (1 - 0.5 * c), now, 0.4);
    distance.gain.setTargetAtTime(0.14 * Math.pow(8, near), now, 0.25);

    const power = 1 - 0.55 * c;
    rumble.gain.setTargetAtTime((0.45 + 0.85 * t) * power, now, lag);
    sub.gain.setTargetAtTime((0.35 + 0.55 * t) * power, now, lag);
    air.gain.setTargetAtTime((0.04 + 0.22 * t * t) * (1 - 0.7 * c), now, lag);
    airFilter.frequency.setTargetAtTime(220 + 160 * t, now, lag);
    roar.gain.setTargetAtTime(rev * 0.95, now, 0.3);
    cabin.gain.setTargetAtTime(c * 0.5, now, 1.4);

    humA.frequency.setTargetAtTime(42 + 36 * t, now, lag);
    humB.frequency.setTargetAtTime(63 + 48 * t, now, lag);
    humGain.gain.setTargetAtTime((0.04 + 0.07 * t) * power, now, lag);
  }
  setInterval(place, 100);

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
      master.gain.setTargetAtTime(on ? VOLUME : 0, context.currentTime, on ? 0.4 : 0.3);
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
