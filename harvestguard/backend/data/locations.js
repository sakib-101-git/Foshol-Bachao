// Bangladesh divisions with coordinates, and the mock weather used when no
// OpenWeatherMap key is set. Kept in code so nothing depends on files that
// a free host wipes on restart.
const DIVISIONS = [
  ['Dhaka', 'ঢাকা', 23.8103, 90.4125],
  ['Chittagong', 'চট্টগ্রাম', 22.3569, 91.7832],
  ['Sylhet', 'সিলেট', 24.8949, 91.8687],
  ['Rajshahi', 'রাজশাহী', 24.3745, 88.6042],
  ['Khulna', 'খুলনা', 22.8456, 89.5403],
  ['Barisal', 'বরিশাল', 22.701, 90.3535],
  ['Rangpur', 'রংপুর', 25.7439, 89.2752],
  ['Mymensingh', 'ময়মনসিংহ', 24.7471, 90.4203],
];

const locations = {
  divisions: DIVISIONS.map(([name, nameBn, lat, lon]) => ({
    name,
    nameBn,
    lat,
    lon,
    districts: [{ name, nameBn, upazilas: [{ name, nameBn, lat, lon }] }],
  })),
};

const mockWeather = {
  current: { temp: 28, humidity: 72, description: 'Partly cloudy' },
  forecast: [
    { day: 1, date: 'Today', temp: 28, humidity: 72, rainProbability: 25 },
    { day: 2, date: 'Tomorrow', temp: 29, humidity: 68, rainProbability: 35 },
    { day: 3, date: 'Day 3', temp: 30, humidity: 75, rainProbability: 55 },
    { day: 4, date: 'Day 4', temp: 27, humidity: 82, rainProbability: 70 },
    { day: 5, date: 'Day 5', temp: 26, humidity: 78, rainProbability: 40 },
  ],
};

/** Coordinates for a division, district or upazila name (English or Bangla); Dhaka if unknown. */
function findLocationCoords(name) {
  const search = String(name || '').trim().toLowerCase();
  for (const division of locations.divisions) {
    if (division.name.toLowerCase() === search || division.nameBn === name) {
      return { lat: division.lat, lon: division.lon };
    }
    for (const district of division.districts) {
      for (const upazila of district.upazilas) {
        if (upazila.name.toLowerCase() === search || upazila.nameBn === name) {
          return { lat: upazila.lat, lon: upazila.lon };
        }
      }
    }
  }
  return { lat: locations.divisions[0].lat, lon: locations.divisions[0].lon };
}

module.exports = { locations, mockWeather, findLocationCoords };
