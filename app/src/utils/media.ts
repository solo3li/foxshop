import { API_BASE_URL } from '../services/api';

export const normalizeMediaUrl = (url?: string | null): string => {
  if (!url) return '';
  const base = API_BASE_URL.replace(/\/+$/, '');

  // Rewrite legacy cleartext MinIO URLs to the HTTPS API media proxy for Android APK compatibility
  const minioMatch = url.match(/^https?:\/\/[^/]+\/foxshop-media\/(.+)$/i);
  if (minioMatch && minioMatch[1]) {
    return `${base}/api/v1/support/media/${minioMatch[1].replace(/^\/+/, '')}`;
  }

  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }
  const path = url.startsWith('/') ? url : `/${url}`;
  return `${base}${path}`;
};
