import { getPublicApiBaseUrl } from './config';

export function normalizeMediaUrl(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  let cleaned = url.trim();
  if (!cleaned) return '';

  // Fix backend double-encoded media proxy paths
  if (cleaned.includes('/media/http%3A/') || cleaned.includes('/media/https%3A/')) {
    const parts = cleaned.split('/media/');
    if (parts[1]) {
      const decoded = decodeURIComponent(parts[1]);
      cleaned = decoded.replace('https:/images', 'https://images').replace('http:/', 'http://');
    }
  } else if (cleaned.includes('/media/http:/') || cleaned.includes('/media/https:/')) {
    const parts = cleaned.split('/media/');
    if (parts[1]) {
      cleaned = parts[1].replace('https:/', 'https://').replace('http:/', 'http://');
    }
  }

  if (cleaned.startsWith('data:') || cleaned.startsWith('blob:')) return cleaned;

  // Replace internal Docker or loopback hostnames with public browser origin
  if (
    cleaned.includes('http://minio:9000') ||
    cleaned.includes('http://web:8000') ||
    cleaned.includes('http://127.0.0.1:8180') ||
    cleaned.includes('http://localhost:8180') ||
    cleaned.includes('http://127.0.0.1:8000') ||
    cleaned.includes('http://localhost:8000')
  ) {
    const base = getPublicApiBaseUrl();
    cleaned = cleaned
      .replace('http://minio:9000/foxshop-media', 'http://169.58.32.179:9120/foxshop-media')
      .replace('http://web:8000', base)
      .replace('http://127.0.0.1:8180', base)
      .replace('http://localhost:8180', base)
      .replace('http://127.0.0.1:8000', base)
      .replace('http://localhost:8000', base);
  }

  if (cleaned.startsWith('/')) {
    cleaned = `${getPublicApiBaseUrl()}${cleaned}`;
  }

  // Prefer compact q:72 WebP from imgproxy (smallest & fastest on mobile)
  if (cleaned.includes('/imgproxy/')) {
    cleaned = cleaned.replace('/q:75/', '/q:72/').replace('/q:80/', '/q:72/');
  }
  return cleaned;
}

export function sanitizeImageUrl(url?: string | null): string | null {
  const n = normalizeMediaUrl(url);
  return n || null;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function buildExternalGoogleMapsUrl(params: {
  origin?: { lat: number; lng: number } | null;
  destination?: { lat: number; lng: number } | null;
  waypoints?: Array<{ lat: number; lng: number }>;
}): string {
  const { origin, destination, waypoints } = params;
  if (!destination) return 'https://www.google.com/maps';
  const base = 'https://www.google.com/maps/dir/?api=1';
  const qs = new URLSearchParams();
  if (origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng)) {
    qs.set('origin', `${origin.lat},${origin.lng}`);
  }
  qs.set('destination', `${destination.lat},${destination.lng}`);
  if (waypoints && waypoints.length > 0) {
    qs.set(
      'waypoints',
      waypoints.map((w) => `${w.lat},${w.lng}`).join('|')
    );
  }
  qs.set('travelmode', 'driving');
  return `${base}&${qs.toString()}`;
}
