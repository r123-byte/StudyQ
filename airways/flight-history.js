(() => {
  const STORAGE_KEY = 'studyq-airways-flights-v1';
  const data = window.StudyQAirways;

  if (!data) throw new Error('Airways data must load before flight history.');

  function readFlights() {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === null) return [];

    let flights;
    try {
      flights = JSON.parse(stored);
    } catch (error) {
      console.error('[StudyQ Airways] Saved flight history is invalid JSON.', error);
      throw new Error('Saved flight history could not be read.', { cause: error });
    }
    if (!Array.isArray(flights)) {
      throw new TypeError('Saved Airways flight history must be a list.');
    }
    return flights;
  }

  function writeFlights(flights) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(flights));
  }

  function validateNewFlight(flight) {
    const airportCodes = new Set(data.airports.map(airport => airport.code));
    if (!flight || !airportCodes.has(flight.origin) || !airportCodes.has(flight.destination)
      || flight.origin === flight.destination) {
      throw new TypeError('A flight must have two different supported airports.');
    }
    if (typeof flight.duration !== 'string' || !flight.duration) {
      throw new TypeError('A flight duration is required.');
    }
    if (!Number.isFinite(flight.total) || flight.total <= 0) {
      throw new RangeError('A flight must have a positive total duration.');
    }
    if (flight.breaks !== undefined && (!Number.isInteger(flight.breaks) || flight.breaks < 0 || flight.breaks > 4)) {
      throw new RangeError('A flight can have between zero and four breaks.');
    }
  }

  function copy(record) {
    return record ? { ...record } : record;
  }

  const flights = {
    list() {
      return readFlights().map(copy);
    },
    get(id) {
      return copy(readFlights().find(flight => flight.id === id));
    },
    create(details) {
      validateNewFlight(details);
      const current = readFlights();
      const id = window.crypto?.randomUUID
        ? window.crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      const record = {
        id,
        origin: details.origin,
        destination: details.destination,
        duration: details.duration,
        total: details.total,
        breaks: details.breaks || 0,
        elapsed: 0,
        status: 'ongoing',
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      current.push(record);
      writeFlights(current);
      return copy(record);
    },
    update(id, changes) {
      if (!id || !changes || typeof changes !== 'object') {
        throw new TypeError('A flight id and update object are required.');
      }
      const current = readFlights();
      const record = current.find(flight => flight.id === id);
      if (!record) return false;
      if (Object.hasOwn(changes, 'elapsed')
        && (!Number.isFinite(changes.elapsed) || changes.elapsed < 0 || changes.elapsed > record.total)) {
        throw new RangeError('Flight progress must be between zero and its total duration.');
      }
      if (Object.hasOwn(changes, 'status') && !['ongoing', 'completed'].includes(changes.status)) {
        throw new TypeError('Flight status must be ongoing or completed.');
      }
      if (Object.keys(changes).some(key => !['elapsed', 'status'].includes(key))) {
        throw new TypeError('Only flight progress and status can be updated.');
      }
      Object.assign(record, changes, { updatedAt: Date.now() });
      writeFlights(current);
      return true;
    },
    remove(id) {
      const current = readFlights();
      const remaining = current.filter(flight => flight.id !== id);
      if (remaining.length === current.length) return false;
      writeFlights(remaining);
      return true;
    },
    clear() {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  };

  window.StudyQFlights = flights;
})();
