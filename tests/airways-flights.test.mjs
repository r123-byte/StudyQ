import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { handleAirwaysFlights } from '../api/airways-flights.js';
import proxyHandler from '../api/proxy.js';

const originalFetch = globalThis.fetch;
const originalApiKey = process.env.AIRLABS_API_KEY;

beforeEach(() => {
  process.env.AIRLABS_API_KEY = 'test-key-not-for-output';
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalApiKey === undefined) delete process.env.AIRLABS_API_KEY;
  else process.env.AIRLABS_API_KEY = originalApiKey;
});

function request(query = 'origin=AMS&destination=JFK') {
  return new Request(`https://studyq.test/api/airways-flights?${query}`);
}

test('routes AirLabs searches through the shared AI proxy endpoint', async () => {
  let upstreamUrl;
  globalThis.fetch = async url => {
    upstreamUrl = new URL(url);
    return Response.json({
      response: [
        { dep_iata: 'AMS', arr_iata: 'JFK', flight_iata: 'AB123', status: 'en-route' },
        { dep_iata: 'AMS', arr_iata: 'JFK', flight_iata: 'CD456', status: 'scheduled' }
      ]
    });
  };

  const response = await proxyHandler(new Request(
    'https://studyq.test/api/proxy?path=airlabs/flights&origin=AMS&destination=JFK&departure=airborne'
  ));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.mode, 'flights');
  assert.deepEqual(body.flights.map(flight => flight.flight_iata), ['AB123']);
  assert.equal(upstreamUrl.hostname, 'airlabs.co');
  assert.equal(upstreamUrl.searchParams.get('api_key'), 'test-key-not-for-output');
});

test('returns sanitized schedules for the selected route', async () => {
  let upstreamUrl;
  globalThis.fetch = async url => {
    upstreamUrl = new URL(url);
    return Response.json({
      response: [
        {
          dep_iata: 'AMS', arr_iata: 'JFK', flight_iata: 'AB123',
          airline_iata: 'AB', dep_time: '2026-12-09 10:00',
          arr_time: '2026-12-09 13:00', duration: 420, status: 'scheduled',
          private_field: 'must not be returned'
        },
        { dep_iata: 'AMS', arr_iata: 'LHR', flight_iata: 'CD456', status: 'scheduled' },
        { dep_iata: 'AMS', arr_iata: 'JFK', flight_iata: 'EF789', status: 'landed' }
      ]
    });
  };

  const response = await handleAirwaysFlights(request('origin=AMS&destination=JFK&duration=120&departure=soon'));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.mode, 'schedules');
  assert.equal(body.flights.length, 1);
  assert.equal(body.flights[0].flight_iata, 'AB123');
  assert.equal(body.flights[0].duration, 420);
  assert.equal('private_field' in body.flights[0], false);
  assert.equal(upstreamUrl.hostname, 'airlabs.co');
  assert.equal(upstreamUrl.pathname, '/api/v9/schedules');
  assert.equal(upstreamUrl.searchParams.get('dep_iata'), 'AMS');
  assert.equal(upstreamUrl.searchParams.get('arr_iata'), 'JFK');
  assert.equal(upstreamUrl.searchParams.get('limit'), '50');
  assert.equal(upstreamUrl.searchParams.get('api_key'), 'test-key-not-for-output');
  assert.equal(JSON.stringify(body).includes('test-key-not-for-output'), false);
});

test('returns only en-route flights for currently airborne searches', async () => {
  let upstreamUrl;
  globalThis.fetch = async url => {
    upstreamUrl = new URL(url);
    return Response.json({
      response: [
        { dep_iata: 'AMS', arr_iata: 'JFK', flight_iata: 'AB123', status: 'en-route', updated: 1700000000 },
        { dep_iata: 'AMS', arr_iata: 'JFK', flight_iata: 'CD456', status: 'scheduled' },
        { dep_iata: 'AMS', arr_iata: 'JFK', flight_iata: 'EF789', status: 'landed' }
      ]
    });
  };

  const response = await handleAirwaysFlights(request('origin=AMS&destination=JFK&departure=airborne'));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.mode, 'flights');
  assert.deepEqual(body.flights.map(flight => flight.flight_iata), ['AB123']);
  assert.equal(upstreamUrl.pathname, '/api/v9/flights');
  assert.equal(upstreamUrl.searchParams.has('limit'), false);
});

test('returns a successful empty result when the route has no schedules', async () => {
  globalThis.fetch = async () => Response.json({ response: [] });

  const response = await handleAirwaysFlights(request('origin=AMS&destination=JFK&departure=any'));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body, { mode: 'schedules', flights: [] });
});

test('rejects missing, malformed, repeated, and identical airport codes without an upstream call', async () => {
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return Response.json({ response: [] });
  };

  for (const query of [
    'destination=JFK',
    'origin=amsterdam&destination=JFK',
    'origin=ZZZ&destination=JFK',
    'origin=AMS&destination=AMS',
    'origin=AMS&origin=LHR&destination=JFK'
  ]) {
    const response = await handleAirwaysFlights(request(query));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: { code: 'INVALID_SEARCH' } });
  }
  assert.equal(fetchCalls, 0);
});

test('reports upstream quota errors as a rate limit without exposing provider details', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    error: { code: 'requests_per_hour', message: 'account-specific detail' }
  }), { status: 200 });

  const response = await handleAirwaysFlights(request());
  const body = await response.json();

  assert.equal(response.status, 429);
  assert.deepEqual(body, { error: { code: 'RATE_LIMITED' } });
  assert.equal(JSON.stringify(body).includes('account-specific'), false);
});

test('maps HTTP rate limits and generic provider failures to safe errors', async () => {
  globalThis.fetch = async () => new Response('{}', { status: 429, headers: { 'Retry-After': '45' } });
  const limited = await handleAirwaysFlights(request());
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '45');

  globalThis.fetch = async () => new Response('private provider response', { status: 401 });
  const unavailable = await handleAirwaysFlights(request());
  assert.equal(unavailable.status, 502);
  assert.deepEqual(await unavailable.json(), { error: { code: 'UPSTREAM_UNAVAILABLE' } });
});

test('reports missing server configuration without attempting an upstream request', async () => {
  delete process.env.AIRLABS_API_KEY;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return Response.json({ response: [] });
  };

  const response = await handleAirwaysFlights(request());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: { code: 'SERVICE_NOT_CONFIGURED' } });
  assert.equal(fetchCalls, 0);
});
