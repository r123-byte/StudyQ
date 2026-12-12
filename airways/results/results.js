(() => {
  const data = window.StudyQAirways;
  const query = new URLSearchParams(location.search);
  const origin = data.airports.find(item => item.code === query.get('origin'));
  const destination = data.airports.find(item => item.code === query.get('destination'));
  const duration = data.options.duration.find(([value]) => value === query.get('duration'));
  const backLink = document.getElementById('back-to-search');
  const clock = document.getElementById('session-time');
  const status = document.getElementById('session-status');
  const toggle = document.getElementById('session-toggle');
  const reset = document.getElementById('session-reset');
  const playText = document.getElementById('play-text');
  const playIcon = document.getElementById('play-icon');
  const modeText = document.getElementById('mode-text');
  const modeIcon = document.getElementById('mode-icon');
  const timerPanel = document.querySelector('.study-session-panel');
  const fullscreenButton = document.getElementById('btn-fullscreen');
  const skipButton = document.getElementById('btn-skip');
  const presetButtons = [...document.querySelectorAll('.study-session-panel .preset-btn')];
  const presetBar = document.querySelector('.study-session-panel .presets');
  const presetIndicator = presetBar.querySelector('.preset-indicator');
  const customPanel = document.getElementById('custom-panel');
  const customFocus = document.getElementById('custom-focus');
  const customShort = document.getElementById('custom-short');
  const customLong = document.getElementById('custom-long');
  const customCycle = document.getElementById('custom-cycle');
  const currentTime = document.getElementById('current-time');
  const fallback = document.getElementById('globe-fallback');
  const positionLabel = document.getElementById('route-position');
  const routeProgressLabel = document.getElementById('route-progress-label');
  let globe;
  let interval;
  let totalSeconds = duration && duration[0] !== 'flexible' ? Number(duration[0]) * 60 : 60 * 60;
  let focusSeconds = totalSeconds;
  let focusElapsed = 0;
  let focusMin = focusSeconds / 60;
  let shortBreakMin = 5;
  let longBreakMin = 15;
  let cycleLength = 4;
  let completedFocusSessions = 0;
  let mode = 'focus';
  let remainingSeconds = totalSeconds;
  let endAt = 0;
  let routePlane;

  function positionPresetIndicator() {
    const active = presetBar.querySelector('.preset-btn.active');
    if (!active) return;
    const barRect = presetBar.getBoundingClientRect();
    const buttonRect = active.getBoundingClientRect();
    presetIndicator.style.left = `${buttonRect.left - barRect.left - presetBar.clientLeft}px`;
    presetIndicator.style.width = `${buttonRect.width}px`;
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
  function routePosition(fraction) {
    const rad = value => value * Math.PI / 180;
    const deg = value => value * 180 / Math.PI;
    const lat1 = rad(origin.lat);
    const lon1 = rad(origin.lon);
    const lat2 = rad(destination.lat);
    const lon2 = rad(destination.lon);
    const start = [Math.cos(lat1) * Math.cos(lon1), Math.sin(lat1), Math.cos(lat1) * Math.sin(lon1)];
    const end = [Math.cos(lat2) * Math.cos(lon2), Math.sin(lat2), Math.cos(lat2) * Math.sin(lon2)];
    const dot = Math.max(-1, Math.min(1, start[0] * end[0] + start[1] * end[1] + start[2] * end[2]));
    const omega = Math.acos(dot);
    if (omega < 1e-6) return { lat: origin.lat, lng: origin.lon };
    const scaleA = Math.sin((1 - fraction) * omega) / Math.sin(omega);
    const scaleB = Math.sin(fraction * omega) / Math.sin(omega);
    const x = scaleA * start[0] + scaleB * end[0];
    const y = scaleA * start[1] + scaleB * end[1];
    const z = scaleA * start[2] + scaleB * end[2];
    return { lat: deg(Math.atan2(y, Math.sqrt(x * x + z * z))), lng: deg(Math.atan2(z, x)) };
  }
  function bearingBetween(from, to) {
    const rad = value => value * Math.PI / 180;
    const lat1 = rad(from.lat);
    const lat2 = rad(to.lat);
    const deltaLng = rad(to.lng - from.lng);
    const y = Math.sin(deltaLng) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLng);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  function updateGlobe(fraction) {
    const pct = Math.round(fraction * 100);
    routeProgressLabel.textContent = `${pct}% along route`;
    positionLabel.textContent = fraction <= 0
      ? 'Simulated position: at departure'
      : fraction >= 1
        ? 'Simulated position: at destination'
        : 'Simulated position: underway';
    if (globe && routePlane) {
      const position = routePosition(fraction);
      const next = routePosition(fraction < 1 ? Math.min(1, fraction + 0.001) : Math.max(0, fraction - 0.001));
      routePlane.lat = position.lat;
      routePlane.lng = position.lng;
      routePlane.bearing = bearingBetween(position, next);
      globe.objectsData([routePlane]);
    }
  }
  function setClock() {
    clock.textContent = formatTime(remainingSeconds);
    const routeElapsed = Math.min(focusSeconds, focusElapsed + (mode === 'focus' ? totalSeconds - remainingSeconds : 0));
    updateGlobe(routeElapsed / focusSeconds);
    const now = new Date();
    currentTime.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const running = Boolean(interval);
    playText.textContent = running ? 'Pause' : remainingSeconds < totalSeconds ? 'Resume' : 'Start';
    playIcon.innerHTML = running
      ? '<path d="M7 5h3v14H7zM14 5h3v14h-3z"></path>'
      : '<polygon points="6 4 20 12 6 20 6 4"></polygon>';
  }
  function phaseDuration() {
    return mode === 'focus' ? focusMin * 60 : (mode === 'longBreak' ? longBreakMin : shortBreakMin) * 60;
  }
  function setMode(nextMode) {
    mode = nextMode;
    timerPanel.classList.toggle('mode-break', mode !== 'focus');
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
        setMode(completedFocusSessions % cycleLength === 0 ? 'longBreak' : 'shortBreak');
        status.textContent = 'Focus block complete. Take a break, or skip ahead when you are ready.';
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
  function makePlaneModel() {
    const THREE = window.THREE;
    const plane = new THREE.Group();
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: '#edf5fb', metalness: 0.42, roughness: 0.34 });
    const wingMaterial = new THREE.MeshStandardMaterial({ color: '#c9d9e8', metalness: 0.35, roughness: 0.42, side: THREE.DoubleSide });
    const engineMaterial = new THREE.MeshStandardMaterial({ color: '#53718b', metalness: 0.55, roughness: 0.36 });
    const accentMaterial = new THREE.MeshStandardMaterial({ color: '#3e9ee0', metalness: 0.42, roughness: 0.3 });
    const glassMaterial = new THREE.MeshStandardMaterial({ color: '#43bce8', metalness: 0.5, roughness: 0.18, emissive: '#0c3856', emissiveIntensity: 0.32 });

    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.115, 1.75, 12), bodyMaterial);
    plane.add(fuselage);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.25, 12), bodyMaterial);
    nose.position.y = 0.98;
    plane.add(nose);

    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, -0.43);
    wingShape.lineTo(-0.15, -0.31);
    wingShape.lineTo(-1.32, 0.2);
    wingShape.lineTo(-1.4, 0.39);
    wingShape.lineTo(-0.12, 0.12);
    wingShape.lineTo(0.12, 0.12);
    wingShape.lineTo(1.4, 0.39);
    wingShape.lineTo(1.32, 0.2);
    wingShape.lineTo(0.15, -0.31);
    wingShape.closePath();
    const wing = new THREE.Mesh(new THREE.ExtrudeGeometry(wingShape, { depth: 0.055, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.025, bevelThickness: 0.025 }), wingMaterial);
    wing.position.z = -0.025;
    plane.add(wing);

    const tailShape = new THREE.Shape();
    tailShape.moveTo(0, -0.16);
    tailShape.lineTo(-0.08, -0.08);
    tailShape.lineTo(-0.48, 0.15);
    tailShape.lineTo(-0.51, 0.25);
    tailShape.lineTo(0, 0.12);
    tailShape.lineTo(0.51, 0.25);
    tailShape.lineTo(0.48, 0.15);
    tailShape.lineTo(0.08, -0.08);
    tailShape.closePath();
    const tail = new THREE.Mesh(new THREE.ExtrudeGeometry(tailShape, { depth: 0.045, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.015, bevelThickness: 0.015 }), wingMaterial);
    tail.position.z = -0.015;
    tail.position.y = -0.72;
    plane.add(tail);

    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.42, 0.28), accentMaterial);
    fin.position.set(0, -0.68, 0.14);
    plane.add(fin);
    [-0.62, 0.62].forEach(x => {
      const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.42, 12), engineMaterial);
      engine.position.set(x, -0.05, -0.08);
      plane.add(engine);
    });
    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 8), glassMaterial);
    cockpit.scale.set(0.82, 0.62, 0.42);
    cockpit.position.set(0, 0.76, 0.045);
    plane.add(cockpit);
    plane.scale.setScalar(4.2);
    return plane;
  }

  async function initGlobe() {
    try {
    const GlobeConstructor = await (window.StudyQGlobeReady || new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('3D globe dependencies timed out')), 15000);
      window.addEventListener('studyq-globe-ready', () => { window.clearTimeout(timeout); resolve(window.Globe); }, { once: true });
      window.addEventListener('studyq-globe-error', () => { window.clearTimeout(timeout); reject(new Error('globe.gl failed to load')); }, { once: true });
    }));
    if (typeof GlobeConstructor !== 'function' || !window.THREE) throw new Error('3D globe dependencies unavailable');
    const container = document.getElementById('route-globe');
    const points = [origin, destination].map((airport, index) => ({
      ...airport,
      color: index === 0 ? '#75e3ff' : '#f8d78c'
    }));
    const labels = [origin, destination].map(airport => ({ ...airport, label: `${airport.city} · ${airport.code}` }));
    const initial = routePosition(0);
    const next = routePosition(0.001);
    routePlane = { ...initial, bearing: bearingBetween(initial, next) };
    globe = new GlobeConstructor(container, { animateIn: true, waitForGlobeReady: true })
      .globeImageUrl(null)
      .bumpImageUrl(null)
      .globeTileEngineUrl((x, y, level) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${level}/${y}/${x}`)
      .backgroundColor('rgba(0,0,0,0)')
      .showAtmosphere(true)
      .atmosphereColor('#62baff')
      .atmosphereAltitude(0.18)
      .showGraticules(true)
      .arcsData([{ startLat: origin.lat, startLng: origin.lon, endLat: destination.lat, endLng: destination.lon }])
      .arcColor(() => ['rgba(96, 220, 255, .18)', 'rgba(126, 234, 255, .95)'])
      .arcAltitudeAutoScale(0.24)
      .arcStroke(0.28)
      .arcDashLength(0.16)
      .arcDashGap(0.11)
      .arcDashAnimateTime(0)
      .pointsData(points)
      .pointLat('lat')
      .pointLng('lon')
      .pointColor('color')
      .pointAltitude(0.025)
      .pointRadius(0.28)
      .pointsMerge(true)
      .labelsData(labels)
      .labelLat('lat')
      .labelLng('lon')
      .labelText('label')
      .labelColor(() => 'rgba(239, 249, 255, .96)')
      .labelSize(1.05)
      .labelAltitude(0.045)
      .labelDotRadius(0.16)
      .objectsData([routePlane])
      .objectLat('lat')
      .objectLng('lng')
      .objectAltitude(0.045)
      .objectFacesSurface(true)
      .objectRotation(item => ({ z: -item.bearing }))
      .objectThreeObject(makePlaneModel)
      .objectLabel(() => 'Simulated aircraft position');
    globe.controls().autoRotate = false;
    globe.controls().enableDamping = true;
    globe.controls().dampingFactor = 0.08;
    const midpoint = routePosition(0.5);
    const arc = Math.acos(Math.max(-1, Math.min(1,
      Math.sin(origin.lat * Math.PI / 180) * Math.sin(destination.lat * Math.PI / 180) +
      Math.cos(origin.lat * Math.PI / 180) * Math.cos(destination.lat * Math.PI / 180) * Math.cos((destination.lon - origin.lon) * Math.PI / 180)
    )));
    const view = { lat: midpoint.lat, lng: midpoint.lng, altitude: Math.min(2.7, 1.8 + arc * 0.32) };
    window.requestAnimationFrame(() => {
      globe.width(container.clientWidth).height(container.clientHeight).pointOfView(view, 900);
      fallback.hidden = true;
    });
    if ('ResizeObserver' in window) {
      const resizeObserver = new window.ResizeObserver(() => {
        if (container.clientWidth > 0) globe.width(container.clientWidth).height(container.clientHeight);
      });
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', () => globe.width(container.clientWidth).height(container.clientHeight));
    }
    document.getElementById('globe-reset').addEventListener('click', () => globe.pointOfView(view, 900));
    updateGlobe(0);
    } catch (error) {
      console.error('[StudyQ Airways] Globe could not initialize:', error);
      fallback.hidden = false;
      fallback.textContent = 'The interactive globe is unavailable in this browser. Your study timer is still ready.';
    }
  }

  backLink.href = `../?${new URLSearchParams({ origin: origin?.code || '', destination: destination?.code || '', duration: duration?.[0] || '60' })}`;
  document.getElementById('origin-city').textContent = origin?.city || '';
  document.getElementById('origin-code').textContent = origin?.code || '—';
  document.getElementById('destination-city').textContent = destination?.city || '';
  document.getElementById('destination-code').textContent = destination?.code || '—';

  if (!origin || !destination || origin.code === destination.code || !duration) {
    document.getElementById('session-title').textContent = 'Choose a route first';
    status.textContent = 'Return to Airways and choose two different airports and a study duration.';
    toggle.disabled = true;
    reset.disabled = true;
    document.getElementById('globe-reset').disabled = true;
    clock.textContent = '—';
    fallback.textContent = 'Choose a valid route to show the globe.';
    return;
  }

  totalSeconds = duration[0] === 'flexible' ? 60 * 60 : Number(duration[0]) * 60;
  focusSeconds = totalSeconds;
  focusMin = focusSeconds / 60;
  remainingSeconds = totalSeconds;
  document.getElementById('session-duration').textContent = duration[0] === 'flexible'
    ? 'Flexible focus block · starts at 1 hour'
    : `${duration[1]} focus block`;
  customFocus.value = focusMin;
  customShort.value = shortBreakMin;
  customLong.value = longBreakMin;
  customCycle.value = cycleLength;
  presetButtons.forEach(button => button.classList.toggle('active', button.dataset.preset === 'custom'));
  customPanel.classList.add('active');
  positionPresetIndicator();
  setClock();
  initGlobe();

  toggle.addEventListener('click', () => {
    if (interval) {
      remainingSeconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      stopTimer();
      setClock();
      status.textContent = 'Session paused. The simulated route has paused too.';
      return;
    }
    if (remainingSeconds === 0) remainingSeconds = totalSeconds;
    endAt = Date.now() + remainingSeconds * 1000;
    status.textContent = mode === 'focus' ? 'Focus session in progress. Simulated route position follows the timer.' : 'Break timer in progress.';
    tick();
    interval = window.setInterval(tick, 1000);
    setClock();
  });
  reset.addEventListener('click', () => {
    stopTimer();
    setMode('focus');
    focusElapsed = 0;
    completedFocusSessions = 0;
    remainingSeconds = totalSeconds;
    setClock();
    status.textContent = 'Timer reset. The simulated route is back at departure.';
  });
  skipButton.addEventListener('click', () => {
    if (interval) remainingSeconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    stopTimer();
    if (mode === 'focus') {
      focusElapsed = Math.min(focusSeconds, focusElapsed + totalSeconds - remainingSeconds);
      completedFocusSessions += 1;
      setMode(completedFocusSessions % cycleLength === 0 ? 'longBreak' : 'shortBreak');
    } else {
      setMode('focus');
      if (focusElapsed >= focusSeconds) focusElapsed = 0;
    }
    setClock();
    status.textContent = mode === 'focus' ? 'Next focus block is ready.' : 'Break is ready. Start when you are ready.';
  });
  function applyPreset(preset) {
    presetButtons.forEach(button => button.classList.toggle('active', button.dataset.preset === preset));
    customPanel.classList.toggle('active', preset === 'custom');
    if (preset === '25') { focusMin = 25; shortBreakMin = 5; longBreakMin = 15; }
    if (preset === '50') { focusMin = 50; shortBreakMin = 10; longBreakMin = 20; }
    if (preset === '45') { focusMin = 45; shortBreakMin = 15; longBreakMin = 25; }
    stopTimer();
    focusSeconds = focusMin * 60;
    focusElapsed = 0;
    completedFocusSessions = 0;
    setMode('focus');
    customFocus.value = focusMin;
    customShort.value = shortBreakMin;
    customLong.value = longBreakMin;
    customCycle.value = cycleLength;
    document.getElementById('session-duration').textContent = `${focusMin} minute focus block`;
    positionPresetIndicator();
    setClock();
    if (preset !== 'custom') status.textContent = 'Pomodoro preset updated.';
  }
  presetButtons.forEach(button => button.addEventListener('click', () => applyPreset(button.dataset.preset)));
  window.addEventListener('resize', positionPresetIndicator);
  [customFocus, customShort, customLong, customCycle].forEach(input => input.addEventListener('change', () => {
    focusMin = Math.min(180, Math.max(1, Number(customFocus.value) || focusMin));
    shortBreakMin = Math.min(60, Math.max(1, Number(customShort.value) || shortBreakMin));
    longBreakMin = Math.min(120, Math.max(1, Number(customLong.value) || longBreakMin));
    cycleLength = Math.min(12, Math.max(1, Number(customCycle.value) || cycleLength));
    customFocus.value = focusMin;
    customShort.value = shortBreakMin;
    customLong.value = longBreakMin;
    customCycle.value = cycleLength;
    applyPreset('custom');
    status.textContent = 'Custom timer settings updated.';
  }));
  fullscreenButton.addEventListener('click', async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (timerPanel.requestFullscreen) await timerPanel.requestFullscreen();
  });
  document.addEventListener('fullscreenchange', () => {
    const label = document.fullscreenElement ? 'Exit fullscreen timer' : 'Fullscreen timer';
    fullscreenButton.title = label;
    fullscreenButton.setAttribute('aria-label', label);
  });
})();
