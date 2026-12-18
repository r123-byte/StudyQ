(() => {
  const STORAGE_KEY = 'studyq.airways.flight-history.v1';
  let memoryRecords = [];

  function readRecords() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');
      if (!Array.isArray(saved)) return memoryRecords;
      memoryRecords = saved.filter(record => record && typeof record.id === 'string');
    } catch (error) {
      console.warn('[StudyQ Airways] Flight history could not be read:', error);
    }
    return memoryRecords;
  }

  function writeRecords(records) {
    memoryRecords = records;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    } catch (error) {
      console.warn('[StudyQ Airways] Flight history could not be saved:', error);
    }
    return records;
  }

  function makeId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `flight-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function list() {
    return readRecords().map(record => ({ ...record }));
  }

  function get(id) {
    const record = readRecords().find(item => item.id === id);
    return record ? { ...record } : null;
  }

  function create(values) {
    const now = Date.now();
    const record = {
      id: makeId(),
      origin: String(values.origin || ''),
      destination: String(values.destination || ''),
      duration: String(values.duration || '60'),
      breaks: window.StudyQAirways?.normalizeBreaks ? window.StudyQAirways.normalizeBreaks(values.breaks) : '5',
      total: Math.max(1, Number(values.total) || 3600),
      elapsed: Math.max(0, Number(values.elapsed) || 0),
      status: values.status === 'completed' ? 'completed' : 'ongoing',
      createdAt: now,
      updatedAt: now
    };
    writeRecords([record, ...readRecords()]);
    return { ...record };
  }

  function update(id, values) {
    let updated = null;
    const records = readRecords().map(record => {
      if (record.id !== id) return record;
      updated = { ...record, ...values, id: record.id, updatedAt: Date.now() };
      return updated;
    });
    if (updated) writeRecords(records);
    return updated ? { ...updated } : null;
  }

  function remove(id) {
    writeRecords(readRecords().filter(record => record.id !== id));
  }

  function clear() {
    writeRecords([]);
  }

  window.StudyQFlights = Object.freeze({ list, get, create, update, remove, clear });
})();
