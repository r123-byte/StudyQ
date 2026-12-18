// Jet engine sound that follows the flight: throttle stages from take-off to reverse thrust,
// distance from the map zoom and direction from where the plane is on screen.
(() => {
  const layout = document.querySelector('.study-session-layout');
  const icon = document.getElementById('play-icon');
  if (!layout || !icon || window.StudyQEngineSound) return; // never set up twice
  window.StudyQEngineSound = true;

  const KEY = 'studyq.airways.engine-sound';
  const VOLUME = 0.2; // overall loudness, 0 to 1
  let muted = false;
  try { muted = localStorage.getItem(KEY) === 'off'; } catch {}
  const running = () => Boolean(icon.querySelector('rect')); // pause bars = flying
  const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
  const smooth = x => { const t = clamp(x); return t * t * (3 - 2 * t); };

  let context, master, ambient, tone, distance, panner, rumble, rush, rushFilter, roar, whine, whineGain, humA, humB, humGain;

  // Everything is generated in the browser, so there is no audio file to add.
  function build() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0;
    tone = context.createBiquadFilter();
    tone.type = 'lowpass';
    distance = context.createGain();
    if (context.createPanner) {
      panner = context.createPanner();
      panner.panningModel = 'HRTF';
      panner.rolloffFactor = 0; // loudness is handled by `distance`
      panner.positionZ.value = -1;
    }
    master.connect(tone).connect(distance);
    if (panner) distance.connect(panner).connect(context.destination); else distance.connect(context.destination);

    const buffer = context.createBuffer(1, context.sampleRate * 6, context.sampleRate);
    const samples = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < samples.length; i += 1) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; samples[i] = last * 3.5; }
    const noise = context.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const path = (source, type, frequency, q = 0.7) => {
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(master);
      return { filter, gain };
    };
    rumble = path(noise, 'lowpass', 420).gain;                    // deep rumble
    ({ gain: rush, filter: rushFilter } = path(noise, 'bandpass', 1400)); // air and fan roar
    roar = path(noise, 'bandpass', 480, 0.9).gain;                // reverse-thrust roar
    ambient = path(noise, 'lowpass', 520, 0.5).gain;              // soft cabin hush for cruise
    noise.start();

    const oscillator = (type, level) => {
      const osc = context.createOscillator();
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      osc.type = type; filter.type = type === 'sine' ? 'allpass' : 'lowpass'; filter.frequency.value = 320; gain.gain.value = level;
      osc.connect(filter).connect(gain).connect(master);
      osc.start();
      return { osc, gain };
    };
    ({ osc: humA, gain: humGain } = oscillator('sawtooth', 0.06));
    humB = oscillator('sawtooth', 0.04).osc;
    ({ osc: whine, gain: whineGain } = oscillator('sine', 0));    // turbine whine
  }

  // Throttle for the current point of the flight, 0 to 1, and how much reverse thrust is applied.
  // How "cruise-like" the flight is, 0 to 1: the sound settles into a calm background hush and opens up again for the descent.
  function calm(d, f) {
    const climb = f.dD - f.dLift;
    const cruise = f.dE - f.dD;
    const settle = smooth((d - (f.dD - climb * 0.25)) / (climb * 0.25 + cruise * 0.1 + 1));
    const wake = smooth((d - (f.dE - cruise * 0.05)) / (cruise * 0.1 + (f.dTouch - f.dE) * 0.2 + 1));
    return settle * (1 - wake);
  }

  function stage(d, f) {
    if (d < f.dLift) return { t: 0.22 + 0.78 * smooth(d / (f.dLift * 0.12)), rev: 0 };                   // take-off roll: spool up to full power
    if (d < f.dD) {                                                                                      // climb: full power easing back
      const u = (d - f.dLift) / (f.dD - f.dLift);
      return { t: u < 0.5 ? 1 - 0.28 * smooth(u * 2) : 0.72 - 0.2 * smooth((u - 0.5) * 2), rev: 0 };
    }
    if (d < f.dE) return { t: 0.52, rev: 0 };                                                            // cruise
    if (d < f.dTouch) {                                                                                  // descent at idle, a touch of thrust on approach
      const u = (d - f.dE) / (f.dTouch - f.dE);
      return { t: 0.52 - 0.3 * smooth(u / 0.25) + 0.14 * smooth((u - 0.7) / 0.3), rev: 0 };
    }
    const rev = 1 - smooth((d - f.dTouch) / ((f.end - f.dTouch) * 0.45));                               // landing roll: reverse thrust, then idle
    return { t: 0.2 + 0.55 * rev, rev };
  }

  function place() {
    const view = context && window.StudyQPlaneView?.();
    if (!view) return;
    const now = context.currentTime;
    // Distance: zoomed out is far (quiet and muffled), zoomed in is close (loud and bright).
    const near = clamp((view.zoom - 3) / 10);
    const c = calm(view.dist, view.flight);
    tone.frequency.setTargetAtTime(220 * Math.pow(40, near) * (1 - 0.7 * c), now, 0.4);
    distance.gain.setTargetAtTime(0.1 * Math.pow(16, near), now, 0.2);
    // Direction: the side of the screen the plane is on.
    if (panner) {
      const x = view.pan * 3;
      if (panner.positionX) panner.positionX.setTargetAtTime(x, now, 0.1); else panner.setPosition(x, 0, -1);
    }
    // Throttle: engines take a moment to spool up and down.
    const { t, rev } = stage(view.dist, view.flight);
    const lag = view.dist < view.flight.dLift ? 0.2 : 0.7; // take-off power comes on fast
    const engine = 1 - 0.92 * c;                           // turbine tones almost vanish in cruise
    rumble.gain.setTargetAtTime((0.35 + 0.9 * t) * (1 - 0.6 * c), now, lag);
    rush.gain.setTargetAtTime((0.05 + 0.75 * t * t) * (1 - 0.85 * c), now, lag);
    rushFilter.frequency.setTargetAtTime((800 + 1900 * t) * (1 - 0.5 * c), now, lag);
    roar.gain.setTargetAtTime(rev * 1.3, now, 0.25);
    ambient.gain.setTargetAtTime(c * 0.85, now, 1.5);
    humA.frequency.setTargetAtTime(58 + 80 * t, now, lag);
    humB.frequency.setTargetAtTime((58 + 80 * t) * 1.51, now, lag);
    humGain.gain.setTargetAtTime((0.03 + 0.06 * t) * engine, now, lag);
    whine.frequency.setTargetAtTime(650 + 2200 * t, now, lag);
    whineGain.gain.setTargetAtTime((0.002 + 0.03 * t * t) * engine, now, lag);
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
      master.gain.setTargetAtTime(on ? VOLUME : 0, context.currentTime, on ? 0.35 : 0.25);
    }
    button.firstChild.textContent = muted ? 'Sound off' : 'Sound on';
    button.setAttribute('aria-pressed', String(!muted));
  }

  // One button only: it moves between the map panel and the fullscreen HUD.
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
  // Browsers only allow audio after a click or key press.
  ['pointerup', 'keyup'].forEach(type => addEventListener(type, () => setTimeout(sync, 0)));
  sync();
})();