/**
 * Dynamic Location Service
 * Data is retrieved dynamically via /api/locations derived from official geodata.
 */

export interface LocationItem {
  code: string;
  name: string;
  type?: string;
}

export interface PlaceItem {
  name: string;
  type?: string;
  pincode?: string;
}

/**
 * Common district name discrepancies between India Post / Census and LGD official directory
 */
export const DISTRICT_ALIASES: Record<string, string[]> = {
  thoothukkudi: ['tuticorin', 'thoothukudi', 'tuticorin (thoothukudi)'],
  kancheepuram: ['kanchipuram'],
  kanniyakumari: ['kanyakumari'],
  tiruchirappalli: ['trichy', 'tiruchirapalli'],
  viluppuram: ['villupuram'],
  'the nilgiris': ['nilgiris', 'ooty', 'udhagamandalam'],
  tirunelveli: ['nellai'],
  thiruvallur: ['tiruvallur'],
  thiruvarur: ['tiruvarur'],
  tirupathur: ['tirupattur'],
  tiruppur: ['tirupur'],
  'bengaluru urban': ['bangalore', 'bengaluru'],
  'bengaluru rural': ['bangalore rural'],
  mysuru: ['mysore'],
  puducherry: ['pondicherry'],
  prayagraj: ['allahabad'],
  varanasi: ['banaras', 'benares'],
  ayodhya: ['faizabad'],
  chennai: ['madras'],
  kolkata: ['calcutta'],
  mumbai: ['bombay'],
  visakhapatnam: ['vizag'],
  gurugram: ['gurgaon'],
  belagavi: ['belgaum'],
  shivamogga: ['shimoga'],
  kalaburagi: ['gulbarga'],
  vijayapura: ['bijapur'],
  ballari: ['bellary'],
  kollam: ['quilon'],
  alappuzha: ['alleppey'],
  palakkad: ['palghat'],
  thrissur: ['trichur'],
  kozhikode: ['calicut'],
  kannur: ['cannanore'],
  'chhatrapati sambhajinagar': ['aurangabad'],
  dharashiv: ['osmanabad'],
};

/**
 * Smart district matching supporting aliases, bidirectional lookup, and normalized spelling
 */
export function matchDistrict(districts: LocationItem[], targetDistrict: string): LocationItem | null {
  if (!targetDistrict || !districts || districts.length === 0) return null;
  const cleanTarget = targetDistrict.trim().toLowerCase();

  const directMatch = districts.find((d) => {
    const dLower = d.name.toLowerCase();
    return dLower === cleanTarget || dLower.includes(cleanTarget) || cleanTarget.includes(dLower);
  });
  if (directMatch) return directMatch;

  for (const d of districts) {
    const dLower = d.name.toLowerCase();
    const dAliases = DISTRICT_ALIASES[dLower] || [];
    if (dAliases.some((a) => a === cleanTarget || cleanTarget.includes(a) || a.includes(cleanTarget))) {
      return d;
    }
  }

  for (const [canonical, aliases] of Object.entries(DISTRICT_ALIASES)) {
    if (cleanTarget === canonical || aliases.some((a) => a === cleanTarget || cleanTarget.includes(a) || a.includes(cleanTarget))) {
      const foundCanonical = districts.find((d) => {
        const dLower = d.name.toLowerCase();
        return dLower === canonical || aliases.includes(dLower);
      });
      if (foundCanonical) return foundCanonical;
    }
  }

  const alphaTarget = cleanTarget.replace(/[^a-z0-9]/g, '');
  const alphaMatch = districts.find((d) => {
    const alphaD = d.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    return alphaD === alphaTarget || alphaD.includes(alphaTarget) || alphaTarget.includes(alphaD);
  });
  return alphaMatch || null;
}

let statesCache: LocationItem[] | null = null;
let statesInFlight: Promise<LocationItem[]> | null = null;

const districtsCache = new Map<string, LocationItem[]>();
const districtsInFlight = new Map<string, Promise<LocationItem[]>>();

const placesCache = new Map<string, PlaceItem[]>();
const placesInFlight = new Map<string, Promise<PlaceItem[]>>();

export async function fetchLgdStates(): Promise<LocationItem[]> {
  if (statesCache && statesCache.length > 0) return statesCache;
  if (statesInFlight) return statesInFlight;

  statesInFlight = (async () => {
    try {
      const res = await fetch('/api/locations?type=lgd-states');
      if (!res.ok) throw new Error('Failed to fetch states');
      const json = await res.json();
      statesCache = json.data || [];
      return statesCache!;
    } catch {
      return [];
    } finally {
      statesInFlight = null;
    }
  })();

  return statesInFlight;
}

export async function fetchLgdDistricts(stateCode: string): Promise<LocationItem[]> {
  if (!stateCode) return [];
  if (districtsCache.has(stateCode)) return districtsCache.get(stateCode)!;
  if (districtsInFlight.has(stateCode)) return districtsInFlight.get(stateCode)!;

  const promise = (async () => {
    try {
      const res = await fetch(`/api/locations?type=lgd-districts&stateCode=${encodeURIComponent(stateCode)}`);
      if (!res.ok) throw new Error('Failed to fetch districts');
      const json = await res.json();
      const data: LocationItem[] = json.data || [];
      districtsCache.set(stateCode, data);
      return data;
    } catch {
      return [];
    } finally {
      districtsInFlight.delete(stateCode);
    }
  })();

  districtsInFlight.set(stateCode, promise);
  return promise;
}

export async function fetchDistrictPlaces(
  stateCode: string,
  districtCode: string,
  districtName: string
): Promise<PlaceItem[]> {
  if (!districtName && !districtCode) return [];
  const cacheKey = `${stateCode || '33'}_${districtCode || ''}_${districtName || ''}`.toLowerCase();
  if (placesCache.has(cacheKey)) return placesCache.get(cacheKey)!;
  if (placesInFlight.has(cacheKey)) return placesInFlight.get(cacheKey)!;

  const inFlight = (async () => {
    try {
      const res = await fetch(
        `/api/locations?type=places&stateCode=${encodeURIComponent(stateCode || '33')}&districtCode=${encodeURIComponent(
          districtCode || ''
        )}&district=${encodeURIComponent(districtName || '')}`
      );
      if (!res.ok) throw new Error('Failed to fetch district places');
      const json = await res.json();
      const data = json.data || [];
      placesCache.set(cacheKey, data);
      return data;
    } catch {
      return [];
    } finally {
      placesInFlight.delete(cacheKey);
    }
  })();

  placesInFlight.set(cacheKey, inFlight);
  return inFlight;
}

export interface ReverseGeocodeResult {
  state: string;
  district: string;
  place: string;
  taluk?: string;
  pincode?: string;
  displayName: string;
  lat: string;
  lng: string;
}

export async function reverseGeocodeGps(lat: number, lng: number): Promise<ReverseGeocodeResult | null> {
  try {
    const res = await fetch(
      `/api/locations?type=reverse-geocode&lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`
    );
    if (!res.ok) throw new Error('Failed to reverse geocode');
    const json = await res.json();
    return json.data || null;
  } catch {
    return null;
  }
}

export interface SearchLocationResult {
  place: string;
  district: string;
  state: string;
  pincode?: string;
  type?: string;
  lat?: string;
  lng?: string;
}

export async function searchLocations(query: string): Promise<SearchLocationResult[]> {
  if (!query || query.trim().length < 2) return [];
  try {
    const res = await fetch(`/api/locations?type=search&q=${encodeURIComponent(query.trim())}`);
    if (!res.ok) return [];
    const json = await res.json();
    return json.data || [];
  } catch {
    return [];
  }
}
