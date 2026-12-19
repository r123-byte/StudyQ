(() => {
  // ── Map configuration ────────────────────────────────────────────────
  // Create a free key at https://cloud.maptiler.com/account/keys/ and restrict it
  // to your domain (HTTP referrers). Or set window.STUDYQ_MAPTILER_KEY before this script.
  const MAPTILER_KEY = window.STUDYQ_MAPTILER_KEY || 'wpHi9HK9fpZNH86BB5Wy';
  const SATELLITE_TILES = `https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${MAPTILER_KEY}`;
  const MAP_PITCH = 35;            // 0 = straight top-down, higher = more tilted
  const PLANE_PIXEL_SPAN = 64;     // wingspan on screen (CSS px) when zoomed out
  const PLANE_REAL_SPAN_M = 45;    // wingspan in metres when zoomed in on a runway
  const PLANE_MODEL_SPAN = 3.3;    // wingspan of the 3D model, in model units
  const GROUND_OFFSET = 0.62;      // model units from the plane's centre to the bottom of its wheels
  const CRUISE_HEIGHT = 3.4;       // how high above its shadow the plane flies, in model units
  const RUNWAY_ZOOM = 16;          // map zoom while taking off and landing
  const IMMERSIVE_PITCH = 55;      // map tilt in fullscreen mode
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
  const breakValue = ['off','5','10','15'].includes(query.get('breaks')) ? query.get('breaks') : '5';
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
  let applyZoomAnchor = () => {}; // makes wheel / pinch zoom aim at the plane while following (set once the map exists)
  let userGesture = false;
  let userPanned = false;
  let lockTime = 0;           // seconds since the camera mode last changed
  let cruiseZoom = 8;
  let cameraZoom = null;
  let lastPct = -1;
  let lastFrame = 0;
  let lastSourceUpdate = 0;
  let pointerHeld = false;    // a mouse button / finger is down on the map
  let inputUntil = 0;         // wheel / keyboard input keeps the camera hands-off until this timestamp
  let cameraTouched = false;  // the user has moved the camera themselves
  let desiredPitch = null;    // pitch the camera should ease to (immersive mode), or null
  let onProgress = () => {};  // immersive HUD hook
  let toggleImmersive = () => {}; // opens / closes the immersive fullscreen flight (set by setupImmersive)


  const sessionTitle = document.getElementById('session-title');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let stageKey = '';
  let currentStage = null;
  const _t = (k, v) => window.StudyQAirwaysI18n ? window.StudyQAirwaysI18n.t(k, v) : k;
  function computeStage() {
    const city = destination?.city || '';
    if (currentFraction >= 1) return { key: 'arrived', title: _t('session.arrived', { city }) };
    if (mode !== 'focus') return { key: 'break', title: mode === 'longBreak' ? _t('session.longBreak') : _t('session.shortBreak') };
    if (currentFraction <= 0 && !interval) return { key: 'ready', title: _t('session.ready') };
    const d = flightPath ? distanceAt(currentFraction) : null;
    if (d === null) {
      const f = currentFraction;
      if (f < 0.05) return { key: 'takeoff', title: _t('session.takingOff') };
      if (f < 0.15) return { key: 'climb', title: _t('session.climbing') };
      if (f < 0.85) return { key: 'cruise', title: _t('session.cruising') };
      if (f < 0.97) return { key: 'descent', title: _t('session.descent') };
      return { key: 'landing', title: _t('session.landing') };
    }
    if (d < flightPath.dLift) return { key: 'takeoff', title: _t('session.takingOff') };
    if (d < flightPath.dD) return { key: 'climb', title: _t('session.climbing') };
    if (d < flightPath.dE) return { key: 'cruise', title: _t('session.cruising') };
    if (d < flightPath.dTouch) return { key: 'descent', title: _t('session.descent') };
    return { key: 'landing', title: _t('session.landing') };
  }
  function updateStage() {
    if (!sessionTitle || !origin || !destination) return;
    const next = computeStage();
    if (!next || next.key === stageKey) return;
    stageKey = next.key;
    currentStage = next;
    document.body.dataset.stage = next.key;
    sessionTitle.textContent = next.title;
  }
  window.addEventListener('studyq-language', () => { stageKey = ''; updateStage(); });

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
    const o = { lat: origin.lat, lng: origin.lon };
    const d = { lat: destination.lat, lng: destination.lon };
    const dep = pickRunway(origin, bearingBetween(o, d));
    const arr = pickRunway(destination, (bearingBetween(d, o) + 180) % 360);
    const pts = [];

    const A = toLocal(o, dep.start);
    const B = toLocal(o, dep.end);
    const L1 = Math.hypot(B.x - A.x, B.y - A.y);
    const u1 = { x: (B.x - A.x) / L1, y: (B.y - A.y) / L1 };
    for (let s = 0; s < L1; s += 50) pts.push(fromLocal(o, { x: A.x + u1.x * s, y: A.y + u1.y * s }));
    for (let s = 0; s <= 1500; s += 125) pts.push(fromLocal(o, { x: B.x + u1.x * s, y: B.y + u1.y * s }));
    const climbEnd = { x: B.x + u1.x * 1500, y: B.y + u1.y * 1500 };
    const C = fromLocal(o, climbEnd);

    const T = toLocal(d, arr.start);
    const Z = toLocal(d, arr.end);
    const L2 = Math.hypot(Z.x - T.x, Z.y - T.y);
    const u2 = { x: (Z.x - T.x) / L2, y: (Z.y - T.y) / L2 };
    const F = { x: T.x - u2.x * 14000, y: T.y - u2.y * 14000 };
    const Fll = fromLocal(d, F);

    const total = haversineM(C, Fll);
    const turn = Math.min(12000, total * 0.2);
    const fD = turn / total;
    const fE = 1 - turn / total;
    const eps = 2000 / total;
    const D = gcPoint(C, Fll, fD);
    const E = gcPoint(C, Fll, fE);
    const bearingD = bearingBetween(D, gcPoint(C, Fll, fD + eps));
    const bearingE = bearingBetween(gcPoint(C, Fll, fE - eps), E);

    pts.push(...sampleBezier(o, climbEnd, u1, toLocal(o, D), headingVector(bearingD), 400));
    const iD = pts.length - 1;
    const cruiseSteps = clamp(Math.ceil(haversineM(D, E) / 8000), 40, 1500);
    for (let i = 1; i <= cruiseSteps; i += 1) pts.push(gcPoint(D, E, i / cruiseSteps));
    const iE = pts.length - 1;
    pts.push(...sampleBezier(d, toLocal(d, E), headingVector(bearingE), F, u2, 400));
    for (let s = 250; s <= 14000; s += 250) pts.push(fromLocal(d, { x: F.x + u2.x * s, y: F.y + u2.y * s }));
    const iT = pts.length - 1;
    for (let s = 50; s <= L2 * 0.85; s += 50) pts.push(fromLocal(d, { x: T.x + u2.x * s, y: T.y + u2.y * s }));

    // Keep longitudes continuous so routes over the antimeridian (e.g. JFK to HND) draw correctly.
    let previous = pts[0].lng;
    pts.forEach(point => {
      while (point.lng - previous > 180) point.lng -= 360;
      while (point.lng - previous < -180) point.lng += 360;
      previous = point.lng;
    });

    const cum = [0];
    for (let i = 1; i < pts.length; i += 1) cum[i] = cum[i - 1] + haversineM(pts[i - 1], pts[i]);
    const head = pts.map((point, i) => bearingBetween(point, pts[Math.min(i + 1, pts.length - 1)]));
    head[head.length - 1] = head[head.length - 2];

    const dLift = L1 * 0.72;     // lift-off point
    const dRotate = L1 * 0.6;    // rotation speed V_R reached: the nose starts coming up here
    const dD = cum[iD];
    const dE = cum[iE];
    // iT marks the runway threshold; leave enough runway for the rollout after touchdown.
    const flightEnd = cum[cum.length - 1];
    const dTouch = Math.min(cum[iT] + 450, flightEnd - 50);

    // ── Vertical profile ────────────────────────────────────────────────
    // Integrate flight-path angle over distance for a continuous climb, cruise, descent and flare.
    const S = Math.max(1000, dD - dLift);
    const G0 = 0.158;
    const G_CRUISE = 0.044;
    const SR = 400;
    const SU = S * 0.65;
    const SL = Math.max(400, S - SU);
    const STEP = 25;
    function climbBaseGradient(x) {
      const rampIn = smoothstep(x / SR);
      const easeToCruise = smoothstep(x / (SU * 0.7));
      const gMid = lerp(G0, G_CRUISE, easeToCruise);
      const levelOff = 1 - smoothstep((x - SU) / SL);
      return rampIn * gMid * levelOff;
    }
    let climbIntegral = 0;
    for (let x = STEP / 2; x < S; x += STEP) climbIntegral += climbBaseGradient(x) * STEP;
    const targetAltM = clamp(S * 0.11, 2500, 11000);
    const requestedClimbScale = climbIntegral > 0 ? targetAltM / climbIntegral : 1;
    const G_DESC = Math.tan(3 * Math.PI / 180);
    const FLARE_RAMP = 450;
    const FLARE_ALT_M = G_DESC * FLARE_RAMP / 2;
    const dFlareStart = dTouch - FLARE_RAMP;
    const TOD_RAMP = Math.min(1800, Math.max(600, (dFlareStart - dD) * 0.12));
    const maxCruiseAltM = Math.max(0, FLARE_ALT_M + G_DESC * (dFlareStart - dD - TOD_RAMP / 2));
    const climbScale = Math.min(1.2, requestedClimbScale, maxCruiseAltM / Math.max(1, climbIntegral));
    const climbGradient = x => climbBaseGradient(x) * climbScale;
    const climbTable = [0];
    for (let x = STEP; x <= S + STEP; x += STEP) {
      climbTable.push(climbTable[climbTable.length - 1] + climbGradient(x - STEP / 2) * STEP);
    }
    const cruiseAltM = climbTable[Math.min(climbTable.length - 1, Math.round(S / STEP))];
    const climbAlt = x => {
      const i = clamp(x / STEP, 0, climbTable.length - 1);
      const lo = Math.floor(i);
      return lerp(climbTable[lo], climbTable[Math.min(lo + 1, climbTable.length - 1)], i - lo);
    };

    const dTod = dFlareStart - (cruiseAltM - FLARE_ALT_M) / G_DESC - TOD_RAMP / 2;
    const alt = [];
    const altM = [];
    const pitch = [];
    const descentIntegral = (from, to, gFrom, gTo) => {
      if (to <= from) return 0;
      const n = Math.max(8, Math.ceil((to - from) / 25));
      const dt = (to - from) / n;
      let sum = 0;
      for (let k = 0; k < n; k += 1) sum += lerp(gFrom, gTo, smoothstep((k + 0.5) / n)) * dt;
      return sum;
    };
    cum.forEach(dist => {
      let h = 0;
      let gamma = 0;
      if (dist >= dLift && dist < dD) {
        const x = dist - dLift;
        h = Math.min(cruiseAltM, climbAlt(x));
        gamma = Math.atan(climbGradient(x));
      } else if (dist >= dD && dist <= dTod) {
        h = cruiseAltM;
      } else if (dist > dTod && dist < dTouch) {
        const rampEnd = dTod + TOD_RAMP;
        let drop = descentIntegral(dTod, Math.min(dist, rampEnd), 0, -G_DESC);
        if (dist > rampEnd) drop += -G_DESC * (Math.min(dist, dFlareStart) - rampEnd);
        if (dist > dFlareStart) drop += descentIntegral(dFlareStart, Math.min(dist, dTouch), -G_DESC, 0);
        gamma = dist < rampEnd
          ? -G_DESC * smoothstep((dist - dTod) / TOD_RAMP)
          : dist < dFlareStart
            ? -G_DESC
            : -G_DESC * (1 - smoothstep((dist - dFlareStart) / FLARE_RAMP));
        h = Math.max(0, cruiseAltM + drop);
      }

      let aoaDeg = 0;
      if (dist < dLift) {
        aoaDeg = dist > dRotate ? 10 * smoothstep((dist - dRotate) / Math.max(1, dLift - dRotate)) : 0;
      } else if (dist < dD) {
        aoaDeg = lerp(10, 2.5, smoothstep((dist - dLift) / Math.max(1, Math.min(1200, S * 0.25))));
      } else if (dist <= dTod) {
        aoaDeg = 2.5;
      } else if (dist > dTod && dist < dTouch) {
        aoaDeg = lerp(2.5, 7, smoothstep((dist - dFlareStart) / FLARE_RAMP));
      } else if (dist >= dTouch) {
        // Keep the pitch tied to the runway instead of letting the nose drift upward
        // or the model's gear sink into the map during rollout.
        aoaDeg = 7 * (1 - smoothstep((dist - dTouch) / 300));
      }
      altM.push(h);
      alt.push(cruiseAltM > 0 ? h / cruiseAltM : 0);
      pitch.push(deg(gamma) + aoaDeg);
    });

    // Bank angle follows how quickly the heading changes, smoothed so turns look gentle.
    let bank = head.map((h, i) => {
      const lo = Math.max(0, i - 2);
      const hi = Math.min(head.length - 1, i + 2);
      const km = Math.max(0.05, (cum[hi] - cum[lo]) / 1000);
      return clamp(angleDiff(head[lo], head[hi]) / km * 9, -25, 25) * smoothstep(alt[i] / 0.1);
    });
    for (let pass = 0; pass < 3; pass += 1) {
      bank = bank.map((value, i) => {
        let sum = 0;
        let count = 0;
        for (let j = Math.max(0, i - 2); j <= Math.min(bank.length - 1, i + 2); j += 1) { sum += bank[j]; count += 1; }
        return sum / count;
      });
    }

    // Time split. The take-off gets a short, punchy slice: its length is solved so the
    // plane finishes the climb at twice its cruise speed, then eases down into cruise
    // during the first part of the cruise window (see distanceAt). Landing keeps its own
    // slice, and the cruise speed follows from the time that is left, so the plane always
    // arrives exactly when the timer ends.
    const t3 = clamp(clamp(focusSeconds * 0.11, 150, 420) / focusSeconds, 0.001, 0.22) * focusSeconds;
    const dCruise = Math.max(1, dE - dD);
    const t1 = clamp((2 * dD * (focusSeconds - t3)) / (2 * dCruise + 2 * dD), 20, focusSeconds * 0.18);
    const w1 = t1 / focusSeconds;
    const w3 = t3 / focusSeconds;
    const cruiseSeconds = Math.max(1, focusSeconds - t1 - t3);
    const s0 = clamp((2 * dD / t1) / (dCruise / cruiseSeconds), 1, 2);
    const routeEnd = cum[cum.length - 1];
    const rolloutDistance = Math.max(1, routeEnd - dTouch);
    const landingStartSpeed = dCruise * (2 - s0) / (1 - w1 - w3) * w3;
    const landingDistance = Math.max(1, dTouch - dE);
    let touchLow = 0;
    let touchHigh = 1 - 1e-6;
    for (let i = 0; i < 48; i += 1) {
      const touchAt = (touchLow + touchHigh) / 2;
      const touchdownSpeed = 2 * rolloutDistance / (1 - touchAt);
      const approachDistance = (landingStartSpeed + touchdownSpeed) * touchAt / 2;
      if (approachDistance < landingDistance) touchLow = touchAt;
      else touchHigh = touchAt;
    }
    const landingTouchU = (touchLow + touchHigh) / 2;
    const landingTouchSpeed = 2 * rolloutDistance / (1 - landingTouchU);
    return { pts, cum, head, alt, altM, cruiseAltM, pitch, bank, dLift, dD, dE, dTod, dFlareStart, dTouch, w1, w3, s0, landingTouchU, landingStartSpeed, landingTouchSpeed, end: routeEnd, depRunway: dep.name, arrRunway: arr.name };
  }

  // Maps timer progress (0..1) to route distance with continuous speed through phase boundaries.
  function distanceAt(fraction) {
    const f = clamp(fraction, 0, 1);
    if (f <= flightPath.w1) return flightPath.dD * Math.pow(f / flightPath.w1, 2);
    if (f >= 1 - flightPath.w3) {
      const u = clamp((f - (1 - flightPath.w3)) / flightPath.w3, 0, 1);
      if (u <= flightPath.landingTouchU) {
        const acceleration = (flightPath.landingTouchSpeed - flightPath.landingStartSpeed) / flightPath.landingTouchU;
        return flightPath.dE + flightPath.landingStartSpeed * u + 0.5 * acceleration * u * u;
      }
      const rolloutU = (u - flightPath.landingTouchU) / (1 - flightPath.landingTouchU);
      return flightPath.dTouch + (flightPath.end - flightPath.dTouch) * (1 - (1 - rolloutU) ** 2);
    }
    const g = (f - flightPath.w1) / (1 - flightPath.w1 - flightPath.w3);
    return flightPath.dD + (flightPath.dE - flightPath.dD) * (g + (flightPath.s0 - 1) * g * (1 - g));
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
    routeProgressLabel.textContent = `${pct}% along route`;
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
    updateStage();
    const now = new Date();
    currentTime.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const running = Boolean(interval);
    playText.textContent = running ? 'Pause' : remainingSeconds < totalSeconds ? 'Resume' : 'Start';
    playIcon.innerHTML = running
      ? '<rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect>'
      : '<polygon points="6 4 20 12 6 20 6 4"></polygon>';
  }
  function phaseDuration() {
    return mode === 'focus' ? focusMin * 60 : (mode === 'longBreak' ? longBreakMin : shortBreakMin) * 60;
  }
  function setMode(nextMode) {
    mode = nextMode;
    document.body.classList.toggle('mode-break', mode !== 'focus');
    modeText.textContent = mode === 'focus' ? 'Focus' : mode === 'shortBreak' ? 'Short break' : 'Long break';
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
          status.textContent = 'Study session complete. The simulated route has reached its destination.';
        } else {
          setMode(completedFocusSessions % cycleLength === 0 ? 'longBreak' : 'shortBreak');
          status.textContent = 'Focus block complete. Take a break before the next one.';
        }
      } else {
        setMode('focus');
        if (focusElapsed >= focusSeconds) {
          focusElapsed = 0;
          status.textContent = 'Study session complete. The simulated route has reached its destination.';
        } else {
          status.textContent = 'Break complete. Start the next focus block when you are ready.';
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
    let smokeBurst = null;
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
        // A single short runway smoke cloud at first touchdown; existing wheel smoke remains intact.
        const touchdownSmoke = new THREE.Scene();
        const smokeCanvas = document.createElement('canvas');
        smokeCanvas.width = smokeCanvas.height = 64;
        const smokeContext = smokeCanvas.getContext('2d');
        const smokeGradient = smokeContext.createRadialGradient(32, 32, 0, 32, 32, 32);
        smokeGradient.addColorStop(0, 'rgba(255,255,255,.9)');
        smokeGradient.addColorStop(.4, 'rgba(220,224,230,.5)');
        smokeGradient.addColorStop(1, 'rgba(200,204,210,0)');
        smokeContext.fillStyle = smokeGradient;
        smokeContext.fillRect(0, 0, 64, 64);
        const smokeTexture = new THREE.CanvasTexture(smokeCanvas);
        smokeTexture.colorSpace = THREE.SRGBColorSpace;
        const touchdownPuffs = Array.from({ length: 16 }, (_, index) => {
          const material = new THREE.SpriteMaterial({ map: smokeTexture, color: 0xf2f4f8, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
          const sprite = new THREE.Sprite(material);
          sprite.visible = false;
          touchdownSmoke.add(sprite);
          const seed = index * 7919 + 13;
          return { sprite, lateral: ((seed % 101) / 100 - .5) * 10, drift: 5 + (seed % 47) / 47 * 8, delay: (seed % 29) / 29 * .22, size: .65 + (seed % 37) / 37 * .55 };
        });
        const touchdownSmokeLife = 1.8;
        const triggerTouchdownSmoke = (now, state) => {
          if (smokeBurst) return;
          smokeBurst = { t0: now, dist: flightPath.dTouch, lng: state.lng, lat: state.lat, heading: state.heading };
        };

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
          // Tire smoke on touchdown / landing roll: a pool of billboard sprite puffs at the
          // main gear. Sprites rather than THREE.Points: point size is not dependable under
          // this layer's custom projection matrix, which is why the old puffs never showed.
          {
            const count = 44;
            const puffCanvas = document.createElement('canvas');
            puffCanvas.width = puffCanvas.height = 64;
            const pctx = puffCanvas.getContext('2d');
            const pg = pctx.createRadialGradient(32, 32, 1, 32, 32, 30);
            pg.addColorStop(0, 'rgba(255,255,255,0.95)');
            pg.addColorStop(0.3, 'rgba(216,216,216,0.65)');
            pg.addColorStop(0.65, 'rgba(165,165,165,0.25)');
            pg.addColorStop(1, 'rgba(130,130,130,0)');
            pctx.fillStyle = pg;
            pctx.fillRect(0, 0, 64, 64);
            const puffTex = new THREE.CanvasTexture(puffCanvas);
            puffTex.colorSpace = THREE.SRGBColorSpace;
            const puffs = [];
            for (let i = 0; i < count; i += 1) {
              const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0xf5f5f5, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
              sprite.position.set(-2.2, -3.4, 0);
              sprite.scale.setScalar(1.4);
              sprite.visible = false;
              sprite.userData = { age: 0, life: 0, vx: 0, vy: 0, vz: 0 };
              modelRoot.add(sprite);
              puffs.push(sprite);
            }
            model.smoke = { puffs, next: 0, last: 0 };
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
        const spanMeters = Math.max(PLANE_REAL_SPAN_M, PLANE_PIXEL_SPAN * zoomBoost * metersPerPixel);
        const scale = position.meterInMercatorCoordinateUnits() * spanMeters / PLANE_MODEL_SPAN;
        const heightNow = heightUnits(altM, alt, metersPerPixel, spanMeters / PLANE_MODEL_SPAN);
        const flip = new THREE.Vector3(scale, -scale, scale);
        const yaw = new THREE.Matrix4().makeRotationZ(-rad(heading));
        const roll = new THREE.Matrix4().makeRotationY(rad(bank));
        const eye = new THREE.Matrix4().makeTranslation(0, 0, 20); // cancels the virtual camera's view transform

        const t = performance.now() / 1000;
        if (planeState.dist >= flightPath.dTouch && !smokeBurst) triggerTouchdownSmoke(t, planeState);
        const strobeCycle = t % 1.4;
        const strobeOn = strobeCycle < 0.07 || (strobeCycle > 0.2 && strobeCycle < 0.27);
        const beaconOn = (t % 1.2) < 0.14;
        const gearDown = altM < 90; // retracted shortly after lift-off, once the climb is established
        model.root.visible = true;
        model.parts.gear.visible = planeState.dist >= flightPath.dTouch ? true : gearDown;
        if (model.shadowGear) model.shadowGear.visible = planeState.dist >= flightPath.dTouch ? true : gearDown;
        model.parts.fans.forEach((fan, index) => { fan.rotation.x = t * (index ? 9 : 9.7); });
        model.parts.landing.forEach(light => { light.visible = altM < 3050; }); // on below 10,000 ft
        model.parts.strobes.forEach(light => { light.visible = strobeOn; });
        model.parts.beacons.forEach(light => { light.visible = beaconOn; });

        // Tire smoke after touchdown — white puffs streaming off the main wheels, densest
        // right at touchdown and thinning out as the plane decelerates.
        if (model.smoke && flightPath) {
          const onRollout = planeState.dist >= flightPath.dTouch && altM < 8;
          const rollout = Math.max(1, flightPath.end - flightPath.dTouch);
          const uRoll = clamp((planeState.dist - flightPath.dTouch) / rollout, 0, 1);
          // Strongest right after touchdown, fades toward a full stop
          const intensity = onRollout ? Math.max(0, 1 - uRoll * 0.8) : 0;
          const smoke = model.smoke;
          const dtSmoke = clamp(t - smoke.last, 0, 0.05);
          smoke.last = t;
          if (intensity > 0.05) {
            const spawn = intensity > 0.4 ? 4 : 2;
            for (let s = 0; s < spawn; s += 1) {
              const puff = smoke.puffs[smoke.next % smoke.puffs.length];
              smoke.next += 1;
              const side = smoke.next % 2 === 0 ? 1 : -1;
              puff.position.set(-2.2 + (Math.random() - 0.5) * 0.5, -3.35 + Math.random() * 0.2, side * (3.85 + (Math.random() - 0.5) * 0.9));
              puff.userData.age = 0;
              puff.userData.life = 0.8 + Math.random() * 0.9;
              puff.userData.vx = -(2.5 + Math.random() * 2);
              puff.userData.vy = 1.2 + Math.random() * 0.8;
              puff.userData.vz = (Math.random() - 0.5) * 0.5;
              puff.visible = true;
            }
          }
          for (const puff of smoke.puffs) {
            if (!puff.visible) continue;
            const d = puff.userData;
            d.age += dtSmoke;
            const u = d.age / d.life;
            if (u >= 1) { puff.visible = false; puff.material.opacity = 0; continue; }
            puff.position.x += d.vx * dtSmoke;
            puff.position.y += d.vy * dtSmoke;
            puff.position.z += d.vz * dtSmoke;
            d.vy *= Math.max(0, 1 - dtSmoke * 1.2);
            puff.scale.setScalar(1.1 + u * 2.6);
            puff.material.opacity = 0.6 * (1 - u) * Math.min(1, intensity * 1.6 + 0.25);
          }
        }

        const shadowOffset = heightNow * scale * 0.45;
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

        if (smokeBurst) {
          const age = t - smokeBurst.t0;
          if (age >= touchdownSmokeLife) {
            touchdownPuffs.forEach(({ sprite }) => { sprite.visible = false; });
          } else {
            const back = headingVector(smokeBurst.heading + 180);
            const right = headingVector(smokeBurst.heading + 90);
            touchdownPuffs.forEach(({ sprite, lateral, drift, delay, size }) => {
              const localAge = Math.max(0, age - delay);
              const u = clamp(localAge / Math.max(.001, touchdownSmokeLife - delay), 0, 1);
              if (u >= 1) { sprite.visible = false; return; }
              const sample = stateAtDistance(Math.max(0, smokeBurst.dist - drift * (.4 + u)));
              const latOffset = right.y * lateral / 111320;
              const lngOffset = right.x * lateral / (111320 * Math.max(.15, Math.cos(rad(sample.lat))));
              const sampleLng = sample.lng + lngOffset + 360 * Math.round((map.getCenter().lng - sample.lng) / 360);
              const m = maplibregl.MercatorCoordinate.fromLngLat([sampleLng, sample.lat + latOffset], 0);
              sprite.position.set(m.x, -m.y, m.z + (GROUND_OFFSET + .3 + u * .8) * scale);
              const puffSize = (spanMeters / PLANE_MODEL_SPAN) * size * (1 + u * 1.5);
              sprite.scale.set(puffSize, puffSize, 1);
              sprite.material.opacity = .42 * smoothstep(clamp(u * 7, 0, 1)) * Math.pow(1 - u, 1.5);
              sprite.visible = sprite.material.opacity > .01;
            });
            const smokeTransform = new THREE.Matrix4().makeTranslation(position.x, position.y, position.z).scale(flip);
            camera.projectionMatrix = matrix.clone().multiply(smokeTransform).multiply(eye);
            renderer.clearDepth();
            renderer.render(touchdownSmoke, camera);
          }
        }

        // Trail: vertices are built relative to the plane (in float64, then uploaded), so there is no
        // float32 precision wobble at the huge mercator coordinates, and it is rebuilt every frame in
        // lock-step with the plane and camera.
        const metersPerUnit = spanMeters / PLANE_MODEL_SPAN;
        const headDistance = planeState.dist - TRAIL_START * metersPerUnit;
        const trailLength = Math.max(1, TRAIL_PX * zoomBoost * metersPerPixel);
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

  function showMapProblem(message) {
    fallback.hidden = false;
    fallback.textContent = message;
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
    cameraZoom = map ? map.getZoom() : null;
    applyZoomAnchor();
    if (!cameraToggle) return;
    cameraToggle.setAttribute('aria-pressed', String(on));
    cameraToggle.querySelector('span').textContent = on ? 'Following plane' : 'Follow plane';
  }

  // Height of the plane above its shadow, in model units. Near the ground this is the real height in metres, so a take-off
  // climb looks like a take-off climb at any zoom; it is soft-capped in pixels so a steep climb never lifts the plane out of
  // the frame, and never lower than the schematic cruise height (so cruise looks as before).
  function heightUnits(altM, alt01, metersPerPixel, unitMeters) {
    const pxPerUnit = unitMeters / metersPerPixel;
    const realPx = altM / metersPerPixel;
    const KNEE = 220;
    const CAP = 360;
    const px = realPx <= KNEE ? realPx : KNEE + (CAP - KNEE) * (1 - Math.exp(-(realPx - KNEE) / (CAP - KNEE)));
    return Math.max(px / pxPerUnit, alt01 * CRUISE_HEIGHT);
  }

  // How much bigger than its normal on-screen size the plane is drawn: 1 at the automatic zoom, doubling per zoom level
  // the user adds beyond it.
  function planeZoomBoost(zoom, state) {
    return Math.pow(2, Math.max(0, zoom - scheduledZoom(state)));
  }

  // Zoom for the current stage of the flight: close on the runway, wider in the climb, widest at cruise.
  function scheduledZoom(state) {
    const { dLift, dD, dE, dTod, dFlareStart, dTouch } = flightPath;
    const d = state.dist;
    if (d <= dLift) return RUNWAY_ZOOM;
    if (d < dD) return lerp(RUNWAY_ZOOM, cruiseZoom, smoothstep((d - dLift) / Math.max(1, dD - dLift)));
    if (d <= dTod) return cruiseZoom;
    if (d < dFlareStart) return lerp(cruiseZoom, RUNWAY_ZOOM, smoothstep((d - dTod) / Math.max(1, dFlareStart - dTod)));
    if (d < dTouch) return lerp(RUNWAY_ZOOM, RUNWAY_ZOOM - 0.15, smoothstep((d - dFlareStart) / Math.max(1, dTouch - dFlareStart)));
    return RUNWAY_ZOOM;
  }

  // The camera is only ever driven while it is following a plane in flight. Calling map.jumpTo() cancels every
  // mouse/touch handler, so it must never run while the user is interacting, and never while the camera is free
  // (not following, or the flight has not started), otherwise the map can neither be dragged nor held still.
  const cameraIsFree = fraction => !following || (fraction <= 0 && !interval);

  // Keeps the plane in the middle of the map. While the user is dragging or zooming we leave the camera alone.
  function followCamera(fraction, state, dt) {
    lockTime += dt;
    if (!fitCam) return;
    if (userGesture || pointerHeld || performance.now() < inputUntil) { desiredPitch = null; return; }
    if (cameraIsFree(fraction)) return;
    const current = map.getCenter();
    // The plane flies above the ground, so with the map tilted it looks shifted up the screen.
    // Aim a little ahead to cancel that. The shift is computed from the TARGET zoom, not the
    // camera's current zoom, so the correction never chases the camera (that feedback loop is
    // what made the follow jitter before).
    const targetZoom = scheduledZoom(state) + userZoomOffset;
    if (cameraZoom === null) cameraZoom = map.getZoom();
    // Zoom and position use separate easing. The zoom changes slowly at every stage,
    // especially around take-off and landing, instead of jumping to the next runway/cruise level.
    const zoomAlpha = 1 - Math.exp(-dt / 1.35);
    cameraZoom = lerp(cameraZoom, targetZoom, zoomAlpha);
    const zoom = cameraZoom;
    const metersPerPixel = 78271.51696402048 * Math.cos(rad(state.lat)) / Math.pow(2, zoom);
    const unitMeters = Math.max(PLANE_REAL_SPAN_M, PLANE_PIXEL_SPAN * planeZoomBoost(zoom, state) * metersPerPixel) / PLANE_MODEL_SPAN;
    const height = (GROUND_OFFSET + heightUnits(state.altM, state.alt, metersPerPixel, unitMeters)) * unitMeters;
    const shift = height * Math.tan(rad(Math.min(map.getPitch(), 70)));
    const bearing = rad(map.getBearing());
    const lat = state.lat + deg(shift * Math.cos(bearing) / EARTH_M);
    let lng = state.lng + deg(shift * Math.sin(bearing) / (EARTH_M * Math.cos(rad(state.lat))));
    lng += 360 * Math.round((current.lng - lng) / 360); // stay in the world copy the camera is in
    const options = { center: [lng, lat], zoom };
    // Tilt changes (entering/leaving fullscreen) are folded into the same jumpTo, because a separate easeTo would be cancelled by it.
    if (desiredPitch !== null) {
      const pitch = map.getPitch();
      if (Math.abs(pitch - desiredPitch) < 0.05) { options.pitch = desiredPitch; desiredPitch = null; }
      else options.pitch = lerp(pitch, desiredPitch, 1 - Math.exp(-dt / 0.45));
    }
    // Rigid once locked: the camera simply sits on the smoothly moving target every frame.
    if (lockTime >= FOLLOW_EASE) {
      map.jumpTo(options);
      return;
    }
    // Gentle exponential ease (same constant for centre and zoom) so mode changes glide.
    const a = 1 - Math.exp(-dt / FOLLOW_TAU);
    map.jumpTo({ ...options, center: [lerp(current.lng, lng, a), lerp(current.lat, lat, a)], zoom: lerp(map.getZoom(), zoom, a) });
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
        showMapProblem('Add your MapTiler API key in results.js to show the satellite map. Your study timer is still ready.');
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
        if (status === 401 || status === 403) showMapProblem('MapTiler rejected the API key. Check the key and its allowed domains.');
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
          setFollowing(false);
        } else if (following && planeState && fitCam && !(liveFraction() <= 0 && !interval)) {
          userZoomOffset = clamp(map.getZoom() - scheduledZoom(planeState), -6, 5);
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
        cruiseZoom = clamp(cam.zoom + 2.5, 6.5, 9);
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
        cameraTouched = false;
        setFollowing(true);
        const pitch = document.querySelector('.study-session-layout.is-immersive') ? IMMERSIVE_PITCH : MAP_PITCH;
        if (liveFraction() <= 0 && !interval) fitRoute(true);
        else map.jumpTo({ bearing: 0, pitch });
      });
      if (cameraToggle) cameraToggle.addEventListener('click', () => setFollowing(!following));
    } catch (error) {
      console.error('[StudyQ Airways] Map could not initialize:', error);
      showMapProblem('The interactive map is unavailable in this browser. Your study timer is still ready.');
    }
  }

  const backParams = new URLSearchParams({ origin: origin?.code || '', destination: destination?.code || '', duration: duration?.[0] || '60' });
  if (breakValue !== '5') backParams.set('breaks', breakValue);
  backLink.href = `../?${backParams}`;
  document.getElementById('origin-city').textContent = origin?.city || '';
  document.getElementById('origin-code').textContent = origin?.code || '—';
  document.getElementById('destination-city').textContent = destination?.city || '';
  document.getElementById('destination-code').textContent = destination?.code || '—';

  if (!origin || !destination || origin.code === destination.code || !duration) {
    document.getElementById('session-title').textContent = 'Choose a route first';
    status.textContent = 'Return to Airways and choose two different airports and a study duration.';
    toggle.disabled = true;
    document.getElementById('globe-reset').disabled = true;
    clock.textContent = '—';
    fallback.textContent = 'Choose a valid route to show the map.';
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
    status.textContent = 'Welcome back. Your flight is paused where you left it.';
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
    button.innerHTML = '<span>Fullscreen map</span>';
    actions.insertBefore(button, document.getElementById('globe-reset'));

    const hud = document.createElement('div');
    hud.className = 'immersive-hud';
    hud.innerHTML = `
      <div class="hud-vignette"></div>
      <div class="hud-top-left hud-glass hud-fade">
        <div class="hud-route"><span>${origin.code}</span>${planeIcon}<span>${destination.code}</span></div>
        <div class="hud-cities">${origin.city} → ${destination.city}</div>
        <div class="hud-pct" data-hud="pct">0% along route</div>
      </div>
      <div class="hud-top-right hud-fade">
        <button class="hud-btn glass-button" type="button" data-hud="follow" aria-pressed="true"></button>
        <button class="hud-btn glass-button" type="button" data-hud="reset">Reset view</button>
        <button class="hud-btn glass-button" type="button" data-hud="exit">Exit fullscreen</button>
      </div>
      <div class="hud-dock hud-glass">
        <div class="hud-mode hud-fade" data-hud="mode">Focus</div>
        <div class="hud-time" data-hud="time" aria-hidden="true">--:--</div>
        <button class="hud-play hud-fade search-button" type="button" data-hud="play"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true" data-hud="play-icon"></svg><span data-hud="play-text">Start</span></button>
      </div>
      <div class="hud-progress" aria-hidden="true"><span class="hud-progress-fill" data-hud="fill"></span></div>`;
    layout.append(hud);
    const phaseEl = document.createElement('div');
    phaseEl.className = 'hud-phase';
    phaseEl.setAttribute('aria-live', 'polite');
    hud.append(phaseEl);
    const phases = [
      { at: 0, key: 'session.ready', until: .02 },
      { at: .02, key: 'session.takingOff', until: .10 },
      { at: .10, key: 'session.climbing', until: .28 },
      { at: .28, key: 'session.cruising', until: .72 },
      { at: .72, key: 'session.descent', until: .94 },
      { at: .94, key: 'session.landing', until: .995 },
      { at: .995, key: 'session.arrived', until: 1.01 }
    ];
    let currentPhase = null;
    function updatePhase(fraction) {
      const next = phases.find(phase => fraction >= phase.at && fraction < phase.until) || phases[phases.length - 1];
      if (next === currentPhase) return;
      currentPhase = next;
      const text = window.StudyQAirwaysI18n?.t(next.key, { city: destination.city }) || next.key;
      phaseEl.textContent = text;
      phaseEl.classList.remove('is-entering');
      void phaseEl.offsetWidth;
      phaseEl.classList.add('is-entering');
      window.setTimeout(() => phaseEl.classList.remove('is-entering'), 2600);
    }
    const q = name => hud.querySelector(`[data-hud="${name}"]`);

    // Mirror the real timer, play button and camera toggle so the HUD never drifts out of sync.
    let lastPlay = '';
    const sync = () => {
      q('time').textContent = clock.textContent;
      q('mode').textContent = modeText.textContent;
      q('play-text').textContent = playText.textContent;
      q('play-icon').innerHTML = playIcon.innerHTML;
      q('follow').textContent = cameraToggle.querySelector('span').textContent;
      q('follow').setAttribute('aria-pressed', cameraToggle.getAttribute('aria-pressed'));
      if (playText.textContent !== lastPlay) { lastPlay = playText.textContent; wake(); }
    };
    const observer = new MutationObserver(sync);
    [clock, modeText, playText, playIcon].forEach(el => observer.observe(el, { childList: true, characterData: true, subtree: true }));
    observer.observe(cameraToggle, { attributes: true, childList: true, characterData: true, subtree: true });
    onProgress = pct => {
      q('pct').textContent = `${pct}% along route`;
      q('fill').style.width = `${pct}%`;
      updatePhase(pct / 100);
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
      button.firstElementChild.textContent = 'Exit fullscreen';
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
      button.firstElementChild.textContent = 'Fullscreen map';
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
    sync();
  }
  setupImmersive();

  toggle.addEventListener('click', () => {
    if (interval) {
      remainingSeconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      stopTimer();
      setClock();
      status.textContent = 'Session paused. The simulated route has paused too.';
      return;
    }
    if (remainingSeconds === 0) remainingSeconds = totalSeconds;
    if (mode === 'focus') startFlightRecord();
    if (currentFraction <= 0) { userZoomOffset = 0; setFollowing(true); }
    endAt = Date.now() + remainingSeconds * 1000;
    status.textContent = mode === 'focus' ? 'Focus session in progress. Simulated route position follows the timer.' : 'Break timer in progress.';
    tick();
    interval = window.setInterval(tick, 1000);
    setClock();
  });
  // The expand button next to the timer digits opens the immersive fullscreen flight (map + glass HUD).
  fullscreenButton.title = 'Fullscreen flight';
  fullscreenButton.setAttribute('aria-label', 'Fullscreen flight');
  fullscreenButton.addEventListener('click', () => toggleImmersive());
})();