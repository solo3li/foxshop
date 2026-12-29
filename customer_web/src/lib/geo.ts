import type { DeliveryZone } from '@/types/models';

export function getZoneCenter(zone: DeliveryZone): { lat: number; lng: number } | null {
  if (
    zone.center &&
    Number.isFinite(Number(zone.center.latitude)) &&
    Number.isFinite(Number(zone.center.longitude))
  ) {
    return { lat: Number(zone.center.latitude), lng: Number(zone.center.longitude) };
  }
  const poly = zone.polygon_coordinates;
  if (Array.isArray(poly) && poly.length >= 3) {
    let sumLat = 0;
    let sumLng = 0;
    let count = 0;
    for (const pt of poly) {
      if (Array.isArray(pt) && pt.length >= 2) {
        const a = Number(pt[0]);
        const b = Number(pt[1]);
        if (Number.isFinite(a) && Number.isFinite(b)) {
          sumLat += a;
          sumLng += b;
          count += 1;
        }
      }
    }
    if (count > 0) return { lat: sumLat / count, lng: sumLng / count };
  }
  return null;
}

export function isPointInPolygon(
  lat: number,
  lng: number,
  polygon: Array<[number, number]>
): boolean {
  if (!polygon || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = Number(polygon[i][0]);
    const yi = Number(polygon[i][1]);
    const xj = Number(polygon[j][0]);
    const yj = Number(polygon[j][1]);
    const intersect =
      yi > lng !== yj > lng && lat < ((xj - xi) * (lng - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findZoneForPoint(
  lat: number,
  lng: number,
  zones: DeliveryZone[]
): DeliveryZone | null {
  for (const z of zones) {
    if (
      Array.isArray(z.polygon_coordinates) &&
      z.polygon_coordinates.length >= 3 &&
      isPointInPolygon(lat, lng, z.polygon_coordinates)
    ) {
      return z;
    }
  }
  return null;
}
