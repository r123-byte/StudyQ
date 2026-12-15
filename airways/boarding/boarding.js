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
// --- Realistic print-out (curved paper feed) + physical tear-off -------------
(() => {
  const $ = s => document.querySelector(s);
  const pass = $('.boarding-pass'), stage = $('#pass-stage'), wrap = $('#pass-wrap'), tear = $('#pass-tear');
  const vignette = $('.stage-vignette'), printer = $('.pass-printer');
  if (!pass || !stage || !wrap || !tear || wrap.hidden) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const el = (tag, cls) => { const n = document.createElement(tag); n.className = cls; return n; };
  const clone = src => { const c = src.cloneNode(true); c.removeAttribute('id'); c.querySelectorAll('[id]').forEach(n => n.removeAttribute('id')); return c; };
  const spring = (s, to, k, c, dt) => { s.v += ((to - s.x) * k - s.v * c) * dt; s.x += s.v * dt; };
  const buzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (_) {} };

  // Desktop trackpads cannot be vibrated from the web, so a tiny synthesized click stands in.
  let audio = null;
  const ensureAudio = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audio = audio || new Ctx();
      if (audio.state === 'suspended') audio.resume();
      return audio.state === 'running' ? audio : null;
    } catch (_) { return null; }
  };
  const tick = () => {
    const c = ensureAudio(); if (!c) return;
    try {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'triangle'; o.frequency.value = 2350;
      g.gain.setValueAtTime(.04, c.currentTime); g.gain.exponentialRampToValueAtTime(.0001, c.currentTime + .014);
      o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + .02);
    } catch (_) {}
  };
  const rip = () => {
    const c = ensureAudio(); if (!c) return;
    try {
      const b = c.createBuffer(1, Math.ceil(c.sampleRate * .14), c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
      const n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      n.buffer = b; f.type = 'bandpass'; f.frequency.value = 2100; f.Q.value = .8; g.gain.value = .16;
      n.connect(f).connect(g).connect(c.destination); n.start();
    } catch (_) {}
  };

  // The page card uses backdrop-filter, which would trap a fixed child, so the vignette moves to <body>.
  if (vignette) document.body.appendChild(vignette);

  // ---------------- PRINTING ----------------
  // The sheet is cut into thin strips laid along a curve. Paper leaves the slot angled toward you
  // (PHI0) and gravity bends it down: the angle decays along its length with stiffness length L.
  // Once the roller lets go, a damped spring (k) relaxes the curl, so the sheet swings flat and settles.
  const startPrint = () => {
    wrap.hidden = false;
    if (reduced) { stage.classList.add('is-printed'); return; }
    const W = wrap.offsetWidth, H = pass.offsetHeight, N = Math.min(26, Math.ceil(H / 12)), h = H / N;
    const feed = el('div', 'pass-feed'), d3 = el('div', 'feed-3d'), slices = [];
    feed.style.width = W + 'px'; feed.append(d3);
    for (let i = 0; i < N; i++) {
      const c = clone(pass); c.classList.add('feed-slice'); c.inert = true; c.style.width = W + 'px';
      c.querySelector('.pass-tear')?.remove(); c.append(el('i', 'feed-shade')); d3.append(c); slices.push(c);
    }
    stage.append(feed);
    pass.style.visibility = 'hidden';
    stage.classList.add('is-printing');
    vignette && vignette.classList.add('is-lit');
    const FEED = 6, PHI0 = 1.05, L = 170, k = { x: 1, v: 0 };
    let t0 = 0, last = 0;
    const at = (a, s) => { const i = clamp(Math.floor(s), 0, a.length - 2); return a[i] + (a[i + 1] - a[i]) * (s - i); };
    const frame = now => {
      t0 = t0 || now; last = last || now;
      const t = (now - t0) / 1000, dt = Math.min(.033, (now - last) / 1000); last = now;
      const u = clamp(t / FEED), ease = u * u * (3 - 2 * u);
      const E = H * ease + (u < 1 ? Math.sin(t * 95) * .8 : 0);   // roller position + stepper chatter
      if (u >= 1) spring(k, 0, 260, 13, dt);                       // release: curl relaxes, slight overshoot
      const ys = [0], zs = [0]; let y = 0, z = 0;
      for (let s = 0; s < E + 1; s++) { const p = PHI0 * k.x * Math.exp(-(s + .5) / L); y += Math.cos(p); z += Math.sin(p); ys.push(y); zs.push(z); }
      slices.forEach((sl, i) => {
        const y0 = i * h, top = Math.max(y0, H - E);
        if (top >= y0 + h) { sl.style.visibility = 'hidden'; return; }
        const s = E - H + top, p = PHI0 * k.x * Math.exp(-s / L);   // arc length of this strip from the slot
        sl.style.visibility = 'visible';
        sl.style.clipPath = `inset(${top}px 0 ${Math.max(0, H - y0 - h - 1.2)}px 0)`;
        sl.style.transformOrigin = `50% ${top}px`;
        sl.style.transform = `translate3d(0,${at(ys, s) - top}px,${at(zs, s)}px) rotateX(${p}rad)`;
        sl.lastChild.style.opacity = clamp(.34 * Math.sin(p), 0, .4);  // underside of the curl is darker
      });
      if (printer) printer.style.transform = `translateX(-50%) translateY(${u < 1 ? Math.sin(t * 110) * .6 : 0}px)`;
      stage.style.setProperty('--glow', (.78 * ease).toFixed(3));
      if (u >= 1 && Math.abs(k.x) < .003 && Math.abs(k.v) < .05) {
        feed.remove(); pass.style.visibility = '';
        stage.classList.add('is-printed', 'is-inviting');
        return;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  };
  wrap.hidden = true;
  const whenLoaded = document.readyState === 'complete' ? Promise.resolve() : new Promise(r => addEventListener('load', r, { once: true }));
  const fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready.catch(() => {}) : Promise.resolve();
  Promise.race([Promise.all([whenLoaded, fontsReady]), new Promise(r => setTimeout(r, 4000))]).then(startPrint);

  // ---------------- TEARING ----------------
  // The stub becomes a row of strips hinged on the perforation. Behind the tear front each strip
  // peels toward you (a bending beam: angle grows smoothly with distance from the front). The front
  // is a damped spring that can only move forward. The edge is scalloped like real perforation, and the
  // pass is clipped with the very same edge. When it lets go the stub is a rigid body with gravity,
  // bounce and drag, while its curl springs flat.
  let phase = 'idle', rig = null, raf = 0, last = 0, target = 0, pressing = false, cutting = false, lastN = 0;
  const front = { x: 0, v: 0 }, recoil = { x: 0, v: 0 };
  let body = null;
  const pointerToProgress = e => {
    const r = tear.getBoundingClientRect();
    return clamp(r.height >= r.width ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width);
  };

  const buildRig = () => {
    const stub = pass.querySelector('.pass-stub'), r = stub.getBoundingClientRect(), pr = pass.getBoundingClientRect();
    const horiz = r.width > r.height, A = horiz ? r.width : r.height, B = horiz ? r.height : r.width;
    const N = Math.min(24, Math.ceil(A / 12));
    const box = el('div', 'tear-rig' + (horiz ? ' is-h' : '')), d3 = el('div', 'tear-3d');
    Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    box.append(d3);
    const rows = [];
    for (let i = 0; i < N; i++) {
      const row = el('div', 'stub-row'), c = clone(stub);
      row.style.width = r.width + 'px'; row.style.height = r.height + 'px'; row.inert = true;
      row.append(c, el('i', 'feed-shade')); d3.append(row); rows.push(row);
    }
    const off = Array.from({ length: Math.ceil(A / 3) + 2 }, (_, j) => 1 + 1.6 * Math.abs(Math.sin(j * .94)) + Math.random() * .8);
    document.body.append(box);
    stub.style.visibility = 'hidden';
    tear.style.visibility = 'visible';   // the strip lives inside the stub: keep it receiving the pointer
    rig = { box, d3, rows, A, B, horiz, off, h: A / N, r, cut: horiz ? r.top - pr.top : r.left - pr.left, focused: document.activeElement === tear };
  };

  const render = (p, relax) => {
    const { rows, A, B, horiz, off, h, cut } = rig, f = p * A, max = (8 + 24 * p) * Math.PI / 180 * relax;
    const o = a => (a <= f ? off[clamp(Math.round(a / 3), 0, off.length - 1)] : 0);
    const edge = []; for (let a = 0; a <= A; a += 3) edge.push([a, cut + o(a)]);
    pass.style.clipPath = 'polygon(' + (horiz
      ? ['0 0', `${A}px 0`, ...edge.slice().reverse().map(([a, d]) => `${a}px ${d}px`)]
      : ['0 0', ...edge.map(([a, d]) => `${d}px ${a}px`), `0 ${A}px`]).join(',') + ')';
    rows.forEach((row, i) => {
      const a0 = i * h, a1 = a0 + h + 1, d = f - (a0 + h / 2), psi = d > 0 ? max * (1 - Math.exp(-d / 90)) : 0;
      const e0 = o(a0), e1 = o(a1);
      row.style.clipPath = horiz
        ? `polygon(${a0}px ${e0}px,${a1}px ${e1}px,${a1}px ${B}px,${a0}px ${B}px)`
        : `polygon(${e0}px ${a0}px,${B}px ${a0}px,${B}px ${a1}px,${e1}px ${a1}px)`;
      row.style.transformOrigin = horiz ? `${a0}px 0` : `0 ${a0}px`;
      row.style.transform = horiz ? `rotateX(${psi}rad)` : `rotateY(${-psi}rad)`;
      row.lastChild.style.opacity = clamp(.5 * Math.sin(psi), 0, .3);
    });
  };

  const spawnBits = () => {
    const r = tear.getBoundingClientRect(), v = r.height >= r.width;
    for (let i = 0; i < 12; i++) {
      const b = el('span', 'tear-bit'), a = .1 + Math.random() * .8;
      b.style.left = (v ? r.left + r.width / 2 : r.left + r.width * a) + 'px';
      b.style.top = (v ? r.top + r.height * a : r.top + r.height / 2) + 'px';
      b.style.setProperty('--bx', ((Math.random() * 2 - 1) * 70).toFixed(0) + 'px');
      b.style.setProperty('--by', (30 + Math.random() * 90).toFixed(0) + 'px');
      b.style.setProperty('--br', ((Math.random() * 2 - 1) * 260).toFixed(0) + 'deg');
      b.style.animationDuration = (700 + Math.random() * 700).toFixed(0) + 'ms';
      document.body.append(b); setTimeout(() => b.remove(), 1700);
    }
  };

  // Rest state: one flat, interactive stub replaces the strips so the Go button works.
  const settle = () => {
    const stub = pass.querySelector('.pass-stub'), fin = el('div', 'stub-row is-final');
    fin.style.width = rig.r.width + 'px'; fin.style.height = rig.r.height + 'px';
    fin.append(clone(stub)); fin.firstChild.style.visibility = 'visible';
    rig.rows.forEach(r => r.remove()); rig.d3.append(fin);
    pass.style.translate = ''; tear.style.visibility = 'hidden'; phase = 'done';
    if (rig.focused) fin.querySelector('.pass-go')?.focus({ preventScroll: true });
  };

  const release = () => {
    phase = 'fall'; rip(); spawnBits(); buzz([18, 60, 30]); recoil.v = -140;
    body = rig.horiz ? { x: 0, y: 0, a: 0, vx: 30, vy: 90, w: -.25, floor: 20, relax: { x: 1, v: 0 } }
                     : { x: 0, y: 0, a: 0, vx: 70, vy: -60, w: .35, floor: 26, relax: { x: 1, v: 0 } };
  };

  const loop = now => {
    const dt = Math.min(.033, (now - last) / 1000 || .016); last = now;
    if (phase === 'tear' || phase === 'snap') {
      const snap = phase === 'snap', prev = front.x;
      front.v += ((target - front.x) * (snap ? 900 : 160) - front.v * (snap ? 60 : 24)) * dt;
      front.v = clamp(front.v, 0, snap ? 12 : 3.2);                 // forward only, limited speed
      front.x = clamp(front.x + front.v * dt);
      if (front.x < prev) front.x = prev;
      const n = Math.floor(front.x * rig.A / 10);                    // one click per perforation dash
      if (n > lastN) { lastN = n; tick(); buzz(6); recoil.v += (Math.random() - .5) * 40; }
      render(front.x, 1);
      if (!snap && front.x >= .9) { phase = 'snap'; target = 1; }
      else if (snap && front.x >= .995) { front.x = 1; render(1, 1); release(); }
    }
    if (phase === 'fall') {
      const b = body;
      b.vy += 2600 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.w * dt;
      b.vx *= 1 - 3 * dt; b.w *= 1 - 4 * dt;
      if (b.y > b.floor) { b.y = b.floor; if (Math.abs(b.vy) > 60) { b.vy *= -.3; b.w *= -.4; } else b.vy = 0; b.vx *= .6; }
      spring(b.relax, 0, 200, 16, dt);
      render(1, b.relax.x);
      rig.d3.style.transform = `translate(${b.x}px,${b.y}px) rotate(${b.a}rad)`;
      if (b.vy === 0 && b.y === b.floor && Math.abs(b.vx) < 5 && Math.abs(b.w) < .02 && Math.abs(b.relax.x) < .01 && Math.abs(b.relax.v) < .05) {
        render(1, 0); settle();
      }
    }
    // The pass kicks back against each click and the final rip, then settles.
    spring(recoil, 0, 260, 14, dt);
    pass.style.translate = rig && rig.horiz ? `0 ${(-recoil.x).toFixed(2)}px` : `${recoil.x.toFixed(2)}px 0`;
    const moving = phase === 'fall' || phase === 'snap' || Math.abs(target - front.x) > .002 || front.v > .01 || Math.abs(recoil.x) > .01 || Math.abs(recoil.v) > .05;
    raf = phase !== 'done' && moving ? requestAnimationFrame(loop) : 0;
  };
  const kick = () => { if (!raf && phase !== 'done') { last = performance.now(); raf = requestAnimationFrame(loop); } };

  const startCut = e => {
    if (phase === 'snap' || phase === 'fall' || phase === 'done') return;
    ensureAudio();
    stage.classList.remove('is-inviting');
    if (!rig) buildRig();
    if (reduced) { front.x = 1; render(1, 0); pass.style.clipPath = pass.style.clipPath; rig.d3.style.transform = 'translate(3px,10px)'; settle(); return; }
    phase = 'tear';
    target = Math.max(target, pointerToProgress(e));
    kick();
  };

  tear.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { cutting = true; startCut(e); } });
  tear.addEventListener('pointerdown', e => { pressing = true; try { tear.setPointerCapture(e.pointerId); } catch (_) {} startCut(e); });
  tear.addEventListener('pointermove', e => {
    if (phase !== 'tear' || (!pressing && !cutting)) return;
    target = Math.max(target, pointerToProgress(e)); kick();
  });
  tear.addEventListener('pointerleave', () => { if (!pressing) cutting = false; });
  addEventListener('pointerup', () => { pressing = false; });
  addEventListener('pointercancel', () => { pressing = false; });
  // Keyboard or tap: tear the whole thing; the front still advances at paper speed.
  tear.addEventListener('click', e => {
    if (phase === 'idle' || phase === 'tear') { startCut(e); if (phase === 'tear') { target = 1; kick(); } }
  });
})();