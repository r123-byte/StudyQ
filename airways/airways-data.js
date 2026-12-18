(() => {
  const airports = [
    { code: 'AMS', city: 'Amsterdam', name: 'Amsterdam Airport Schiphol', lat: 52.3086, lon: 4.7639 },
    { code: 'BCN', city: 'Barcelona', name: 'Josep Tarradellas Barcelona-El Prat Airport', lat: 41.2974, lon: 2.0833 },
    { code: 'BOS', city: 'Boston', name: 'Boston Logan International Airport', lat: 42.3656, lon: -71.0096 },
    { code: 'CDG', city: 'Paris', name: 'Charles de Gaulle Airport', lat: 49.0097, lon: 2.5479 },
    { code: 'CPH', city: 'Copenhagen', name: 'Copenhagen Airport', lat: 55.6181, lon: 12.6561 },
    { code: 'DOH', city: 'Doha', name: 'Hamad International Airport', lat: 25.2731, lon: 51.6081 },
    { code: 'DXB', city: 'Dubai', name: 'Dubai International Airport', lat: 25.2532, lon: 55.3657 },
    { code: 'FCO', city: 'Rome', name: 'Leonardo da Vinci-Fiumicino Airport', lat: 41.8003, lon: 12.2389 },
    { code: 'FRA', city: 'Frankfurt', name: 'Frankfurt Airport', lat: 50.0379, lon: 8.5622 },
    { code: 'GRU', city: 'Sao Paulo', name: 'Sao Paulo/Guarulhos International Airport', lat: -23.4356, lon: -46.4731 },
    { code: 'HKG', city: 'Hong Kong', name: 'Hong Kong International Airport', lat: 22.308, lon: 113.9185 },
    { code: 'HND', city: 'Tokyo', name: 'Tokyo Haneda Airport', lat: 35.5494, lon: 139.7798 },
    { code: 'IAD', city: 'Washington', name: 'Washington Dulles International Airport', lat: 38.9531, lon: -77.4565 },
    { code: 'IST', city: 'Istanbul', name: 'Istanbul Airport', lat: 41.2753, lon: 28.7519 },
    { code: 'JFK', city: 'New York', name: 'John F. Kennedy International Airport', lat: 40.6413, lon: -73.7781 },
    { code: 'JNB', city: 'Johannesburg', name: 'O. R. Tambo International Airport', lat: -26.1367, lon: 28.2411 },
    { code: 'LAX', city: 'Los Angeles', name: 'Los Angeles International Airport', lat: 33.9416, lon: -118.4085 },
    { code: 'LHR', city: 'London', name: 'London Heathrow Airport', lat: 51.47, lon: -0.4543 },
    { code: 'MAD', city: 'Madrid', name: 'Adolfo Suarez Madrid-Barajas Airport', lat: 40.4983, lon: -3.5676 },
    { code: 'MEL', city: 'Melbourne', name: 'Melbourne Airport', lat: -37.669, lon: 144.841 },
    { code: 'MIA', city: 'Miami', name: 'Miami International Airport', lat: 25.7959, lon: -80.287 },
    { code: 'NRT', city: 'Tokyo', name: 'Narita International Airport', lat: 35.772, lon: 140.3929 },
    { code: 'ORD', city: 'Chicago', name: "O'Hare International Airport", lat: 41.9742, lon: -87.9073 },
    { code: 'SFO', city: 'San Francisco', name: 'San Francisco International Airport', lat: 37.6213, lon: -122.379 },
    { code: 'SIN', city: 'Singapore', name: 'Singapore Changi Airport', lat: 1.3644, lon: 103.9915 },
    { code: 'SYD', city: 'Sydney', name: 'Sydney Kingsford Smith Airport', lat: -33.9399, lon: 151.1753 },
    { code: 'YYZ', city: 'Toronto', name: 'Toronto Pearson International Airport', lat: 43.6777, lon: -79.6248 }
  ];

  const options = {
    duration: [
      ['real', 'Real flight time'],
      ['30', '30 minutes'],
      ['60', '1 hour'],
      ['90', '1 hour 30 minutes'],
      ['120', '2 hours'],
      ['flexible', 'Flexible'],
      ['custom', 'Custom time']
    ]
  };

  const radians = degrees => degrees * Math.PI / 180;
  const coordinates = airport => {
    if (!airport || !Number.isFinite(airport.lat) || !Number.isFinite(airport.lon)
      || airport.lat < -90 || airport.lat > 90 || airport.lon < -180 || airport.lon > 180) {
      throw new TypeError('A valid Airways airport is required.');
    }
    return airport;
  };

  function distanceKm(from, to) {
    coordinates(from);
    coordinates(to);
    const dLat = radians(to.lat - from.lat);
    const dLon = radians(to.lon - from.lon);
    const raw = Math.sin(dLat / 2) ** 2
      + Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(dLon / 2) ** 2;
    const a = Math.min(1, Math.max(0, raw));
    return 6371.0088 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function flightMinutes(from, to) {
    const estimated = distanceKm(from, to) / 850 * 60 + 35;
    return Math.max(35, Math.min(24 * 60, Math.round(estimated / 5) * 5));
  }

  function sessionSeconds(duration, from, to) {
    if (duration === 'real') return flightMinutes(from, to) * 60;
    if (duration === 'flexible') return 60 * 60;
    const minutes = Number(duration);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 24 * 60) {
      throw new RangeError('Airways study duration must be between 5 minutes and 24 hours.');
    }
    return minutes * 60;
  }

  function formatMinutes(value) {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError('A non-negative minute value is required.');
    }
    const minutes = Math.round(value);
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (!hours) return `${minutes} min`;
    if (!rest) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
    return `${hours} hr ${rest} min`;
  }

  window.StudyQAirways = { airports, options, distanceKm, flightMinutes, sessionSeconds, formatMinutes };
})();
