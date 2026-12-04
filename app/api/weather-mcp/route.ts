import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthenticatedUser, clearAuthCookies } from '@/lib/serverAuth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export interface WeatherMcpCallResponse {
  success: boolean;
  tool: string;
  location: string;
  text?: string;
  raw?: any;
  error?: string;
  code?: string;
  durationMs?: number;
}

class LocationNotFoundError extends Error {
  readonly code = 'LOCATION_NOT_FOUND';
  constructor(location: string) {
    super(
      location
        ? `No matching towns, districts, or cities found for "${location}". Please enter a valid location.`
        : 'Please enter a valid city, town, district, or village name.'
    );
    this.name = 'LocationNotFoundError';
  }
}

// In-memory cache for fast lookups
const weatherMcpCache = new Map<string, { data: WeatherMcpCallResponse; timestamp: number }>();
const MCP_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

// WMO weather interpretation codes
const WMO_CODE_MAP: Record<number, { text: string; isRain: boolean; isStorm: boolean }> = {
  0: { text: 'Clear sky', isRain: false, isStorm: false },
  1: { text: 'Mainly clear', isRain: false, isStorm: false },
  2: { text: 'Partly cloudy', isRain: false, isStorm: false },
  3: { text: 'Overcast', isRain: false, isStorm: false },
  45: { text: 'Fog', isRain: false, isStorm: false },
  48: { text: 'Depositing rime fog', isRain: false, isStorm: false },
  51: { text: 'Light drizzle', isRain: true, isStorm: false },
  53: { text: 'Moderate drizzle', isRain: true, isStorm: false },
  55: { text: 'Dense drizzle', isRain: true, isStorm: false },
  56: { text: 'Light freezing drizzle', isRain: true, isStorm: false },
  57: { text: 'Dense freezing drizzle', isRain: true, isStorm: false },
  61: { text: 'Slight rain', isRain: true, isStorm: false },
  63: { text: 'Moderate rain', isRain: true, isStorm: false },
  65: { text: 'Heavy rain', isRain: true, isStorm: false },
  66: { text: 'Light freezing rain', isRain: true, isStorm: false },
  67: { text: 'Heavy freezing rain', isRain: true, isStorm: false },
  71: { text: 'Slight snow fall', isRain: false, isStorm: false },
  73: { text: 'Moderate snow fall', isRain: false, isStorm: false },
  75: { text: 'Heavy snow fall', isRain: false, isStorm: false },
  77: { text: 'Snow grains', isRain: false, isStorm: false },
  80: { text: 'Slight rain showers', isRain: true, isStorm: false },
  81: { text: 'Moderate rain showers', isRain: true, isStorm: false },
  82: { text: 'Violent rain showers', isRain: true, isStorm: false },
  85: { text: 'Slight snow showers', isRain: false, isStorm: false },
  86: { text: 'Heavy snow showers', isRain: false, isStorm: false },
  95: { text: 'Thunderstorm', isRain: true, isStorm: true },
  96: { text: 'Thunderstorm with slight hail', isRain: true, isStorm: true },
  99: { text: 'Thunderstorm with heavy hail', isRain: true, isStorm: true },
};

function getCompassDirection(deg: number): string {
  if (isNaN(deg)) return 'N';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round(((deg % 360) + 360) % 360 / 22.5) % 16;
  return dirs[idx];
}

// Fallback known coordinates for key agricultural centers
const KNOWN_COORDINATES: Record<string, { lat: number; lon: number; name: string }> = {
  'chennai': { lat: 13.0827, lon: 80.2707, name: 'Chennai, Tamil Nadu' },
  'thanjavur': { lat: 10.7870, lon: 79.1378, name: 'Thanjavur, Tamil Nadu' },
  'madurai': { lat: 9.9252, lon: 78.1198, name: 'Madurai, Tamil Nadu' },
  'coimbatore': { lat: 11.0168, lon: 76.9558, name: 'Coimbatore, Tamil Nadu' },
  'salem': { lat: 11.6643, lon: 78.1460, name: 'Salem, Tamil Nadu' },
  'tiruchirappalli': { lat: 10.7905, lon: 78.7047, name: 'Tiruchirappalli, Tamil Nadu' },
  'trichy': { lat: 10.7905, lon: 78.7047, name: 'Tiruchirappalli, Tamil Nadu' },
  'tirunelveli': { lat: 8.7139, lon: 77.7567, name: 'Tirunelveli, Tamil Nadu' },
  'tenkasi': { lat: 8.9594, lon: 77.3160, name: 'Tenkasi, Tamil Nadu' },
  'kovilpatti': { lat: 9.1727, lon: 77.8687, name: 'Kovilpatti, Tamil Nadu' },
  'sankarankovil': { lat: 9.1672, lon: 77.5367, name: 'Sankarankovil, Tamil Nadu' },
  'ambasamudram': { lat: 8.7042, lon: 77.4578, name: 'Ambasamudram, Tamil Nadu' },
  'erode': { lat: 11.3410, lon: 77.7172, name: 'Erode, Tamil Nadu' },
  'vellore': { lat: 12.9165, lon: 79.1325, name: 'Vellore, Tamil Nadu' },
  'thoothukudi': { lat: 8.7642, lon: 78.1348, name: 'Thoothukudi, Tamil Nadu' },
  'tokyo': { lat: 35.6762, lon: 139.6503, name: 'Tokyo, Japan' },
  'paris': { lat: 48.8566, lon: 2.3522, name: 'Paris, France' },
};

const LOCATION_SEGMENT_ALIASES: Record<string, string[]> = {
  uk: ['united kingdom', 'great britain', 'england', 'scotland', 'wales'],
  usa: ['united states', 'united states of america'],
  us: ['united states', 'united states of america'],
  trichy: ['tiruchirappalli', 'tiruchirapalli'],
  tuticorin: ['thoothukkudi', 'thoothukudi'],
  thoothukudi: ['thoothukkudi', 'tuticorin'],
  thoothukkudi: ['thoothukudi', 'tuticorin'],
  kanyakumari: ['kanniyakumari'],
  kanniyakumari: ['kanyakumari'],
};

function matchesLocationSegments(haystackParts: Array<string | undefined | null>, extraSegments: string[]): boolean {
  if (extraSegments.length === 0) return true;
  const hay = haystackParts.filter(Boolean).join(' ').toLowerCase();
  return extraSegments.every((seg) => {
    const segLower = seg.toLowerCase();
    if (hay.includes(segLower)) return true;
    const aliases = LOCATION_SEGMENT_ALIASES[segLower];
    return Boolean(aliases && aliases.some((alias) => hay.includes(alias)));
  });
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 5000, revalidateSeconds?: number): Promise<any | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'PrecisionFarmWeather/1.0' },
      ...(revalidateSeconds ? { next: { revalidate: revalidateSeconds } } : { cache: 'no-store' as const }),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.warn('[geocodeLocation] fetch error:', err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function geocodeLocation(query: string): Promise<{ lat: number; lon: number; displayName: string }> {
  const clean = query.trim().replace(/\s*\([^\)]*\)/g, '').trim();
  if (!clean || clean.length < 2 || !/[a-zA-Z0-9\u0B80-\u0BFF]/.test(clean)) {
    throw new LocationNotFoundError(clean);
  }
  // Reject arbitrary numeric-only strings other than 6-digit Indian pincodes
  if (/^\d+$/.test(clean) && !/^\d{6}$/.test(clean)) {
    throw new LocationNotFoundError(clean);
  }

  const segments = clean.split(',').map((s) => s.trim()).filter(Boolean);
  const primaryRaw = segments[0] || clean;
  const primaryKey = primaryRaw.toLowerCase().replace(/\s+(district|city|town)$/i, '').trim();
  const extraSegments = segments.slice(1).map((s) => s.replace(/\s+district$/i, '').trim()).filter(Boolean);

  // Match KNOWN_COORDINATES only when the primary place matches exactly (and any extra segments agree)
  const known = KNOWN_COORDINATES[primaryKey];
  if (known && matchesLocationSegments([known.name, 'india'], extraSegments)) {
    return { lat: known.lat, lon: known.lon, displayName: known.name };
  }

  let geocoderResponded = false;

  // 1. Open-Meteo Geocoding on full query
  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=5&language=en&format=json`;
  const omData = await fetchJsonWithTimeout(geoUrl, 5000, 86400);
  if (omData && typeof omData === 'object') {
    geocoderResponded = true;
    const match = (Array.isArray(omData.results) ? omData.results : []).find((item: any) =>
      matchesLocationSegments([item.name, item.admin1, item.admin2, item.admin3, item.country, item.country_code], extraSegments)
    );
    if (match) {
      const parts = [match.name, match.admin1, match.country].filter(Boolean);
      return {
        lat: match.latitude,
        lon: match.longitude,
        displayName: parts.join(', '),
      };
    }
  }

  // 2. Nominatim Geocoding (handles Village/District/State strings like "Alangulam, Tenkasi, Tamil Nadu" and 6-digit pincodes)
  // Restricted strictly to genuine geographic boundaries/places so shops or cafes cannot produce false hits
  const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(clean)}&addressdetails=1&limit=5${
    /^\d{6}$/.test(clean) ? '&countrycodes=in' : ''
  }`;
  const nomData = await fetchJsonWithTimeout(nomUrl, 5000);
  if (Array.isArray(nomData)) {
    geocoderResponded = true;
    const match = nomData.find(
      (item: any) =>
        (item?.class === 'place' || item?.class === 'boundary') &&
        matchesLocationSegments([item.display_name], extraSegments)
    );
    if (match) {
      const addr = match.address || {};
      const place = match.name || addr.village || addr.town || addr.city || addr.county || primaryRaw;
      const state = addr.state || addr.region || '';
      const country = addr.country || '';
      const lat = Number(match.lat);
      const lon = Number(match.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        return {
          lat,
          lon,
          displayName: [place, state, country].filter(Boolean).join(', '),
        };
      }
    }
  }

  // 3. Multi-segment Open-Meteo fallback: query primaryRaw and strictly verify against remaining district/state/country segments
  if (segments.length > 1 && primaryRaw.length >= 2) {
    const primaryUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(primaryRaw)}&count=10&language=en&format=json`;
    const omPrimaryData = await fetchJsonWithTimeout(primaryUrl, 5000, 86400);
    if (omPrimaryData && typeof omPrimaryData === 'object') {
      geocoderResponded = true;
      const match = (Array.isArray(omPrimaryData.results) ? omPrimaryData.results : []).find((item: any) =>
        matchesLocationSegments([item.name, item.admin1, item.admin2, item.admin3, item.country, item.country_code], extraSegments)
      );
      if (match) {
        const parts = [match.name, match.admin1, match.country].filter(Boolean);
        return {
          lat: match.latitude,
          lon: match.longitude,
          displayName: parts.join(', '),
        };
      }
    }
  }

  if (geocoderResponded) {
    throw new LocationNotFoundError(clean);
  }
  throw new Error('Unable to verify the requested location right now. Please try again.');
}

async function fetchWeatherForecastDirect(
  location: string,
  tool: string,
  params: Record<string, any>
): Promise<{ text: string; raw: any }> {
  const { lat, lon, displayName } = await geocodeLocation(location);

  const daysRequested = Number(params.days) || (tool === 'hourly_24' ? 1 : 7);
  const isHourly = params.granularity === 'hourly' || tool === 'hourly_24';
  const forecastDays = isHourly
    ? Math.max(2, Math.min(daysRequested + 1, 16))
    : Math.max(1, Math.min(daysRequested, 16));

  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', lat.toFixed(4));
  url.searchParams.set('longitude', lon.toFixed(4));
  url.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m,cloud_cover,is_day'
  );
  url.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,daylight_duration,uv_index_max,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant'
  );
  url.searchParams.set(
    'hourly',
    'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,surface_pressure,cloud_cover,wind_speed_10m,wind_direction_10m,is_day'
  );
  url.searchParams.set('timezone', 'auto');
  url.searchParams.set('forecast_days', String(forecastDays));

  const res = await fetch(url.toString(), {
    headers: { 'User-Agent': 'PrecisionFarmWeather/1.0' },
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`Open-Meteo API returned status ${res.status}`);
  }

  const raw = await res.json();
  const current = raw.current || {};
  const daily = raw.daily || {};
  const hourly = raw.hourly || {};

  const currentWmo = WMO_CODE_MAP[current.weather_code] || { text: 'Partly Cloudy', isRain: false, isStorm: false };
  const currentTemp = Math.round(current.temperature_2m ?? 28);
  const feelsLike = Math.round(current.apparent_temperature ?? currentTemp);
  const humidity = Math.round(current.relative_humidity_2m ?? 70);
  const windSpeed = Math.round(current.wind_speed_10m ?? 12);
  const windDir = getCompassDirection(current.wind_direction_10m ?? 0);
  const pressure = Math.round(current.surface_pressure ?? 1012);
  const cloudCover = Math.round(current.cloud_cover ?? 45);
  const precipMm = Number(current.precipitation ?? 0).toFixed(1);

  const todayMin = Math.round(daily.temperature_2m_min?.[0] ?? (currentTemp - 4));
  const todayMax = Math.round(daily.temperature_2m_max?.[0] ?? (currentTemp + 4));
  const todaySunrise = daily.sunrise?.[0] ? daily.sunrise[0].split('T')[1] || '06:07' : '06:07';
  const todaySunset = daily.sunset?.[0] ? daily.sunset[0].split('T')[1] || '17:39' : '17:39';
  const currentIsDay = current.is_day != null ? (current.is_day === 1 ? 1 : 0) : 1;

  let currentCondText = currentWmo.text;
  if (currentIsDay === 0) {
    if (/clear sky/i.test(currentCondText)) currentCondText = 'Clear Sky';
    else if (/mainly clear/i.test(currentCondText)) currentCondText = 'Mostly Clear';
    else if (/partly cloudy/i.test(currentCondText)) currentCondText = 'Partly Cloudy';
  }

  // Build Markdown Text matching parseMcpResponse
  let md = '';
  md += `**Location:** ${displayName} (${lat.toFixed(2)}, ${lon.toFixed(2)})\n`;
  md += `**Temperature:** ${currentTemp}°C\n`;
  md += `**Feels Like:** ${feelsLike}°C\n`;
  md += `**Conditions:** ${currentCondText}\n`;
  md += `**Today's Range:** ${todayMin}°C - ${todayMax}°C\n`;
  md += `**Humidity:** ${humidity}%\n`;
  md += `**Wind:** ${windSpeed} km/h ${windDir}\n`;
  md += `**Pressure:** ${pressure} hPa\n`;
  md += `**Cloud Cover:** ${cloudCover}%\n`;
  md += `**Precipitation:** ${precipMm} mm\n`;
  md += `**Sunrise:** ${todaySunrise}\n`;
  md += `**Sunset:** ${todaySunset}\n`;
  md += `**Is Day:** ${currentIsDay}\n\n`;

  // Summary
  md += `# Weather Summary\n`;
  md += `- Current conditions at ${displayName} report ${currentCondText} with an ambient temperature of ${currentTemp}°C.\n`;
  md += `- Humidity stands at ${humidity}% with prevailing ${windSpeed} km/h winds heading ${windDir}.\n`;
  md += `- Barometric pressure is steady at ${pressure} hPa with ${cloudCover}% cloud canopy.\n`;
  if (currentWmo.isRain) {
    md += `- Active precipitation observed (${precipMm} mm); plan fieldwork and irrigation accordingly.\n`;
  } else {
    md += `- Optimal agricultural conditions for scheduled operations.\n`;
  }
  md += `\n`;

  // Telemetry Detail Cards
  md += `# Thermal Comfort\n`;
  md += `**Heat Index:** ${feelsLike}°C\n`;
  md += `**Comfort Level:** ${humidity > 75 ? 'Humid' : humidity < 40 ? 'Dry' : 'Comfortable'}\n`;
  md += `**Temperature Range:** ${todayMin}°C – ${todayMax}°C\n\n`;

  md += `# Wind Dynamics\n`;
  md += `**Wind Speed:** ${windSpeed} km/h ${windDir}\n`;
  md += `**Wind Direction:** ${windDir} (${current.wind_direction_10m ?? 0}°)\n`;
  md += `**Air Movement:** ${windSpeed > 25 ? 'Breezy / Fresh' : windSpeed > 10 ? 'Gentle Breeze' : 'Light Air'}\n\n`;

  md += `# Atmospheric Pressure\n`;
  md += `**Surface Pressure:** ${pressure} hPa\n`;
  md += `**Cloud Cover:** ${cloudCover}%\n`;
  md += `**Precipitation:** ${precipMm} mm\n\n`;

  // Forecast list
  if (isHourly && Array.isArray(hourly.time)) {
    // 24 Hour Hourly Status starting from current local hour of the target location
    const currentHourPrefix = typeof current.time === 'string' ? current.time.slice(0, 13) : '';
    let startHourIdx = currentHourPrefix
      ? hourly.time.findIndex((t: string) => typeof t === 'string' && t.startsWith(currentHourPrefix))
      : -1;
    if (startHourIdx < 0) startHourIdx = 0;

    const totalHours = Math.min(24, Math.max(0, hourly.time.length - startHourIdx));
    for (let offset = 0; offset < totalHours; offset++) {
      const i = startHourIdx + offset;
      const timeStr = hourly.time[i]; // e.g. "2026-12-02T11:00"
      const datePart = timeStr.split('T')[0]; // "2026-12-02"
      const timePart = timeStr.split('T')[1] || '00:00'; // "11:00"
      const [y, m, d] = datePart.split('-');
      const formattedDate = `${d}/${m}/${y}`; // "02/12/2026"

      const dailyIdx = Array.isArray(daily.time) ? daily.time.indexOf(datePart) : -1;
      const daySunrise =
        dailyIdx >= 0 && daily.sunrise?.[dailyIdx]
          ? daily.sunrise[dailyIdx].split('T')[1] || todaySunrise
          : todaySunrise;
      const daySunset =
        dailyIdx >= 0 && daily.sunset?.[dailyIdx]
          ? daily.sunset[dailyIdx].split('T')[1] || todaySunset
          : todaySunset;

      const hIsDay = hourly.is_day?.[i] != null
        ? hourly.is_day[i] === 1
        : (timePart >= daySunrise && timePart < daySunset);

      const hWmo = WMO_CODE_MAP[hourly.weather_code?.[i]] || { text: 'Partly Cloudy', isRain: false, isStorm: false };
      let hCond = hWmo.text;
      if (!hIsDay) {
        if (/clear sky/i.test(hCond)) hCond = 'Clear Sky';
        else if (/mainly clear/i.test(hCond)) hCond = 'Mostly Clear';
        else if (/partly cloudy/i.test(hCond)) hCond = 'Partly Cloudy';
      }

      const hTemp = Math.round(hourly.temperature_2m?.[i] ?? 28);
      const hFeels = Math.round(hourly.apparent_temperature?.[i] ?? hTemp);
      const hPrecipPct = Math.round(hourly.precipitation_probability?.[i] ?? 0);
      const hPrecipMm = Number(hourly.precipitation?.[i] ?? 0).toFixed(1);
      const hWind = Math.round(hourly.wind_speed_10m?.[i] ?? 10);
      const hWindDir = getCompassDirection(hourly.wind_direction_10m?.[i] ?? 0);
      const hHum = Math.round(hourly.relative_humidity_2m?.[i] ?? 70);
      const hPress = Math.round(hourly.surface_pressure?.[i] ?? 1012);
      const hCloud = Math.round(hourly.cloud_cover?.[i] ?? 40);

      // Slashes format: ## DD/MM/YYYY, HH:MM
      md += `## ${formattedDate}, ${timePart}\n`;
      md += `**Temperature:** ${hTemp}°C\n`;
      md += `**Feels Like:** ${hFeels}°C\n`;
      md += `**Conditions:** ${hCond}\n`;
      md += `**Precipitation Chance:** ${hPrecipPct}%\n`;
      md += `**Precipitation:** ${hPrecipMm} mm\n`;
      md += `**Wind:** ${hWind} km/h ${hWindDir}\n`;
      md += `**Wind Gusts:** ${Math.round(hWind * 1.4)} km/h\n`;
      md += `**Humidity:** ${hHum}%\n`;
      md += `**Pressure:** ${hPress} hPa\n`;
      md += `**Cloud Cover:** ${hCloud}%\n`;
      md += `**Sunrise:** ${daySunrise}\n`;
      md += `**Sunset:** ${daySunset}\n`;
      md += `**Is Day:** ${hIsDay ? 1 : 0}\n`;
      md += `**Daylight Duration:** ${daySunrise} – ${daySunset}\n\n`;
    }
  } else if (Array.isArray(daily.time)) {
    // 7 or 16 Days Daily Forecast
    const totalDays = Math.min(forecastDays, daily.time.length);
    for (let i = 0; i < totalDays; i++) {
      const dateStr = daily.time[i]; // "2026-11-20"
      const dateObj = new Date(`${dateStr}T12:00:00Z`);
      const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
      const monthName = dateObj.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
      const dayNum = dateObj.getUTCDate();
      const year = dateObj.getUTCFullYear();

      // Heading format: ## Friday, November 20, 2026
      const title = `${dayName}, ${monthName} ${dayNum}, ${year}`;

      const dWmo = WMO_CODE_MAP[daily.weather_code?.[i]] || { text: 'Partly Cloudy', isRain: false, isStorm: false };
      const dHigh = Math.round(daily.temperature_2m_max?.[i] ?? 32);
      const dLow = Math.round(daily.temperature_2m_min?.[i] ?? 24);
      const dFeelsHigh = Math.round(daily.apparent_temperature_max?.[i] ?? (dHigh + 2));
      const dFeelsLow = Math.round(daily.apparent_temperature_min?.[i] ?? dLow);
      const dPrecipPct = Math.round(daily.precipitation_probability_max?.[i] ?? 10);
      const dPrecipMm = Number(daily.precipitation_sum?.[i] ?? 0).toFixed(1);
      const dWind = Math.round(daily.wind_speed_10m_max?.[i] ?? 14);
      const dGusts = Math.round(daily.wind_gusts_10m_max?.[i] ?? (dWind * 1.5));
      const dWindDir = getCompassDirection(daily.wind_direction_10m_dominant?.[i] ?? 0);
      const dUv = Number(daily.uv_index_max?.[i] ?? 5.5).toFixed(1);

      // Sunrise & Sunset
      let sunrise = '06:07';
      let sunset = '17:39';
      if (daily.sunrise?.[i]) {
        sunrise = daily.sunrise[i].split('T')[1] || '06:07';
      }
      if (daily.sunset?.[i]) {
        sunset = daily.sunset[i].split('T')[1] || '17:39';
      }

      // Daylight duration in hours & minutes
      let daylight = '11h 32m';
      if (daily.daylight_duration?.[i]) {
        const sec = daily.daylight_duration[i];
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        daylight = `${h}h ${m}m`;
      }

      md += `## ${title}\n`;
      md += `**Temperature:** High ${dHigh}°C / Low ${dLow}°C\n`;
      md += `**Conditions:** ${dWmo.text}\n`;
      md += `**Precipitation Chance:** ${dPrecipPct}%\n`;
      md += `**Precipitation:** ${dPrecipMm} mm\n`;
      md += `**Wind:** ${dWind} km/h ${dWindDir}\n`;
      md += `**Wind Gusts:** ${dGusts} km/h\n`;
      md += `**Feels Like:** High ${dFeelsHigh}°C / Low ${dFeelsLow}°C\n`;
      md += `**Sunrise:** ${sunrise}\n`;
      md += `**Sunset:** ${sunset}\n`;
      md += `**Daylight Duration:** ${daylight}\n`;
      md += `**UV Index:** ${dUv}\n`;
      md += `**Humidity:** ${Math.round(current.relative_humidity_2m ?? 70)}%\n`;
      md += `**Pressure:** ${Math.round(current.surface_pressure ?? 1012)} hPa\n\n`;
    }
  }

  return { text: md, raw };
}

export async function GET(req: NextRequest) {
  let requestedLocation = '';
  let requestedTool = 'hourly_24';
  try {
    const { searchParams } = new URL(req.url);
    const tool = searchParams.get('tool') || 'hourly_24';
    const rawLocation = searchParams.get('location');
    const location = rawLocation === null ? 'Tenkasi, Tamil Nadu' : rawLocation;
    requestedLocation = location;
    requestedTool = tool;
    const units = searchParams.get('units') || 'metric';

    const args: Record<string, any> = {
      city_name: location,
      units,
      granularity: searchParams.get('granularity') || 'hourly',
      days: Number(searchParams.get('days')) || (tool === 'hourly_24' ? 1 : 7),
    };

    const todayBucket = new Date().toISOString().slice(0, 13);
    const cacheKey = `GET:${todayBucket}:${tool}:${location.toLowerCase().trim()}:${JSON.stringify(args)}`;
    const cached = weatherMcpCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < MCP_CACHE_TTL_MS) {
      return NextResponse.json<WeatherMcpCallResponse>(
        { ...cached.data, durationMs: 1 },
        {
          headers: {
            'X-Cache': 'HIT',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          },
        }
      );
    }

    const start = Date.now();
    const { text, raw } = await fetchWeatherForecastDirect(location, tool, args);
    const durationMs = Date.now() - start;

    const payload: WeatherMcpCallResponse = {
      success: true,
      tool,
      location,
      text,
      raw,
      durationMs,
    };

    weatherMcpCache.set(cacheKey, { data: payload, timestamp: Date.now() });

    return NextResponse.json<WeatherMcpCallResponse>(payload, {
      headers: {
        'X-Cache': 'MISS',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      },
    });
  } catch (err: any) {
    if (err instanceof LocationNotFoundError) {
      return NextResponse.json<WeatherMcpCallResponse>(
        {
          success: false,
          tool: requestedTool,
          location: requestedLocation,
          code: err.code,
          error: err.message,
        },
        { status: 404 }
      );
    }
    console.error('[API GET /api/weather-mcp] error:', err);
    return NextResponse.json<WeatherMcpCallResponse>(
      {
        success: false,
        tool: requestedTool,
        location: requestedLocation,
        error: err?.message || 'Failed to fetch weather forecast data.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const authUser = await getServerAuthenticatedUser(req);
  let requestedTool = 'unknown';
  let requestedLocation = '';

  try {
    const body = await req.json().catch(() => ({}));
    const tool = String(body.tool || 'get_forecast');
    const location =
      body.location === undefined ? 'Chennai, Tamil Nadu' : String(body.location);
    requestedTool = tool;
    requestedLocation = location;
    const units = body.units || 'metric';

    // If session is strictly invalidated and this is an administrative tool, enforce 401
    if (!authUser?.id && tool === 'check_service_status') {
      const res = NextResponse.json(
        { success: false, error: 'Session invalidated or expired', code: 'SESSION_INVALIDATED' },
        { status: 401 }
      );
      clearAuthCookies(res);
      return res;
    }

    const args: Record<string, any> = {
      ...(tool !== 'check_service_status' ? { city_name: location } : {}),
      units,
      ...(body.params || {}),
      ...(body.extraArgs || {}),
    };

    const todayBucket = new Date().toISOString().slice(0, 13);
    const cacheKey = `POST:${todayBucket}:${tool}:${location.toLowerCase().trim()}:${JSON.stringify(args)}`;
    const cached = weatherMcpCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < MCP_CACHE_TTL_MS) {
      return NextResponse.json<WeatherMcpCallResponse>(
        { ...cached.data, durationMs: 1 },
        {
          headers: {
            'X-Cache': 'HIT',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          },
        }
      );
    }

    const start = Date.now();
    const { text, raw } = await fetchWeatherForecastDirect(location, tool, args);
    const durationMs = Date.now() - start;

    const payload: WeatherMcpCallResponse = {
      success: true,
      tool,
      location,
      text,
      raw,
      durationMs,
    };

    weatherMcpCache.set(cacheKey, { data: payload, timestamp: Date.now() });

    return NextResponse.json<WeatherMcpCallResponse>(payload, {
      headers: {
        'X-Cache': 'MISS',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      },
    });
  } catch (err: any) {
    if (err instanceof LocationNotFoundError) {
      return NextResponse.json<WeatherMcpCallResponse>(
        {
          success: false,
          tool: requestedTool,
          location: requestedLocation,
          code: err.code,
          error: err.message,
        },
        { status: 404 }
      );
    }
    console.error('[API /api/weather-mcp] error:', err);
    return NextResponse.json<WeatherMcpCallResponse>(
      {
        success: false,
        tool: requestedTool,
        location: requestedLocation,
        error: err?.message || 'Failed to fetch weather forecast data.',
      },
      { status: 500 }
    );
  }
}
