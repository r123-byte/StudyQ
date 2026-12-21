/* Airways data. Runway thresholds come from OurAirports (public domain) and are used to line the plane up with real runways. */
(() => {
  const rad = value => value * Math.PI / 180;
  const distanceKm = (a, b) => {
    const dLat = rad(b.lat - a.lat);
    const dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  // Rough block time: cruise at ~830 km/h plus 35 minutes for taxi, climb and descent.
  const flightMinutes = (a, b) => Math.max(30, Math.round((distanceKm(a, b) / 830 * 60 + 35) / 5) * 5);
  const sessionSeconds = (duration, a, b) => duration === 'real' ? flightMinutes(a, b) * 60 : duration === 'flexible' ? 3600 : Number(duration) * 60;
  const i18n = () => window.StudyQAirwaysI18n;
  const tr = (key, vars, fallback) => {
    const text = i18n() ? i18n().t(key, vars) : key;
    return text === key ? fallback : text;
  };
  // Hour unit follows the interface language ("1 h 30 min" / "1 u 30 min").
  const formatMinutes = minutes => {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const unit = tr('unit.h', undefined, 'h');
    return h ? (m ? `${h} ${unit} ${m} min` : `${h} ${unit}`) : `${m} min`;
  };
  // City name in the current interface language (London / Londen, Tokyo / Tokio, ...).
  const cityName = airport => (airport && tr(`city.${airport.code}`, undefined, airport.city)) || '';
  // Preset lengths, or a custom length from 1 to 90 minutes. Anything else falls back to 5.
  const normalizeBreaks = value => {
    const text = String(value ?? '');
    if (text === 'off' || text === '5' || text === '10' || text === '15') return text;
    if (/^\d+$/.test(text)) {
      const minutes = Number(text);
      if (minutes >= 1 && minutes <= 90) return String(minutes);
    }
    return '5';
  };
  const breakLabel = value => {
    const parsed = normalizeBreaks(value);
    if (parsed === 'off') return tr('book.breaks.off', undefined, 'No breaks');
    if (parsed === '5' || parsed === '10' || parsed === '15') return tr(`book.breaks.${parsed}`, undefined, `${parsed} min breaks`);
    return tr('dur.customValue', { time: `${parsed} min` }, `Custom · ${parsed} min`);
  };
  // Label of a duration preset in the current interface language.
  const durationLabel = (value, fallback) => tr(`dur.${value}`, undefined, fallback || value);

  window.StudyQAirways = Object.freeze({
    airports: Object.freeze([
    { city: 'Amsterdam', code: 'AMS', name: 'Amsterdam Airport Schiphol', lat: 52.3086, lon: 4.7639, runways: [{"le":"04","he":"22","a":[52.3004,4.78348],"b":[52.314,4.80302],"len":2020},{"le":"06","he":"24","a":[52.2879,4.73402],"b":[52.3046,4.77752],"len":3439},{"le":"09","he":"27","a":[52.3166,4.74635],"b":[52.3184,4.79689],"len":3453},{"le":"18C","he":"36C","a":[52.3314,4.74003],"b":[52.3018,4.7375],"len":3300},{"le":"18L","he":"36R","a":[52.3213,4.77996],"b":[52.2908,4.77735],"len":3400},{"le":"18R","he":"36L","a":[52.3627,4.71193],"b":[52.3286,4.70884],"len":3800}] },
    { city: 'London', code: 'LHR', name: 'Heathrow Airport', lat: 51.47, lon: -0.4543, runways: [{"le":"09L","he":"27R","a":[51.47749,-0.48944],"b":[51.47768,-0.43323],"len":3901},{"le":"09R","he":"27L","a":[51.46478,-0.48681],"b":[51.46496,-0.43405],"len":3658}] },
    { city: 'Paris', code: 'CDG', name: 'Charles de Gaulle Airport', lat: 49.0097, lon: 2.5479, runways: [{"le":"08L","he":"26R","a":[48.9957,2.55274],"b":[48.9988,2.61018],"len":4215},{"le":"08R","he":"26L","a":[48.9929,2.56566],"b":[48.9949,2.60243],"len":2700},{"le":"09L","he":"27R","a":[49.0247,2.52489],"b":[49.0267,2.56169],"len":2700},{"le":"09R","he":"27L","a":[49.0206,2.51306],"b":[49.0237,2.57029],"len":4200}] },
    { city: 'Frankfurt', code: 'FRA', name: 'Frankfurt Airport', lat: 50.0379, lon: 8.5622, runways: [{"le":"07C","he":"25C","a":[50.0326,8.53463],"b":[50.0451,8.58698],"len":4000},{"le":"07L","he":"25R","a":[50.0371,8.49708],"b":[50.0458,8.53372],"len":2800},{"le":"07R","he":"25L","a":[50.0275,8.53417],"b":[50.0401,8.58653],"len":4000},{"le":"18","he":"36","a":[50.03415,8.52594],"b":[49.99849,8.5263],"len":4000}] },
    { city: 'New York', code: 'JFK', name: 'John F. Kennedy International', lat: 40.6413, lon: -73.7781, runways: [{"le":"04L","he":"22R","a":[40.622,-73.7856],"b":[40.65051,-73.76332],"len":3682},{"le":"04R","he":"22L","a":[40.6254,-73.7703],"b":[40.6452,-73.7549],"len":2560},{"le":"13L","he":"31R","a":[40.6578,-73.7902],"b":[40.6437,-73.7593],"len":3048},{"le":"13R","he":"31L","a":[40.6484,-73.8167],"b":[40.6279,-73.7716],"len":4423}] },
    { city: 'Singapore', code: 'SIN', name: 'Changi Airport', lat: 1.3644, lon: 103.9915, runways: [{"le":"02C","he":"20C","a":[1.3288,103.985],"b":[1.36213,103.999],"len":4000},{"le":"02L","he":"20R","a":[1.34897,103.978],"b":[1.38241,103.992],"len":4000},{"le":"02R","he":"20L","a":[1.32239,104.0],"b":[1.35568,104.014],"len":4000}] },
    { city: 'Tokyo', code: 'HND', name: 'Haneda Airport', lat: 35.5494, lon: 139.7798, runways: [{"le":"04","he":"22","a":[35.54901,139.76127],"b":[35.56746,139.77711],"len":2500},{"le":"05","he":"23","a":[35.524,139.80346],"b":[35.5406,139.82212],"len":2500},{"le":"16L","he":"34R","a":[35.5659,139.78655],"b":[35.53969,139.80514],"len":3360},{"le":"16R","he":"34L","a":[35.55999,139.76907],"b":[35.5366,139.78567],"len":3000}] },
    { city: 'Toronto', code: 'YYZ', name: 'Toronto Pearson International', lat: 43.6777, lon: -79.6248, runways: [{"le":"05","he":"23","a":[43.67417,-79.66408],"b":[43.69516,-79.6336],"len":3389},{"le":"06L","he":"24R","a":[43.66105,-79.62343],"b":[43.67937,-79.59685],"len":2956},{"le":"06R","he":"24L","a":[43.6583,-79.62193],"b":[43.67529,-79.59724],"len":2743},{"le":"15L","he":"33R","a":[43.69282,-79.64331],"b":[43.67081,-79.61455],"len":3368},{"le":"15R","he":"33L","a":[43.68608,-79.6527],"b":[43.66799,-79.62909],"len":2770}] }
    ]),
    options: Object.freeze({
      duration: [['real', 'Real flight time'], ['30', '30 minutes'], ['60', '1 hour'], ['90', '1.5 hours'], ['120', '2 hours'], ['180', '3 hours'], ['240', '4 hours'], ['flexible', 'Flexible / Any duration']]
    }),
    distanceKm,
    flightMinutes,
    sessionSeconds,
    formatMinutes,
    cityName,
    normalizeBreaks,
    breakLabel,
    durationLabel
  });
})();
