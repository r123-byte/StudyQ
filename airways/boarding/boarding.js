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
    $('pass-stage').classList.add('has-error');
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
  startTheatre();

  // ── Print + tear-off experience ───────────────────────────────────────
  // 1. The pass is printed out of a slot (pure CSS, see airways.css).
  // 2. Sliding the cursor (or a finger) along the perforation tears it progressively: the stub lifts away from the torn
  //    side, the edges turn ragged, and a glowing spark follows the tear. Reaching the end breaks the stub free.
  // Enter / Space / click on the perforation does the same tear automatically, for keyboard and reduced-motion users.
  function startTheatre() {
    const stage = $('pass-stage');
    const wrap = $('pass-wrap');
    const pass = $('boarding-pass');
    const main = $('pass-main');
    const stub = $('pass-stub');
    const perf = $('pass-perf');
    const spark = $('perf-spark');
    const hint = $('pass-hint');
    const goLink = $('pass-go');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stacked = window.matchMedia('(max-width: 760px)');
    const vertical = () => !stacked.matches;     // wide layout: stub on the right, perforation is vertical
    const clamp01 = value => Math.min(1, Math.max(0, value));
    const touchLike = window.matchMedia('(pointer: coarse)').matches;

    const N = 64;                                 // samples along the torn edge
    let seedValue = 90210;
    const rnd = () => { seedValue = (seedValue * 1664525 + 1013904223) >>> 0; return seedValue / 4294967296; };
    const jag = Array.from({ length: N + 1 }, () => 1.4 + rnd() * 5.4);   // depth of the ragged paper edge, in px

    let ready = false;
    let done = false;
    let dir = 0;                                  // +1: tearing from the start (top/left), -1: from the end
    let target = 0;                               // tear progress asked for by the pointer, 0..1
    let shown = 0;                                // smoothed progress that is drawn
    let engaged = false;
    let rafId = 0;
    let lastTime = 0;
    let auto = null;                              // automatic tear (keyboard / click)
    let size = { mw: 0, mh: 0, sw: 0, sh: 0 };
    let hintStage = '';

    const setHint = (text, key) => { if (key !== hintStage) { hintStage = key; hint.textContent = text; } };

    function measure() {
      size = { mw: main.offsetWidth, mh: main.offsetHeight, sw: stub.offsetWidth, sh: stub.offsetHeight };
      const v = vertical();
      perf.classList.toggle('is-v', v);
      perf.classList.toggle('is-h', !v);
      if (v) { Object.assign(perf.style, { left: `${size.mw - 24}px`, top: '0px', width: '48px', height: `${size.mh}px` }); }
      else { Object.assign(perf.style, { left: '0px', top: `${size.mh - 24}px`, width: `${size.mw}px`, height: '48px' }); }
    }

    // Ragged edges: the torn part of each piece gets a jagged border, the intact part stays straight. The two edges are
    // complementary, so the pieces still fit together like real paper.
    function raggedness(i, front) {
      const s = dir >= 0 ? i / N : 1 - i / N;            // how far along the tear this sample is
      const reach = clamp01((front - s) / 0.05);          // tapers off at the tear front so there is no hard step
      return jag[i] * reach;
    }
    function clipPaths(p) {
      if (p <= 0.002) { main.style.clipPath = ''; stub.style.clipPath = ''; return; }
      const { mw, mh, sw, sh } = size;
      const mainPoints = [];
      const stubPoints = [];
      if (vertical()) {
        mainPoints.push('0px 0px');
        for (let i = 0; i <= N; i += 1) mainPoints.push(`${(mw - raggedness(i, p)).toFixed(1)}px ${(mh * i / N).toFixed(1)}px`);
        mainPoints.push(`0px ${mh}px`);
        stubPoints.push(`${sw}px 0px`, `${sw}px ${sh}px`);
        for (let i = N; i >= 0; i -= 1) stubPoints.push(`${raggedness(i, p).toFixed(1)}px ${(sh * i / N).toFixed(1)}px`);
      } else {
        mainPoints.push('0px 0px', `${mw}px 0px`);
        for (let i = N; i >= 0; i -= 1) mainPoints.push(`${(mw * i / N).toFixed(1)}px ${(mh - raggedness(i, p)).toFixed(1)}px`);
        for (let i = 0; i <= N; i += 1) stubPoints.push(`${(sw * i / N).toFixed(1)}px ${raggedness(i, p).toFixed(1)}px`);
        stubPoints.push(`${sw}px ${sh}px`, `0px ${sh}px`);
      }
      main.style.clipPath = `polygon(${mainPoints.join(',')})`;
      stub.style.clipPath = `polygon(${stubPoints.join(',')})`;
    }

    function draw(p) {
      const v = vertical();
      const eased = p * p * (3 - 2 * p);
      const swing = Math.pow(p, 1.35) * (v ? 11 : 7);    // degrees the stub peels away
      const gap = 14 * eased;
      const sign = dir >= 0 ? 1 : -1;
      if (v) {
        stub.style.transformOrigin = dir >= 0 ? '0% 100%' : '0% 0%';
        stub.style.transform = `translate(${gap.toFixed(2)}px, 0px) rotate(${(swing * sign).toFixed(2)}deg)`;
        main.style.transform = `translate(${(-gap * 0.22).toFixed(2)}px, 0px)`;
      } else {
        stub.style.transformOrigin = dir >= 0 ? '100% 0%' : '0% 0%';
        stub.style.transform = `translate(0px, ${gap.toFixed(2)}px) rotate(${(-swing * sign).toFixed(2)}deg)`;
        main.style.transform = `translate(0px, ${(-gap * 0.22).toFixed(2)}px)`;
      }
      pass.style.setProperty('--tear', p.toFixed(4));
      pass.style.setProperty('--lift', eased.toFixed(3));
      const along = (dir >= 0 ? p : 1 - p) * 100;
      spark.style.left = v ? '50%' : `${along}%`;
      spark.style.top = v ? `${along}%` : '50%';
      perf.style.setProperty('--tear-start', dir >= 0 ? '0%' : '100%');
      perf.classList.toggle('from-end', dir < 0);
      clipPaths(p);
      if (p > 0.34 && p < 0.985) setHint('Keep going…', 'going');
    }

    function loop(now) {
      rafId = 0;
      const dt = Math.min(0.05, (now - (lastTime || now)) / 1000);
      lastTime = now;
      if (auto) {
        const t = clamp01((now - auto.start) / auto.duration);
        target = Math.max(target, auto.from + (1 - auto.from) * (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2));
      }
      shown += (target - shown) * (1 - Math.exp(-dt / 0.075));     // frame-rate independent smoothing
      if (Math.abs(target - shown) < 0.0004) shown = target;
      draw(shown);
      if (!done && shown >= 0.985 && target >= 0.985) { complete(); return; }
      if (!done && (shown !== target || auto)) { rafId = window.requestAnimationFrame(loop); }
      else lastTime = 0;
    }
    const wake = () => { if (!rafId && !done) rafId = window.requestAnimationFrame(loop); };

    function onPointer(x, y) {
      if (!ready || done || auto) return;
      const r = main.getBoundingClientRect();           // the main piece does not move until the stub is free
      const v = vertical();
      const across = v ? x - r.right : y - r.bottom;
      const along = v ? (y - r.top) / r.height : (x - r.left) / r.width;
      if (Math.abs(across) > 36 || along < -0.07 || along > 1.07) { engaged = false; return; }
      const t = clamp01(along);
      if (!dir) {                                          // the tear must start at one of the two ends
        if (t < 0.3) dir = 1; else if (t > 0.7) dir = -1; else return;
        draw(0);
      }
      const s = dir > 0 ? t : 1 - t;
      if (!engaged) {
        if (Math.abs(s - target) < (target === 0 ? 0.3 : 0.22)) { engaged = true; pass.classList.add('is-tearing'); } else return;
      }
      if (s > target) { target = Math.min(1, s); wake(); }
    }

    function autoTear() {
      if (!ready || done || auto) return;
      if (!dir) dir = 1;
      auto = { start: performance.now(), duration: reduceMotion ? 1 : 1150, from: target };
      pass.classList.add('is-tearing');
      draw(shown);
      wake();
    }

    // Tiny paper fragments flying off the torn edge.
    function burst() {
      if (reduceMotion) return;
      const v = vertical();
      for (let i = 0; i < 26; i += 1) {
        const bit = document.createElement('span');
        bit.className = 'pass-bit';
        const u = rnd();
        const w = 3 + rnd() * 6;
        bit.style.width = `${w}px`;
        bit.style.height = `${2 + rnd() * 4}px`;
        bit.style.left = `${v ? size.mw + (rnd() - 0.5) * 8 : u * size.mw}px`;
        bit.style.top = `${v ? u * size.mh : size.mh + (rnd() - 0.5) * 8}px`;
        pass.append(bit);
        const dx = v ? 14 + rnd() * 110 : (rnd() - 0.5) * 120;
        const dy = v ? 30 + rnd() * 150 : 20 + rnd() * 120;
        const spin = (rnd() - 0.5) * 540;
        const animation = bit.animate([
          { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
          { transform: `translate(${dx * 0.7}px, ${dy * 0.35}px) rotate(${spin * 0.5}deg)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${dx}px, ${dy}px) rotate(${spin}deg)`, opacity: 0 }
        ], { duration: 900 + rnd() * 800, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' });
        animation.onfinish = () => bit.remove();
      }
    }

    function complete() {
      if (done) return;
      done = true;
      auto = null;
      shown = target = 1;
      draw(1);
      pass.classList.remove('is-tearing');
      pass.classList.add('is-torn');
      stage.classList.add('is-torn');
      perf.setAttribute('aria-hidden', 'true');
      perf.tabIndex = -1;
      const v = vertical();
      const sign = dir >= 0 ? 1 : -1;
      const stubPose = v ? `translate(30px, 20px) rotate(${9 * sign}deg)` : `translate(0px, 26px) rotate(${-7 * sign}deg)`;
      const mainPose = v ? 'translate(-6px, 0px) scale(0.994)' : 'translate(0px, -4px) scale(0.994)';
      const stubFrom = window.getComputedStyle(stub).transform;
      const mainFrom = window.getComputedStyle(main).transform;

      // Fit: measure where the two pieces end up and, if the pair would not fit inside the stage (the stub swings out
      // sideways as it falls), scale the whole pass down a little and re-centre it, so nothing is ever clipped.
      const keepStub = stub.style.transform;
      const keepMain = main.style.transform;
      stub.style.transform = stubPose;
      main.style.transform = mainPose;
      const sr = stub.getBoundingClientRect();
      const mr = main.getBoundingClientRect();
      const st = stage.getBoundingClientRect();
      const wr = wrap.getBoundingClientRect();
      stub.style.transform = keepStub;
      main.style.transform = keepMain;
      const left = Math.min(sr.left, mr.left);
      const right = Math.max(sr.right, mr.right);
      const bottom = Math.max(sr.bottom, mr.bottom);
      const wrapCx = wr.left + wr.width / 2;
      const fitW = (st.width - 40) / Math.max(1, right - left);
      const scale = Math.min(1, fitW);
      const shiftX = (st.left + st.width / 2) - (wrapCx + scale * ((left + right) / 2 - wrapCx));
      if (scale < 0.999 || Math.abs(shiftX) > 1) {
        wrap.style.scale = scale.toFixed(4);
        wrap.style.translate = `${shiftX.toFixed(1)}px 0px`;
      }
      stage.style.setProperty('--torn-drop', `${Math.max(0, Math.round(bottom - wr.bottom + 6))}px`);

      const fall = stub.animate([{ transform: stubFrom }, { transform: stubPose }], { duration: reduceMotion ? 1 : 1250, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
      fall.onfinish = () => { stub.style.transform = stubPose; fall.cancel(); stub.classList.add('is-floating'); };
      const settle = main.animate([{ transform: mainFrom }, { transform: mainPose }], { duration: reduceMotion ? 1 : 1400, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
      settle.onfinish = () => { main.style.transform = mainPose; settle.cancel(); };
      burst();
      setHint('Barcode detached. Press Go when you are ready to take off.', 'done');
      window.setTimeout(() => { try { goLink.focus({ preventScroll: true }); } catch (error) { /* ignore */ } }, 900);
    }

    function becomeReady() {
      if (ready) return;
      ready = true;
      measure();
      stage.classList.add('is-printed');
      setHint(touchLike ? 'Drag along the dotted line to tear off your barcode.' : 'Slide your cursor along the dotted line to tear off your barcode.', 'ready');
    }

    // Pointer input: a mouse only needs to hover and slide; touch / pen drags starting on the perforation.
    pass.addEventListener('pointermove', event => onPointer(event.clientX, event.clientY));
    pass.addEventListener('pointerleave', () => { engaged = false; });
    perf.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'mouse') { try { perf.setPointerCapture(event.pointerId); } catch (error) { /* ignore */ } }
    });
    perf.addEventListener('click', () => { if (!dir || target < 0.05) autoTear(); });
    perf.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); autoTear(); }
    });
    window.addEventListener('resize', () => { measure(); if (!done) draw(shown); });

    // Print animation: finished when the pass has fully left the slot.
    stage.classList.add('is-live');
    window.setTimeout(() => stage.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' }), 350);
    if (reduceMotion) { becomeReady(); return; }
    wrap.addEventListener('animationend', event => { if (event.animationName === 'pass-print') becomeReady(); });
    window.setTimeout(becomeReady, 6200);               // safety net if the animation event never fires
  }
})();