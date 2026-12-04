const searchForm = document.querySelector('#search');
const cityInput = document.querySelector('#city');
const submitButton = document.querySelector('#submit');
const message = document.querySelector('#message');
const resultsList = document.querySelector('#results');
const recentList = document.querySelector('#recent');
const unitButtons = document.querySelectorAll('#unit button');
const weatherSection = document.querySelector('#weather');
const currentCard = document.querySelector('#current');
const dayTemplate = document.querySelector('#day-template');
const cacheStatus = document.querySelector('#cache-status');

// API values and stored temperatures use Celsius in both display modes.
const number = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 });
const displayNumber = new Intl.NumberFormat('en', { maximumFractionDigits: 1, useGrouping: false });
const weekday = new Intl.DateTimeFormat('fa-IR', { weekday: 'long', timeZone: 'UTC' });
const cacheLifetime = 30 * 60 * 1000;
const currentFields = ['temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'wind_speed_10m', 'weather_code', 'is_day'];
const dailyFields = ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max'];
const weatherGroups = [
  [[0], 'صاف', 'clear', 'moon'],
  [[1, 2], 'کمی ابری', 'partly', 'partly-night'],
  [[3], 'ابری', 'cloudy'],
  [[45, 48], 'مه', 'fog'],
  [[51, 53, 55, 56, 57], 'نم‌نم باران', 'drizzle'],
  [[61, 63, 65, 66, 67], 'باران', 'rain'],
  [[71, 73, 75, 77], 'برف', 'snow'],
  [[80, 81, 82], 'رگبار باران', 'rain'],
  [[85, 86], 'رگبار برف', 'snow'],
  [[95, 96, 99], 'رعد و برق', 'storm'],
];
let unit = readStorage('weather-unit', 'C') === 'F' ? 'F' : 'C';
const storedHistory = readStorage('weather-history', []);
let recentCities = Array.isArray(storedHistory) ? storedHistory.filter(isCity).slice(0, 5) : [];
let displayedWeather;
let busy = false;

// خرابی یا غیرفعال بودن حافظهٔ مرورگر مانع نمایش هوا نمی‌شود.
function readStorage(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

// داده را به‌صورت JSON در حافظهٔ مرورگر ذخیره می‌کند.
function saveStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // وبگاه بدون ذخیره‌سازی هم قابل استفاده است.
  }
}

// درخواست GET می‌فرستد و پاسخ HTTP ناموفق را به خطا تبدیل می‌کند.
async function getJson(endpoint, parameters) {
  const response = await fetch(endpoint + '?' + new URLSearchParams(parameters), {
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const data = await response.json();
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.error) {
    throw new Error('Invalid API response');
  }
  return data;
}

// Invalid locations must never be selectable or become cache keys.
function isCity(city) {
  return typeof city?.name === 'string' && city.name.trim() !== '' &&
    Number.isFinite(city.latitude) && Math.abs(city.latitude) <= 90 &&
    Number.isFinite(city.longitude) && Math.abs(city.longitude) <= 180;
}

// Dates and corresponding daily series must align before rendering or caching.
function isForecast(data) {
  const { current, daily } = data ?? {};
  return Boolean(current && Number.isFinite(current.temperature_2m) &&
    (current.is_day === 0 || current.is_day === 1) &&
    currentFields.every(field => current[field] === null || Number.isFinite(current[field])) &&
    Array.isArray(daily?.time) && daily.time.length === 7 &&
    daily.time.every(date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))) &&
    dailyFields.every(field => Array.isArray(daily[field]) && daily[field].length === 7 &&
      daily[field].every(value => value === null || Number.isFinite(value))));
}

// کد هوا را با یک نگاشت مشترک برای کارت فعلی و پیش‌بینی تفسیر می‌کند.
function conditionFor(code) {
  return weatherGroups.find(([codes]) => codes.includes(code)) ?? [[], 'نامشخص', 'unknown'];
}

// The illustration names come only from the fixed weather mapping.
function weatherIcon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.classList.add('weather-icon');
  svg.setAttribute('viewBox', '0 0 64 48');
  svg.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(ns, 'use');
  shape.setAttribute('href', '#w-' + name);
  svg.append(shape);
  return svg;
}

// دمای ذخیره‌شده بر حسب سلسیوس را برای واحد انتخابی قالب‌بندی می‌کند.
function temperature(value, formatter = number) {
  if (!Number.isFinite(value)) return '—';
  const converted = unit === 'F' ? value * 9 / 5 + 32 : value;
  return formatter.format(converted);
}

// Secondary values stay in the Persian UI typeface and number format.
function temperatureWithUnit(value) {
  return Number.isFinite(value) ? temperature(value) + '°' + unit : '—';
}

// مختصات واقعی شهر مبنای شناسایی آن در حافظه و تاریخچه است.
function cityKey(city) {
  return city.latitude + ',' + city.longitude;
}

// نام شهر و مشخصات مکانی لازم برای تشخیص شهرهای هم‌نام را می‌سازد.
function cityLabel(city, includeProvince = false) {
  return [city.name, includeProvince ? city.admin1 : null, city.country].filter(Boolean).join('، ');
}

// دکمهٔ انتخاب را بدون تفسیر مشخصات شهر به‌عنوان HTML می‌سازد.
function cityButton(city, includeProvince) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = includeProvince ? cityLabel(city, true) : city.name;
  button.setAttribute('aria-label', cityLabel(city, true));
  button.addEventListener('click', () => selectCity(city));
  button.disabled = busy;
  return button;
}

// تاریخچهٔ پنج شهر اخیر را به‌صورت دکمه‌های قابل انتخاب بازسازی می‌کند.
function renderHistory() {
  recentList.replaceChildren(...recentCities.map(city => cityButton(city, false)));
  document.querySelector('#history').hidden = recentCities.length === 0;
}

// شهر نمایش‌داده‌شده را به ابتدای تاریخچه می‌آورد.
function rememberCity(city) {
  recentCities = [city, ...recentCities.filter(previous => cityKey(previous) !== cityKey(city))].slice(0, 5);
  saveStorage('weather-history', recentCities);
  renderHistory();
}

// کارت فعلی و کارت‌های پیش‌بینی را با واحد فعلی نمایش می‌دهد.
function renderWeather(city, data) {
  const { current, daily } = data;
  const [, description, scene, nightIcon] = conditionFor(current.weather_code);
  const night = current.is_day === 0;
  document.querySelector('#place').textContent = cityLabel(city);
  document.documentElement.classList.toggle('is-night', night);
  currentCard.classList.toggle('is-night', night);
  currentCard.dataset.scene = scene;
  document.querySelector('#icon').replaceChildren(weatherIcon(night && nightIcon ? nightIcon : scene));
  document.querySelector('#temperature-value').textContent = temperature(current.temperature_2m, displayNumber);
  document.querySelector('#temperature-unit').textContent = Number.isFinite(current.temperature_2m) ? '°' + unit : '';
  document.querySelector('#condition').textContent = description;
  document.querySelector('#feels').textContent = temperatureWithUnit(current.apparent_temperature);
  document.querySelector('#humidity').textContent = Number.isFinite(current.relative_humidity_2m)
    ? number.format(current.relative_humidity_2m) + '٪' : '—';
  document.querySelector('#wind').textContent = Number.isFinite(current.wind_speed_10m)
    ? number.format(current.wind_speed_10m) + ' کیلومتر بر ساعت' : '—';
  document.querySelector('#forecast').replaceChildren(...daily.time.map((date, index) => forecastCard(date, index, daily)));
  document.querySelector('#empty').hidden = true;
  weatherSection.hidden = false;
}

// خانه‌های هم‌شمارهٔ آرایه‌های پیش‌بینی را در یک کارت روزانه نمایش می‌دهد.
function forecastCard(date, index, daily) {
  const [, description, icon] = conditionFor(daily.weather_code[index]);
  const card = dayTemplate.content.firstElementChild.cloneNode(true);
  card.querySelector('h3').textContent = index === 0 ? 'امروز' : weekday.format(new Date(date));
  const symbol = card.querySelector('.day-symbol');
  symbol.setAttribute('aria-label', description);
  symbol.append(weatherIcon(icon));
  card.querySelector('.day-high-value').textContent = temperatureWithUnit(daily.temperature_2m_max[index]);
  card.querySelector('.day-low-value').textContent = temperatureWithUnit(daily.temperature_2m_min[index]);
  const probability = daily.precipitation_probability_max[index];
  card.querySelector('.day-rain-value').textContent = Number.isFinite(probability) ? number.format(probability) + '٪' : '—';
  return card;
}

// Keep freshness metadata next to the forecast, independently of search messages.
function showCacheStatus(age, stale) {
  const minutes = Math.floor(age / 60000);
  const elapsed = minutes === 0 ? 'کمتر از یک دقیقه' : number.format(minutes) + ' دقیقه';
  document.querySelector('#stale-label').hidden = !stale;
  document.querySelector('#cache-detail').textContent = stale
    ? 'دریافت دادهٔ تازه ناموفق بود. آخرین دریافت: ' + elapsed + ' پیش.'
    : 'داده از حافظهٔ موقت نمایش داده می‌شود و ' + elapsed + ' پیش دریافت شده است.';
  cacheStatus.hidden = false;
}

// هوای تازه را از حافظه یا سرویس می‌خواند و هنگام خطا از دادهٔ قدیمی استفاده می‌کند.
async function loadWeather(city) {
  const key = 'weather:' + cityKey(city);
  const stored = readStorage(key, null);
  const cached = Number.isFinite(stored?.savedAt) && stored.savedAt <= Date.now() &&
    isForecast(stored.data) ? stored : null;
  const age = cached ? Date.now() - cached.savedAt : Infinity;
  let data;
  let stale = false;
  if (age < cacheLifetime) {
    data = cached.data;
  } else {
    try {
      data = await getJson('https://api.open-meteo.com/v1/forecast', {
        latitude: city.latitude,
        longitude: city.longitude,
        current: currentFields.join(','),
        daily: dailyFields.join(','),
        timezone: 'auto',
        forecast_days: 7,
        temperature_unit: 'celsius',
        wind_speed_unit: 'kmh',
      });
      if (!isForecast(data)) throw new Error('Incomplete forecast');
      saveStorage(key, { data, savedAt: Date.now() });
    } catch (error) {
      if (!cached) throw error;
      data = cached.data;
      stale = true;
    }
  }
  renderWeather(city, data);
  resultsList.hidden = true;
  message.textContent = '';
  if (age < cacheLifetime || stale) showCacheStatus(age, stale);
  else cacheStatus.hidden = true;
  displayedWeather = { city, data };
  rememberCity(city);
}

// کنترل‌های درخواست را تا پایان عملیات غیرفعال نگه می‌دارد.
function setBusy(value) {
  busy = value;
  searchForm.setAttribute('aria-busy', String(value));
  submitButton.disabled = value;
  for (const button of document.querySelectorAll('#recent button, #results button')) {
    button.disabled = value;
  }
}

// اجرای هم‌زمان درخواست‌ها را محدود می‌کند و خطا را داخل صفحه نشان می‌دهد.
async function runRequest(action, loadingMessage, errorMessage) {
  if (busy) return;
  setBusy(true);
  message.textContent = loadingMessage;
  try {
    await action();
  } catch {
    message.textContent = errorMessage;
  } finally {
    setBusy(false);
  }
}

// Search results and history both request forecasts directly by coordinates.
function selectCity(city) {
  return runRequest(() => loadWeather(city), 'در حال دریافت وضعیت هوا…',
    'دریافت وضعیت هوا ناموفق بود. دوباره تلاش کنید.');
}

// نام شهر را اعتبارسنجی می‌کند و صفر، یک یا چند نتیجه را مدیریت می‌کند.
function searchCities(event) {
  event.preventDefault();
  if (busy) return;
  const name = cityInput.value.trim();
  resultsList.hidden = true;
  resultsList.replaceChildren();
  if (!name) {
    message.textContent = 'لطفاً نام شهر را وارد کنید.';
    return;
  }
  runRequest(async () => {
    const response = await getJson('https://geocoding-api.open-meteo.com/v1/search', { name, count: 5, language: 'fa' });
    if (response.results !== undefined && !Array.isArray(response.results)) {
      throw new Error('Invalid city search results');
    }
    const cities = (response.results ?? []).filter(isCity).slice(0, 5);
    if (!cities.length) {
      message.textContent = 'شهری با این نام پیدا نشد.';
      return;
    }
    if (cities.length === 1) {
      message.textContent = 'در حال دریافت وضعیت هوا…';
      try {
        await loadWeather(cities[0]);
      } catch {
        message.textContent = 'دریافت وضعیت هوا ناموفق بود. دوباره تلاش کنید.';
      }
      return;
    }
    for (const city of cities) {
      const row = document.createElement('li');
      row.append(cityButton(city, true));
      resultsList.append(row);
    }
    resultsList.hidden = false;
    message.textContent = 'شهر موردنظر را انتخاب کنید.';
  }, 'در حال جست‌وجوی شهر…', 'جست‌وجوی شهر ناموفق بود. دوباره تلاش کنید.');
}

// The unit control is available before a city is selected.
function updateUnitButtons() {
  for (const button of unitButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.unit === unit));
  }
}

// Reformat the original Celsius data locally and leave freshness metadata intact.
function selectUnit(event) {
  unit = event.currentTarget.dataset.unit;
  saveStorage('weather-unit', unit);
  updateUnitButtons();
  if (displayedWeather) renderWeather(displayedWeather.city, displayedWeather.data);
}

// Restore the persisted controls and hook up the form without navigation.
searchForm.addEventListener('submit', searchCities);
for (const button of unitButtons) button.addEventListener('click', selectUnit);
updateUnitButtons();
renderHistory();
