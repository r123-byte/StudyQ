import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const readSource = path => readFileSync(new URL(path, root), 'utf8');

function loadAirways() {
  const values = new Map();
  const window = {
    localStorage: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key)
    }
  };
  vm.runInNewContext(readSource('airways/airways-data.js'), { window });
  vm.runInNewContext(readSource('airways/flight-history.js'), { window, console, Date, Math, Object });
  return { window, values };
}

test('Airways provides valid route and duration calculations', () => {
  const { window } = loadAirways();
  const data = window.StudyQAirways;
  const origin = data.airports.find(airport => airport.code === 'LHR');
  const destination = data.airports.find(airport => airport.code === 'AMS');

  assert.ok(origin);
  assert.ok(destination);
  assert.ok(data.distanceKm(origin, destination) > 300);
  assert.ok(data.flightMinutes(origin, destination) > 0);
  assert.equal(data.sessionSeconds('60', origin, destination), 3600);
  assert.equal(data.sessionSeconds('flexible', origin, destination), 3600);
  assert.equal(data.sessionSeconds('real', origin, destination), data.flightMinutes(origin, destination) * 60);
  assert.equal(data.formatMinutes(90), '1 hr 30 min');
  assert.throws(() => data.sessionSeconds('4', origin, destination), error => error.name === 'RangeError');
});

test('flight history supports create, resume, update, removal, and clear', () => {
  const { window, values } = loadAirways();
  const flights = window.StudyQFlights;
  const created = flights.create({ origin: 'LHR', destination: 'AMS', duration: '60', total: 3600, breaks: 2 });

  assert.equal(created.status, 'ongoing');
  assert.equal(created.elapsed, 0);
  assert.equal(created.breaks, 2);
  assert.equal(flights.get(created.id).origin, 'LHR');
  assert.equal(flights.update(created.id, { elapsed: 900 }), true);
  assert.equal(flights.get(created.id).elapsed, 900);
  assert.equal(flights.update(created.id, { elapsed: 3600, status: 'completed' }), true);
  assert.equal(flights.list()[0].status, 'completed');
  assert.equal(flights.remove(created.id), true);
  assert.equal(flights.list().length, 0);

  flights.create({ origin: 'LHR', destination: 'AMS', duration: '60', total: 3600 });
  flights.clear();
  assert.equal(flights.list().length, 0);
  assert.equal(values.size, 0);
});

test('flight history rejects invalid routes and progress', () => {
  const { window } = loadAirways();
  const flights = window.StudyQFlights;
  assert.throws(() => flights.create({ origin: 'LHR', destination: 'LHR', duration: '60', total: 3600 }), error => error.name === 'TypeError');
  const flight = flights.create({ origin: 'LHR', destination: 'AMS', duration: '60', total: 3600 });
  assert.throws(() => flights.update(flight.id, { elapsed: 4000 }), error => error.name === 'RangeError');
});

test('the results page has a usable aircraft when the model asset is unavailable', () => {
  class Group {
    constructor() {
      this.children = [];
      this.position = { set() {} };
      this.rotation = { z: 0 };
    }
    add(child) { this.children.push(child); }
  }
  class Mesh extends Group {
    constructor(geometry, finish) { super(); this.geometry = geometry; this.material = finish; }
  }
  class Geometry { constructor(...args) { this.args = args; } }
  class Finish { constructor(options) { this.options = options; } }
  const THREE = {
    Group,
    Mesh,
    BoxGeometry: Geometry,
    CylinderGeometry: Geometry,
    MeshStandardMaterial: Finish
  };
  const window = {};

  vm.runInNewContext(readSource('airways/results/plane-model.js'), { window });
  const fallback = window.StudyQPlane.createFallback(THREE);

  assert.ok(fallback.root.children.length > 4);
  assert.equal(fallback.gear.name, 'gear');
  assert.equal(fallback.engineLateral.right, 0.62);
  assert.equal(fallback.engineLateral.left, -0.62);
});
