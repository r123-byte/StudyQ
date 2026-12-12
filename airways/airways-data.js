window.StudyQAirways = Object.freeze({
  airports: Object.freeze([
    { city: 'Amsterdam', code: 'AMS', name: 'Amsterdam Airport Schiphol', lat: 52.3086, lon: 4.7639 },
    { city: 'London', code: 'LHR', name: 'Heathrow Airport', lat: 51.47, lon: -0.4543 },
    { city: 'Paris', code: 'CDG', name: 'Charles de Gaulle Airport', lat: 49.0097, lon: 2.5479 },
    { city: 'Frankfurt', code: 'FRA', name: 'Frankfurt Airport', lat: 50.0379, lon: 8.5622 },
    { city: 'New York', code: 'JFK', name: 'John F. Kennedy International', lat: 40.6413, lon: -73.7781 },
    { city: 'Singapore', code: 'SIN', name: 'Changi Airport', lat: 1.3644, lon: 103.9915 },
    { city: 'Tokyo', code: 'HND', name: 'Haneda Airport', lat: 35.5494, lon: 139.7798 },
    { city: 'Toronto', code: 'YYZ', name: 'Toronto Pearson International', lat: 43.6777, lon: -79.6248 }
  ]),
  options: Object.freeze({
    duration: [['30', '30 minutes'], ['60', '1 hour'], ['90', '1.5 hours'], ['120', '2 hours'], ['180', '3 hours'], ['240', '4 hours'], ['flexible', 'Flexible / Any duration']]
  })
});
