(() => {
  // ── Map configuration ────────────────────────────────────────────────
  // Create a free key at https://cloud.maptiler.com/account/keys/ and restrict it
  // to your domain (HTTP referrers). Or set window.STUDYQ_MAPTILER_KEY before this script.
  const MAPTILER_KEY = window.STUDYQ_MAPTILER_KEY || 'wpHi9HK9fpZNH86BB5Wy';
  const SATELLITE_TILES = `https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${MAPTILER_KEY}`;
  const MAP_PITCH = 35;            // 0 = straight top-down, higher = more tilted
  const PLANE_PIXEL_SPAN = 64;     // wingspan on screen, in CSS pixels (constant at every zoom)
  const PLANE_MODEL_SPAN = 2.8;    // wingspan of the model below, in model units
  const ROUTE_STEPS = 256;         // resolution of the great-circle path

  const data = window.StudyQAirways;
  const query = new URLSearchParams(location.search);
  const flights = window.StudyQFlights;
  const origin = data.airports.find(item => item.code === query.get('origin'));
  const destination = data.airports.find(item => item.code === query.get('destination'));
  const duration = data.options.duration.find(([value]) => value === query.get('duration'));
  const backLink = document.getElementById('back-to-search');
  const clock = document.getElementById('session-time');
  const status = document.getElementById('session-status');
  const toggle = document.getElementById('btn-play');
  const reset = document.getElementById('btn-reset');
  const playText = document.getElementById('play-text');
  const playIcon = document.getElementById('play-icon');
  const modeText = document.getElementById('mode-text');
  const modeIcon = document.getElementById('mode-icon');
  const timerPanel = document.querySelector('.study-session-panel');
  const fullscreenButton = document.getElementById('btn-fullscreen');
  const skipButton = document.getElementById('btn-skip');
  const currentTime = document.getElementById('current-time');
  const fallback = document.getElementById('globe-fallback');
  const positionLabel = document.getElementById('route-position');
  const routeProgressLabel = document.getElementById('route-progress-label');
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
  let map;
  let mapLibs;
  let mapReady = false;
  let routePath = [];
  let planeState = null;
  let currentFraction = 0;
  let fitRoute = () => {};
  let currentFlightId = null;
  let lastHistorySaveAt = 0;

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
  function activeRouteElapsed() {
    return Math.max(0, Math.min(focusSeconds,
      focusElapsed + (mode === 'focus' ? totalSeconds - remainingSeconds : 0)));
  }
  function rememberFlightId(id) {
    const url = new URL(location.href);
    if (id) url.searchParams.set('flight', id);
    else url.searchParams.delete('flight');
    history.replaceState(null, '', url);
  }
  function ensureFlightRecord() {
    if (!flights) return null;
    const existing = currentFlightId && flights.get(currentFlightId);
    if (existing?.status === 'ongoing') return existing;
    const record = flights.create({
      origin: origin.code,
      destination: destination.code,
      duration: duration[0],
      total: focusSeconds,
      elapsed: activeRouteElapsed(),
      status: 'ongoing'
    });
    currentFlightId = record.id;
    rememberFlightId(record.id);
    return record;
  }
  function saveFlightProgress(completed = false) {
    if (!currentFlightId || !flights) return;
    const record = flights.get(currentFlightId);
    if (!record) return;
    if (record.status === 'completed' && !completed) return;
    flights.update(currentFlightId, {
      elapsed: activeRouteElapsed(),
      total: focusSeconds,
      status: completed ? 'completed' : 'ongoing'
    });
    lastHistorySaveAt = Date.now();
  }
  function restoreFlightRecord() {
    const id = query.get('flight');
    if (!id || !flights) return;
    const record = flights.get(id);
    if (!record || record.status !== 'ongoing' || record.origin !== origin.code || record.destination !== destination.code) {
      rememberFlightId(null);
      return;
    }
    currentFlightId = record.id;
    focusElapsed = Math.min(focusSeconds, Math.max(0, Number(record.elapsed) || 0));
    const remaining = Math.max(0, focusSeconds - focusElapsed);
    if (remaining > 0) {
      totalSeconds = remaining;
      remainingSeconds = remaining;
    } else {
      remainingSeconds = 0;
      saveFlightProgress(true);
    }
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
  function buildRoutePath() {
    const points = [];
    let previous = origin.lon;
    for (let i = 0; i <= ROUTE_STEPS; i += 1) {
      const point = routePosition(i / ROUTE_STEPS);
      let lng = point.lng;
      // Keep longitudes continuous so routes crossing the antimeridian (e.g. JFK → HND) draw correctly.
      while (lng - previous > 180) lng -= 360;
      while (lng - previous < -180) lng += 360;
      points.push({ lat: point.lat, lng });
      previous = lng;
    }
    return points;
  }
  function pathPoint(fraction) {
    const clamped = Math.min(1, Math.max(0, fraction));
    const scaled = clamped * ROUTE_STEPS;
    const index = Math.min(ROUTE_STEPS - 1, Math.floor(scaled));
    const t = scaled - index;
    const a = routePath[index];
    const b = routePath[index + 1];
    return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
  }
  function updateMap(fraction) {
    currentFraction = fraction;
    const pct = Math.round(fraction * 100);
    routeProgressLabel.textContent = `${pct}% along route`;
    if (positionLabel) {
      positionLabel.textContent = fraction <= 0
        ? 'Simulated position: at departure'
        : fraction >= 1
          ? 'Simulated position: at destination'
          : 'Simulated position: underway';
    }
    if (!mapReady) return;
    const position = pathPoint(fraction);
    const ahead = pathPoint(Math.min(1, fraction + 0.004));
    const behind = pathPoint(Math.max(0, fraction - 0.004));
    planeState = { ...position, bearing: bearingBetween(behind, ahead) };
    const flown = routePath.slice(0, Math.floor(fraction * ROUTE_STEPS) + 1).map(p => [p.lng, p.lat]);
    flown.push([position.lng, position.lat]);
    map.getSource('route-flown').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: flown }, properties: {} });
    map.getSource('plane-shadow').setData({ type: 'Feature', geometry: { type: 'Point', coordinates: [position.lng, position.lat] }, properties: {} });
    map.triggerRepaint();
  }
  function setClock() {
    clock.textContent = formatTime(remainingSeconds);
    const routeElapsed = activeRouteElapsed();
    updateMap(routeElapsed / focusSeconds);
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
    if (Date.now() - lastHistorySaveAt >= 10000) saveFlightProgress();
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
      if (mode !== 'focus' && focusElapsed >= focusSeconds) saveFlightProgress(true);
      else saveFlightProgress();
    }
  }
  function makePlaneModel(THREE) {
    const plane = new THREE.Group();
    const side = THREE.DoubleSide; // the map's projection flips Y, so draw both faces
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: '#f4f8fc', metalness: 0.25, roughness: 0.4, side });
    const wingMaterial = new THREE.MeshStandardMaterial({ color: '#d5e2ee', metalness: 0.25, roughness: 0.45, side });
    const engineMaterial = new THREE.MeshStandardMaterial({ color: '#5d7a94', metalness: 0.5, roughness: 0.38, side });
    const accentMaterial = new THREE.MeshStandardMaterial({ color: '#2f8fe0', metalness: 0.3, roughness: 0.35, side });
    const glassMaterial = new THREE.MeshStandardMaterial({ color: '#43bce8', metalness: 0.5, roughness: 0.18, emissive: '#0c3856', emissiveIntensity: 0.35, side });

    // Nose points to +Y (north before rotation), wings lie in the XY plane, +Z is up.
    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.75, 20), bodyMaterial);
    plane.add(fuselage);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.32, 20), bodyMaterial);
    nose.position.y = 1.035;
    plane.add(nose);
    const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.42, 20), bodyMaterial);
    tailCone.rotation.z = Math.PI;
    tailCone.position.y = -1.085;
    plane.add(tailCone);

    const wingShape = new THREE.Shape();
    wingShape.moveTo(-0.1, 0.28);
    wingShape.lineTo(-1.4, -0.38);
    wingShape.lineTo(-1.4, -0.62);
    wingShape.lineTo(-0.12, -0.18);
    wingShape.lineTo(0.12, -0.18);
    wingShape.lineTo(1.4, -0.62);
    wingShape.lineTo(1.4, -0.38);
    wingShape.lineTo(0.1, 0.28);
    wingShape.closePath();
    const wing = new THREE.Mesh(new THREE.ExtrudeGeometry(wingShape, { depth: 0.045, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.015, bevelThickness: 0.015 }), wingMaterial);
    wing.position.z = -0.02;
    plane.add(wing);

    const tailShape = new THREE.Shape();
    tailShape.moveTo(-0.08, 0.08);
    tailShape.lineTo(-0.55, -0.12);
    tailShape.lineTo(-0.55, -0.25);
    tailShape.lineTo(-0.08, -0.12);
    tailShape.lineTo(0.08, -0.12);
    tailShape.lineTo(0.55, -0.25);
    tailShape.lineTo(0.55, -0.12);
    tailShape.lineTo(0.08, 0.08);
    tailShape.closePath();
    const tailPlane = new THREE.Mesh(new THREE.ExtrudeGeometry(tailShape, { depth: 0.035, bevelEnabled: false }), wingMaterial);
    tailPlane.position.set(0, -0.78, -0.015);
    plane.add(tailPlane);

    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.38), accentMaterial);
    fin.position.set(0, -0.85, 0.22);
    plane.add(fin);

    [-0.62, 0.62].forEach(x => {
      const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.44, 16), engineMaterial);
      engine.position.set(x, -0.02, -0.12);
      plane.add(engine);
    });

    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 10), glassMaterial);
    cockpit.scale.set(0.9, 1.5, 0.7);
    cockpit.position.set(0, 0.8, 0.055);
    plane.add(cockpit);
    return plane;
  }

  // MapLibre custom layer that renders the Three.js plane in the map's own WebGL context.
  function createPlaneLayer({ maplibregl, THREE }) {
    let camera;
    let scene;
    let renderer;
    return {
      id: 'plane-3d',
      type: 'custom',
      renderingMode: '3d',
      onAdd(mapInstance, gl) {
        camera = new THREE.Camera();
        scene = new THREE.Scene();
        scene.add(new THREE.AmbientLight(0xffffff, 1.7));
        const sun = new THREE.DirectionalLight(0xffffff, 2.4);
        sun.position.set(-0.4, -0.6, 1).normalize();
        scene.add(sun);
        const fill = new THREE.DirectionalLight(0x9cc8ff, 0.9);
        fill.position.set(0.6, 0.5, 0.3).normalize();
        scene.add(fill);
        scene.add(makePlaneModel(THREE));
        renderer = new THREE.WebGLRenderer({ canvas: mapInstance.getCanvas(), context: gl, antialias: true });
        renderer.autoClear = false;
      },
      render(gl, args) {
        if (!planeState) return;
        const matrix = args?.defaultProjectionData?.mainMatrix ?? args?.modelViewProjectionMatrix ?? args;
        const { lat, lng, bearing } = planeState;
        const origin3d = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
        // Keep the plane the same size on screen at every zoom level.
        const metersPerPixel = 78271.51696402048 * Math.cos(lat * Math.PI / 180) / Math.pow(2, map.getZoom());
        const metersPerUnit = (PLANE_PIXEL_SPAN * metersPerPixel) / PLANE_MODEL_SPAN;
        const scale = origin3d.meterInMercatorCoordinateUnits() * metersPerUnit;
        const transform = new THREE.Matrix4()
          .makeTranslation(origin3d.x, origin3d.y, origin3d.z + scale * 1.4) // hover above its shadow
          .scale(new THREE.Vector3(scale, -scale, scale))
          .multiply(new THREE.Matrix4().makeRotationZ(-bearing * Math.PI / 180));
        camera.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(transform);
        renderer.resetState();
        renderer.render(scene, camera);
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

      routePath = buildRoutePath();
      const container = document.getElementById('route-map');
      const midpoint = pathPoint(0.5);
      const lineFeature = coords => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} });
      const pointFeature = point => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [point.lng, point.lat] }, properties: {} });

      map = new maplibregl.Map({
        container,
        center: [midpoint.lng, midpoint.lat],
        zoom: 2,
        pitch: MAP_PITCH,
        maxPitch: 60,
        minZoom: 1,
        renderWorldCopies: true,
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
            }
          },
          layers: [
            { id: 'background', type: 'background', paint: { 'background-color': '#04122a' } },
            { id: 'satellite', type: 'raster', source: 'satellite', paint: { 'raster-fade-duration': 250 } }
          ]
        }
      });
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

      map.on('error', event => {
        const status = event?.error?.status;
        if (status === 401 || status === 403) showMapProblem('MapTiler rejected the API key. Check the key and its allowed domains.');
      });

      fitRoute = (animate = true) => {
        const bounds = new maplibregl.LngLatBounds();
        routePath.forEach((point, index) => { if (index % 8 === 0 || index === ROUTE_STEPS) bounds.extend([point.lng, point.lat]); });
        const pad = Math.max(40, Math.min(90, Math.round(Math.min(container.clientWidth, container.clientHeight) * 0.14)));
        map.fitBounds(bounds, { padding: pad, maxZoom: 6, pitch: MAP_PITCH, bearing: 0, duration: animate ? 900 : 0 });
      };

      map.on('load', () => {
        const fullLine = lineFeature(routePath.map(p => [p.lng, p.lat]));
        map.addSource('route', { type: 'geojson', data: fullLine });
        map.addSource('route-flown', { type: 'geojson', data: lineFeature([[routePath[0].lng, routePath[0].lat]]) });
        map.addSource('plane-shadow', { type: 'geojson', data: pointFeature(routePath[0]) });
        map.addLayer({ id: 'route-glow', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#62baff', 'line-width': 9, 'line-blur': 6, 'line-opacity': 0.4 } });
        map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round' }, paint: { 'line-color': '#9fe9ff', 'line-width': 2.5, 'line-opacity': 0.9, 'line-dasharray': [2, 2] } });
        map.addLayer({ id: 'route-flown', type: 'line', source: 'route-flown', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 4 } });
        map.addLayer({ id: 'plane-shadow', type: 'circle', source: 'plane-shadow', paint: { 'circle-radius': 20, 'circle-color': '#000000', 'circle-opacity': 0.32, 'circle-blur': 0.9, 'circle-pitch-alignment': 'map' } });
        map.addLayer(createPlaneLayer(mapLibs));

        new maplibregl.Marker({ element: createPin('origin', origin.code), anchor: 'center' }).setLngLat([routePath[0].lng, routePath[0].lat]).addTo(map);
        new maplibregl.Marker({ element: createPin('destination', destination.code), anchor: 'center' }).setLngLat([routePath[ROUTE_STEPS].lng, routePath[ROUTE_STEPS].lat]).addTo(map);

        mapReady = true;
        fitRoute(false);
        updateMap(currentFraction);
        fallback.hidden = true;
      });

      if ('ResizeObserver' in window) {
        new window.ResizeObserver(() => { if (container.clientWidth > 0) map.resize(); }).observe(container);
      }
      document.getElementById('globe-reset').addEventListener('click', () => fitRoute(true));
    } catch (error) {
      console.error('[StudyQ Airways] Map could not initialize:', error);
      showMapProblem('The interactive map is unavailable in this browser. Your study timer is still ready.');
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
    fallback.textContent = 'Choose a valid route to show the map.';
    return;
  }

  totalSeconds = duration[0] === 'flexible' ? 60 * 60 : Number(duration[0]) * 60;
  focusSeconds = totalSeconds;
  focusMin = focusSeconds / 60;
  remainingSeconds = totalSeconds;
  restoreFlightRecord();
  document.getElementById('session-duration').textContent = duration[0] === 'flexible'
    ? 'Flexible focus block · starts at 1 hour'
    : `${duration[1]} focus block`;
  setClock();
  initMap();

  toggle.addEventListener('click', () => {
    if (interval) {
      remainingSeconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      stopTimer();
      setClock();
      saveFlightProgress();
      status.textContent = 'Session paused. The simulated route has paused too.';
      return;
    }
    if (remainingSeconds === 0) {
      if (mode === 'focus' && focusElapsed >= focusSeconds) {
        focusElapsed = 0;
        completedFocusSessions = 0;
        currentFlightId = null;
      }
      remainingSeconds = totalSeconds;
    }
    ensureFlightRecord();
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
    const savedFlight = currentFlightId && flights?.get(currentFlightId);
    if (savedFlight?.status === 'completed') {
      currentFlightId = null;
      rememberFlightId(null);
    } else {
      saveFlightProgress();
    }
    status.textContent = 'Timer reset. The simulated route is back at departure.';
  });
  skipButton.addEventListener('click', () => {
    if (interval) remainingSeconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    stopTimer();
    if (mode === 'focus') ensureFlightRecord();
    if (mode === 'focus') {
      focusElapsed = Math.min(focusSeconds, focusElapsed + totalSeconds - remainingSeconds);
      completedFocusSessions += 1;
      setMode(completedFocusSessions % cycleLength === 0 ? 'longBreak' : 'shortBreak');
    } else {
      setMode('focus');
      if (focusElapsed >= focusSeconds) focusElapsed = 0;
    }
    setClock();
    if (mode === 'shortBreak' || mode === 'longBreak') {
      saveFlightProgress(focusElapsed >= focusSeconds);
    } else {
      saveFlightProgress();
    }
    status.textContent = mode === 'focus' ? 'Next focus block is ready.' : 'Break is ready. Start when you are ready.';
  });
  window.addEventListener('pagehide', () => {
    if (interval) remainingSeconds = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    saveFlightProgress();
  });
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
