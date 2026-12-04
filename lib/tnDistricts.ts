export const TN_DISTRICT_ZONE_MAP: Record<string, string> = {
  TENKASI: 'Southern Region',
  TIRUNELVELI: 'Southern Region',
  THOOTHUKKUDI: 'Southern Region',
  THOOTHUKUDI: 'Southern Region',
  TUTICORIN: 'Southern Region',
  KANNIYAKUMARI: 'Southern Region',
  KANYAKUMARI: 'Southern Region',
  MADURAI: 'Southern Region',
  VIRUDHUNAGAR: 'Southern Region',
  RAMANATHAPURAM: 'Southern Region',
  THENI: 'Southern Region',
  DINDIGUL: 'Southern Region',
  SIVAGANGAI: 'Southern Region',
  SIVAGANGA: 'Southern Region',
  COIMBATORE: 'Western Region',
  TIRUPPUR: 'Western Region',
  TIRUPUR: 'Western Region',
  ERODE: 'Western Region',
  'THE-NILGIRIS': 'Western Region',
  NILGIRIS: 'Western Region',
  SALEM: 'Western Region',
  NAMAKKAL: 'Western Region',
  DHARMAPURI: 'Western Region',
  KRISHNAGIRI: 'Western Region',
  THANJAVUR: 'Cauvery Delta',
  THIRUVARUR: 'Cauvery Delta',
  TIRUVARUR: 'Cauvery Delta',
  NAGAPATTINAM: 'Cauvery Delta',
  MAYILADUTHURAI: 'Cauvery Delta',
  TIRUCHIRAPPALLI: 'Cauvery Delta',
  TRICHY: 'Cauvery Delta',
  PUDUKKOTTAI: 'Cauvery Delta',
  KARUR: 'Cauvery Delta',
  PERAMBALUR: 'Cauvery Delta',
  ARIYALUR: 'Cauvery Delta',
  CHENNAI: 'Northern Region',
  CHENGALPATTU: 'Northern Region',
  KANCHIPURAM: 'Northern Region',
  THIRUVALLUR: 'Northern Region',
  TIRUVALLUR: 'Northern Region',
  VELLORE: 'Northern Region',
  RANIPET: 'Northern Region',
  RANIPPETTAI: 'Northern Region',
  TIRUPATTUR: 'Northern Region',
  TIRUPPATTUR: 'Northern Region',
  TIRUVANNAMALAI: 'Northern Region',
  VILLUPURAM: 'Northern Region',
  CUDDALORE: 'Northern Region',
  KALLAKURICHI: 'Northern Region',
  KALLAKKURICHI: 'Northern Region',
};

/**
 * Resolves the Tamil Nadu agro-climatic region for a given district name.
 */
export function resolveRegion(districtName?: string, fallbackRegion?: string): string {
  if (districtName) {
    const key = districtName.trim().toUpperCase().replace(/\s+/g, '-');
    if (TN_DISTRICT_ZONE_MAP[key]) return TN_DISTRICT_ZONE_MAP[key];
    const plainKey = key.replace(/[^A-Z]/g, '');
    for (const [k, v] of Object.entries(TN_DISTRICT_ZONE_MAP)) {
      if (k.replace(/[^A-Z]/g, '') === plainKey) return v;
    }
  }
  if (fallbackRegion) {
    if (/madurai/i.test(fallbackRegion)) return 'Southern Region';
    if (/coimbatore/i.test(fallbackRegion)) return 'Western Region';
    if (/trichy/i.test(fallbackRegion)) return 'Cauvery Delta';
    if (/chennai/i.test(fallbackRegion)) return 'Northern Region';
  }
  return fallbackRegion || 'Other';
}
