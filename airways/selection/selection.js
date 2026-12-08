(() => {
  const search = new URLSearchParams(location.search);
  const params = Object.fromEntries(
    ['origin', 'destination', 'duration', 'departure', 'flightType', 'flightClass']
      .map(key => [key, search.get(key) || ''])
  );
  const values = window.StudyQAirways.options;
  const airports = window.StudyQAirways.airports;
  const content = document.getElementById('selection-content');
  const resultsUrl = new URL('../results/', location.href);
  Object.entries(params).forEach(([key, value]) => {
    if (value) resultsUrl.searchParams.set(key, value);
  });
  const searchUrl = new URL('../', location.href);
  Object.entries(params).forEach(([key, value]) => {
    if (value) searchUrl.searchParams.set(key, value);
  });
  document.getElementById('back-to-search').href = searchUrl.href;
  document.getElementById('back-to-results').href = resultsUrl.href;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function showMessage(message) {
    content.replaceChildren(element('p', 'selection-message', message));
  }

  let selection;
  try {
    const stored = localStorage.getItem('studyq-airways-selected-flight');
    selection = stored ? JSON.parse(stored) : null;
  } catch {
    showMessage('Your saved selection could not be read from this browser. Return to results and select a flight again.');
    return;
  }

  if (!selection || selection.schemaVersion !== 1 || !selection.flight || !selection.search) {
    showMessage('No saved flight selection was found. Return to the results page to choose a flight.');
    return;
  }

  const flight = selection.flight;
  const selectedSearch = selection.search;
  const origin = airports.find(airport => airport.code === flight.dep_iata) || { code: flight.dep_iata || '—' };
  const destination = airports.find(airport => airport.code === flight.arr_iata) || { code: flight.arr_iata || '—' };
  const heading = element('div', 'selection-summary');
  heading.append(
    element('p', 'selection-message', 'Flight selection saved in this browser. Your flight data and study preferences are ready for the next development stage.'),
    element('h2', '', flight.flight_iata || 'Selected flight'),
    element('p', '', `${origin.code} → ${destination.code}`)
  );
  if (flight.airline_iata) heading.append(element('p', '', `Airline · ${flight.airline_iata}`));
  if (flight.aircraft_icao) heading.append(element('p', '', `Aircraft type · ${flight.aircraft_icao}`));
  if (flight.status) heading.append(element('p', '', `Status · ${flight.status}`));
  if (selectedSearch.duration) {
    const label = values.duration.find(([value]) => value === selectedSearch.duration)?.[1];
    if (label) heading.append(element('p', '', `Study duration · ${label}`));
  }
  content.replaceChildren(heading);
})();
