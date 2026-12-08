export const config = { maxDuration: 15 };

const API_BASE = 'https://airlabs.co/api/v9/';
const AIRPORT_CODE = /^[A-Z]{3}$/;
const SUPPORTED_AIRPORTS = new Set(['AMS', 'LHR', 'CDG', 'FRA', 'JFK', 'SIN', 'HND', 'YYZ']);
const ALLOWED_QUERY = new Set(['origin', 'destination', 'duration', 'departure', 'flightType', 'flightClass']);
const DURATIONS = new Set(['30', '60', '90', '120', '180', '240', 'flexible']);
const DEPARTURES = new Set(['airborne', 'soon', 'any']);
const FLIGHT_TYPES = new Set(['direct', 'any']);
const FLIGHT_CLASSES = new Set(['economy', 'business', 'first']);
const SCHEDULE_FIELDS = [
  'airline_iata', 'flight_iata', 'flight_number', 'dep_iata', 'arr_iata',
  'dep_time', 'dep_time_utc', 'dep_estimated', 'dep_estimated_utc', 'dep_actual', 'dep_actual_utc',
  'arr_time', 'arr_time_utc', 'arr_estimated', 'arr_estimated_utc', 'arr_actual', 'arr_actual_utc',
  'duration', 'status', 'delayed', 'dep_delayed', 'arr_delayed', 'dep_terminal', 'dep_gate',
  'arr_terminal', 'arr_gate'
].join(',');
const AIRBORNE_FIELDS = [
  'flight_iata', 'airline_iata', 'aircraft_icao', 'dep_iata', 'arr_iata',
  'lat', 'lng', 'alt', 'speed', 'dir', 'status', 'updated'
].join(',');

function json(data, status, cacheControl = 'no-store', extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...extraHeaders
    }
  });
}

function failure(status, code, retryAfter) {
  return json({ error: { code } }, status, 'no-store', retryAfter ? { 'Retry-After': retryAfter } : {});
}

function text(value, maxLength = 100) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, maxLength) : null;
}

function number(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function flightFields(record, mode) {
  const fields = {
    airline_iata: text(record.airline_iata, 8),
    flight_iata: text(record.flight_iata, 16),
    dep_iata: text(record.dep_iata, 3),
    arr_iata: text(record.arr_iata, 3),
    status: text(record.status, 32)
  };

  if (mode === 'schedules') {
    Object.assign(fields, {
      flight_number: text(record.flight_number, 12),
      dep_time: text(record.dep_time, 32),
      dep_time_utc: text(record.dep_time_utc, 32),
      dep_estimated: text(record.dep_estimated, 32),
      dep_estimated_utc: text(record.dep_estimated_utc, 32),
      dep_actual: text(record.dep_actual, 32),
      dep_actual_utc: text(record.dep_actual_utc, 32),
      arr_time: text(record.arr_time, 32),
      arr_time_utc: text(record.arr_time_utc, 32),
      arr_estimated: text(record.arr_estimated, 32),
      arr_estimated_utc: text(record.arr_estimated_utc, 32),
      arr_actual: text(record.arr_actual, 32),
      arr_actual_utc: text(record.arr_actual_utc, 32),
      duration: number(record.duration),
      delayed: number(record.delayed),
      dep_delayed: number(record.dep_delayed),
      arr_delayed: number(record.arr_delayed),
      dep_terminal: text(record.dep_terminal, 24),
      dep_gate: text(record.dep_gate, 24),
      arr_terminal: text(record.arr_terminal, 24),
      arr_gate: text(record.arr_gate, 24)
    });
  } else {
    Object.assign(fields, {
      aircraft_icao: text(record.aircraft_icao, 12),
      lat: number(record.lat),
      lng: number(record.lng),
      alt: number(record.alt),
      speed: number(record.speed),
      dir: number(record.dir),
      updated: number(record.updated)
    });
  }

  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
}

function isRateLimitError(payload) {
  const error = payload?.error;
  const message = typeof error === 'object' && error ? error.message : error;
  const code = typeof error === 'object' && error ? error.code : '';
  return /rate|quota|limit|requests_per_(minute|hour|month)/i.test(`${code || ''} ${message || ''}`);
}

function validateSearch(url) {
  for (const key of url.searchParams.keys()) {
    if (!ALLOWED_QUERY.has(key) || url.searchParams.getAll(key).length !== 1) return null;
  }

  const origin = url.searchParams.get('origin') || '';
  const destination = url.searchParams.get('destination') || '';
  const duration = url.searchParams.get('duration') || '60';
  const departure = url.searchParams.get('departure') || 'any';
  const flightType = url.searchParams.get('flightType') || 'any';
  const flightClass = url.searchParams.get('flightClass') || 'economy';

  if (!AIRPORT_CODE.test(origin) || !AIRPORT_CODE.test(destination) ||
      !SUPPORTED_AIRPORTS.has(origin) || !SUPPORTED_AIRPORTS.has(destination) || origin === destination ||
      !DURATIONS.has(duration) || !DEPARTURES.has(departure) ||
      !FLIGHT_TYPES.has(flightType) || !FLIGHT_CLASSES.has(flightClass)) return null;

  return { origin, destination, duration, departure, flightType, flightClass };
}

export async function handleAirwaysFlights(request) {
  if (request.method !== 'GET') return failure(405, 'METHOD_NOT_ALLOWED');

  const url = new URL(request.url);
  const search = validateSearch(url);
  if (!search) return failure(400, 'INVALID_SEARCH');

  const apiKey = process.env.AIRLABS_API_KEY;
  if (!apiKey) return failure(503, 'SERVICE_NOT_CONFIGURED');

  const mode = search.departure === 'airborne' ? 'flights' : 'schedules';
  const endpoint = mode === 'flights' ? 'flights' : 'schedules';
  const params = new URLSearchParams({
    api_key: apiKey,
    dep_iata: search.origin,
    arr_iata: search.destination,
    _fields: mode === 'flights' ? AIRBORNE_FIELDS : SCHEDULE_FIELDS
  });
  if (mode === 'schedules') params.set('limit', '50');
  const upstreamUrl = `${API_BASE}${endpoint}?${params}`;

  let upstream;
  try {
    upstream = await fetch(upstreamUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
      redirect: 'error'
    });
  } catch (error) {
    return failure(error?.name === 'TimeoutError' ? 504 : 502, error?.name === 'TimeoutError' ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNAVAILABLE');
  }

  if (upstream.status === 429) {
    return failure(429, 'RATE_LIMITED', upstream.headers.get('retry-after') || '60');
  }
  if (!upstream.ok) return failure(502, 'UPSTREAM_UNAVAILABLE');

  let payload;
  try {
    payload = await upstream.json();
  } catch {
    return failure(502, 'INVALID_UPSTREAM_RESPONSE');
  }

  if (isRateLimitError(payload)) {
    return failure(429, 'RATE_LIMITED', upstream.headers.get('retry-after') || '60');
  }
  if (payload?.error) return failure(502, 'UPSTREAM_UNAVAILABLE');

  const records = Array.isArray(payload) ? payload : payload?.response;
  if (!Array.isArray(records)) return failure(502, 'INVALID_UPSTREAM_RESPONSE');

  const flights = records
    .filter(record => record && typeof record === 'object' &&
      record.dep_iata === search.origin && record.arr_iata === search.destination)
    .filter(record => mode !== 'flights' || String(record.status || '').toLowerCase() === 'en-route')
    .filter(record => mode !== 'schedules' || String(record.status || '').toLowerCase() !== 'landed')
    .map(record => flightFields(record, mode));

  const cacheControl = mode === 'flights'
    ? 'public, s-maxage=15, stale-while-revalidate=30'
    : 'public, s-maxage=60, stale-while-revalidate=120';
  return json({ mode, flights }, 200, cacheControl);
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    const response = failure(405, 'METHOD_NOT_ALLOWED');
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    return res.end(await response.text());
  }

  const host = req.headers?.['x-forwarded-host'] || req.headers?.host || 'localhost';
  const protocol = req.headers?.['x-forwarded-proto'] || 'https';
  let request;
  try {
    request = new Request(new URL(req.url || '/', `${protocol}://${host}`));
  } catch {
    const response = failure(400, 'INVALID_SEARCH');
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    return res.end(await response.text());
  }

  const response = await handleAirwaysFlights(request);
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  return res.end(Buffer.from(await response.arrayBuffer()));
}
