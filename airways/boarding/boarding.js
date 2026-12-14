(() => {
  const data = window.StudyQAirways;
  const query = new URLSearchParams(location.search);
  const origin = data.airports.find(item => item.code === query.get('origin'));
  const destination = data.airports.find(item => item.code === query.get('destination'));
  // Duration is either a preset ("real", "60", ...) or a custom number of minutes from the booking screen.
  const durationValue = query.get('duration');
  const standardDuration = data.options.duration.find(([value]) => value === durationValue);
  const customMinutes = !standardDuration && /^\d+$/.test(durationValue || '') ? Number(durationValue) : null;
  const duration = standardDuration || (customMinutes !== null ? [durationValue, `Custom · ${data.formatMinutes(customMinutes)}`] : null);
  const $ = id => document.getElementById(id);

  const backParams = new URLSearchParams({ origin: query.get('origin') || '', destination: query.get('destination') || '', duration: query.get('duration') || '60' });
  $('pass-back').href = `../?${backParams}`;
  const backLink = $('back-to-search');
  if (backLink) backLink.href = `../?${backParams}`;

  if (!origin || !destination || origin.code === destination.code || !duration) {
    $('pass-error').hidden = false;
    return;
  }

  // A small, stable hash so the same route always gets the same flight number, gate, seat and barcode.
  const seedText = `${origin.code}${destination.code}${duration[0]}`;
  let seed = 7;
  for (const char of seedText) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const next = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed; };

  const totalSeconds = data.sessionSeconds(duration[0], origin, destination);
  const minutes = Math.round(totalSeconds / 60);
  const now = new Date();
  const arrival = new Date(now.getTime() + totalSeconds * 1000);
  const time = date => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const nextDay = arrival.toDateString() !== now.toDateString();
  const flightNumber = `SQ ${100 + next() % 900}`;
  const gate = `${'ABCDEFGH'[next() % 8]}${1 + next() % 38}`;
  const seat = `${1 + next() % 32}${'ABCDEF'[next() % 6]}`;
  const km = Math.round(data.distanceKm(origin, destination));

  $('pass-from-code').textContent = origin.code;
  $('pass-from-city').textContent = origin.city;
  $('pass-to-code').textContent = destination.code;
  $('pass-to-city').textContent = destination.city;
  $('pass-duration').textContent = data.formatMinutes(minutes);
  $('pass-tag').textContent = duration[0] === 'real' ? 'Real flight time' : customMinutes !== null ? 'Custom focus' : 'Focus class';
  $('pass-flight').textContent = flightNumber;
  $('pass-date').textContent = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(now);
  $('pass-departs').textContent = time(now);
  $('pass-arrives').textContent = `${time(arrival)}${nextDay ? ' +1' : ''}`;
  $('pass-gate').textContent = gate;
  $('pass-seat').textContent = seat;
  $('pass-distance').textContent = `${km.toLocaleString()} km`;
  $('pass-stub-route').textContent = `${origin.code} → ${destination.code}`;
  $('pass-stub-flight').textContent = `${flightNumber} · Seat ${seat}`;

  // Barcode: deterministic bars drawn as SVG rectangles.
  const barcode = $('pass-barcode');
  let x = 0;
  let markup = '';
  while (x < 196) {
    const width = 1 + next() % 3;
    if (next() % 5 !== 0) markup += `<rect x="${x}" y="0" width="${width}" height="64" fill="currentColor"></rect>`;
    x += width + 1 + next() % 2;
  }
  barcode.innerHTML = markup;

  const goParams = new URLSearchParams({ origin: origin.code, destination: destination.code, duration: duration[0] });
  $('pass-go').href = `../results/?${goParams}`;
  $('pass-wrap').hidden = false;
})();
// --- Premium print-out + tear-off experience ---------------------------------
(() => {
  const pass = document.querySelector('.boarding-pass');
  const stage = document.getElementById('pass-stage');
  const wrap = document.getElementById('pass-wrap');
  const tear = document.getElementById('pass-tear');
  const vignette = document.querySelector('.stage-vignette');
  if (!pass || !stage || !wrap || !tear || wrap.hidden) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Light haptic ticks while cutting and a firmer buzz when the stub comes off (Android/Chrome; iOS Safari has no web vibration).
  const buzz = pattern => { try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (_) {} };
  // Trackpads with a Taptic Engine (MacBooks) cannot be driven from the web, so the desktop
  // counterpart is a tiny synthesized click at the same moments. Built on first pointer input
  // so autoplay policies allow it; stays silent where the context is suspended.
  let audio = null;
  const ensureAudio = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audio) audio = new Ctx();
      if (audio.state === 'suspended') audio.resume();
      return audio;
    } catch (_) { return null; }
  };
  const tick = () => {
    const ctx = ensureAudio();
    if (!ctx || ctx.state !== 'running') return;
    try {
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 2350;
      amp.gain.setValueAtTime(0.045, ctx.currentTime);
      amp.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.014);
      osc.connect(amp).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.02);
    } catch (_) {}
  };
  const rip = () => {
    const ctx = ensureAudio();
    if (!ctx || ctx.state !== 'running') return;
    try {
      const seconds = 0.12;
      const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2.2);
      const noise = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const amp = ctx.createGain();
      noise.buffer = buffer;
      filter.type = 'bandpass';
      filter.frequency.value = 2100;
      filter.Q.value = 0.8;
      amp.gain.value = 0.16;
      noise.connect(filter).connect(amp).connect(ctx.destination);
      noise.start();
    } catch (_) {}
  };

  // The page card uses backdrop-filter, which would trap a fixed child, so the
  // vignette is re-parented to <body> to dim the whole viewport.
  if (vignette) document.body.appendChild(vignette);

  // --- printing starts only once the page (and its fonts) have fully loaded ---
  const startPrint = () => {
    wrap.hidden = false;
    if (reduced) {
      stage.classList.add('is-printed');
      return;
    }
    if (vignette) vignette.classList.add('is-lit');
    stage.classList.add('is-printing');
    // is-printed ends the feed and starts the "you can tear me" hint animation.
    setTimeout(() => stage.classList.add('is-printed', 'is-inviting'), 2050);
  };
  wrap.hidden = true; // stay out of sight until the print-out begins
  const whenLoaded = document.readyState === 'complete'
    ? Promise.resolve()
    : new Promise(resolve => window.addEventListener('load', resolve, { once: true }));
  const fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready.catch(() => {}) : Promise.resolve();
  // Safety cap: never hold the pass hostage to a stalled resource.
  const maxWait = new Promise(resolve => setTimeout(resolve, 4000));
  Promise.race([Promise.all([whenLoaded, fontsReady]), maxWait]).then(startPrint);

  // --- tear interaction -------------------------------------------------------
  // The cut follows the cursor's position ALONG the perforation. Once you grab the
  // strip the pointer is captured, so you can drag anywhere over the pass (or the
  // page) and the cut keeps tracking you; sideways drift is ignored by design.
  // A light 0.35 ease keeps it tight without jitter, instead of the laggy 0.16.
  let tearProgress = 0;   // eased, rendered value
  let tearTarget = 0;     // pointer position along the perforation
  let raf = 0;
  let torn = false;
  let pressing = false;
  let cutting = false;    // mouse is over (or dragging) the strip
  let buzzLevel = 0;      // haptic ticks fire as the cut passes each quarter

  const clamp01 = value => Math.min(1, Math.max(0, value));

  const pointerToProgress = e => {
    const r = tear.getBoundingClientRect();
    const along = r.height >= r.width
      ? (e.clientY - r.top) / r.height
      : (e.clientX - r.left) / r.width;
    return clamp01(along);
  };

  const step = () => {
    tearProgress += (tearTarget - tearProgress) * 0.35;
    if (Math.abs(tearTarget - tearProgress) < 0.002) tearProgress = tearTarget;
    pass.style.setProperty('--tear', tearProgress.toFixed(4));
    const level = Math.floor(tearProgress * 4);
    if (level > buzzLevel) { buzzLevel = level; buzz(8); tick(); }
    if (!torn && tearProgress >= 0.9) { doTear(); return; }
    raf = tearProgress !== tearTarget ? requestAnimationFrame(step) : 0;
  };
  const kick = () => { if (!raf && !torn) raf = requestAnimationFrame(step); };

  const spawnBits = () => {
    if (reduced) return;
    const r = tear.getBoundingClientRect();
    const vertical = r.height >= r.width;
    for (let i = 0; i < 12; i++) {
      const bit = document.createElement('span');
      bit.className = 'tear-bit';
      const along = 0.1 + Math.random() * 0.8;
      bit.style.left = `${vertical ? r.left + r.width / 2 : r.left + r.width * along}px`;
      bit.style.top = `${vertical ? r.top + r.height * along : r.top + r.height / 2}px`;
      bit.style.setProperty('--bx', `${((Math.random() * 2 - 1) * 70).toFixed(0)}px`);
      bit.style.setProperty('--by', `${(30 + Math.random() * 90).toFixed(0)}px`);
      bit.style.setProperty('--br', `${((Math.random() * 2 - 1) * 260).toFixed(0)}deg`);
      bit.style.animationDuration = `${(700 + Math.random() * 700).toFixed(0)}ms`;
      bit.style.animationDelay = `${(Math.random() * 120).toFixed(0)}ms`;
      document.body.appendChild(bit);
      setTimeout(() => bit.remove(), 1800);
    }
  };

  // Full detachment: the pass is clipped to its main part along a zigzag edge
  // (--cut-x / --cut-y, set here in px), and the stub leaves as a fixed-position
  // copy that drops onto the desk below the pass and rests there, so the Go
  // button on it keeps working.
  const detachStub = () => {
    const stub = pass.querySelector('.pass-stub');
    if (!stub) return;
    const pr = pass.getBoundingClientRect();
    const r = stub.getBoundingClientRect();
    pass.style.setProperty('--cut-x', `${(r.left - pr.left).toFixed(1)}px`);
    pass.style.setProperty('--cut-y', `${(r.top - pr.top).toFixed(1)}px`);
    const ghost = document.createElement('div');
    ghost.className = 'stub-ghost';
    ghost.style.left = `${r.left.toFixed(1)}px`;
    ghost.style.top = `${r.top.toFixed(1)}px`;
    ghost.style.width = `${r.width.toFixed(1)}px`;
    ghost.style.height = `${r.height.toFixed(1)}px`;
    const clone = stub.cloneNode(true);
    clone.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    ghost.appendChild(clone);
    document.body.appendChild(ghost);
    stub.style.visibility = 'hidden';
    tear.style.visibility = 'hidden';
    pass.classList.add('is-torn');
    if (!reduced) requestAnimationFrame(() => ghost.classList.add('is-falling'));
  };

  const doTear = () => {
    if (torn) return;
    torn = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    tearProgress = 1;
    pass.style.setProperty('--tear', '1');
    buzz([18, 60, 30]);
    rip();
    spawnBits();
    detachStub();
  };

  const startCut = e => {
    if (torn) return;
    cutting = true;
    stage.classList.remove('is-inviting'); // first interaction ends the hint loop
    tearTarget = pointerToProgress(e);
    kick();
  };

  tear.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') startCut(e); });
  tear.addEventListener('pointerdown', e => {
    pressing = true;
    ensureAudio();
    try { tear.setPointerCapture(e.pointerId); } catch (_) {}
    startCut(e);
  });
  tear.addEventListener('pointermove', e => {
    if (torn || (!pressing && !cutting)) return;
    tearTarget = pointerToProgress(e);
    kick();
  });
  tear.addEventListener('pointerleave', () => { if (!pressing) cutting = false; });
  const release = () => { pressing = false; };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  tear.addEventListener('click', () => {
    // Keyboard/tap = tear it fully; a click right after a drag is just the release.
    ensureAudio();
    stage.classList.remove('is-inviting');
    if (!torn && tearProgress <= 0.02) { tearTarget = 1; kick(); }
  });
})();
