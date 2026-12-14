import polyline from '@mapbox/polyline';

export interface LatLng {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Decodes an encoded polyline string from OSRM into an array of LatLng objects
 */
export function decodeRoutePolyline(encodedPolyline: string): LatLng[] {
  if (!encodedPolyline) return [];
  try {
    const points = polyline.decode(encodedPolyline);
    return points.map(([lat, lng]) => ({
      latitude: lat,
      longitude: lng,
    }));
  } catch (error) {
    console.warn('[navigationUtils] Failed to decode polyline:', error);
    return [];
  }
}

/**
 * Calculates initial bearing angle (0 - 360 degrees) between previous and current GPS point.
 * Used to orient the driver car/bike marker in the real driving direction.
 */
export function calculateDriverBearing(fromCoord: LatLng, toCoord: LatLng): number {
  const lat1 = Number(fromCoord?.latitude);
  const lon1 = Number(fromCoord?.longitude);
  const lat2 = Number(toCoord?.latitude);
  const lon2 = Number(toCoord?.longitude);

  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lon2)
  ) {
    return 0;
  }

  if (lat1 === lat2 && lon1 === lon2) {
    return 0;
  }

  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const deltaLambda = (lon2 - lon1) * DEG_TO_RAD;

  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);

  const theta = Math.atan2(y, x);
  return (theta * RAD_TO_DEG + 360) % 360;
}

/**
 * Calculates great-circle Haversine distance in kilometers between two GPS points.
 */
export function calculateDistanceKm(point1: LatLng, point2: LatLng): number {
  const lat1 = Number(point1?.latitude);
  const lon1 = Number(point1?.longitude);
  const lat2 = Number(point2?.latitude);
  const lon2 = Number(point2?.longitude);

  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lon2)
  ) {
    return 0;
  }

  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLon = Math.sin(dLon / 2);

  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(phi1) * Math.cos(phi2) * sinHalfLon * sinHalfLon;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));

  return EARTH_RADIUS_KM * c;
}
