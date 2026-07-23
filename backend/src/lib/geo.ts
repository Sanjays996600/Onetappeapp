// ============================================================================
// Geo helpers — distance and ETA math for worker assignment & live tracking.
// ============================================================================

/**
 * Haversine distance between two lat/lng points, in kilometres.
 * Used to (a) shortlist workers within the 5 km radius and (b) show the
 * customer a live distance while the worker is en route.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371; // Earth radius, km
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Rough travel-time estimate in minutes assuming ~20 km/h average urban
 * two-wheeler speed. Good enough for the tracking screen; replace with a
 * routing API (Google Directions / OSRM) for turn-by-turn accuracy.
 */
export function estimateEtaMinutes(distanceKm: number): number {
  const AVG_SPEED_KMH = 20;
  return Math.max(1, Math.round((distanceKm / AVG_SPEED_KMH) * 60));
}
