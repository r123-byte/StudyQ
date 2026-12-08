(() => {
  const data = window.StudyQAirways;
  const query = new URLSearchParams(location.search);
  const airports = data.airports;
  const values = data.options;
  const search = {
    origin: query.get('origin') || '',
    destination: query.get('destination') || '',
    duration: query.get('duration') || '60',
    departure: query.get('departure') || 'any',
    flightType: query.get('flightType') || 'any',
    flightClass: query.get('flightClass') || 'economy'
  };
  const origin = airports.find(airport => airport.code === search.origin);
  const destination = airports.find(airport => airport.code === search.destination);
  const feedback = document.getElementById('results-feedback');
  const results = document.getElementById('flight-results');
  const count = document.getElementById('results-count');
  const retryButton = document.getElementById('retry-search');
  const scheduleCoverage = document.getElementById('schedule-coverage');
  const directNote = document.getElementById('direct-note');
  const durationLabel = values.duration.find(([value]) => value === search.duration)?.[1];
  const departureLabel = values.departure.find(([value]) => value === search.departure)?.[1];
  const flightTypeLabel = values.flightType.find(([value]) => value === search.flightType)?.[1];
  const flightClassLabel = values.flightClass.find(([value]) => value === search.flightClass)?.[1];
  const validSearch = origin && destination && origin.code !== destination.code &&
    durationLabel && departureLabel && flightTypeLabel && flightClassLabel;
  let retryTimer;

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = text;
    return element;
  }

  function setFeedback(message, state, showSpinner = false) {
    feedback.replaceChildren();
    feedback.className = `results-feedback${state ? ` ${state}` : ''}`;
    if (showSpinner) feedback.append(makeElement('span', 'results-spinner'));
    feedback.append(makeElement('p', '', message));
    feedback.hidden = !message;
  }

  function searchUrl(path) {
    const url = new URL(path, location.href);
    Object.entries(search).forEach(([key, value]) => url.searchParams.set(key, value));
    return url.href;
  }

  document.getElementById('back-to-search').href = searchUrl('../');
  document.getElementById('origin-city').textContent = origin?.city || '';
  document.getElementById('origin-code').textContent = origin?.code || '';
  document.getElementById('origin-name').textContent = origin?.name || '';
  document.getElementById('destination-city').textContent = destination?.city || '';
  document.getElementById('destination-code').textContent = destination?.code || '';
  document.getElementById('destination-name').textContent = destination?.name || '';

  const details = document.getElementById('search-details');
  [
    ['Study duration', durationLabel],
    ['Departure', departureLabel],
    ['Flight preference', flightTypeLabel],
    ['Cabin preference', flightClassLabel]
  ].forEach(([label, value]) => {
    const item = makeElement('div', 'search-detail');
    item.append(makeElement('dt', '', label), makeElement('dd', '', value || 'Unavailable'));
    details.append(item);
  });

  if (!validSearch) {
    count.textContent = 'A valid route is required.';
    retryButton.hidden = true;
    scheduleCoverage.hidden = true;
    setFeedback('This search is missing valid airport or preference information. Return to search and choose your route again.', 'is-error');
    return;
  }

  const airborne = search.departure === 'airborne';
  scheduleCoverage.hidden = airborne;
  scheduleCoverage.textContent = 'AirLabs schedules are available up to 10 hours ahead; route coverage depends on the data available to your account.';
  directNote.hidden = true;

  function clearRetryTimer() {
    if (retryTimer) window.clearInterval(retryTimer);
    retryTimer = undefined;
    retryButton.disabled = false;
    retryButton.textContent = 'Retry search';
  }

  function setRateLimitCooldown(seconds) {
    clearRetryTimer();
    let remaining = Math.max(0, Math.min(3600, seconds));
    if (!remaining) return;
    retryButton.disabled = true;
    retryButton.textContent = `Retry in ${remaining}s`;
    retryTimer = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearRetryTimer();
        return;
      }
      retryButton.textContent = `Retry in ${remaining}s`;
    }, 1000);
  }

  function airportTime(value) {
    if (!value) return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(value);
    if (!match) return { primary: value, secondary: '' };
    const [, year, month, day, time] = match;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    const dateLabel = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(date);
    return { primary: time, secondary: dateLabel };
  }

  function flightTime(flight, prefix) {
    const actualUtc = flight[`${prefix}_actual_utc`];
    const actual = flight[`${prefix}_actual`];
    const estimatedUtc = flight[`${prefix}_estimated_utc`];
    const estimated = flight[`${prefix}_estimated`];
    const scheduledUtc = flight[`${prefix}_time_utc`];
    const scheduled = flight[`${prefix}_time`];
    if (actualUtc || actual) return { value: actualUtc || actual, label: 'Actual', utc: Boolean(actualUtc) };
    if (estimatedUtc || estimated) return { value: estimatedUtc || estimated, label: 'Estimated', utc: Boolean(estimatedUtc) };
    if (scheduledUtc || scheduled) return { value: scheduledUtc || scheduled, label: 'Scheduled', utc: Boolean(scheduledUtc) };
    return null;
  }

  function formatDuration(minutes) {
    if (!Number.isFinite(minutes) || minutes < 0) return 'Unavailable';
    const hours = Math.floor(minutes / 60);
    const remainder = Math.round(minutes % 60);
    return hours ? `${hours}h ${remainder}m` : `${remainder}m`;
  }

  function makeTimePoint(label, code, info) {
    const point = makeElement('div', 'flight-time-point');
    point.append(makeElement('span', 'flight-time-label', `${label} · ${code}`));
    const time = info && airportTime(info.value);
    point.append(makeElement('strong', '', time?.primary || 'Unavailable'));
    point.append(makeElement('small', '', time
      ? `${info.label}${time.secondary ? ` · ${time.secondary}` : ''} · ${info.utc ? 'UTC' : 'local airport time'}`
      : 'Time not provided by AirLabs'));
    return point;
  }

  function makeFlightCard(flight, mode, index) {
    const card = makeElement('article', 'flight-card');
    const heading = makeElement('div', 'flight-card-heading');
    const identifiers = makeElement('div', 'flight-identifiers');
    identifiers.append(
      makeElement('span', 'airline-code', flight.airline_iata || 'Airline unavailable'),
      makeElement('h3', '', flight.flight_iata || (flight.flight_number ? `Flight ${flight.flight_number}` : 'Flight number unavailable'))
    );
    if (flight.aircraft_icao) identifiers.append(makeElement('span', 'aircraft-type', `Aircraft type · ${flight.aircraft_icao}`));
    heading.append(identifiers);

    const statusText = flight.status ? flight.status.replace(/[-_]/g, ' ') : (mode === 'flights' ? 'en-route' : 'Status unavailable');
    const statusClass = /cancel/i.test(statusText) ? 'is-cancelled' : /delay/i.test(statusText) ? 'is-delayed' : '';
    heading.append(makeElement('span', `flight-status ${statusClass}`.trim(), statusText));
    card.append(heading);

    const route = makeElement('div', 'flight-route');
    route.append(
      makeTimePoint('Departure', flight.dep_iata || origin.code, flightTime(flight, 'dep')),
      makeElement('span', 'flight-route-arrow', '→'),
      makeTimePoint('Arrival', flight.arr_iata || destination.code, flightTime(flight, 'arr'))
    );
    card.append(route);

    const facts = makeElement('div', 'flight-facts');
    if (mode === 'schedules') {
      facts.append(makeElement('span', 'flight-fact', `Estimated flight duration · ${formatDuration(flight.duration)}`));
      const delay = Math.max(flight.dep_delayed || 0, flight.arr_delayed || 0, flight.delayed || 0);
      if (delay > 0) facts.append(makeElement('span', 'flight-fact is-delayed', `Delay · ${formatDuration(delay)}`));
      if (flight.dep_terminal) facts.append(makeElement('span', 'flight-fact', `Departure terminal · ${flight.dep_terminal}`));
      if (flight.dep_gate) facts.append(makeElement('span', 'flight-fact', `Departure gate · ${flight.dep_gate}`));
      if (flight.arr_terminal) facts.append(makeElement('span', 'flight-fact', `Arrival terminal · ${flight.arr_terminal}`));
      if (flight.arr_gate) facts.append(makeElement('span', 'flight-fact', `Arrival gate · ${flight.arr_gate}`));

      const requestedMinutes = search.duration === 'flexible' ? null : Number(search.duration);
      if (requestedMinutes && Number.isFinite(flight.duration)) {
        const fits = flight.duration >= requestedMinutes;
        facts.append(makeElement('span', `flight-fact ${fits ? 'is-study-fit' : 'is-study-short'}`, fits
          ? `Enough time for ${durationLabel}`
          : `Shorter than your ${durationLabel} study session`));
      } else if (requestedMinutes) {
        facts.append(makeElement('span', 'flight-fact', 'Study time fit unavailable'));
      }
    } else {
      facts.append(makeElement('span', 'flight-fact', 'Remaining flight time unavailable from live tracking data'));
      if (Number.isFinite(flight.updated)) {
        const updated = new Date(flight.updated * 1000);
        facts.append(makeElement('span', 'flight-fact', `Position updated · ${updated.toLocaleString()}`));
      }
      if (Number.isFinite(flight.alt)) facts.append(makeElement('span', 'flight-fact', `Altitude · ${Math.round(flight.alt).toLocaleString()} m`));
      if (Number.isFinite(flight.speed)) facts.append(makeElement('span', 'flight-fact', `Speed · ${Math.round(flight.speed)} km/h`));
    }

    if (facts.childElementCount) card.append(facts);
    const actions = makeElement('div', 'flight-card-actions');
    const selectButton = makeElement('button', 'search-button', 'Select flight');
    selectButton.type = 'button';
    selectButton.addEventListener('click', () => selectFlight(flight, selectButton));
    actions.append(selectButton);
    card.append(actions);
    card.dataset.resultIndex = String(index);
    return card;
  }

  function selectFlight(flight, button) {
    const selection = {
      schemaVersion: 1,
      selectedAt: new Date().toISOString(),
      search: { ...search },
      flight: { ...flight }
    };
    button.disabled = true;
    button.textContent = 'Saving selection…';
    try {
      localStorage.setItem('studyq-airways-selected-flight', JSON.stringify(selection));
      location.assign(searchUrl('../selection/'));
    } catch {
      button.disabled = false;
      button.textContent = 'Select flight';
      setFeedback('This browser could not save your selection. Check that site storage is available and try again.', 'is-error');
    }
  }

  function showFlights(flights, mode) {
    results.replaceChildren();
    if (!flights.length) {
      directNote.hidden = true;
      count.textContent = 'No matching flights';
      setFeedback(mode === 'flights'
        ? 'AirLabs returned no flights currently marked en-route for this airport pair.'
        : 'AirLabs returned no matching schedules for this airport pair.', 'is-empty');
      return;
    }

    const requestedMinutes = search.duration === 'flexible' ? null : Number(search.duration);
    const ordered = [...flights].sort((a, b) => {
      if (!requestedMinutes || mode !== 'schedules') return 0;
      const aFit = Number.isFinite(a.duration) ? a.duration >= requestedMinutes : null;
      const bFit = Number.isFinite(b.duration) ? b.duration >= requestedMinutes : null;
      return Number(bFit === true) - Number(aFit === true);
    });

    count.textContent = `${ordered.length} ${ordered.length === 1 ? 'flight' : 'flights'} returned by AirLabs`;
    directNote.hidden = search.flightType !== 'direct';
    setFeedback('', '');
    ordered.forEach((flight, index) => results.append(makeFlightCard(flight, mode, index)));
  }

  async function loadFlights() {
    clearRetryTimer();
    retryButton.hidden = true;
    retryButton.disabled = false;
    results.replaceChildren();
    count.textContent = 'Searching live data…';
    setFeedback('Searching AirLabs for matching flights…', 'is-loading', true);

    const apiUrl = new URL('https://studyq-nu.vercel.app/api/proxy');
    apiUrl.searchParams.set('path', 'airlabs/flights');
    apiUrl.searchParams.set('origin', search.origin);
    apiUrl.searchParams.set('destination', search.destination);
    apiUrl.searchParams.set('departure', airborne ? 'airborne' : 'soon');

    let response;
    let payload;
    try {
      response = await fetch(apiUrl, { headers: { Accept: 'application/json' } });
      payload = await response.json();
    } catch {
      count.textContent = 'Flight data unavailable';
      setFeedback('We could not reach the flight data service. Check your connection and try again.', 'is-error');
      retryButton.hidden = false;
      return;
    }

    if (response.status === 429 || payload?.error?.code === 'RATE_LIMITED') {
      count.textContent = 'Flight data temporarily unavailable';
      setFeedback('AirLabs has temporarily limited requests. Please wait before trying again.', 'is-error');
      retryButton.hidden = false;
      setRateLimitCooldown(Number(response.headers.get('Retry-After')) || 60);
      return;
    }

    if (!response.ok || !Array.isArray(payload?.flights)) {
      count.textContent = 'Flight data unavailable';
      const message = payload?.error?.code === 'SERVICE_NOT_CONFIGURED'
        ? 'Live flight search is not configured for this deployment yet.'
        : 'The flight data service is temporarily unavailable. Please try again.';
      setFeedback(message, 'is-error');
      retryButton.hidden = false;
      return;
    }

    showFlights(payload.flights, payload.mode);
  }

  retryButton.addEventListener('click', loadFlights);
  loadFlights();
})();
