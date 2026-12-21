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
  const t = (key, vars) => window.StudyQAirwaysI18n ? window.StudyQAirwaysI18n.t(key, vars) : key;

  const backParams = new URLSearchParams({ origin: query.get('origin') || '', destination: query.get('destination') || '', duration: query.get('duration') || '60' });
  const breakValue = data.normalizeBreaks(query.get('breaks'));
  if (query.get('breaks') && breakValue !== '5') backParams.set('breaks', breakValue);
  $('pass-back').href = `../?${backParams}`;
  const backLink = $('back-to-search');
  if (backLink) backLink.href = `../?${backParams}`;

  // Keep country flags in sync with the current route (clear leftovers from a previous flight).
  if (origin) document.documentElement.dataset.from = origin.code;
  else document.documentElement.removeAttribute('data-from');
  if (destination) document.documentElement.dataset.to = destination.code;
  else document.documentElement.removeAttribute('data-to');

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

  // Everything that depends on the interface language is rendered here, so switching language re-renders the pass.
  function renderText() {
    const lang = document.documentElement.lang || undefined;
    $('pass-from-city').textContent = data.cityName(origin);
    $('pass-to-city').textContent = data.cityName(destination);
    $('pass-duration').textContent = data.formatMinutes(minutes);
    $('pass-tag').textContent = duration[0] === 'real' ? t('board.tag.real') : customMinutes !== null ? t('board.tag.custom') : t('board.tag');
    $('pass-date').textContent = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' }).format(now);
    $('pass-distance').textContent = `${km.toLocaleString(lang)} km`;
    $('pass-stub-flight').textContent = `${flightNumber} · ${t('board.seatLabel', { seat })}`;
  }
  $('pass-from-code').textContent = origin.code;
  $('pass-to-code').textContent = destination.code;
  $('pass-flight').textContent = flightNumber;
  $('pass-departs').textContent = time(now);
  $('pass-arrives').textContent = `${time(arrival)}${nextDay ? ' +1' : ''}`;
  $('pass-gate').textContent = gate;
  $('pass-seat').textContent = seat;
  $('pass-stub-route').textContent = `${origin.code} → ${destination.code}`;
  renderText();
  window.addEventListener('studyq-language', renderText);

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
  if (query.get('breaks') && breakValue !== '5') goParams.set('breaks', breakValue);
  $('pass-go').href = `../results/?${goParams}`;
  $('pass-wrap').hidden = false;
})();


