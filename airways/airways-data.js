window.StudyQAirways = Object.freeze({
  airports: Object.freeze([
    { city: 'Amsterdam', code: 'AMS', name: 'Amsterdam Airport Schiphol', lat: 52.31, lon: 4.77 },
    { city: 'London', code: 'LHR', name: 'Heathrow Airport', lat: 51.47, lon: -0.45 },
    { city: 'Paris', code: 'CDG', name: 'Charles de Gaulle Airport', lat: 49.01, lon: 2.55 },
    { city: 'Frankfurt', code: 'FRA', name: 'Frankfurt Airport', lat: 50.04, lon: 8.56 },
    { city: 'New York', code: 'JFK', name: 'John F. Kennedy International', lat: 40.64, lon: -73.78 },
    { city: 'Singapore', code: 'SIN', name: 'Changi Airport', lat: 1.36, lon: 103.99 },
    { city: 'Tokyo', code: 'HND', name: 'Haneda Airport', lat: 35.55, lon: 139.78 },
    { city: 'Toronto', code: 'YYZ', name: 'Toronto Pearson International', lat: 43.68, lon: -79.63 }
  ]),
  options: Object.freeze({
    duration: [['30', '30 minutes'], ['60', '1 hour'], ['90', '1.5 hours'], ['120', '2 hours'], ['180', '3 hours'], ['240', '4 hours'], ['flexible', 'Flexible / Any duration']],
    departure: [['airborne', 'Currently in the air'], ['soon', 'Departing soon'], ['any', 'Any suitable flight']],
    flightType: [['direct', 'Direct flights preferred'], ['any', 'Any flight']],
    flightClass: [['economy', 'Economy'], ['business', 'Business'], ['first', 'First Class']]
  })
});
