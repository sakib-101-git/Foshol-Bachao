// Weather routes - fetch weather data for upazilas
const express = require('express');
const axios = require('axios');
const { locations, mockWeather, findLocationCoords } = require('../data/locations');

/**
 * Generate Bangla weather advisories based on conditions
 */
function generateAdvisories(forecast, language = 'bn') {
  const advisories = [];
  
  // Check for high rain probability in next 3 days
  const next3Days = forecast.slice(0, 3);
  const maxRain = Math.max(...next3Days.map(d => d.rainProbability || 0));
  
  if (maxRain >= 70) {
    advisories.push({
      type: 'rain-warning',
      priority: 'high',
      message: language === 'bn'
        ? `আগামী ৩ দিন বৃষ্টি ${maxRain}% → আজই ধান কাটুন অথবা ঢেকে রাখুন।`
        : `Rain ${maxRain}% likely in next 3 days → Harvest today or cover crops.`,
      icon: '🌧️'
    });
  }
  
  // Check for high humidity + high temp
  const current = forecast[0] || {};
  if (current.humidity >= 80 && current.temp >= 30) {
    advisories.push({
      type: 'humidity-warning',
      priority: 'high',
      message: language === 'bn'
        ? 'উচ্চ আর্দ্রতা ও তাপমাত্রা → তাৎক্ষণিকভাবে ভেন্টিলেশন/শুকানোর ব্যবস্থা নিন।'
        : 'High humidity & temperature → Ensure ventilation/drying immediately.',
      icon: '💨'
    });
  }
  
  // Good drying conditions
  if (current.humidity < 65 && current.temp >= 25 && current.temp <= 32 && maxRain < 30) {
    advisories.push({
      type: 'good-conditions',
      priority: 'low',
      message: language === 'bn'
        ? 'ভালো আবহাওয়া → ফসল শুকানোর উপযুক্ত সময়।'
        : 'Good weather → Ideal time for drying crops.',
      icon: '☀️'
    });
  }
  
  // Default advisory if none
  if (advisories.length === 0) {
    advisories.push({
      type: 'normal',
      priority: 'low',
      message: language === 'bn'
        ? 'স্বাভাবিক আবহাওয়া → নিয়মিত পর্যবেক্ষণ চালিয়ে যান।'
        : 'Normal conditions → Continue regular monitoring.',
      icon: '✅'
    });
  }
  
  return advisories;
}

module.exports = function weatherRoutes({ config }) {
  const router = express.Router();
  
  /**
   * GET /api/weather
   * Get weather for an upazila
   * Query params: upazila, lang (bn/en)
   */
  router.get('/', async (req, res) => {
    try {
      const { upazila, lang = 'bn' } = req.query;
      
      if (!upazila) {
        return res.status(400).json({ 
          error: 'Upazila parameter required',
          errorBn: 'উপজেলা পরামিতি প্রয়োজন'
        });
      }
      
      const coords = findLocationCoords(upazila);
      const apiKey = config.openWeatherApiKey;
      
      // If we have a valid API key and coordinates, fetch real data
      if (apiKey && apiKey !== 'demo' && coords) {
        try {
          // Fetch CURRENT weather (real-time) and FORECAST (5-day) in parallel
          const currentUrl = `https://api.openweathermap.org/data/2.5/weather?lat=${coords.lat}&lon=${coords.lon}&appid=${apiKey}&units=metric`;
          const forecastUrl = `https://api.openweathermap.org/data/2.5/forecast?lat=${coords.lat}&lon=${coords.lon}&appid=${apiKey}&units=metric`;
          
          const [currentResponse, forecastResponse] = await Promise.all([
            axios.get(currentUrl, { timeout: 5000 }),
            axios.get(forecastUrl, { timeout: 5000 })
          ]);
          
          // Get REAL-TIME current weather
          const currentData = currentResponse.data;
          const current = {
            temp: Math.round(currentData.main.temp),
            humidity: currentData.main.humidity,
            feelsLike: Math.round(currentData.main.feels_like),
            description: currentData.weather[0]?.description || 'Clear',
            windSpeed: currentData.wind?.speed || 0,
            rainProbability: 0 // Current weather doesn't have probability
          };
          
          // Transform forecast response to our format
          const forecast = [];
          const dailyData = {};
          
          const todayStr = new Date().toISOString().split('T')[0];
          forecastResponse.data.list.forEach(item => {
            const date = item.dt_txt.split(' ')[0];
            if (date <= todayStr) return; // skip today and any stale past-date UTC slots
            if (!dailyData[date]) {
              dailyData[date] = { temps: [], humidity: [], rain: [], descriptions: [], hour: [] };
            }
            dailyData[date].temps.push(item.main.temp);
            dailyData[date].humidity.push(item.main.humidity);
            dailyData[date].rain.push(item.pop * 100);
            dailyData[date].descriptions.push(item.weather[0]?.description || '');
            dailyData[date].hour.push(item.dt_txt.split(' ')[1]); // "12:00:00"
          });

          // Sort dates to ensure chronological order
          const sortedDates = Object.keys(dailyData).sort();

          let dayCount = 0;
          for (const date of sortedDates) {
            if (dayCount >= 5) break;
            const data = dailyData[date];
            // Prefer noon slot description, else most frequent
            const noonIdx = data.hour.indexOf('12:00:00');
            const description = noonIdx >= 0
              ? data.descriptions[noonIdx]
              : data.descriptions[0] || 'Clear';
            forecast.push({
              day: dayCount + 1,
              date,
              temp: Math.round(Math.max(...data.temps)),  // daily high
              tempMin: Math.round(Math.min(...data.temps)), // daily low
              humidity: Math.round(data.humidity.reduce((a, b) => a + b, 0) / data.humidity.length),
              rainProbability: Math.round(Math.max(...data.rain)),
              description
            });
            dayCount++;
          }
          
          // Use real-time current for advisories
          const advisoryData = [{ ...current, rainProbability: forecast[0]?.rainProbability || 0 }, ...forecast.slice(1)];
          const advisories = generateAdvisories(advisoryData, lang);
          
          return res.json({
            upazila,
            source: 'openweathermap',
            current,
            forecast,
            advisories,
            labels: {
              temp: lang === 'bn' ? 'তাপমাত্রা' : 'Temperature',
              humidity: lang === 'bn' ? 'আর্দ্রতা' : 'Humidity',
              rain: lang === 'bn' ? 'বৃষ্টির সম্ভাবনা' : 'Rain Probability'
            }
          });
          
        } catch (apiErr) {
          console.log('API fetch failed, using mock data:', apiErr.message);
        }
      }
      
      // Fallback to mock data
      const weatherData = mockWeather;
      const advisories = generateAdvisories(weatherData.forecast, lang);
      
      res.json({
        upazila,
        source: 'mock',
        current: weatherData.current,
        forecast: weatherData.forecast,
        advisories,
        labels: {
          temp: lang === 'bn' ? 'তাপমাত্রা' : 'Temperature',
          humidity: lang === 'bn' ? 'আর্দ্রতা' : 'Humidity',
          rain: lang === 'bn' ? 'বৃষ্টির সম্ভাবনা' : 'Rain Probability'
        }
      });
      
    } catch (err) {
      console.error('Weather error:', err);
      res.status(500).json({ error: 'Failed to fetch weather' });
    }
  });
  
  /**
   * GET /api/locations
   * Get all locations (divisions, districts, upazilas)
   */
  router.get('/locations', (req, res) => {
    res.json(locations);
  });
  
  return router;
};


module.exports.generateAdvisories = generateAdvisories;
