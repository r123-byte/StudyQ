(() => {
  const data = window.StudyQAirways;
  const query = new URLSearchParams(location.search);
  const search = {
    origin: query.get('origin') || '',
    destination: query.get('destination') || '',
    duration: query.get('duration') || '60',
    departure: query.get('departure') || 'any',
    flightType: query.get('flightType') || 'any',
    flightClass: query.get('flightClass') || 'economy'
  };
  const origin = data.airports.find(item => item.code === search.origin);
  const destination = data.airports.find(item => item.code === search.destination);
  const values = data.options;
  const durationLabel = values.duration.find(([value]) => value === search.duration)?.[1];
  const departureLabel = values.departure.find(([value]) => value === search.departure)?.[1];
  const flightTypeLabel = values.flightType.find(([value]) => value === search.flightType)?.[1];
  const flightClassLabel = values.flightClass.find(([value]) => value === search.flightClass)?.[1];
  const feedback = document.getElementById('results-feedback');
  const results = document.getElementById('flight-results');
  const count = document.getElementById('results-count');

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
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
    const item = node('div', 'search-detail');
    item.append(node('dt', '', label), node('dd', '', value || 'Unavailable'));
    details.append(item);
  });

  const valid = origin && destination && origin.code !== destination.code &&
    durationLabel && departureLabel && flightTypeLabel && flightClassLabel;
  if (!valid) {
    count.textContent = 'A valid route is required.';
    feedback.className = 'results-feedback is-error';
    feedback.replaceChildren(node('p', '', 'This search is missing route or preference information. Return to search and choose your route again.'));
    return;
  }

  const seedText = `${origin.code}-${destination.code}-${search.flightClass}-${search.flightType}`;
  let seed = [...seedText].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 7);
  function random() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function distanceKm(a, b) {
    const toRad = degrees => degrees * Math.PI / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lon - a.lon);
    const value = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
  }
  function formatTime(date) {
    return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(date);
  }
  function formatDuration(minutes) {
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return hours ? `${hours}h ${remainder}m` : `${remainder}m`;
  }

  const distance = distanceKm(origin, destination);
  const baseDuration = Math.max(55, Math.round((distance / 780 * 60 + 38) / 5) * 5);
  const requestedMinutes = search.duration === 'flexible' ? 0 : Number(search.duration);
  const now = new Date();
  const airlines = [
    { name: 'Northstar Air', code: 'NS' },
    { name: 'Cloudline', code: 'CL' },
    { name: 'Bluebird Airways', code: 'BB' },
    { name: 'Skyward', code: 'SW' }
  ];
  const cabinMultiplier = { economy: 1, business: 2.7, first: 5.2 }[search.flightClass];
  const cabinName = { economy: 'Economy', business: 'Business', first: 'First Class' }[search.flightClass];
  const flights = Array.from({ length: 4 }, (_, index) => {
    const airline = airlines[index];
    const durationMinutes = Math.max(45, baseDuration + Math.round((random() - .5) * 36 / 5) * 5);
    const departureOffset = search.departure === 'airborne'
      ? -Math.max(10, Math.round(random() * Math.min(durationMinutes - 5, 90)))
      : 35 + index * 75 + Math.round(random() * 20);
    const departAt = new Date(now.getTime() + departureOffset * 60000);
    const arriveAt = new Date(departAt.getTime() + durationMinutes * 60000);
    const baseFare = Math.max(69, Math.round(distance * .105 + 45));
    const price = Math.round(baseFare * cabinMultiplier * (0.9 + random() * .28));
    const direct = index !== 3;
    const enoughTime = !requestedMinutes || durationMinutes >= requestedMinutes;
    return {
      id: `${origin.code}-${destination.code}-${airline.code}-${index + 1}`,
      flightNumber: `${airline.code}${210 + index * 73 + Math.floor(random() * 70)}`,
      airline: airline.name,
      status: search.departure === 'airborne' ? 'In the air · simulated' : 'On time · simulated',
      origin: origin.code,
      destination: destination.code,
      departAt: departAt.toISOString(),
      arriveAt: arriveAt.toISOString(),
      durationMinutes,
      price,
      cabin: cabinName,
      direct,
      studyFit: enoughTime
    };
  }).filter(flight => search.flightType !== 'direct' || flight.direct)
    .sort((a, b) => Number(b.studyFit) - Number(a.studyFit) || a.price - b.price);

  function makeCard(flight, index) {
    const card = node('article', 'flight-card');
    const heading = node('div', 'flight-card-heading');
    const identifiers = node('div', 'flight-identifiers');
    identifiers.append(node('span', 'airline-code', flight.airline), node('h3', '', flight.flightNumber));
    heading.append(identifiers, node('span', 'flight-status', flight.status));
    card.append(heading);

    const route = node('div', 'flight-route');
    const departure = node('div', 'flight-time-point');
    departure.append(node('span', 'flight-time-label', `Departure · ${flight.origin}`));
    departure.append(node('strong', '', formatTime(new Date(flight.departAt))));
    departure.append(node('small', '', 'Simulated local time'));
    const arrival = node('div', 'flight-time-point');
    arrival.append(node('span', 'flight-time-label', `Arrival · ${flight.destination}`));
    arrival.append(node('strong', '', formatTime(new Date(flight.arriveAt))));
    arrival.append(node('small', '', 'Simulated local time'));
    route.append(departure, node('span', 'flight-route-arrow', '→'), arrival);
    card.append(route);

    const facts = node('div', 'flight-facts');
    facts.append(node('span', 'flight-fact', `Journey · ${formatDuration(flight.durationMinutes)}`));
    facts.append(node('span', `flight-fact ${flight.studyFit ? 'is-study-fit' : 'is-study-short'}`,
      flight.studyFit ? `Fits your ${durationLabel} study session` : `Shorter than your ${durationLabel} study session`));
    facts.append(node('span', 'flight-fact', flight.direct ? 'Direct route' : 'One stop'));
    facts.append(node('span', 'flight-fact', `${flight.cabin} · €${flight.price}`));
    card.append(facts);

    const actions = node('div', 'flight-card-actions');
    const button = node('button', 'search-button', 'Choose this flight');
    button.type = 'button';
    button.addEventListener('click', () => {
      const selection = { schemaVersion: 2, selectedAt: new Date().toISOString(), search: { ...search }, flight };
      try {
        localStorage.setItem('studyq-airways-selected-flight', JSON.stringify(selection));
        location.assign(searchUrl('../selection/'));
      } catch {
        feedback.className = 'results-feedback is-error';
        feedback.hidden = false;
        feedback.replaceChildren(node('p', '', 'Your browser could not save this simulated selection. Please enable site storage and try again.'));
      }
    });
    actions.append(button);
    card.append(actions);
    card.style.animationDelay = `${index * 70}ms`;
    return card;
  }

  count.textContent = `${flights.length} simulated options · no live flight data`;
  feedback.className = 'results-feedback is-simulated';
  feedback.replaceChildren(node('p', '', 'These flights, times and fares are generated for the StudyQ Airways demo. They are not real schedules or bookable tickets.'));
  results.replaceChildren(...flights.map(makeCard));
})();
