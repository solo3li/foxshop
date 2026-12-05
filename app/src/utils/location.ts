import { Platform } from 'react-native';
import * as Location from 'expo-location';

export interface SimpleCoords {
  latitude: number;
  longitude: number;
}

/**
 * Cross-platform GPS helper: uses Expo Location on iOS/Android and navigator.geolocation on Web.
 */
export async function getCurrentCoordinates(timeoutMs = 8000): Promise<SimpleCoords | null> {
  if (Platform.OS === 'web') {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return null;
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: timeoutMs }
      );
    });
  }

  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;

    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
    };
  } catch {
    return null;
  }
}
