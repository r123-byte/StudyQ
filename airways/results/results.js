(() => {
  const data = window.StudyQAirways;
  const query = new URLSearchParams(location.search);
  const origin = data.airports.find(item => item.code === query.get('origin'));
  const destination = data.airports.find(item => item.code === query.get('destination'));
  const duration = data.options.duration.find(([value]) => value === query.get('duration'));
  const backLink = document.getElementById('back-to-search');
  const clock = document.getElementById('session-time');
  const progress = document.getElementById('session-progress');
  const status = document.getElementById('session-status');
  const toggle = document.getElementById('session-toggle');
  const reset = document.getElementById('session-reset');
  const fallback = document.getElementById('globe-fallback');
  const positionLabel = document.getElementById('route-position');
  const routeProgressLabel = document.getElementById('route-progress-label');
  let globe;
  let interval;
  let totalSeconds = duration && duration[0] !== 'flexible' ? Number(duration[0]) * 60 : 60 * 60;
  let remainingSeconds = totalSeconds;
  let endAt = 0;
  let routeMarker;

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
  function updateGlobe(fraction) {
    const pct = Math.round(fraction * 100);
    routeProgressLabel.textContent = `${pct}% along route`;
    positionLabel.textContent = fraction <= 0
      ? 'Simulated position: at departure'
      : fraction >= 1
        ? 'Simulated position: at destination'
        : 'Simulated position: underway';
    if (globe && routeMarker) {
      const position = routePosition(fraction);
      routeMarker.lat = position.lat;
      routeMarker.lng = position.lng;
      globe.htmlElementsData([routeMarker]);
    }
  }
  function setClock() {
    clock.textContent = formatTime(remainingSeconds);
    progress.value = totalSeconds - remainingSeconds;
    updateGlobe((totalSeconds - remainingSeconds) / totalSeconds);
  }
  function tick() {
    remainingSeconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    setClock();
    if (remainingSeconds === 0) {
      stopTimer();
      toggle.textContent = 'Start again';
      status.textContent = 'Study session complete. The simulated route has reached its destination.';
    }
  }
  function initGlobe() {
    if (typeof window.Globe !== 'function') {
      fallback.textContent = 'The interactive globe could not load. Your study session timer is still ready.';
      return;
    }
    try {
    const container = document.getElementById('route-globe');
    const points = [origin, destination].map((airport, index) => ({
      ...airport,
      color: index === 0 ? '#75e3ff' : '#f8d78c'
    }));
    const labels = [origin, destination].map(airport => ({ ...airport, label: `${airport.city} · ${airport.code}` }));
    routeMarker = { ...routePosition(0) };
    globe = new window.Globe(container, { animateIn: true, waitForGlobeReady: true })
      .globeImageUrl('https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-dark.jpg')
      .bumpImageUrl('https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-topology.png')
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
      .htmlElementsData([routeMarker])
      .htmlLat('lat')
      .htmlLng('lng')
      .htmlAltitude(0.075)
      .htmlTransitionDuration(650)
      .htmlElement(() => {
        const element = document.createElement('span');
        element.className = 'globe-plane-marker';
        element.setAttribute('aria-hidden', 'true');
        element.innerHTML = '<svg viewBox="0 0 24 24" focusable="false"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5L21 16Z"/></svg>';
        return element;
      });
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
    progress.max = 1;
    fallback.textContent = 'Choose a valid route to show the globe.';
    return;
  }

  totalSeconds = duration[0] === 'flexible' ? 60 * 60 : Number(duration[0]) * 60;
  remainingSeconds = totalSeconds;
  document.getElementById('session-duration').textContent = duration[0] === 'flexible'
    ? 'Flexible focus block · starts at 1 hour'
    : `${duration[1]} focus block`;
  progress.max = totalSeconds;
  setClock();
  initGlobe();

  toggle.addEventListener('click', () => {
    if (interval) {
      remainingSeconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      stopTimer();
      setClock();
      toggle.textContent = 'Resume session';
      status.textContent = 'Session paused. The simulated route has paused too.';
      return;
    }
    if (remainingSeconds === 0) remainingSeconds = totalSeconds;
    endAt = Date.now() + remainingSeconds * 1000;
    toggle.textContent = 'Pause session';
    status.textContent = 'Focus session in progress. Simulated route position follows the timer.';
    tick();
    interval = window.setInterval(tick, 1000);
  });
  reset.addEventListener('click', () => {
    stopTimer();
    remainingSeconds = totalSeconds;
    setClock();
    toggle.textContent = 'Start session';
    status.textContent = 'Timer reset. The simulated route is back at departure.';
  });
})();
