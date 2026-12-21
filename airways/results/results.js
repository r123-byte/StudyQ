(() => {
  // ── Map configuration ────────────────────────────────────────────────
  // Create a free key at https://cloud.maptiler.com/account/keys/ and restrict it
  // to your domain (HTTP referrers). Or set window.STUDYQ_MAPTILER_KEY before this script.
  const MAPTILER_KEY = window.STUDYQ_MAPTILER_KEY || 'wpHi9HK9fpZNH86BB5Wy';
  const SATELLITE_TILES = `https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${MAPTILER_KEY}`;
  const MAP_PITCH = 32;            // runway / overview tilt (0 = top-down)
  const CRUISE_PITCH = 48;         // follow tilt in cruise — camera sits at the plane's level
  const PLANE_PIXEL_SPAN = 64;     // wingspan on screen (CSS px) at runway zoom (about true scale there)
  const CRUISE_PIXEL_SPAN = 34;    // wingspan on screen in cruise: the plane shrinks smoothly as the camera pulls back
  const PLANE_REAL_SPAN_M = 45;    // wingspan in metres when zoomed in on a runway
  const PLANE_MODEL_SPAN = 3.3;    // wingspan of the 3D model, in model units
  const GROUND_OFFSET = 0.62;      // model units from the plane's centre to the bottom of its wheels
  const CRUISE_HEIGHT = 7;         // schematic cruise height above the shadow (model units) — the climb now reads as a real climb to altitude
  const RUNWAY_ZOOM = 16;          // map zoom while taking off and landing
  const IMMERSIVE_PITCH = 58;      // map tilt in fullscreen mode (still level with the plane)
  const TRAIL_PX = 220;            // length of the condensation trail on screen

  const data = window.StudyQAirways;
  const query = new URLSearchParams(location.search);
  const origin = data.airports.find(item => item.code === query.get('origin'));
  const destination = data.airports.find(item => item.code === query.get('destination'));
  // Duration is either a preset ("real", "60", ...) or a custom number of minutes from the booking screen.
  const durationValue = query.get('duration');
  const standardDuration = data.options.duration.find(([value]) => value === durationValue);
  const customMinutes = !standardDuration && /^\d+$/.test(durationValue || '') ? Number(durationValue) : null;
  const duration = standardDuration || (customMinutes !== null ? [durationValue, `Custom · ${data.formatMinutes(customMinutes)}`] : null);
  const breakValue = data.normalizeBreaks(query.get('breaks'));
  const backLink = document.getElementById('back-to-search');
  const clock = document.getElementById('session-time');
  const status = document.getElementById('session-status');
  const toggle = document.getElementById('btn-play');
  const playText = document.getElementById('play-text');
  const playIcon = document.getElementById('play-icon');
  const modeText = document.getElementById('mode-text');
  const modeIcon = document.getElementById('mode-icon');
  const timerPanel = document.querySelector('.study-session-panel');
  const fullscreenButton = document.getElementById('btn-fullscreen');
  const currentTime = document.getElementById('current-time');
  const fallback = document.getElementById('globe-fallback');
  const cameraToggle = document.getElementById('camera-toggle');
  const flights = window.StudyQFlights;
  const routeProgressLabel = document.getElementById('route-progress-label');
  let interval;
  let totalSeconds = 60 * 60;
  let focusSeconds = totalSeconds;
  let focusElapsed = 0;
  let focusMin = focusSeconds / 60;
  let shortBreakMin = breakValue === 'off' ? 0 : Number(breakValue);
  let longBreakMin = breakValue === 'off' ? 0 : Number(breakValue) * 3;
  let cycleLength = 4;
  let completedFocusSessions = 0;
  let mode = 'focus';
  let remainingSeconds = totalSeconds;
  let endAt = 0;
  let flightId = null;
  let map;
  let mapLibs;
  let mapReady = false;
  let flightPath = null;
  let planeState = null;
  let currentFraction = 0;
  let fitRoute = () => {};
  let fitCam = null;
  let following = true;       // camera locked on the plane
  let userZoomOffset = 0;     // zoom the user added on top of the automatic zoom
  let userPitchOffset = 0;    // tilt the user added on top of the automatic pitch (deg)
  let followOffset = { x: 0, y: 0 }; // screen-space offset (px) the user panned the plane to while following
  let applyZoomAnchor = () => {}; // makes wheel / pinch zoom aim at the plane while following (set once the map exists)
  let userGesture = false;
  let userPanned = false;
  let lockTime = 0;           // seconds since the camera mode last changed
  let cruiseZoom = 8;
  let lastPct = -1;
  let lastFrame = 0;
  let lastSourceUpdate = 0;
  let pointerHeld = false;    // a mouse button / finger is down on the map
  let inputUntil = 0;         // wheel / keyboard input keeps the camera hands-off until this timestamp
  let cameraTouched = false;  // the user has moved the camera themselves
  let desiredPitch = null;    // pitch the camera should ease to (immersive mode), or null
  let onProgress = () => {};  // immersive HUD hook
  let toggleImmersive = () => {}; // opens / closes the immersive fullscreen flight (set by setupImmersive)


  // ── Flight stage: the heading above the timer follows the flight ─────
  const sessionTitle = document.getElementById('session-title');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let stageKey = '';
  let currentStage = null;
  let onStage = () => {};     // immersive HUD hook (set by setupImmersive)

  const _t = (k, v) => window.StudyQAirwaysI18n ? window.StudyQAirwaysI18n.t(k, v) : k;
  // Texts that are set from script keep their translation key, so a language switch can re-render them.
  let statusKey = '';
  let fallbackKey = 'session.mapLoading';
  let invalidRoute = false;
  function setStatus(key) { statusKey = key; status.textContent = key ? _t(key) : ''; }
  function setFallback(key) { fallbackKey = key; fallback.textContent = _t(key); }
  function computeStage() {
    const city = data.cityName(destination);
    if (currentFraction >= 1) return { key: 'arrived', title: _t('session.arrived', { city }), short: _t('session.landing'), kicker: _t('session.arrived', { city }), callout: _t('session.arrived', { city }) };
    if (mode !== 'focus') {
      const long = mode === 'longBreak';
      return { key: 'break', title: long ? _t('session.longBreak') : _t('session.shortBreak'), short: long ? _t('session.longBreak') : _t('session.shortBreak'), kicker: _t('session.shortBreak'), callout: _t('session.shortBreak') };
    }
    if (currentFraction <= 0 && !interval) return { key: 'ready', title: _t('session.ready'), short: _t('session.focus') };
    const d = flightPath ? distanceAt(currentFraction) : null;
    if (d === null) {
      const f = currentFraction;
      const key = f < 0.05 ? 'takeoff' : f < 0.15 ? 'climb' : f < 0.85 ? 'cruise' : f < 0.97 ? 'descent' : 'landing';
      const map = {
        takeoff: { key, title: _t('session.takingOff'), short: _t('session.takingOff') },
        climb: { key, title: _t('session.climbing'), short: _t('session.climbing') },
        cruise: { key, title: _t('session.cruising'), short: _t('session.cruising') },
        descent: { key, title: _t('session.descent'), short: _t('session.descent') },
        landing: { key, title: _t('session.landing'), short: _t('session.landing') }
      };
      return map[key];
    }
    const dToc = flightPath.dToc ?? flightPath.dD;
    const dTod = flightPath.dTod ?? flightPath.dE;
    if (d < flightPath.dLift) return { key: 'takeoff', title: _t('session.takingOff'), short: _t('session.takingOff'), kicker: _t('session.takingOff'), callout: _t('session.takingOff') };
    if (d < dToc) return { key: 'climb', title: _t('session.climbing'), short: _t('session.climbing'), kicker: _t('session.climbing'), callout: _t('session.climbing') };
    if (d < dTod) return { key: 'cruise', title: _t('session.cruising'), short: _t('session.cruising'), kicker: _t('session.cruising'), callout: _t('session.cruising') };
    if (d < flightPath.dTouch) return { key: 'descent', title: _t('session.descent'), short: _t('session.descent'), kicker: _t('session.descent'), callout: _t('session.descent') };
    return { key: 'landing', title: _t('session.landing'), short: _t('session.landing'), kicker: _t('session.landing'), callout: _t('session.landing') };
  }

  // Cross-fades the heading text with a soft blur and a small vertical slide.
  function swapText(el, text, animate) {
    el.getAnimations().forEach(a => a.cancel());
    if (!animate || reduceMotion.matches || !el.animate) { el.textContent = text; return; }
    const leave = el.animate(
      [{ opacity: 1, transform: 'translateY(0)', filter: 'blur(0)' }, { opacity: 0, transform: 'translateY(-10px)', filter: 'blur(6px)' }],
      { duration: 240, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }
    );
    leave.onfinish = () => {
      el.textContent = text;
      el.animate(
        [{ opacity: 0, transform: 'translateY(12px)', filter: 'blur(8px)' }, { opacity: 1, transform: 'translateY(0)', filter: 'blur(0)' }],
        { duration: 620, easing: 'cubic-bezier(.16,1,.3,1)' }
      );
      leave.cancel();
    };
  }

  window.addEventListener('studyq-language', () => { stageKey = ''; updateStage(); });
  function updateStage() {
    const next = computeStage();
    if (!next || next.key === stageKey) return;
    const first = !stageKey;
    stageKey = next.key;
    currentStage = next;
    document.body.dataset.stage = next.key;
    swapText(sessionTitle, next.title, !first);
    onStage(next, first);
  }

  function formatTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const rest = seconds % 60;
    return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}` : `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
  }
  function stopTimer() {
    window.clearInterval(interval);
    interval = undefined;
  }
  // ── Geometry helpers ─────────────────────────────────────────────────
  const EARTH_M = 6371008.8;
  const rad = value => value * Math.PI / 180;
  const deg = value => value * 180 / Math.PI;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = value => { const t = clamp(value, 0, 1); return t * t * (3 - 2 * t); };
  const angleDiff = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;
  const lerpAngle = (a, b, t) => (a + angleDiff(a, b) * t + 360) % 360;

  function haversineM(a, b) {
    const dLat = rad(b.lat - a.lat);
    const dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function bearingBetween(from, to) {
    const lat1 = rad(from.lat);
    const lat2 = rad(to.lat);
    const deltaLng = rad(to.lng - from.lng);
    const y = Math.sin(deltaLng) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLng);
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }
  function gcPoint(p1, p2, fraction) {
    const lat1 = rad(p1.lat);
    const lon1 = rad(p1.lng);
    const lat2 = rad(p2.lat);
    const lon2 = rad(p2.lng);
    const start = [Math.cos(lat1) * Math.cos(lon1), Math.sin(lat1), Math.cos(lat1) * Math.sin(lon1)];
    const end = [Math.cos(lat2) * Math.cos(lon2), Math.sin(lat2), Math.cos(lat2) * Math.sin(lon2)];
    const dot = clamp(start[0] * end[0] + start[1] * end[1] + start[2] * end[2], -1, 1);
    const omega = Math.acos(dot);
    if (omega < 1e-9) return { lat: p1.lat, lng: p1.lng };
    const scaleA = Math.sin((1 - fraction) * omega) / Math.sin(omega);
    const scaleB = Math.sin(fraction * omega) / Math.sin(omega);
    const x = scaleA * start[0] + scaleB * end[0];
    const y = scaleA * start[1] + scaleB * end[1];
    const z = scaleA * start[2] + scaleB * end[2];
    return { lat: deg(Math.atan2(y, Math.hypot(x, z))), lng: deg(Math.atan2(z, x)) };
  }
  // Small flat "local plane" around an airport, in metres (x = east, y = north).
  const toLocal = (ref, p) => ({ x: rad(p.lng - ref.lng) * EARTH_M * Math.cos(rad(ref.lat)), y: rad(p.lat - ref.lat) * EARTH_M });
  const fromLocal = (ref, q) => ({ lat: ref.lat + deg(q.y / EARTH_M), lng: ref.lng + deg(q.x / (EARTH_M * Math.cos(rad(ref.lat)))) });
  const headingVector = heading => ({ x: Math.sin(rad(heading)), y: Math.cos(rad(heading)) });

  // Picks the runway end that points closest to the wanted heading (preferring long runways).
  function pickRunway(airport, wantedHeading) {
    const ref = { lat: airport.lat, lng: airport.lon };
    let best = null;
    (airport.runways || []).forEach(runway => {
      [[runway.a, runway.b, runway.le], [runway.b, runway.a, runway.he]].forEach(([from, to, name]) => {
        const start = { lat: from[0], lng: from[1] };
        const end = { lat: to[0], lng: to[1] };
        const heading = bearingBetween(start, end);
        const score = Math.abs(angleDiff(heading, wantedHeading)) - Math.min(runway.len, 4000) / 4000 * 8;
        if (!best || score < best.score) best = { start, end, heading, name, score };
      });
    });
    if (best) return best;
    const v = headingVector(wantedHeading);
    return { start: fromLocal(ref, { x: -v.x * 1500, y: -v.y * 1500 }), end: fromLocal(ref, { x: v.x * 1500, y: v.y * 1500 }), heading: wantedHeading, name: '', score: 0 };
  }
  function sampleBezier(ref, p0, t0, p3, t3, stepM) {
    const dist = Math.hypot(p3.x - p0.x, p3.y - p0.y);
    const k = dist * 0.45;
    const c1 = { x: p0.x + t0.x * k, y: p0.y + t0.y * k };
    const c2 = { x: p3.x - t3.x * k, y: p3.y - t3.y * k };
    const n = Math.max(12, Math.ceil(dist / stepM));
    const out = [];
    for (let i = 1; i <= n; i += 1) {
      const u = i / n;
      const m = 1 - u;
      out.push(fromLocal(ref, {
        x: m * m * m * p0.x + 3 * m * m * u * c1.x + 3 * m * u * u * c2.x + u * u * u * p3.x,
        y: m * m * m * p0.y + 3 * m * m * u * c1.y + 3 * m * u * u * c2.y + u * u * u * p3.y
      }));
    }
    return out;
  }

  // Builds the whole flight: runway roll, climb-out, great-circle cruise, approach, landing and roll-out.
  function buildFlightPath() {
    // ── Route geometry ──────────────────────────────────────────────────
    // Phases mirror a real airliner profile, scaled to the study timer:
    //   ground roll → rotate → lift-off → initial climb → departure turn
    //   → climb to cruise (TOC) → cruise → top of descent (TOD)
    //   → descent → final approach (~3° glide) → flare → rollout
    const o = { lat: origin.lat, lng: origin.lon };
    const d = { lat: destination.lat, lng: destination.lon };
    const courseOut = bearingBetween(o, d);
    const courseIn = (bearingBetween(d, o) + 180) % 360;
    const dep = pickRunway(origin, courseOut);
    const arr = pickRunway(destination, courseIn);
    const pts = [];

    const A = toLocal(o, dep.start);
    const B = toLocal(o, dep.end);
    const L1 = Math.max(1, Math.hypot(B.x - A.x, B.y - A.y));
    const u1 = { x: (B.x - A.x) / L1, y: (B.y - A.y) / L1 };

    // Ground track along the departure runway (threshold → far end).
    for (let s = 0; s < L1; s += 40) pts.push(fromLocal(o, { x: A.x + u1.x * s, y: A.y + u1.y * s }));

    // Initial climb-out: stay on runway heading while gaining energy (~3–4 km).
    const climbOutM = 3500;
    for (let s = 0; s <= climbOutM; s += 100) pts.push(fromLocal(o, { x: B.x + u1.x * s, y: B.y + u1.y * s }));
    const climbEnd = { x: B.x + u1.x * climbOutM, y: B.y + u1.y * climbOutM };
    const C = fromLocal(o, climbEnd);

    // Arrival: final approach fix ~18 km from threshold on the landing runway axis (stable ~3° intercept).
    const T = toLocal(d, arr.start);
    const Z = toLocal(d, arr.end);
    const L2 = Math.max(1, Math.hypot(Z.x - T.x, Z.y - T.y));
    const u2 = { x: (Z.x - T.x) / L2, y: (Z.y - T.y) / L2 };
    const finalLen = 18000;
    const F = { x: T.x - u2.x * finalLen, y: T.y - u2.y * finalLen };
    const Fll = fromLocal(d, F);

    // Great-circle cruise body between end of departure turn and start of arrival turn.
    const gcDist = Math.max(1, haversineM(C, Fll));
    const turnOut = Math.min(18000, Math.max(6000, gcDist * 0.12));
    const turnIn = Math.min(18000, Math.max(6000, gcDist * 0.12));
    let fD = clamp(turnOut / gcDist, 0.02, 0.35);
    let fE = clamp(1 - turnIn / gcDist, 0.65, 0.98);
    if (fE <= fD + 0.05) {
      // Very short hop: keep a thin cruise segment so phase logic still works.
      fD = 0.42;
      fE = 0.58;
    }
    const eps = Math.min(0.01, (fE - fD) * 0.05);
    const Dpt = gcPoint(C, Fll, fD);
    const Ept = gcPoint(C, Fll, fE);
    const bearingD = bearingBetween(Dpt, gcPoint(C, Fll, fD + eps));
    const bearingE = bearingBetween(gcPoint(C, Fll, Math.max(0, fE - eps)), Ept);

    // Departure turn: runway heading → en-route course (Bezier in local frame).
    pts.push(...sampleBezier(o, climbEnd, u1, toLocal(o, Dpt), headingVector(bearingD), 350));
    const iD = pts.length - 1;

    // Cruise: sample the great circle densely enough for smooth heading/bank.
    const cruiseSteps = clamp(Math.ceil(haversineM(Dpt, Ept) / 6000), 48, 1800);
    for (let i = 1; i <= cruiseSteps; i += 1) pts.push(gcPoint(Dpt, Ept, i / cruiseSteps));
    const iE = pts.length - 1;

    // Arrival turn onto final, then straight-in to the threshold.
    pts.push(...sampleBezier(d, toLocal(d, Ept), headingVector(bearingE), F, u2, 350));
    for (let s = 200; s <= finalLen; s += 200) pts.push(fromLocal(d, { x: F.x + u2.x * s, y: F.y + u2.y * s }));
    const iT = pts.length - 1; // approximate threshold index

    // Landing rollout along the runway (most of the available length).
    for (let s = 40; s <= L2 * 0.9; s += 40) pts.push(fromLocal(d, { x: T.x + u2.x * s, y: T.y + u2.y * s }));

    // Unwrap longitudes across the antimeridian so polylines and interpolation stay continuous.
    let previous = pts[0].lng;
    pts.forEach(point => {
      while (point.lng - previous > 180) point.lng -= 360;
      while (point.lng - previous < -180) point.lng += 360;
      previous = point.lng;
    });

    const cum = [0];
    for (let i = 1; i < pts.length; i += 1) cum[i] = cum[i - 1] + haversineM(pts[i - 1], pts[i]);
    const pathEnd = cum[cum.length - 1];
    const head = pts.map((point, i) => bearingBetween(point, pts[Math.min(i + 1, pts.length - 1)]));
    head[head.length - 1] = head[head.length - 2] ?? dep.heading;

    // ── Distance markers (metres along path) ────────────────────────────
    const dRotate = L1 * 0.58;                         // VR — nose begins to rise
    const dLift = L1 * 0.72;                           // wheels leave the ground
    const dD = cum[iD];                                // end of departure turn / established on course
    const dE = cum[iE];                                // start of arrival turn / near TOD region
    const dTouch = cum[Math.min(iT, cum.length - 1)] + 350; // touchdown slightly past threshold
    const dCruiseStart = dD;                           // TOC treated at end of departure for short hops; refined below
    const dCruiseEnd = dE;

    // ── Cruise altitude from route length (schematic, flight-radar style) ──
    // Short hops stay lower; medium and long routes climb to a properly high cruise level,
    // like a real airliner, instead of levelling off just above the ground.
    const routeKm = pathEnd / 1000;
    let cruiseAltM = clamp(6800 + routeKm * 1.7, 7000, 11600); // may be lowered below if the climb distance cannot reach it

    // Climb / descent distances along the path. Always keep TOC < TOD < touchdown.
    const airborne = Math.max(2000, dTouch - dLift);
    let climbDist = clamp(Math.max(airborne * 0.28, cruiseAltM / Math.tan(4.5 * Math.PI / 180)), 6000, Math.min(150000, airborne * 0.45));
    let descentDist = clamp(Math.max(airborne * 0.22, cruiseAltM / Math.tan(3.6 * Math.PI / 180)), 6000, Math.min(180000, airborne * 0.42));
    if (climbDist + descentDist > airborne * 0.9) {
      const scale = (airborne * 0.9) / (climbDist + descentDist);
      climbDist *= scale;
      descentDist *= scale;
    }
    const dToc = dLift + climbDist;                    // top of climb
    const dTod = Math.max(dToc + 500, dTouch - descentDist); // top of descent
    const dFaf = Math.max(dTod + 400, dTouch - Math.min(finalLen * 0.85, (dTouch - dTod) * 0.55));

    // ── Continuous altitude, pitch, flight-path angle ───────────────────
    // Built from energy-aware phases with C¹ blends (smoothstep) so height and
    // pitch never kink — that also keeps the contrail free of cliffs.
    const alt = [];
    const altM = [];
    const pitch = [];
    const fpa = []; // flight-path angle (deg), for pitch = FPA + AoA

    // ── Take-off physics ────────────────────────────────────────────────
    //  1. Ground roll, then rotation at V_R: pitch rises smoothly to ~10° with the wheels still on the runway.
    //  2. Lift-off: the flight-path angle (γ) is 0 at the wheels-off moment and builds over ~600 m, so the plane starts
    //     to climb at once, not after a long level stretch with the nose up.
    //  3. Pitch attitude θ = γ + angle of attack (α). α is highest at lift-off (low speed) and bleeds off as the plane
    //     accelerates, so θ stays continuous with the rotation and goes up only moderately (~13°) while γ builds.
    //  4. The climb gradient is a fast initial climb that decays into a strong sustained climb, which holds
    //     most of the way to TOC and only rounds out to level in the last stretch — so the plane climbs
    //     visibly the whole way instead of flattening out just after lift-off.
    // Altitude is the integral of the gradient, so height, path angle and pitch always agree.
    const LOF_PITCH = 10;                    // deg, attitude at lift-off (= α, because γ is 0 there)
    const AOA_CLIMB = 5;                     // deg, α once the plane has accelerated to climb speed
    const AOA_CRUISE = 1.5;                  // deg, α (= pitch) in level cruise
    const SR = 600;                          // m to establish the climb angle after lift-off
    const STEP = 25;
    const S = Math.max(1000, climbDist);
    const ramp = x => smoothstep(x / SR);
    const fastClimb = x => ramp(x) * Math.exp(-x / 1500);          // strong, short-lived initial climb
    // Sustained climb: full gradient from ~600 m after lift-off until ~55% of the climb, then a smooth
    // round-out to level exactly at TOC (smoothstep keeps the TOC a curve, not a corner).
    const longClimb = x => ramp(x) * (1 - smoothstep((x - 0.55 * S) / (0.45 * S)));
    let I1 = 0;
    let I2 = 0;
    for (let x = STEP / 2; x < S; x += STEP) { I1 += fastClimb(x) * STEP; I2 += longClimb(x) * STEP; }
    let g1 = Math.tan(9 * Math.PI / 180);
    if (g1 * I1 > cruiseAltM * 0.6) g1 = cruiseAltM * 0.6 / I1;
    let g2 = Math.max(0, (cruiseAltM - g1 * I1) / I2);
    g2 = Math.min(g2, Math.max(0, Math.tan(15 * Math.PI / 180) - g1)); // never steeper than ~15°; cruise level drops only on the shortest hops
    const gradient = x => g1 * fastClimb(x) + g2 * longClimb(x);
    const climbTable = [0];
    for (let x = STEP; x <= S + STEP; x += STEP) climbTable.push(climbTable[climbTable.length - 1] + gradient(x - STEP / 2) * STEP);
    cruiseAltM = climbTable[Math.min(climbTable.length - 1, Math.round(S / STEP))];
    const climbAltAt = (x) => {
      const i = clamp(x / STEP, 0, climbTable.length - 1);
      const lo = Math.floor(i);
      return lerp(climbTable[lo], climbTable[Math.min(lo + 1, climbTable.length - 1)], i - lo);
    };

    const descentAltAt = (x) => {
      // x = 0 at TOD, 1 at touchdown. ~3° glide with a late flare.
      const u = clamp(x, 0, 1);
      // Ease into the descent, then hold a constant angle: no kink at top of descent.
      const eased = u < 0.15 ? u * u / 0.3 : u - 0.075;
      const glide = 1 - eased / 0.925;
      // Flare in the last ~8% of the descent distance: sink rate → 0.
      const flare = smoothstep((u - 0.88) / 0.12);
      const h = cruiseAltM * Math.pow(Math.max(0, glide), 1.05);
      return h * (1 - flare * 0.92);
    };

    cum.forEach((dist, i) => {
      let h = 0;
      let pathAngle = 0;
      let attitude = 0;

      if (dist < dLift) {
        // Ground roll + rotation: pitch rises to the lift-off attitude while the wheels stay on the runway.
        const rot = dist > dRotate ? smoothstep((dist - dRotate) / Math.max(1, dLift - dRotate)) : 0;
        attitude = LOF_PITCH * rot;
        pathAngle = 0;
        h = 0;
      } else if (dist < dToc) {
        const x = dist - dLift;
        h = Math.min(cruiseAltM, climbAltAt(x));
        pathAngle = Math.atan(gradient(x)) * 180 / Math.PI;
        // α: highest at lift-off, down to climb value as the plane accelerates, then toward the cruise value.
        const aoa = lerp(lerp(LOF_PITCH, AOA_CLIMB, smoothstep(x / SR)), AOA_CRUISE, smoothstep(x / S));
        attitude = pathAngle + aoa;   // θ = γ + α; at x = 0 this equals the rotation pitch exactly
      } else if (dist <= dTod) {
        h = cruiseAltM;
        pathAngle = 0;
        attitude = AOA_CRUISE; // level flight: pitch = α
      } else if (dist < dTouch) {
        const u = (dist - dTod) / Math.max(1, dTouch - dTod);
        const u1 = Math.max(0, u - 0.01);
        const u2 = Math.min(1, u + 0.01);
        h = Math.max(0, descentAltAt(u));
        const dh = descentAltAt(u2) - descentAltAt(u1);
        const ds = (u2 - u1) * Math.max(1, dTouch - dTod);
        pathAngle = Math.atan2(dh, Math.max(1, ds)) * 180 / Math.PI;
        if (u < 0.88) {
          attitude = pathAngle + 1.5; // approach attitude
        } else {
          // Flare: raise the nose while path angle goes to ~0.
          const flareT = smoothstep((u - 0.88) / 0.12);
          attitude = lerp(pathAngle + 1.5, 4.5, flareT);
        }
        // Ease out of the cruise attitude instead of stepping to the descent attitude at the top of descent.
        attitude = lerp(AOA_CRUISE, attitude, smoothstep(u / 0.03));
      } else {
        // Rollout: lower the nose, stay on the ground.
        const u = (dist - dTouch) / Math.max(1, pathEnd - dTouch);
        attitude = 4.5 * (1 - smoothstep(u / 0.25));
        pathAngle = 0;
        h = 0;
      }

      altM.push(Math.max(0, h));
      alt.push(cruiseAltM > 0 ? Math.max(0, h) / cruiseAltM : 0);
      pitch.push(attitude);
      fpa.push(pathAngle);
    });

    // ── Bank from turn rate (coordinated turn approximation) ────────────
    // φ ≈ atan(v²/(g·R)) but we only have heading change vs distance; use
    // dψ/ds scaled and smoothed, gated by being airborne.
    let bank = head.map((hdg, i) => {
      const lo = Math.max(0, i - 3);
      const hi = Math.min(head.length - 1, i + 3);
      const ds = Math.max(50, cum[hi] - cum[lo]);
      const dPsi = angleDiff(head[lo], head[hi]); // deg
      // Empirical: ~15–25° in a standard rate-ish en-route turn at our sample density.
      const raw = clamp(dPsi / (ds / 1000) * 7.5, -28, 28);
      return raw * smoothstep(alt[i] / 0.08);
    });
    for (let pass = 0; pass < 4; pass += 1) {
      bank = bank.map((value, i) => {
        let sum = 0, count = 0;
        for (let j = Math.max(0, i - 2); j <= Math.min(bank.length - 1, i + 2); j += 1) {
          sum += bank[j];
          count += 1;
        }
        return sum / count;
      });
    }

    // ── Time model: continuous ground-speed schedule ────────────────────
    // Relative speeds (dimensionless). Integrated so ∫v dt covers the path in focusSeconds.
    // Take-off accelerates, climb is slower than cruise, cruise is steady, descent slows,
    // approach is slowest airborne, rollout decelerates to a stop.
    const V = {
      rotate: 0.3,
      lift: 0.42,
      climb: 0.62,
      cruise: 1.0,
      descent: 0.72,
      approach: 0.42,
      touch: 0.28,
      stop: 0.02
    };

    const speedAtDist = (s, v = V) => {
      if (s <= dRotate) {
        const u = s / Math.max(1, dRotate);
        // Rolling start: the plane is already moving briskly at brakes release and keeps
        // accelerating, instead of crawling from a standstill for the first half of the roll.
        return v.rotate * (0.35 + 0.65 * u * u);
      }
      if (s <= dLift) {
        const u = (s - dRotate) / Math.max(1, dLift - dRotate);
        return lerp(v.rotate, v.lift, u);
      }
      if (s <= dToc) {
        const u = (s - dLift) / Math.max(1, dToc - dLift);
        // Accelerate toward climb speed, then toward cruise as we near TOC.
        return lerp(v.lift, lerp(v.climb, v.cruise, smoothstep(u)), smoothstep(u));
      }
      if (s <= dTod) return v.cruise;
      if (s <= dFaf) {
        const u = (s - dTod) / Math.max(1, dFaf - dTod);
        return lerp(v.cruise, v.descent, smoothstep(u));
      }
      if (s <= dTouch) {
        const u = (s - dFaf) / Math.max(1, dTouch - dFaf);
        return lerp(v.descent, v.approach, smoothstep(u));
      }
      {
        const u = (s - dTouch) / Math.max(1, pathEnd - dTouch);
        return lerp(v.touch, v.stop, smoothstep(u));
      }
    };

    // ── Perceived-speed clamps ─────────────────────────────────────────────
    // The on-screen speed of a phase is roughly (pathEnd / focusSeconds) × v_rel, so on long-duration
    // flights the take-off roll crawls like taxiing, and on short fast hops the approach screams over
    // the map. Clamp the take-off / climb phases to a brisk minimum and the descent / approach to a
    // gentle maximum, then let cruise absorb the difference so the total session length is unchanged:
    // the take-off feels punchy, and cruise runs slightly later to compensate.
    const integrateTotal = (v) => {
      let t = 0;
      for (let i = 1; i <= 160; i += 1) {
        const sa = pathEnd * ((i - 1) / 160);
        const sb = pathEnd * (i / 160);
        t += (sb - sa) / Math.max(0.04, 0.5 * (speedAtDist(sa, v) + speedAtDist(sb, v)));
      }
      return t;
    };
    const baseSpeed = pathEnd / Math.max(60, focusSeconds || totalSeconds); // m/s on screen at v_rel = 1
    const vEff = { ...V };
    let scale = pathEnd / integrateTotal(vEff);
    const scale0 = scale;
    for (let iter = 0; iter < 6; iter += 1) {
      const k = Math.max(1, baseSpeed * scale); // absolute m/s per unit of v_rel
      vEff.rotate = Math.min(0.5, Math.max(V.rotate, 80 / k));   // roll: at least a brisk taxi→roll
      vEff.lift = Math.min(0.7, Math.max(V.lift, 135 / k));      // lift-off: reads as a take-off
      vEff.climb = Math.min(0.9, Math.max(V.climb, 180 / k));    // climb-out: genuinely fast
      vEff.descent = Math.max(0.3, Math.min(V.descent, 125 / k)); // descent: not a dive on short hops
      vEff.approach = Math.max(0.16, Math.min(V.approach, 90 / k)); // final: gentle over the ground
      vEff.touch = Math.max(0.08, Math.min(V.touch, 60 / k));    // flare / rollout
      scale = pathEnd / integrateTotal(vEff);
    }
    // Compensation: only slow cruise back down when the take-off was boosted (long flights), so
    // cruise keeps roughly its original absolute speed and the freed time goes back to the leg.
    if (scale > scale0 * 1.001) {
      vEff.cruise = Math.max(0.55, Math.min(1, V.cruise * scale0 / scale));
    }

    // Integrate ds/v to get time fractions for each phase (then scale to focusSeconds).
    const Nint = 400;
    const timeCum = [0];
    let tAcc = 0;
    for (let i = 1; i <= Nint; i += 1) {
      const s0 = pathEnd * ((i - 1) / Nint);
      const s1 = pathEnd * (i / Nint);
      const v = Math.max(0.04, 0.5 * (speedAtDist(s0, vEff) + speedAtDist(s1, vEff)));
      tAcc += (s1 - s0) / v;
      timeCum.push(tAcc);
    }
    const totalTimeUnits = Math.max(1e-6, tAcc);

    // Phase weights as fractions of the session (from the speed model).
    const timeAt = (s) => {
      const u = clamp(s / pathEnd, 0, 1) * Nint;
      const lo = Math.floor(u);
      const hi = Math.min(Nint, lo + 1);
      const t = u - lo;
      return ((timeCum[lo] * (1 - t) + timeCum[hi] * t) / totalTimeUnits);
    };

    const w1 = clamp(timeAt(dToc), 0.04, 0.22);           // release → TOC
    const w3 = clamp(1 - timeAt(dTod), 0.06, 0.22);        // TOD → stop
    // Cruise gets whatever remains; s0 kept for mild post-climb speed ease in distanceAt.
    const s0 = 1.15;

    // Legacy names used elsewhere: dD ≈ TOC side of en-route, dE ≈ TOD side.
    return {
      pts, cum, head, alt, altM, cruiseAltM, pitch, bank, fpa,
      dLift, dRotate, dToc, dTod, dFaf, dTouch,
      dD: dToc, dE: dTod,
      w1, w3, s0,
      end: pathEnd,
      speedAtDist, timeAt, totalTimeUnits, timeCum, Nint,
      depRunway: dep.name, arrRunway: arr.name
    };
  }

  // Maps timer progress (0..1) → distance along the path using the integrated speed schedule.
  // Guarantees: s(0)=0, s(1)=end, continuous v, realistic accel/decel through each phase.
  function distanceAt(fraction) {
    const f = clamp(fraction, 0, 1);
    const fp = flightPath;
    if (!fp || !fp.end) return 0;

    // Invert timeAt(s) ≈ f by binary search on the precomputed integral.
    if (fp.timeCum && fp.Nint) {
      const target = f * fp.totalTimeUnits;
      let lo = 0;
      let hi = fp.Nint;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (fp.timeCum[mid] < target) lo = mid; else hi = mid;
      }
      const t0 = fp.timeCum[lo];
      const t1 = fp.timeCum[hi];
      const u = (target - t0) / Math.max(1e-9, t1 - t0);
      return fp.end * ((lo + clamp(u, 0, 1)) / fp.Nint);
    }

    // Fallback if the integral table is missing.
    if (f <= fp.w1) return (fp.dD || fp.dToc || 0) * Math.pow(f / Math.max(1e-6, fp.w1), 1.5);
    if (f >= 1 - fp.w3) {
      const u = (f - (1 - fp.w3)) / Math.max(1e-6, fp.w3);
      const dStart = fp.dE || fp.dTod || fp.end * 0.8;
      return dStart + (fp.end - dStart) * (1 - Math.pow(1 - u, 1.5));
    }
    const g = (f - fp.w1) / Math.max(1e-6, 1 - fp.w1 - fp.w3);
    const d0 = fp.dD || fp.dToc || 0;
    const d1 = fp.dE || fp.dTod || fp.end;
    return d0 + (d1 - d0) * g;
  }

  function stateAtDistance(distance) {
    const { pts, cum, head, alt, altM, pitch, bank } = flightPath;
    const dist = clamp(distance, 0, flightPath.end);
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= dist) lo = mid; else hi = mid;
    }
    const t = clamp((dist - cum[lo]) / ((cum[hi] - cum[lo]) || 1), 0, 1);
    return {
      lat: lerp(pts[lo].lat, pts[hi].lat, t),
      lng: lerp(pts[lo].lng, pts[hi].lng, t),
      alt: lerp(alt[lo], alt[hi], t),
      altM: lerp(altM[lo], altM[hi], t),
      pitch: lerp(pitch[lo], pitch[hi], t),
      bank: lerp(bank[lo], bank[hi], t),
      heading: lerpAngle(head[lo], head[hi], t),
      dist,
      index: lo
    };
  }

  // Exact progress, even between the timer's one-second ticks.
  function liveFraction(wallClock = Date.now()) {
    if (interval && mode === 'focus') {
      const remaining = Math.max(0, (endAt - wallClock) / 1000);
      return clamp((focusElapsed + totalSeconds - remaining) / focusSeconds, 0, 1);
    }
    return currentFraction;
  }
  function setProgressLabel(fraction) {
    const pct = Math.round(fraction * 100);
    if (pct === lastPct) return;
    lastPct = pct;
    routeProgressLabel.textContent = _t('session.progress', { pct });
    onProgress(pct);
  }
  function updateMap(fraction) {
    currentFraction = fraction;
    setProgressLabel(fraction);
  }
  function flightParams(withFlight) {
    const params = new URLSearchParams({ origin: origin.code, destination: destination.code, duration: duration[0] });
    if (breakValue !== '5') params.set('breaks', breakValue);
    if (withFlight && flightId) params.set('flight', flightId);
    return params;
  }
  function persistFlight(routeElapsed) {
    if (!flights || !flightId) return;
    const record = flights.get(flightId);
    if (!record || record.status === 'completed') return;
    const done = routeElapsed >= focusSeconds;
    flights.update(flightId, { elapsed: Math.floor(routeElapsed), status: done ? 'completed' : 'ongoing' });
  }
  function startFlightRecord() {
    if (!flights || flightId) return;
    // flights.create() returns the whole record object; resume needs its id string.
    flightId = flights.create({ origin: origin.code, destination: destination.code, duration: duration[0], breaks: breakValue, total: focusSeconds }).id;
    window.history.replaceState(null, '', `?${flightParams(true)}`);
  }
  function setClock() {
    const timeText = formatTime(remainingSeconds);
    clock.textContent = timeText;
    // Width of the text in em (digits are wider than colons) so the timer can shrink to fit its card.
    const digitCount = (timeText.match(/\d/g) || []).length;
    clock.style.setProperty('--timer-em', (digitCount * 0.6 + (timeText.length - digitCount) * 0.34).toFixed(2));
    const routeElapsed = Math.min(focusSeconds, focusElapsed + (mode === 'focus' ? totalSeconds - remainingSeconds : 0));
    updateMap(routeElapsed / focusSeconds);
    persistFlight(routeElapsed);
    if (origin && destination) updateStage();
    const now = new Date();
    currentTime.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const running = Boolean(interval);
    renderPlayText();
    playIcon.innerHTML = running
      ? '<rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect>'
      : '<polygon points="6 4 20 12 6 20 6 4"></polygon>';
  }
  function renderPlayText() {
    playText.textContent = interval ? _t('session.pause') : remainingSeconds < totalSeconds ? _t('session.resume') : _t('session.start');
  }
  function renderModeText() {
    modeText.textContent = mode === 'focus' ? _t('session.focus') : mode === 'shortBreak' ? _t('session.shortBreak') : _t('session.longBreak');
  }
  function phaseDuration() {
    return mode === 'focus' ? focusMin * 60 : (mode === 'longBreak' ? longBreakMin : shortBreakMin) * 60;
  }
  function setMode(nextMode) {
    mode = nextMode;
    document.body.classList.toggle('mode-break', mode !== 'focus');
    renderModeText();
    modeIcon.innerHTML = mode === 'focus'
      ? '<path d="M12 2v4"></path><path d="M12 18v4"></path><path d="m4.93 4.93 2.83 2.83"></path><path d="m16.24 16.24 2.83 2.83"></path><path d="M2 12h4"></path><path d="M18 12h4"></path><path d="m4.93 19.07-2.83 2.83"></path><path d="m16.24 7.76 2.83-2.83"></path>'
      : '<path d="M10 2v2"></path><path d="M14 2v2"></path><path d="M12 14v-4"></path><path d="m12 14 3 2"></path><circle cx="12" cy="14" r="8"></circle>';
    totalSeconds = phaseDuration();
    remainingSeconds = totalSeconds;
  }
  function tick() {
    remainingSeconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    setClock();
    if (remainingSeconds === 0) {
      stopTimer();
      if (mode === 'focus') {
        focusElapsed = Math.min(focusSeconds, focusElapsed + totalSeconds);
        completedFocusSessions += 1;
        if (breakValue === 'off') {
          setMode('focus');
          focusElapsed = focusSeconds;
          setStatus('session.status.complete');
        } else {
          setMode(completedFocusSessions % cycleLength === 0 ? 'longBreak' : 'shortBreak');
          setStatus('session.status.focusDone');
        }
      } else {
        setMode('focus');
        if (focusElapsed >= focusSeconds) {
          focusElapsed = 0;
          setStatus('session.status.complete');
        } else {
          setStatus('session.status.breakDone');
        }
      }
      setClock();
    }
  }
  // MapLibre custom layer: renders the plane (and its shadow) with Three.js inside the map's own WebGL context.
  function createPlaneLayer({ maplibregl, THREE, GLTFLoader }) {
    let camera;
    let planeScene;
    let shadowScene;
    let renderer;
    let model;
    let modelReady = false;
    let gear;
    let environmentReady = false;
    const model_strobes = [];
    const model_beacons = [];
    let trailScene;
    let trailRibbons = [];
    let engineLateral = { right: 0.46, left: -0.5 }; // engine offsets from the centreline, in model units (set once the GLB is measured)
    const wrap180 = degrees => ((degrees + 540) % 360) - 180;
    const TRAIL_SAMPLES = 56;
    const TRAIL_START = 0.3;     // model units behind the plane's centre where the trail starts (the engine exhausts)
    const TRAIL_FADE_IN = 2.4;   // model units over which it fades in, so it appears behind the tail, not through it
    const TRAIL_ENGINE_HEIGHT = 0.5; // model units below the plane's centre
    return {
      id: 'plane-3d',
      type: 'custom',
      renderingMode: '3d',
      onAdd(mapInstance, gl) {
        // A virtual camera 20 units above the plane gives reflections and highlights a sensible viewpoint.
        camera = new THREE.Camera();
        camera.position.set(0, 0, 20);
        camera.updateMatrixWorld(true);
        planeScene = new THREE.Scene();
        shadowScene = new THREE.Scene();
        planeScene.add(new THREE.HemisphereLight(0xdff0ff, 0x6b7f93, 0.35));
        const sun = new THREE.DirectionalLight(0xfff4e0, 2.1);
        sun.position.set(-0.5, -0.4, 1).normalize();
        planeScene.add(sun);
        const fill = new THREE.DirectionalLight(0xa9d0ff, 0.5);
        fill.position.set(0.7, 0.6, 0.35).normalize();
        planeScene.add(fill);
        renderer = new THREE.WebGLRenderer({ canvas: mapInstance.getCanvas(), context: gl, antialias: true });
        renderer.autoClear = false;
        renderer.setPixelRatio(1);
        // Condensation trail, drawn in the same pass as the plane so it can never lag behind it.
        // Three ribbons: a soft centre puff and one thin line per engine. Vertices carry their own alpha.
        trailScene = new THREE.Scene();
        const trailMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
        const makeRibbon = config => {
          const geometry = new THREE.BufferGeometry();
          const positions = new Float32Array(TRAIL_SAMPLES * 3 * 3);
          const colors = new Float32Array(TRAIL_SAMPLES * 3 * 4).fill(1);
          const indices = [];
          for (let i = 0; i < TRAIL_SAMPLES - 1; i += 1) {
            for (let k = 0; k < 2; k += 1) {
              const a = i * 3 + k;
              const b = a + 1;
              const c = a + 3;
              const d = a + 4;
              indices.push(a, c, b, b, c, d);
            }
          }
          geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
          geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
          geometry.setIndex(indices);
          const mesh = new THREE.Mesh(geometry, trailMaterial);
          mesh.frustumCulled = false;
          mesh.renderOrder = 2;
          trailScene.add(mesh);
          return { ...config, mesh, positions, colors };
        };
        trailRibbons = [
          makeRibbon({ side: 0, w0: 0.3, w1: 0.62, alpha: 0.38 }),     // soft centre puff
          makeRibbon({ side: -1, w0: 0.1, w1: 0.2, alpha: 0.95 }),     // port engine
          makeRibbon({ side: 1, w0: 0.1, w1: 0.2, alpha: 0.95 })       // starboard engine
        ];

        const modelUrl = new URL('models/A320.glb', document.baseURI).href;
        new GLTFLoader().load(modelUrl, gltf => {
          const modelRoot = gltf.scene;
          const shellMeshes = [];
          modelRoot.traverse(object => { if (object.isMesh) shellMeshes.push(object); });
          // Detail pass (plane-model.js): landing gear, spinning engine fans, clear-coated paint. Done before
          // measuring so the tyres, not the engine bottoms, define where the ground is.
          const detail = window.StudyQPlane.enhanceGLB(THREE, modelRoot, renderer.capabilities.getMaxAnisotropy());
          // Smooth the faceting of the low-poly shell with crease-aware normals (keeps the hard edges, rounds the curves).
          import('https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/utils/BufferGeometryUtils.js')
            .then(utils => shellMeshes.forEach(mesh => { mesh.geometry = utils.toCreasedNormals(mesh.geometry, 38 * Math.PI / 180); }))
            .catch(error => console.warn('[StudyQ Airways] Smooth normals unavailable:', error));
          modelRoot.updateMatrixWorld(true);
          const bounds = new THREE.Box3().setFromObject(modelRoot);
          const size = bounds.getSize(new THREE.Vector3());
          const center = bounds.getCenter(new THREE.Vector3());
          // The A320.glb is Y-up: nose along +X, up along +Y, right wing along +Z, wingspan = size.z.
          // The map layer is Z-up with the nose along +Y and the right wing along +X, so the model is
          // re-oriented inside a pivot group. The pivot sits on the plane's centre in plan view,
          // so the plane yaws and banks around its own middle and stays on the runway centreline.
          const fitScale = PLANE_MODEL_SPAN / size.z;
          modelRoot.position.set(-center.x, -bounds.min.y + -GROUND_OFFSET / fitScale, -center.z);
          const fit = new THREE.Group();
          fit.scale.setScalar(fitScale);
          fit.add(modelRoot);
          const orient = new THREE.Group();
          orient.quaternion.setFromRotationMatrix(new THREE.Matrix4().set(
            0, 0, 1, 0,   // app X (right wing) <- model Z
            1, 0, 0, 0,   // app Y (nose)       <- model X
            0, 1, 0, 0,   // app Z (up)         <- model Y
            0, 0, 0, 1
          ));
          orient.add(fit);
          const root = new THREE.Group();
          root.add(orient);
          root.traverse(object => { if (object.isMesh) { object.castShadow = false; object.frustumCulled = false; } });
          model = { root, parts: { strobes: [], beacons: [], landing: [], fans: detail.fans, gear: detail.gear } };
          gear = model.parts.gear;
          // Visible tire smoke on touchdown / landing roll
          {
            const count = 260;
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
            geometry.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(count), 1));
            geometry.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(count), 1));
            // Point sizes are set in screen pixels: size attenuation does not work with the map's camera matrix.
            const material = new THREE.ShaderMaterial({
              transparent: true, depthWrite: false,
              uniforms: { uPx: { value: 60 } },
              vertexShader: `attribute float aSize; attribute float aAlpha; uniform float uPx; varying float vAlpha;
                void main() { vAlpha = aAlpha; gl_PointSize = aSize * uPx;
                  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
              fragmentShader: `varying float vAlpha;
                void main() { float d = length(gl_PointCoord - 0.5) * 2.0;
                  float a = (1.0 - smoothstep(0.15, 1.0, d)) * vAlpha;
                  if (a < 0.005) discard;
                  gl_FragColor = vec4(vec3(0.86, 0.87, 0.89), a); }`
            });
            const smoke = new THREE.Points(geometry, material);
            smoke.frustumCulled = false;
            smoke.visible = false;
            smoke.userData = { ages: new Float32Array(count), lives: new Float32Array(count), count, next: 0, last: 0, carry: 0, down: true };
            modelRoot.add(smoke);
            model.smoke = smoke;
          }
          planeScene.add(root);
          const shadow = root.clone(true);
          const shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide });
          shadow.traverse(object => { if (object.isMesh) object.material = shadowMaterial; });
          shadow.scale.z = 0.02; // flatten in map space (root has no rotation of its own)
          shadowScene.add(shadow);
          model.shadowGear = shadow.getObjectByName('gear');

          // Engine positions measured from the GLB (right engine z ≈ +5.0 m, left ≈ -5.4 m from the centreline).
          engineLateral = { right: (4.95 - center.z) * fitScale, left: (-5.45 - center.z) * fitScale };

          // Navigation lights, added to the model after the shadow clone so they cast no shadow.
          // Positions are in the GLB's own space (nose +X, up +Y, right wing +Z), sizes in model units.
          const glowTexture = (() => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 64;
            const ctx = canvas.getContext('2d');
            const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
            gradient.addColorStop(0, 'rgba(255,255,255,1)');
            gradient.addColorStop(0.28, 'rgba(255,255,255,.6)');
            gradient.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, 64, 64);
            const texture = new THREE.CanvasTexture(canvas);
            texture.colorSpace = THREE.SRGBColorSpace;
            return texture;
          })();
          const addLight = (color, x, y, z, size, list) => {
            const group = new THREE.Group();
            group.position.set(x, y, z);
            const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
            glow.scale.setScalar(size * 3.2 / fitScale);
            const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, color, transparent: true, depthWrite: false, toneMapped: false }));
            core.scale.setScalar(size * 1.1 / fitScale);
            group.add(glow, core);
            group.traverse(object => { object.frustumCulled = false; });
            modelRoot.add(group);
            if (list) list.push(group);
            return group;
          };
          addLight('#22ff66', -6.9, 3.35, 17.6, 0.05);                      // starboard (right) wingtip: green
          addLight('#ff2a3a', -6.9, 3.35, -17.65, 0.05);                    // port (left) wingtip: red
          addLight('#ffffff', -21.3, 1.8, 0.05, 0.045);                     // steady white tail light
          addLight('#ffffff', -7.5, 3.3, 17.5, 0.06, model_strobes);        // wingtip strobes
          addLight('#ffffff', -7.5, 3.3, -17.55, 0.06, model_strobes);
          addLight('#ffffff', -21.1, 2.1, 0.05, 0.06, model_strobes);       // tail strobe
          addLight('#ff2a2a', -4, 2.75, 0, 0.06, model_beacons);            // anti-collision beacons, top and belly
          addLight('#ff2a2a', -4, -1.75, 0, 0.06, model_beacons);
          // Landing lights: nose-gear taxi light and wing-root landing lights, on below ~60% of cruise height.
          addLight('#fff4d6', 10.9, -1.7, 0, 0.07, model.parts.landing);
          addLight('#fff4d6', 2.6, -0.9, 2.9, 0.07, model.parts.landing);
          addLight('#fff4d6', 2.6, -0.9, -2.9, 0.07, model.parts.landing);
          model.parts.strobes.push(...model_strobes);
          model.parts.beacons.push(...model_beacons);
          modelReady = true;
          mapInstance.triggerRepaint();
        }, event => {
          if (event.total) console.info(`[StudyQ Airways] A320 model ${Math.round(event.loaded / event.total * 100)}% loaded`);
        }, error => {
          console.error('[StudyQ Airways] A320 model failed to load:', modelUrl, error);
          showMapProblem('The A320 model could not be loaded. Check the browser console for its file request error.');
        });
      },
      render(gl, args) {
        if (!planeState || !modelReady) return;
        // Three keeps its own idea of the viewport; resync it every frame or the plane drifts after any resize.
        renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        if (!environmentReady) {
          environmentReady = true;
          try {
            planeScene.environment = window.StudyQPlane.createEnvironment(THREE, renderer);
            planeScene.environmentIntensity = 0.85;
          } catch (error) {
            console.warn('[StudyQ Airways] Plane reflections unavailable:', error);
          }
          renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        }
        const matrix = new THREE.Matrix4().fromArray(args?.defaultProjectionData?.mainMatrix ?? args?.modelViewProjectionMatrix ?? args);
        const { lat, heading, pitch, bank, alt, altM } = planeState;
        // Draw the plane in the world copy the camera is looking at (matters on routes across the date line).
        const lng = planeState.lng + 360 * Math.round((map.getCenter().lng - planeState.lng) / 360);
        const position = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
        const metersPerPixel = 78271.51696402048 * Math.cos(rad(lat)) / Math.pow(2, map.getZoom());
        // Real size when zoomed in on the runway, constant on-screen size when zoomed out.
        // Zooming in beyond the automatic zoom magnifies the plane along with the map (instead of leaving it a 64 px
        // icon on an ever bigger map), so you really zoom in on the plane. Computed live from the map's zoom so it is
        // smooth during the gesture itself.
        const zoomBoost = planeZoomBoost(map.getZoom(), planeState);
        const basePx = planePixelSpan(scheduledZoom(planeState));
        const spanMeters = Math.max(PLANE_REAL_SPAN_M, basePx * zoomBoost * metersPerPixel);
        const scale = position.meterInMercatorCoordinateUnits() * spanMeters / PLANE_MODEL_SPAN;
        const heightNow = heightUnits(altM, alt, metersPerPixel, spanMeters / PLANE_MODEL_SPAN);
        const flip = new THREE.Vector3(scale, -scale, scale);
        const yaw = new THREE.Matrix4().makeRotationZ(-rad(heading));
        const roll = new THREE.Matrix4().makeRotationY(rad(bank));
        const eye = new THREE.Matrix4().makeTranslation(0, 0, 20); // cancels the virtual camera's view transform

        const t = performance.now() / 1000;
        const strobeCycle = t % 1.4;
        const strobeOn = strobeCycle < 0.07 || (strobeCycle > 0.2 && strobeCycle < 0.27);
        const beaconOn = (t % 1.2) < 0.14;
        const gearDown = altM < 90; // retracted shortly after lift-off, once the climb is established
        model.parts.gear.visible = gearDown;
        if (model.shadowGear) model.shadowGear.visible = gearDown;
        model.parts.fans.forEach((fan, index) => { fan.rotation.x = t * (index ? 9 : 9.7); });
        model.parts.landing.forEach(light => { light.visible = altM < 3050; }); // on below 10,000 ft
        model.parts.strobes.forEach(light => { light.visible = strobeOn; });
        model.parts.beacons.forEach(light => { light.visible = beaconOn; });

        // Tire smoke: a burst at touchdown, then billowing clouds behind the main gear that fade during the roll-out.
        if (model.smoke && flightPath) {
          const smoke = model.smoke;
          const d = smoke.userData;
          const g = smoke.geometry.attributes;
          const pos = g.position.array;
          const dt = d.last ? Math.min(0.05, t - d.last) : 0.016;
          d.last = t;
          const down = planeState.dist >= flightPath.dTouch;
          const uRoll = (planeState.dist - flightPath.dTouch) / Math.max(1, flightPath.end - flightPath.dTouch);
          const intensity = down && altM < 8 && uRoll < 0.97 ? Math.max(0, 1 - uRoll) : 0;
          d.carry += intensity > 0 ? (25 + 75 * intensity) * dt : 0;
          if (down && !d.down) d.carry += 60; // the puff as the wheels hit the runway
          d.down = down;
          while (d.carry >= 1) {
            d.carry -= 1;
            const i = d.next++ % d.count;
            const side = Math.random() < 0.5 ? 1 : -1;
            pos[i * 3] = -2.15 + (Math.random() - 0.5) * 1.2;
            pos[i * 3 + 1] = -3.15 + Math.random() * 0.5;
            pos[i * 3 + 2] = side * (3.5 + Math.random() * 0.8);
            d.ages[i] = 0;
            d.lives[i] = 1.2 + Math.random() * 1.6;
          }
          let any = false;
          for (let i = 0; i < d.count; i += 1) {
            d.ages[i] += dt;
            const u = d.lives[i] > 0 ? d.ages[i] / d.lives[i] : 1;
            if (u >= 1) { d.lives[i] = 0; g.aAlpha.array[i] = 0; continue; }
            const drag = 1 - 0.7 * u;
            pos[i * 3] -= (6 + (i % 5)) * drag * dt;                 // blown backwards
            pos[i * 3 + 1] += (0.8 + (i % 3) * 0.5) * drag * dt;     // rising
            pos[i * 3 + 2] += Math.sign(pos[i * 3 + 2]) * 1.2 * drag * dt; // spreading
            g.aSize.array[i] = 0.1 + 0.36 * Math.sqrt(u);            // share of the wingspan
            g.aAlpha.array[i] = 0.42 * Math.min(1, u / 0.08) * (1 - u) * (1 - u);
            any = true;
          }
          g.position.needsUpdate = g.aSize.needsUpdate = g.aAlpha.needsUpdate = true;
          smoke.material.uniforms.uPx.value = basePx * zoomBoost * (window.devicePixelRatio || 1);
          smoke.visible = any;
          if (any) map.triggerRepaint();
        }

        const shadowOffset = heightNow * scale * 0.32; // keep the shadow roughly where it was despite the higher cruise height
        const shadowTransform = new THREE.Matrix4()
          .makeTranslation(position.x + shadowOffset, position.y + shadowOffset, position.z + scale * 0.01)
          .scale(flip).multiply(yaw).multiply(roll);
        camera.projectionMatrix = matrix.clone().multiply(shadowTransform).multiply(eye);
        renderer.resetState();
        renderer.render(shadowScene, camera);

        const lift = (GROUND_OFFSET + heightNow) * scale;
        const planeTransform = new THREE.Matrix4()
          .makeTranslation(position.x, position.y, position.z + lift)
          .scale(flip).multiply(yaw)
          .multiply(new THREE.Matrix4().makeRotationX(rad(pitch)).multiply(roll));
        camera.projectionMatrix = matrix.clone().multiply(planeTransform).multiply(eye);
        renderer.clearDepth();
        renderer.render(planeScene, camera);

        // Trail: vertices are built relative to the plane (in float64, then uploaded), so there is no
        // float32 precision wobble at the huge mercator coordinates, and it is rebuilt every frame in
        // lock-step with the plane and camera.
        const metersPerUnit = spanMeters / PLANE_MODEL_SPAN;
        const headDistance = planeState.dist - TRAIL_START * metersPerUnit;
        const trailLength = Math.max(1, TRAIL_PX * (basePx / PLANE_PIXEL_SPAN) * zoomBoost * metersPerPixel);
        const n = TRAIL_SAMPLES;
        const px = new Float64Array(n);
        const py = new Float64Array(n);
        const pz = new Float64Array(n);
        const visibility = new Float64Array(n);
        let anyVisible = false;
        for (let i = 0; i < n; i += 1) {
          const sample = stateAtDistance(headDistance - trailLength * (i / (n - 1)));
          const sampleLng = lng + wrap180(sample.lng - planeState.lng);
          const m = maplibregl.MercatorCoordinate.fromLngLat([sampleLng, sample.lat], 0);
          px[i] = (m.x - position.x) / scale;
          py[i] = -(m.y - position.y) / scale;
          pz[i] = GROUND_OFFSET + heightUnits(sample.altM, sample.alt, metersPerPixel, metersPerUnit) - TRAIL_ENGINE_HEIGHT;
          visibility[i] = smoothstep((sample.alt - 0.55) / 0.35);
          if (visibility[i] > 0.01) anyVisible = true;
        }
        trailScene.visible = anyVisible;
        if (anyVisible) {
          // Smooth tangents from neighbouring samples (index 0 is the head, next to the plane).
          const rx = new Float64Array(n);
          const ry = new Float64Array(n);
          for (let i = 0; i < n; i += 1) {
            const fx = px[Math.max(i - 1, 0)] - px[Math.min(i + 1, n - 1)];
            const fy = py[Math.max(i - 1, 0)] - py[Math.min(i + 1, n - 1)];
            const len = Math.hypot(fx, fy) || 1;
            rx[i] = fy / len;   // right-hand normal of the direction of travel
            ry[i] = -fx / len;
          }
          const trailUnits = trailLength / metersPerUnit;
          trailRibbons.forEach(ribbon => {
            const lateral = ribbon.side === 0 ? 0 : ribbon.side > 0 ? engineLateral.right : engineLateral.left;
            for (let i = 0; i < n; i += 1) {
              const u = i / (n - 1);
              const fadeIn = smoothstep(clamp(u * trailUnits / TRAIL_FADE_IN, 0, 1));
              const alpha = ribbon.alpha * visibility[i] * fadeIn * Math.pow(1 - u, 1.3);
              const half = lerp(ribbon.w0, ribbon.w1, u) / 2;
              for (let k = 0; k < 3; k += 1) {
                const offset = lateral + (k - 1) * half;
                const v = (i * 3 + k) * 3;
                ribbon.positions[v] = px[i] + rx[i] * offset;
                ribbon.positions[v + 1] = py[i] + ry[i] * offset;
                ribbon.positions[v + 2] = pz[i];
                ribbon.colors[(i * 3 + k) * 4 + 3] = k === 1 ? alpha : 0;
              }
            }
            ribbon.mesh.geometry.attributes.position.needsUpdate = true;
            ribbon.mesh.geometry.attributes.color.needsUpdate = true;
          });
          const trailTransform = new THREE.Matrix4().makeTranslation(position.x, position.y, position.z).scale(flip);
          camera.projectionMatrix = matrix.clone().multiply(trailTransform).multiply(eye);
          renderer.render(trailScene, camera);
        }
      }
    };
  }

  function createPin(kind, code) {
    const pin = document.createElement('div');
    pin.className = `route-pin route-pin--${kind}`;
    pin.innerHTML = '<span class="route-pin-dot"></span><span class="route-pin-label"></span>';
    pin.querySelector('.route-pin-label').textContent = code;
    return pin;
  }

  function showMapProblem(key) {
    fallback.hidden = false;
    setFallback(key);
  }

  // ── Camera, lines and animation loop ─────────────────────────────────
  // Follow easing: one shared time constant for centre AND zoom (the old version used two,
  // so the zoom chased the centre and the camera oscillated). After a short ease the camera
  // locks rigidly onto the plane, so the motion is exactly as smooth as the plane's own path.
  const FOLLOW_EASE = 1.1;    // seconds of gentle easing after the camera mode changes
  const FOLLOW_TAU = 0.28;    // smoothing constant while easing
  function setFollowing(on) {
    following = on;
    lockTime = 0;
    // Re-centre on the plane and drop any manual tilt when follow is (re)enabled.
    if (on) { followOffset = { x: 0, y: 0 }; userPitchOffset = 0; }
    applyZoomAnchor();
    if (!cameraToggle) return;
    cameraToggle.setAttribute('aria-pressed', String(on));
    cameraToggle.querySelector('span').textContent = on ? _t('session.following') : _t('session.follow');
  }

  // Height of the plane above its shadow, in model units. Near the ground this is the real height in metres, so a take-off
  // climb looks like a take-off climb at any zoom; it is soft-capped in pixels so a steep climb never lifts the plane out of
  // the frame, and never lower than the schematic cruise height (so cruise looks as before).
  function heightUnits(altM, alt01, metersPerPixel, unitMeters) {
    // Continuous schematic height from ground to cruise — same curve for the plane and the contrail,
    // so the climb→cruise transition never forms a visual cliff.
    const t = clamp(alt01, 0, 1);
    // Slightly front-loaded ease that keeps rising through the whole climb (a pure smoothstep
    // flattened out too early and left the plane hugging the ground mid-climb).
    const eased = t * (0.3 + 0.7 * t);
    // A little real lift near the runway so take-off still reads at close zoom
    const groundBoost = Math.min(Math.max(0, altM) / Math.max(unitMeters, 1), CRUISE_HEIGHT * 0.65) * (1 - eased);
    return groundBoost + CRUISE_HEIGHT * eased;
  }

  // How much bigger than its normal on-screen size the plane is drawn: 1 at the automatic zoom, doubling per zoom level
  // the user adds beyond it.
  function planeZoomBoost(zoom, state) {
    return Math.pow(2, Math.max(0, zoom - scheduledZoom(state)));
  }

  // On-screen wingspan for the automatic zoom. Previously a constant 64 px at every zoom, so while the camera pulled back
  // from the runway (zoom 16) to cruise the plane stayed the same size on a map that shrank ~250x, and it looked as if it
  // grew. Now it is full size at runway zoom and shrinks smoothly with the zoom-out, to a smaller icon size in cruise.
  function planePixelSpan(zoom) {
    const u = smoothstep((zoom - cruiseZoom) / Math.max(0.01, RUNWAY_ZOOM - cruiseZoom));
    return lerp(CRUISE_PIXEL_SPAN, PLANE_PIXEL_SPAN, u);
  }

  // Zoom for the current stage of the flight: close on the runway, wider in the climb, widest at cruise.
  function scheduledZoom(state) {
    const dLift = flightPath.dLift;
    const dToc = flightPath.dToc ?? flightPath.dD;
    const dTod = flightPath.dTod ?? flightPath.dE;
    const dTouch = flightPath.dTouch;
    const end = flightPath.end;
    const d = state.dist;
    // Runway-tight on the ground, ease out through the climb, steady in cruise, tighten again on approach.
    if (d <= dLift) return RUNWAY_ZOOM;
    if (d < dToc) return lerp(RUNWAY_ZOOM, cruiseZoom, smoothstep((d - dLift) / Math.max(1, dToc - dLift)));
    if (d <= dTod) return cruiseZoom;
    if (d < dTouch) return lerp(cruiseZoom, RUNWAY_ZOOM, smoothstep((d - dTod) / Math.max(1, dTouch - dTod)));
    return RUNWAY_ZOOM;
  }

  // Map pitch tracks altitude so the camera sits at the same level as the plane:
  // moderate on the runway, rising through the climb, steady beside the aircraft in cruise,
  // then easing back down on descent and landing.
  function scheduledPitch(state) {
    const immersive = !!document.querySelector('.study-session-layout.is-immersive');
    const low = MAP_PITCH;
    const high = immersive ? IMMERSIVE_PITCH : CRUISE_PITCH;
    const altT = clamp(state?.alt ?? 0, 0, 1);
    const eased = altT * altT * (3 - 2 * altT);
    const d = state?.dist ?? 0;
    const dLift = flightPath?.dLift ?? 0;
    const dTouch = flightPath?.dTouch ?? Infinity;
    if (d <= dLift || d >= dTouch) {
      const groundBlend = d >= dTouch
        ? smoothstep((d - dTouch) / Math.max(1, (flightPath?.end ?? dTouch) - dTouch))
        : 0;
      return lerp(lerp(low, high, eased), low, groundBlend);
    }
    return lerp(low, high, eased);
  }

  // The camera is only ever driven while it is following a plane in flight. Calling map.jumpTo() cancels every
  // mouse/touch handler, so it must never run while the user is interacting, and never while the camera is free
  // (not following, or the flight has not started), otherwise the map can neither be dragged nor held still.
  const cameraIsFree = fraction => !following || (fraction <= 0 && !interval);

  // Keeps the plane in the middle of the map. While the user is dragging or zooming we leave the camera alone.
  function followCamera(fraction, state, dt) {
    lockTime += dt;
    if (!fitCam || !state) return;
    if (userGesture || pointerHeld || performance.now() < inputUntil) { desiredPitch = null; return; }
    if (cameraIsFree(fraction)) return;
    const current = map.getCenter();
    // Target zoom and pitch from the flight state so the camera rides at the plane's level,
    // plus whatever zoom / tilt the user added on top.
    const zoom = clamp(scheduledZoom(state) + userZoomOffset, 1, 18);
    let targetPitch = clamp(scheduledPitch(state) + userPitchOffset, 0, 66);
    if (desiredPitch !== null) {
      // Immersive enter/exit still wins briefly, then altitude tracking takes over again.
      targetPitch = desiredPitch;
      if (Math.abs(map.getPitch() - desiredPitch) < 0.08) desiredPitch = null;
    }
    const metersPerPixel = 78271.51696402048 * Math.cos(rad(state.lat)) / Math.pow(2, zoom);
    const unitMeters = Math.max(PLANE_REAL_SPAN_M, planePixelSpan(scheduledZoom(state)) * planeZoomBoost(zoom, state) * metersPerPixel) / PLANE_MODEL_SPAN;
    const height = (GROUND_OFFSET + heightUnits(state.altM, state.alt, metersPerPixel, unitMeters)) * unitMeters;
    // Parallax from the target pitch (not the current one) so height and tilt stay coherent.
    const shift = height * Math.tan(rad(Math.min(targetPitch, 55))) * 0.75;
    const bearing = rad(map.getBearing());
    // The user's pan offset: where the plane sits on screen relative to the centre, kept in pixels
    // so it survives the automatic zoom changes. Camera centre = plane position minus that offset.
    const offEast = -(followOffset.x * Math.cos(bearing) - followOffset.y * Math.sin(bearing)) * metersPerPixel;
    const offNorth = -(followOffset.x * Math.sin(bearing) + followOffset.y * Math.cos(bearing)) * metersPerPixel;
    const lat = state.lat + deg((shift * Math.cos(bearing) + offNorth) / EARTH_M);
    let lng = state.lng + deg((shift * Math.sin(bearing) + offEast) / (EARTH_M * Math.cos(rad(state.lat))));
    lng += 360 * Math.round((current.lng - lng) / 360);
    const options = { center: [lng, lat], zoom, pitch: targetPitch };
    if (lockTime >= FOLLOW_EASE) {
      map.jumpTo(options);
      return;
    }
    const a = 1 - Math.exp(-dt / FOLLOW_TAU);
    map.jumpTo({
      center: [lerp(current.lng, lng, a), lerp(current.lat, lat, a)],
      zoom: lerp(map.getZoom(), zoom, a),
      pitch: lerp(map.getPitch(), targetPitch, a)
    });
  }

  // The white "flown" line is split in two so that updating it never re-tiles a big line: the body (everything up to the
  // last committed vertex) is replaced only every FLOWN_COMMIT vertices, while the short head, which ends exactly at the
  // plane, updates several times a second and is only a few points long.
  const FLOWN_COMMIT = 25;
  let flownCommit = -1;
  function updateSources(state) {
    const { pts } = flightPath;
    const commit = Math.floor(state.index / FLOWN_COMMIT) * FLOWN_COMMIT;
    const line = coordinates => ({ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: {} });
    if (commit !== flownCommit) {
      flownCommit = commit;
      map.getSource('route-flown').setData(line(pts.slice(0, commit + 1).map(p => [p.lng, p.lat])));
    }
    const head = pts.slice(commit, state.index + 1).map(p => [p.lng, p.lat]);
    head.push([state.lng, state.lat]);
    map.getSource('route-head').setData(line(head));
  }

  // ── Tile prefetch ────────────────────────────────────────────────────
  // A short flight covers a lot of ground quickly, and the zoom swings between runway and cruise level within seconds, so
  // the tiles a few seconds ahead are requested early. They land in the browser's HTTP cache, so when MapLibre asks for
  // the same URL a moment later it is served instantly instead of waiting on the network.
  const tilesSeen = new Set();
  let tileQueue = [];
  let tilesInflight = 0;
  const TILE_CONCURRENCY = 6;
  const tileXY = (lng, lat, z) => {
    const n = 2 ** z;
    const x = Math.floor((lng + 180) / 360 * n);
    const latR = rad(clamp(lat, -85.0511, 85.0511));
    const y = Math.floor((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2 * n);
    return [((x % n) + n) % n, clamp(y, 0, n - 1)];
  };
  function queueTilesAround(lng, lat, z, ring, priority) {
    if (z < 0 || z > 20) return;
    const n = 2 ** z;
    const [cx, cy] = tileXY(lng, lat, z);
    for (let dx = -ring; dx <= ring; dx += 1) {
      for (let dy = -ring; dy <= ring; dy += 1) {
        const y = cy + dy;
        if (y < 0 || y >= n) continue;
        const x = (((cx + dx) % n) + n) % n;
        const key = `${z}/${x}/${y}`;
        if (tilesSeen.has(key)) continue;
        tilesSeen.add(key);
        tileQueue.push({ url: SATELLITE_TILES.replace('{z}', z).replace('{x}', x).replace('{y}', y), priority: priority + (Math.abs(dx) + Math.abs(dy)) * 0.01 });
      }
    }
    tileQueue.sort((a, b) => a.priority - b.priority);
    if (tileQueue.length > 500) tileQueue.length = 500;
    pumpTiles();
  }
  function pumpTiles() {
    while (tilesInflight < TILE_CONCURRENCY && tileQueue.length) {
      const { url } = tileQueue.shift();
      tilesInflight += 1;
      fetch(url, { mode: 'cors', credentials: 'omit' })
        .then(response => response.arrayBuffer())
        .catch(() => {})
        .finally(() => { tilesInflight -= 1; pumpTiles(); });
    }
  }
  let lastLookahead = -1e9;
  function prefetchAhead(fraction, now) {
    if (now - lastLookahead < 500) return;
    lastLookahead = now;
    const seconds = Math.max(1, focusSeconds);
    for (const ahead of [0, 2, 4, 7, 11, 16, 24]) {
      const f = clamp(fraction + ahead / seconds, 0, 1);
      const st = stateAtDistance(distanceAt(f));
      const z = Math.floor(scheduledZoom(st) + userZoomOffset);
      queueTilesAround(st.lng, st.lat, z, 2, ahead);          // what the viewport will show
      queueTilesAround(st.lng, st.lat, z - 1, 2, ahead + 0.3); // far field of a tilted view and zoom-out fallback
      queueTilesAround(st.lng, st.lat, z - 2, 1, ahead + 0.6);
    }
  }
  // Coarse tiles for the whole route, so there is always something to show under any gap.
  function prefetchRoute() {
    const { pts } = flightPath;
    const step = Math.max(1, Math.floor(pts.length / 80));
    for (let i = 0; i < pts.length; i += step) {
      queueTilesAround(pts[i].lng, pts[i].lat, 5, 1, 50);
      queueTilesAround(pts[i].lng, pts[i].lat, 7, 1, 60);
    }
  }

  function frame(now) {
    window.requestAnimationFrame(frame);
    if (!mapReady) return;
    const dt = Math.min(0.25, (now - lastFrame) / 1000 || 0.016);
    lastFrame = now;
    // Use the frame's own (vsync-aligned) timestamp rather than Date.now(): callback timing wobbles by a few ms, which at
    // runway zoom is a visible fraction of a pixel of judder between the plane and the ground.
    const fraction = liveFraction(performance.timeOrigin + now);
    currentFraction = fraction;
    setProgressLabel(fraction);
    planeState = stateAtDistance(distanceAt(fraction));
    if (map && planeState && flightPath) {
      try {
        const projected = map.project([planeState.lng, planeState.lat]);
        const w = map.getContainer().clientWidth || 1;
        const pan = Math.max(-1, Math.min(1, (projected.x / w) * 2 - 1));
        window.StudyQPlaneView = () => ({
          zoom: map.getZoom(), pan, dist: planeState.dist, flight: flightPath, altM: planeState.altM, fraction
        });
      } catch (_) {
        window.StudyQPlaneView = () => ({
          zoom: 8, pan: 0, dist: planeState.dist, flight: flightPath, altM: planeState.altM, fraction
        });
      }
    }
    if (typeof updateStage === 'function') updateStage();
    prefetchAhead(fraction, now);
    followCamera(fraction, planeState, dt);
    if (desiredPitch !== null && !userGesture && !pointerHeld && cameraIsFree(fraction)) {
      map.easeTo({ pitch: desiredPitch, duration: 1100 });
      desiredPitch = null;
    }
    if (now - lastSourceUpdate > 140) {
      lastSourceUpdate = now;
      updateSources(planeState);
    }
    map.triggerRepaint();
  }

  async function initMap() {
    try {
      if (!MAPTILER_KEY || MAPTILER_KEY === 'YOUR_MAPTILER_KEY') {
        showMapProblem('session.mapKeyMissing');
        return;
      }
      mapLibs = await (window.StudyQMapReady || new Promise((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('Map dependencies timed out')), 15000);
        window.addEventListener('studyq-map-ready', () => { window.clearTimeout(timeout); resolve({ maplibregl: window.maplibregl, THREE: window.THREE }); }, { once: true });
        window.addEventListener('studyq-map-error', () => { window.clearTimeout(timeout); reject(new Error('MapLibre failed to load')); }, { once: true });
      }));
      const { maplibregl } = mapLibs;
      if (!maplibregl || !mapLibs.THREE) throw new Error('Map dependencies unavailable');

      flightPath = buildFlightPath();
      updateStage();
      const container = document.getElementById('route-map');
      const start = flightPath.pts[0];
      const lineFeature = coords => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} });

      map = new maplibregl.Map({
        container,
        center: [start.lng, start.lat],
        zoom: 4,
        pitch: MAP_PITCH,
        maxPitch: 60,
        minZoom: 1,
        renderWorldCopies: true,
        // Fast flights change zoom and position quickly. By default MapLibre cancels every pending tile request while the
        // zoom is changing, which leaves black holes during the climb and descent, so keep requests alive and cache more.
        cancelPendingTileRequestsWhileZooming: false,
        maxTileCacheSize: 600,
        fadeDuration: 0,
        refreshExpiredTiles: false,
        attributionControl: false,
        canvasContextAttributes: { antialias: true },
        style: {
          version: 8,
          sources: {
            satellite: {
              type: 'raster',
              tiles: [SATELLITE_TILES],
              tileSize: 512,
              maxzoom: 20,
              attribution: '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">© MapTiler</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>'
            },
            // Same imagery, but only up to zoom 5: a handful of tiles that are always loaded and stretched underneath,
            // so a tile that has not arrived yet shows blurry satellite instead of a black hole.
            'satellite-base': { type: 'raster', tiles: [SATELLITE_TILES], tileSize: 512, minzoom: 0, maxzoom: 5 }
          },
          layers: [
            { id: 'background', type: 'background', paint: { 'background-color': '#04122a' } },
            { id: 'satellite-base', type: 'raster', source: 'satellite-base', paint: { 'raster-fade-duration': 0 } },
            { id: 'satellite', type: 'raster', source: 'satellite', paint: { 'raster-fade-duration': 0 } }
          ]
        }
      });
      // While following, the plane sits at the centre of the screen, so wheel and pinch zoom must aim at the centre, not
      // at the cursor; otherwise the view zooms toward some random spot and then snaps back to the plane.
      applyZoomAnchor = () => {
        const options = following ? { around: 'center' } : undefined;
        map.scrollZoom.disable();
        map.scrollZoom.enable(options);
        map.touchZoomRotate.disable();
        map.touchZoomRotate.enable(options);
      };
      applyZoomAnchor();
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

      map.on('error', event => {
        const status = event?.error?.status;
        if (status === 401 || status === 403) showMapProblem('session.mapKeyRejected');
      });
      // Panning releases the camera; zooming just adds to the automatic zoom; tilt and rotate are always yours.
      // Raise the "hands off" flag as soon as the pointer goes down (not only once the map starts moving), because
      // any camera call from our own animation loop would otherwise cancel the drag before it can begin.
      container.addEventListener('pointerdown', () => { pointerHeld = true; cameraTouched = true; }, true);
      const releasePointer = () => { pointerHeld = false; };
      window.addEventListener('pointerup', releasePointer);
      window.addEventListener('pointercancel', releasePointer);
      window.addEventListener('blur', releasePointer);
      container.addEventListener('wheel', () => { inputUntil = performance.now() + 400; cameraTouched = true; }, { passive: true });
      container.addEventListener('keydown', () => { inputUntil = performance.now() + 400; cameraTouched = true; });
      map.on('movestart', event => { if (event.originalEvent) { userGesture = true; cameraTouched = true; } });
      map.on('dragstart', event => { if (event.originalEvent) userPanned = true; });
      map.on('moveend', () => {
        if (!userGesture) return;
        userGesture = false;
        if (userPanned) {
          userPanned = false;
          if (following && planeState && fitCam) {
            // Freeform follow: keep following, but remember where on screen the user parked the
            // plane, so the camera keeps tracking with the plane held at that spot.
            const p = map.project([planeState.lng, planeState.lat]);
            const limit = Math.max(80, Math.min(container.clientWidth, container.clientHeight) * 0.42);
            followOffset = {
              x: clamp(p.x - container.clientWidth / 2, -limit, limit),
              y: clamp(p.y - container.clientHeight / 2, -limit, limit)
            };
            lockTime = 0;
          } else {
            setFollowing(false);
          }
        } else if (following && planeState && fitCam && !(liveFraction() <= 0 && !interval)) {
          userZoomOffset = clamp(map.getZoom() - scheduledZoom(planeState), -6, 5);
          userPitchOffset = clamp(map.getPitch() - scheduledPitch(planeState), -22, 28);
          lockTime = 0;
        }
      });

      fitRoute = (animate = true) => {
        const bounds = new maplibregl.LngLatBounds();
        const step = Math.max(1, Math.floor(flightPath.pts.length / 300));
        flightPath.pts.forEach((point, index) => { if (index % step === 0) bounds.extend([point.lng, point.lat]); });
        const last = flightPath.pts[flightPath.pts.length - 1];
        bounds.extend([last.lng, last.lat]);
        const pad = Math.max(40, Math.min(90, Math.round(Math.min(container.clientWidth, container.clientHeight) * 0.14)));
        const cam = map.cameraForBounds(bounds, { padding: pad, maxZoom: 6 });
        if (!cam) return;
        fitCam = { center: { lng: cam.center.lng, lat: cam.center.lat }, zoom: cam.zoom };
        // Follow a bit closer in cruise so long-haul legs still travel across the screen.
        cruiseZoom = clamp(cam.zoom + 3.8, 7.2, 11);
        if (animate) map.easeTo({ center: cam.center, zoom: cam.zoom, pitch: MAP_PITCH, bearing: 0, duration: 900 });
        else map.jumpTo({ center: cam.center, zoom: cam.zoom, pitch: MAP_PITCH, bearing: 0 });
      };

      map.on('load', () => {
        map.addSource('route', { type: 'geojson', tolerance: 0, data: lineFeature(flightPath.pts.map(p => [p.lng, p.lat])) });
        map.addSource('route-flown', { type: 'geojson', tolerance: 0, data: lineFeature([[start.lng, start.lat]]) });
        map.addSource('route-head', { type: 'geojson', tolerance: 0, data: lineFeature([[start.lng, start.lat]]) });
        const fadeWithZoom = max => ['interpolate', ['linear'], ['zoom'], 10, max, 12.5, 0];
        map.addLayer({ id: 'route-glow', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#62baff', 'line-width': 9, 'line-blur': 6, 'line-opacity': fadeWithZoom(0.4) } });
        map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round' }, paint: { 'line-color': '#9fe9ff', 'line-width': 2.5, 'line-opacity': fadeWithZoom(0.9), 'line-dasharray': [2, 2] } });
        map.addLayer({ id: 'route-flown', type: 'line', source: 'route-flown', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 4, 'line-opacity': fadeWithZoom(1) } });
        map.addLayer({ id: 'route-head', type: 'line', source: 'route-head', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 4, 'line-opacity': fadeWithZoom(1) } });
        map.addLayer(createPlaneLayer(mapLibs));

        const pins = [
          new maplibregl.Marker({ element: createPin('origin', origin.code), anchor: 'center', subpixelPositioning: true }).setLngLat([start.lng, start.lat]).addTo(map),
          new maplibregl.Marker({ element: createPin('destination', destination.code), anchor: 'center', subpixelPositioning: true }).setLngLat([flightPath.pts[flightPath.pts.length - 1].lng, flightPath.pts[flightPath.pts.length - 1].lat]).addTo(map)
        ];
        // Airport pins would sit on top of the runway, so hide them when zoomed in close.
        const syncPins = () => pins.forEach(pin => pin.getElement().classList.toggle('is-hidden', map.getZoom() > 9.5));
        map.on('zoom', syncPins);

        mapReady = true;
        prefetchRoute();
        fitRoute(false);
        syncPins();
        fallback.hidden = true;
        window.requestAnimationFrame(frame);
      });

      if ('ResizeObserver' in window) {
        new window.ResizeObserver(() => {
          if (container.clientWidth <= 0) return;
          map.resize();
          if (mapReady && !cameraTouched && liveFraction() <= 0 && !interval) fitRoute(false);
        }).observe(container);
      }
      document.getElementById('globe-reset').addEventListener('click', () => {
        userZoomOffset = 0;
        userPitchOffset = 0;
        followOffset = { x: 0, y: 0 };
        cameraTouched = false;
        // Always show the whole route — release follow so the camera can frame origin to destination.
        setFollowing(false);
        fitRoute(true);
      });
      if (cameraToggle) cameraToggle.addEventListener('click', () => setFollowing(!following));
    } catch (error) {
      console.error('[StudyQ Airways] Map could not initialize:', error);
      showMapProblem('session.mapUnavailable');
    }
  }

  const backParams = new URLSearchParams({ origin: origin?.code || '', destination: destination?.code || '', duration: duration?.[0] || '60' });
  if (breakValue !== '5') backParams.set('breaks', breakValue);
  backLink.href = `../?${backParams}`;
  document.getElementById('origin-code').textContent = origin?.code || '—';
  document.getElementById('destination-code').textContent = destination?.code || '—';
  // Everything that is set from script and depends on the language is re-rendered here, at start-up and on every switch.
  function renderLanguage() {
    document.getElementById('origin-city').textContent = origin ? data.cityName(origin) : '';
    document.getElementById('destination-city').textContent = destination ? data.cityName(destination) : '';
    if (invalidRoute) document.getElementById('session-title').textContent = _t('session.chooseTitle');
    status.textContent = statusKey ? _t(statusKey) : '';
    fallback.textContent = _t(fallbackKey);
    renderPlayText();
    renderModeText();
    lastPct = -1;
    setProgressLabel(currentFraction);
    if (cameraToggle) cameraToggle.querySelector('span').textContent = following ? _t('session.following') : _t('session.follow');
  }
  window.addEventListener('studyq-language', renderLanguage);
  renderLanguage();
  // Country flags must match this flight, never a previous one still on documentElement.
  if (origin?.code) document.documentElement.dataset.from = origin.code;
  else document.documentElement.removeAttribute('data-from');
  if (destination?.code) document.documentElement.dataset.to = destination.code;
  else document.documentElement.removeAttribute('data-to');

  if (!origin || !destination || origin.code === destination.code || !duration) {
    invalidRoute = true;
    document.getElementById('session-title').textContent = _t('session.chooseTitle');
    setStatus('session.status.choose');
    toggle.disabled = true;
    document.getElementById('globe-reset').disabled = true;
    clock.textContent = '—';
    setFallback('session.mapInvalidRoute');
    return;
  }

  totalSeconds = data.sessionSeconds(duration[0], origin, destination);
  const savedFlight = flights && query.get('flight') ? flights.get(query.get('flight')) : null;
  const resumable = Boolean(savedFlight && savedFlight.status === 'ongoing' && savedFlight.origin === origin.code && savedFlight.destination === destination.code);
  // Trust the saved total when it is available, so the resumed position always matches the
  // progress shown on the previous-flights tab even if the estimate changed in the meantime.
  if (resumable && savedFlight.total > 0) totalSeconds = savedFlight.total;
  focusSeconds = totalSeconds;
  focusMin = focusSeconds / 60;
  remainingSeconds = totalSeconds;
  if (resumable) {
    flightId = savedFlight.id;
    remainingSeconds = Math.max(1, totalSeconds - Math.min(totalSeconds - 1, savedFlight.elapsed || 0));
    setStatus('session.status.welcome');
  }
  setClock();
  initMap();

  // Keep the saved progress in sync even when the last timer tick never fires, e.g. when the
  // tab is closed or backgrounded mid-flight.
  const persistNow = () => {
    if (!flightId) return;
    if (interval) remainingSeconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    setClock();
  };
  window.addEventListener('pagehide', persistNow);
  document.addEventListener('visibilitychange', () => { if (document.hidden) persistNow(); });

  // ── Immersive fullscreen map ─────────────────────────────────────────
  // The whole map panel goes fullscreen (real Fullscreen API, with a fixed-position fallback for browsers that
  // cannot, e.g. iPhone Safari). The page UI is replaced by a slim glass HUD that fades away while the flight runs.
  function setupImmersive() {
    const layout = document.querySelector('.study-session-layout');
    const actions = document.querySelector('.globe-actions');
    if (!layout || !actions) return;
    const planeIcon = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5Z" transform="rotate(90 12 12)"></path></svg>';

    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'map-fullscreen';
    button.className = 'glass-button';
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = '<span></span>';
    actions.insertBefore(button, document.getElementById('globe-reset'));

    const hud = document.createElement('div');
    hud.className = 'immersive-hud';
    hud.innerHTML = `
      <div class="hud-vignette"></div>
      <div class="hud-top-left hud-glass hud-fade">
        <div class="hud-route"><span>${origin.code}</span>${planeIcon}<span>${destination.code}</span></div>
        <div class="hud-cities"></div>
        <div class="hud-pct" data-hud="pct"></div>
      </div>
      <div class="hud-top-right hud-fade">
        <button class="hud-btn glass-button" type="button" data-hud="follow" aria-pressed="true"></button>
        <button class="hud-btn glass-button" type="button" data-hud="reset"></button>
        <button class="hud-btn glass-button" type="button" data-hud="exit"></button>
      </div>
      <div class="hud-dock hud-glass">
        <div class="hud-mode hud-fade" data-hud="mode"></div>
        <div class="hud-time" data-hud="time" aria-hidden="true">--:--</div>
        <button class="hud-play hud-fade search-button" type="button" data-hud="play"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true" data-hud="play-icon"></svg><span data-hud="play-text"></span></button>
      </div>
      <div class="hud-callout" data-hud="callout" role="status" aria-live="polite"><span class="hud-callout-kicker" data-hud="callout-kicker"></span><strong class="hud-callout-title" data-hud="callout-title"></strong><span class="hud-callout-line" aria-hidden="true"></span></div>
      <div class="hud-progress" aria-hidden="true"><span class="hud-progress-fill" data-hud="fill"></span></div>`;
    layout.append(hud);
    const q = name => hud.querySelector(`[data-hud="${name}"]`);

    // Mirror the real timer, play button and camera toggle so the HUD never drifts out of sync.
    let lastPlay = '';
    const sync = () => {
      q('time').textContent = clock.textContent;
      q('mode').textContent = mode === 'focus' && currentStage ? currentStage.short : modeText.textContent;
      q('play-text').textContent = playText.textContent;
      q('play-icon').innerHTML = playIcon.innerHTML;
      q('follow').textContent = cameraToggle.querySelector('span').textContent;
      q('follow').setAttribute('aria-pressed', cameraToggle.getAttribute('aria-pressed'));
      if (playText.textContent !== lastPlay) { lastPlay = playText.textContent; wake(); }
    };
    // HUD and button texts that depend on the language (rendered now and again on every language switch).
    const renderHudText = () => {
      q('reset').textContent = _t('session.resetView');
      q('exit').textContent = _t('session.exitFullscreen');
      hud.querySelector('.hud-cities').textContent = `${data.cityName(origin)} → ${data.cityName(destination)}`;
      q('pct').textContent = _t('session.progress', { pct: Math.max(0, lastPct) });
      button.firstElementChild.textContent = layout.classList.contains('is-immersive') ? _t('session.exitFullscreen') : _t('session.fullscreenMap');
      sync();
    };
    window.addEventListener('studyq-language', renderHudText);
    const observer = new MutationObserver(sync);
    [clock, modeText, playText, playIcon].forEach(el => observer.observe(el, { childList: true, characterData: true, subtree: true }));
    observer.observe(cameraToggle, { attributes: true, childList: true, characterData: true, subtree: true });
    onProgress = pct => { q('pct').textContent = _t('session.progress', { pct }); q('fill').style.width = `${pct}%`; };

    // Cinematic call-out when the flight enters a new stage (fullscreen only).
    let calloutTimer;
    const callout = q('callout');
    onStage = (stage, first) => {
      sync();
      if (first || !stage.callout || !layout.classList.contains('is-immersive')) return;
      q('callout-kicker').textContent = stage.kicker || '';
      q('callout-title').textContent = stage.callout;
      callout.classList.remove('is-on');
      void callout.offsetWidth; // restart the animation
      callout.classList.add('is-on');
      window.clearTimeout(calloutTimer);
      calloutTimer = window.setTimeout(() => callout.classList.remove('is-on'), 4200);
    };

    // Auto-hide: while a flight is running the HUD fades to just the clock after a few quiet seconds.
    let idleTimer;
    function wake() {
      layout.classList.remove('hud-idle');
      window.clearTimeout(idleTimer);
      if (layout.classList.contains('is-immersive') && interval) idleTimer = window.setTimeout(() => layout.classList.add('hud-idle'), 3500);
    }
    ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(type => layout.addEventListener(type, wake, { passive: true }));

    let usingFallback = false;
    const resizeSoon = () => {
      window.requestAnimationFrame(() => map && map.resize());
      window.setTimeout(() => map && map.resize(), 300);
    };
    function enter() {
      layout.classList.add('is-immersive');
      document.documentElement.classList.add('immersive-lock');
      button.setAttribute('aria-pressed', 'true');
      button.firstElementChild.textContent = _t('session.exitFullscreen');
      usingFallback = true;
      const request = layout.requestFullscreen || layout.webkitRequestFullscreen;
      if (request) {
        try {
          const result = request.call(layout, { navigationUI: 'hide' });
          if (result && result.then) result.then(() => { usingFallback = false; }, () => { usingFallback = true; });
          else usingFallback = false;
        } catch (error) { usingFallback = true; }
      }
      if (map) desiredPitch = IMMERSIVE_PITCH;
      sync();
      wake();
      resizeSoon();
    }
    function exit() {
      layout.classList.remove('is-immersive', 'hud-idle');
      document.documentElement.classList.remove('immersive-lock');
      window.clearTimeout(idleTimer);
      button.setAttribute('aria-pressed', 'false');
      button.firstElementChild.textContent = _t('session.fullscreenMap');
      const active = document.fullscreenElement || document.webkitFullscreenElement;
      if (active === layout) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      usingFallback = false;
      if (map) desiredPitch = MAP_PITCH;
      resizeSoon();
    }
    toggleImmersive = () => (layout.classList.contains('is-immersive') ? exit() : enter());

    button.addEventListener('click', toggleImmersive);
    q('exit').addEventListener('click', exit);
    q('reset').addEventListener('click', () => document.getElementById('globe-reset').click());
    q('follow').addEventListener('click', () => cameraToggle.click());
    q('play').addEventListener('click', () => toggle.click());
    // Leaving real fullscreen with Esc (or the browser UI) also leaves immersive mode.
    const onFullscreenChange = () => {
      const active = document.fullscreenElement || document.webkitFullscreenElement;
      if (!active && layout.classList.contains('is-immersive') && !usingFallback) exit();
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    document.addEventListener('keydown', event => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^(input|textarea|select)$/i.test(event.target.tagName)) return;
      if ((event.key === 'f' || event.key === 'F') && map) { event.preventDefault(); toggleImmersive(); }
      else if (event.key === 'Escape' && usingFallback && layout.classList.contains('is-immersive')) exit();
    });
    renderHudText();
  }
  setupImmersive();

  toggle.addEventListener('click', () => {
    if (interval) {
      remainingSeconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      stopTimer();
      setClock();
      setStatus('session.status.paused');
      return;
    }
    if (remainingSeconds === 0) remainingSeconds = totalSeconds;
    if (mode === 'focus') startFlightRecord();
    if (currentFraction <= 0) { userZoomOffset = 0; setFollowing(true); }
    endAt = Date.now() + remainingSeconds * 1000;
    setStatus(mode === 'focus' ? 'session.status.running' : 'session.status.break');
    tick();
    interval = window.setInterval(tick, 1000);
    setClock();
  });
  // The expand button next to the timer digits opens the immersive fullscreen flight (map + glass HUD).
  fullscreenButton.addEventListener('click', () => toggleImmersive());
})();