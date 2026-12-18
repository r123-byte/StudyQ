// Cabin engine sound while the flight runs, plus timer sizing for long times.
(() => {
  const layout = document.querySelector('.study-session-layout');
  const icon = document.getElementById('play-icon');
  if (!layout || !icon || window.StudyQEngineSound) return;
  window.StudyQEngineSound = true;

  const KEY = 'studyq.airways.engine-sound';
  const VOLUME = 0.16;
  let muted = false;
  try { muted = localStorage.getItem(KEY) === 'off'; } catch {}
  let context, master, distance, tone, panner;
  const running = () => Boolean(icon.querySelector('rect'));

  function build() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0;
    tone = context.createBiquadFilter();
    tone.type = 'lowpass';
    distance = context.createGain();
    panner = context.createStereoPanner ? context.createStereoPanner() : context.createGain();
    master.connect(tone).connect(distance).connect(panner).connect(context.destination);

    const buffer = context.createBuffer(1, context.sampleRate * 6, context.sampleRate);
    const samples = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < samples.length; i += 1) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      samples[i] = last * 3.5;
    }
    const layer = (source, type, frequency, level) => {
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      filter.type = type;
      filter.frequency.value = frequency;
      gain.gain.value = level;
      source.connect(filter).connect(gain).connect(master);
    };
    const noise = context.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    layer(noise, 'lowpass', 420, 1);
    layer(noise, 'bandpass', 1400, 0.35);
    noise.start();
    [82, 123.4].forEach(frequency => {
      const oscillator = context.createOscillator();
      oscillator.type = 'sawtooth';
      oscillator.frequency.value = frequency;
      layer(oscillator, 'lowpass', 260, 0.09);
      oscillator.start();
    });
  }

  function place() {
    if (!context || !tone || !distance) return;
    const view = typeof window.StudyQPlaneView === 'function' ? window.StudyQPlaneView() : null;
    if (!view) return;
    const zoom = Number(view.zoom);
    const pan = Number(view.pan);
    if (!Number.isFinite(zoom)) return;
    const near = Math.min(1, Math.max(0, (zoom - 4) / 9));
    const now = context.currentTime;
    tone.frequency.setTargetAtTime(350 * Math.pow(18, near), now, 0.15);
    distance.gain.setTargetAtTime(0.3 + 1.1 * near, now, 0.15);
    if (panner.pan && Number.isFinite(pan)) panner.pan.setTargetAtTime(pan * 0.9, now, 0.1);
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
    if (context && master) {
      if (on) context.resume().catch(() => {});
      place();
      master.gain.setTargetAtTime(on ? VOLUME : 0, context.currentTime, on ? 0.8 : 0.25);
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
