window.StudyQAirways = Object.freeze({
  airports: Object.freeze([
    { city: 'Amsterdam', code: 'AMS', name: 'Amsterdam Airport Schiphol' },
    { city: 'London', code: 'LHR', name: 'Heathrow Airport' },
    { city: 'Paris', code: 'CDG', name: 'Charles de Gaulle Airport' },
    { city: 'Frankfurt', code: 'FRA', name: 'Frankfurt Airport' },
    { city: 'New York', code: 'JFK', name: 'John F. Kennedy International' },
    { city: 'Singapore', code: 'SIN', name: 'Changi Airport' },
    { city: 'Tokyo', code: 'HND', name: 'Haneda Airport' },
    { city: 'Toronto', code: 'YYZ', name: 'Toronto Pearson International' }
  ]),
  options: Object.freeze({
    duration: [['30', '30 minutes'], ['60', '1 hour'], ['90', '1.5 hours'], ['120', '2 hours'], ['180', '3 hours'], ['240', '4 hours'], ['flexible', 'Flexible / Any duration']],
    departure: [['airborne', 'Currently in the air'], ['soon', 'Departing soon'], ['any', 'Any suitable flight']],
    flightType: [['direct', 'Direct flights preferred'], ['any', 'Any flight']],
    flightClass: [['economy', 'Economy'], ['business', 'Business'], ['first', 'First Class']]
  })
});
