import { AppState, Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { api } from './api';
import { calculateDistanceKm, LatLng } from '../utils/navigationUtils';

export const LOCATION_TASK_NAME = 'BACKGROUND_DRIVER_LOCATION_TASK';

const MIN_BG_GPS_INTERVAL_MS = 5000;
const IDLE_BG_GPS_INTERVAL_MS = 15000;
const MIN_BG_MOVEMENT_METERS = 15;

let lastBgSentAt = 0;
let lastBgCoords: LatLng | null = null;

// Register background location task
if (Platform.OS !== 'web' && typeof TaskManager.defineTask === 'function') {
  TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }: any) => {
    if (error) {
      console.warn('[locationService] Background location task error:', error);
      return;
    }

    // Foreground tracking is handled by shiftStore/map watcher; skip background task while active
    if (AppState.currentState === 'active') {
      return;
    }

    if (data) {
      const { locations } = data;
      if (locations && locations.length > 0) {
        const loc = locations[locations.length - 1];
        const lat = Number(loc.coords.latitude.toFixed(6));
        const lng = Number(loc.coords.longitude.toFixed(6));
        const heading = loc.coords.heading != null ? Number(loc.coords.heading.toFixed(1)) : 0;
        const speed = loc.coords.speed != null ? Number(loc.coords.speed.toFixed(1)) : 0;

        const now = Date.now();
        const elapsedMs = now - lastBgSentAt;
        if (elapsedMs < MIN_BG_GPS_INTERVAL_MS) {
          return;
        }

        if (lastBgCoords) {
          const movedMeters = calculateDistanceKm(lastBgCoords, { latitude: lat, longitude: lng }) * 1000;
          if (movedMeters < MIN_BG_MOVEMENT_METERS && elapsedMs < IDLE_BG_GPS_INTERVAL_MS) {
            return;
          }
        }

        lastBgSentAt = now;
        lastBgCoords = { latitude: lat, longitude: lng };

        try {
          await api.post('/api/v1/driver/gps/', {
            latitude: lat,
            longitude: lng,
            heading,
            speed,
          });
        } catch {
          // Ignore transient background network errors
        }
      }
    }
  });
}

export async function requestLocationPermissions(): Promise<boolean> {
  try {
    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== 'granted') {
      return false;
    }
    const bg = await Location.requestBackgroundPermissionsAsync();
    return bg.status === 'granted';
  } catch (e) {
    console.warn('[locationService] Permission request failed:', e);
    return false;
  }
}

export async function startBackgroundLocationTracking(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  // Android 14+ throws ForegroundServiceStartNotAllowedException if FGS starts while not active
  if (Platform.OS === 'android' && AppState.currentState !== 'active') {
    return false;
  }
  try {
    const hasPermission = await requestLocationPermissions();
    if (!hasPermission) {
      console.warn('[locationService] Background location permission denied');
      return false;
    }

    const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME).catch(() => false);
    if (alreadyStarted) {
      return true;
    }

    await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
      accuracy: Location.Accuracy.High,
      distanceInterval: 10, // 10 meters filter for battery-efficient real-time tracking
      timeInterval: 5000,   // 5 seconds
      deferredUpdatesInterval: 5000,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'ناولني كابتن — متصل وبانتظار الطلبات',
        notificationBody: 'التطبيق يعمل في الخلفية لاستقبال الطلبات والمرتجعات وتحديث موقعك',
        notificationColor: '#D70F64',
      },
    });
    return true;
  } catch (e) {
    console.warn('[locationService] Failed to start location updates:', e);
    return false;
  }
}

export async function stopBackgroundLocationTracking(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (typeof Location.stopLocationUpdatesAsync === 'function') {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
    }
  } catch (e) {
    console.warn('[locationService] Failed to stop location updates:', e);
  }
}
