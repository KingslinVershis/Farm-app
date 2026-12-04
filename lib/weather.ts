export interface SavedWeatherLocation {
  districtId?: string;
  blockId?: string;
  districtName?: string;
  blockName?: string;
}

export const WEATHER_LOCATION_STORAGE_KEY = 'farmhub_weather_location';
export const WEATHER_LOCATION_EVENT = 'farmhub_weather_location_updated';

export function getCompassDirection(degInput: string | number | undefined): string {
  const deg = Number(degInput);
  if (!Number.isFinite(deg)) return 'N';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round(((deg % 360) + 360) % 360 / 22.5) % 16;
  return dirs[idx];
}

export function isNightHour(
  timeStr?: string,
  sunriseStr: string = '06:07',
  sunsetStr: string = '17:39'
): boolean {
  if (!timeStr) return false;
  const m = timeStr.match(/(\d{1,2}):(\d{2})/);
  if (!m) return false;
  const hour = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const totalMins = hour * 60 + min;

  const srM = sunriseStr.match(/(\d{1,2}):(\d{2})/);
  const ssM = sunsetStr.match(/(\d{1,2}):(\d{2})/);
  const srMins = srM ? parseInt(srM[1], 10) * 60 + parseInt(srM[2], 10) : 6 * 60 + 7;
  const ssMins = ssM ? parseInt(ssM[1], 10) * 60 + parseInt(ssM[2], 10) : 17 * 60 + 39;

  return totalMins < srMins || totalMins >= ssMins;
}

export function formatHourWithAmPm(timeStr: string): {
  time24: string;
  time12: string;
  ampm: string;
  full: string;
  isHourly: boolean;
} {
  if (!timeStr) {
    return { time24: '', time12: '', ampm: '', full: '', isHourly: false };
  }
  const m = timeStr.match(/(\d{1,2}):(\d{2})/);
  if (!m) {
    return { time24: timeStr, time12: timeStr, ampm: '', full: timeStr, isHourly: false };
  }
  const h = parseInt(m[1], 10);
  const min = m[2];
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const time12 = `${h12}:${min} ${ampm}`;
  const time24 = `${String(h).padStart(2, '0')}:${min}`;
  const full = `${time24} (${time12})`;

  return { time24, time12, ampm, full, isHourly: true };
}

export function normalizeWeatherConditionText(
  rawCondition: string,
  precipMm: number = 0,
  chancePct: number = 0,
  cloudCoverPct: number = 50,
  isNight: boolean = false
): string {
  const cond = (rawCondition || '').trim();
  const lower = cond.toLowerCase();

  if (/thunder|storm|cyclone|squall|tornado|lightning/i.test(lower)) {
    return 'Thunderstorm';
  }
  if (/heavy rain|torrential/i.test(lower) || precipMm >= 5.0) {
    return 'Heavy Rain';
  }
  if (/moderate rain/i.test(lower) || (precipMm >= 2.5 && chancePct >= 60)) {
    return 'Moderate Rain';
  }
  if (/drizzle/i.test(lower)) {
    if (precipMm >= 0.5 || chancePct >= 50) {
      return 'Drizzle Rain';
    }
    if (cloudCoverPct >= 75) return 'Overcast';
    if (cloudCoverPct >= 40) return 'Cloudy';
    return isNight ? 'Partly Cloudy' : 'Partly Sunny';
  }
  if (/patchy rain|slight rain|light rain|passing shower/i.test(lower)) {
    if (precipMm >= 1.5 || (precipMm >= 0.5 && chancePct >= 55)) {
      return 'Light Rain';
    }
    if (cloudCoverPct >= 75) return 'Cloudy';
    if (cloudCoverPct >= 35) return isNight ? 'Partly Cloudy' : 'Partly Sunny';
    return isNight ? 'Mostly Clear' : 'Mostly Sunny';
  }
  if (/fog/i.test(lower)) return 'Fog';
  if (/mist/i.test(lower)) return 'Mist';
  if (/haze|smoke/i.test(lower)) {
    if (isNight) return 'Hazy';
    return cloudCoverPct < 40 ? 'Hazy Sunshine' : 'Hazy';
  }
  if (/overcast/i.test(lower)) return 'Overcast';
  if (/partly/i.test(lower)) return isNight ? 'Partly Cloudy' : 'Partly Sunny';
  if (/cloudy/i.test(lower)) return 'Cloudy';
  if (/mainly clear|mostly sunny|mostly clear/i.test(lower)) return isNight ? 'Mostly Clear' : 'Mostly Sunny';
  if (/clear|sunny/i.test(lower)) return isNight ? 'Clear Sky' : 'Clear / Sunny';

  if (isNight) {
    return cond
      ? cond
          .replace(/partly\s*sunny/gi, 'Partly Cloudy')
          .replace(/mostly\s*sunny/gi, 'Mostly Clear')
          .replace(/sunny/gi, 'Clear')
          .replace(/sunshine/gi, 'Clear')
      : 'Partly Cloudy';
  }

  return cond || 'Partly Sunny';
}

export function readSavedWeatherLocation(): SavedWeatherLocation {
  if (typeof window === 'undefined') return {};

  try {
    const weatherSaved = localStorage.getItem(WEATHER_LOCATION_STORAGE_KEY);
    if (weatherSaved) {
      const parsed = JSON.parse(weatherSaved);
      if (parsed && (parsed.districtId || parsed.districtName)) {
        return {
          districtId: parsed.districtId ? String(parsed.districtId) : undefined,
          blockId: parsed.blockId ? String(parsed.blockId) : undefined,
          districtName: parsed.districtName ? String(parsed.districtName) : undefined,
          blockName: parsed.blockName ? String(parsed.blockName) : undefined,
        };
      }
    }

    const farmerLoc =
      localStorage.getItem('farmhub_farmer_location') ||
      localStorage.getItem('agripulse_farmer_location');
    if (farmerLoc) {
      const parsed = JSON.parse(farmerLoc);
      if (parsed && (parsed.district || parsed.place)) {
        return {
          districtName: parsed.district ? String(parsed.district) : undefined,
          blockName: parsed.place ? String(parsed.place) : undefined,
        };
      }
    }

    const userStr =
      localStorage.getItem('farmhub_user') ||
      localStorage.getItem('agripulse_user');
    if (userStr) {
      const u = JSON.parse(userStr);
      if (u && (u.district || u.city)) {
        return {
          districtName: u.district ? String(u.district) : undefined,
          blockName: u.city ? String(u.city) : undefined,
        };
      }
    }
  } catch {
    // Ignore malformed localStorage entries
  }

  return {};
}
