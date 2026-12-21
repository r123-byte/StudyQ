// Jet engine sound as a 3D audio object.
//  - Zoom: zooming in moves the listener closer to the plane (louder, brighter); zooming out moves away (softer, duller).
//  - Direction: the plane is a positioned object that follows its place on the screen, left or right, rendered binaurally (HRTF).
//  - Deep bass is split off and kept out of the HRTF path (bass has no direction), with only a gentle left/right lean.
//  - Take-off spool-up, climb, calm cruise hush, descent and reverse thrust follow the flight.
//  - Built to stay glitch-free: seamless noise loop, large audio buffer, smoothed movement, soft limiter.
(() => {
  const layout = document.querySelector('.study-session-layout');
  const icon = document.getElementById('play-icon');
  if (!layout || !icon || window.StudyQEngineSound) return;
  window.StudyQEngineSound = true;

  const KEY = 'studyq.airways.engine-sound';
  const VOLUME = 0.42;          // overall loudness, 0 to 1
  const FAR_DB = -18;           // how much quieter the fully zoomed-out view is than the fully zoomed-in view
  const RADIUS = 2;             // distance of the sound object from the listener (loudness is handled by zoom, not by this)
  const MAX_AZIMUTH = 72;       // degrees left/right when the plane is at the edge of the screen
  const tr = (key, fallback) => { const text = window.StudyQAirwaysI18n ? window.StudyQAirwaysI18n.t(key) : key; return text === key ? fallback : text; };
  let muted = false;
  try { muted = localStorage.getItem(KEY) === 'off'; } catch {}
  const running = () => Boolean(icon.querySelector('rect'));
  const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
  const smooth = x => { const t = clamp(x); return t * t * (3 - 2 * t); };

  let context, master, panner, stereoLow, lowGain, midGain, tone;
  let sub, rumble, roar, hum, humA, humB, body, bodyFilter, rush, rushFilter, cabin, whirr, whirrGain;
  let throttleSmoothed = 0.2;

  function build() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    // 'playback' uses a larger buffer: the map's WebGL work can starve a low-latency audio thread, which is heard as crackle.
    try { context = new AudioContext({ latencyHint: 'playback' }); } catch { context = new AudioContext(); }

    master = context.createGain();
    master.gain.value = 0;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 12;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.25;
    master.connect(limiter).connect(context.destination);

    // Directional part (everything above the deepest bass) goes through the 3D panner.
    midGain = context.createGain();
    midGain.gain.value = 0;
    tone = context.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 600;
    tone.Q.value = 0.5;
    panner = context.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'linear';
    panner.rolloffFactor = 0;       // loudness comes from midGain / lowGain
    panner.refDistance = 1;
    panner.maxDistance = 100;
    panner.coneInnerAngle = 360;
    setPosition(0, 0, -RADIUS, true);
    const midBus = context.createGain();
    midBus.connect(tone).connect(midGain).connect(panner).connect(master);

    // Deep part: stays out of the HRTF filters, leans a little to the plane's side.
    lowGain = context.createGain();
    lowGain.gain.value = 0;
    const lowBus = context.createGain();
    if (context.createStereoPanner) {
      stereoLow = context.createStereoPanner();
      lowBus.connect(stereoLow).connect(lowGain);
    } else {
      lowBus.connect(lowGain);
    }
    lowGain.connect(master);

    // Brown noise with the end cross-faded into the start, so the loop has no seam (a seam is a click).
    const length = Math.floor(context.sampleRate * 10);
    const fade = Math.floor(context.sampleRate * 2);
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

    const path = (type, frequency, q, target) => {
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      filter.type = type; filter.frequency.value = frequency; filter.Q.value = q;
      gain.gain.value = 0;
      noise.connect(filter).connect(gain).connect(target);
      return { filter, gain: gain.gain };
    };
    sub = path('lowpass', 55, 1.0, lowBus).gain;                    // chest-level sub rumble
    rumble = path('lowpass', 140, 0.85, lowBus).gain;               // deep engine rumble
    roar = path('lowpass', 170, 0.75, lowBus).gain;                 // reverse thrust
    ({ gain: body, filter: bodyFilter } = path('bandpass', 230, 0.6, midBus)); // body of the thrust
    ({ gain: rush, filter: rushFilter } = path('bandpass', 620, 0.5, midBus)); // soft air rush, kept low so it never hisses
    cabin = path('lowpass', 380, 0.45, midBus).gain;                // calm hush for cruise
    noise.start();

    const tonePath = (type, freq, level, cutoff, target) => {
      const osc = context.createOscillator();
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      osc.type = type; osc.frequency.value = freq;
      filter.type = 'lowpass'; filter.frequency.value = cutoff;
      gain.gain.value = level;
      osc.connect(filter).connect(gain).connect(target);
      osc.start();
      return { osc, gain: gain.gain };
    };
    ({ osc: humA, gain: hum } = tonePath('sine', 46, 0.04, 160, lowBus));
    humB = tonePath('sine', 69, 0.025, 160, lowBus).osc;
    ({ osc: whirr, gain: whirrGain } = tonePath('triangle', 160, 0, 500, midBus));
  }

  function setPosition(x, y, z, now) {
    if (!panner) return;
    if (panner.positionX) {
      if (now === true) { panner.positionX.value = x; panner.positionY.value = y; panner.positionZ.value = z; return; }
      const t = context.currentTime;
      panner.positionX.setTargetAtTime(x, t, 0.12);
      panner.positionY.setTargetAtTime(y, t, 0.12);
      panner.positionZ.setTargetAtTime(z, t, 0.12);
    } else if (panner.setPosition) {
      panner.setPosition(x, y, z);
    }
  }

  // A soft thump for touchdown / rotation: a falling sine with a gentle envelope (no clicks).
  function thump(strength = 1) {
    if (!context) return;
    const now = context.currentTime;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(78, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.5);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.5 * strength, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    gain.gain.linearRampToValueAtTime(0, now + 0.65);
    osc.connect(gain).connect(lowGain);
    osc.start(now);
    osc.stop(now + 0.7);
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
      return { t: u < 0.45 ? 1 - 0.22 * smooth(u / 0.45) : 0.78 - 0.22 * smooth((u - 0.45) / 0.55), rev: 0, phase: 'climb' };
    }
    if (d < f.dE) return { t: 0.5, rev: 0, phase: 'cruise' };
    if (d < f.dTouch) {
      const u = (d - f.dE) / Math.max(1, f.dTouch - f.dE);
      return { t: 0.5 - 0.32 * smooth(u / 0.3) + 0.18 * smooth((u - 0.65) / 0.35), rev: 0, phase: 'descent' };
    }
    const rollout = Math.max(1, f.end - f.dTouch);
    const u = (d - f.dTouch) / rollout;
    const rev = u < 0.12 ? smooth(u / 0.12) : 1 - smooth((u - 0.12) / 0.5);
    return { t: 0.18 + 0.62 * rev, rev: clamp(rev), phase: 'landing' };
  }

  let lastPhase = '';
  let panSmoothed = 0;
  let nearSmoothed = 0.5;
  let altSmoothed = 0;
  const TICK = 0.05;

  function place() {
    if (!context) return;
    const now = context.currentTime;
    const view = window.StudyQPlaneView?.();

    let nearTarget = 0.5, c = 0.65, t = 0.5, rev = 0, phase = 'cruise', pan = 0, alt = 0;
    if (view && view.flight) {
      nearTarget = clamp((view.zoom - 3) / 11);
      c = calm(view.dist, view.flight);
      ({ t, rev, phase } = stage(view.dist, view.flight));
      pan = clamp(view.pan ?? 0, -1, 1);
      alt = clamp((view.altM || 0) / 11000);
      if (phase === 'climb' && lastPhase === 'takeoff') thump(0.35);
      if (phase === 'landing' && lastPhase !== 'landing' && lastPhase !== '') thump(0.9);
      lastPhase = phase;
    }

    // Everything that moves is smoothed here first, then eased again by the audio clock.
    panSmoothed += (pan - panSmoothed) * 0.2;
    nearSmoothed += (nearTarget - nearSmoothed) * 0.2;
    altSmoothed += (alt - altSmoothed) * 0.1;
    throttleSmoothed += (t - throttleSmoothed) * Math.min(1, TICK / (phase === 'takeoff' ? 0.12 : phase === 'landing' ? 0.18 : 0.55));
    const near = nearSmoothed;
    const ts = throttleSmoothed;

    // Position of the plane as a sound object: azimuth from the screen position, a little elevation with altitude.
    const az = panSmoothed * MAX_AZIMUTH * Math.PI / 180;
    const el = (6 + 24 * altSmoothed) * Math.PI / 180;
    setPosition(RADIUS * Math.sin(az) * Math.cos(el), RADIUS * Math.sin(el), -RADIUS * Math.cos(az) * Math.cos(el));
    if (stereoLow) stereoLow.pan.setTargetAtTime(panSmoothed * 0.5, now, 0.15);

    // Zoom = distance: loudness falls off in decibels as you zoom out, and far-away sound loses its brightness.
    const level = Math.pow(10, (FAR_DB * (1 - near)) / 20);
    const midLevel = level * (0.55 + 0.45 * near);
    lowGain.gain.setTargetAtTime(level, now, 0.2);
    midGain.gain.setTargetAtTime(midLevel, now, 0.2);
    tone.frequency.setTargetAtTime((300 + 1900 * near) * (1 - 0.35 * c), now, 0.3);

    // Throttle: engines take a moment to spool up and down.
    const power = 1 - 0.5 * c;
    const lag = phase === 'takeoff' ? 0.15 : 0.55;
    sub.setTargetAtTime((0.32 + 0.7 * ts) * power, now, lag);
    rumble.setTargetAtTime((0.4 + 0.95 * ts) * power, now, lag);
    roar.setTargetAtTime(rev * 1.05, now, 0.25);
    hum.setTargetAtTime((0.035 + 0.08 * ts) * power, now, lag);
    humA.frequency.setTargetAtTime(40 + 40 * ts, now, lag);
    humB.frequency.setTargetAtTime(60 + 52 * ts, now, lag);
    body.setTargetAtTime((0.12 + 0.55 * ts) * (1 - 0.6 * c), now, lag);
    bodyFilter.frequency.setTargetAtTime(190 + 90 * ts, now, lag);
    rush.setTargetAtTime((0.03 + 0.3 * ts * ts) * (1 - 0.8 * c), now, lag);
    rushFilter.frequency.setTargetAtTime(520 + 380 * ts, now, lag);
    cabin.setTargetAtTime(c * 0.45, now, 1.2);
    whirr.frequency.setTargetAtTime(150 + 190 * ts, now, lag);
    whirrGain.setTargetAtTime((0.003 + 0.02 * ts * ts) * (1 - 0.7 * c), now, lag);
  }
  setInterval(place, TICK * 1000);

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
    button.firstChild.textContent = tr(muted ? 'session.soundOff' : 'session.soundOn', muted ? 'Sound off' : 'Sound on');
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
  window.addEventListener('studyq-language', sync);
  sync();
})();