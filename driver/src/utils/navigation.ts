import { Linking, Platform } from 'react-native';

export type NavigationApp = 'google' | 'waze' | 'apple';

export interface LatLngPoint {
  latitude: number;
  longitude: number;
}

/**
 * Opens turn-by-turn driving navigation straight to a single target destination.
 * Uses native turn-by-turn schemes on Android/iOS and dir_action=navigate on web fallback.
 * NOTE: Omitting `origin` in single-target navigation lets Google Maps track live device GPS
 *       and launch voice turn-by-turn driving mode on mobile apps.
 */
export function openExternalNavigation(
  latitude: number,
  longitude: number,
  label?: string,
  preferredApp: NavigationApp = 'google'
) {
  const destName = encodeURIComponent(label || 'الوجهة');

  if (preferredApp === 'waze') {
    const wazeUrl = `https://waze.com/ul?ll=${latitude},${longitude}&navigate=yes`;
    Linking.canOpenURL(wazeUrl)
      .then((supported) => {
        if (supported) {
          Linking.openURL(wazeUrl);
        } else {
          openGoogleMapsNavigate(latitude, longitude, destName);
        }
      })
      .catch(() => openGoogleMapsNavigate(latitude, longitude, destName));
    return;
  }

  if (preferredApp === 'apple' && Platform.OS === 'ios') {
    const appleUrl = `maps://?daddr=${latitude},${longitude}&dirflg=d&q=${destName}`;
    Linking.openURL(appleUrl).catch(() =>
      openGoogleMapsNavigate(latitude, longitude, destName)
    );
    return;
  }

  openGoogleMapsNavigate(latitude, longitude, destName);
}

function openGoogleMapsNavigate(latitude: number, longitude: number, _label: string) {
  const webNavUrl = `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving&dir_action=navigate`;

  if (Platform.OS === 'android') {
    // True turn-by-turn voice driving mode on Android Google Maps app
    const nativeUrl = `google.navigation:q=${latitude},${longitude}&mode=d`;
    Linking.openURL(nativeUrl).catch(() => {
      Linking.openURL(webNavUrl).catch(() => {});
    });
    return;
  }

  if (Platform.OS === 'ios') {
    // Launch Google Maps app directly in driving mode if installed, fallback to web URL
    const iosGoogleUrl = `comgooglemaps://?daddr=${latitude},${longitude}&directionsmode=driving`;
    Linking.canOpenURL(iosGoogleUrl)
      .then((supported) => {
        Linking.openURL(supported ? iosGoogleUrl : webNavUrl).catch(() => {});
      })
      .catch(() => {
        Linking.openURL(webNavUrl).catch(() => {});
      });
    return;
  }

  Linking.openURL(webNavUrl).catch(() => {});
}

/**
 * Opens a multi-stop route preview in Google Maps (e.g., driver -> store -> customer).
 * Does NOT set dir_action=navigate because waypoints cause Google Maps to show overview.
 */
export function openFullRoutePreview(params: {
  origin?: LatLngPoint | null;
  waypoint?: LatLngPoint | null;
  destination: LatLngPoint;
}) {
  const q: string[] = ['api=1', 'travelmode=driving'];
  if (params.origin && Number.isFinite(params.origin.latitude) && Number.isFinite(params.origin.longitude)) {
    q.push(`origin=${params.origin.latitude},${params.origin.longitude}`);
  }
  if (params.waypoint && Number.isFinite(params.waypoint.latitude) && Number.isFinite(params.waypoint.longitude)) {
    q.push(`waypoints=${params.waypoint.latitude},${params.waypoint.longitude}`);
  }
  q.push(`destination=${params.destination.latitude},${params.destination.longitude}`);
  const url = `https://www.google.com/maps/dir/?${q.join('&')}`;
  Linking.openURL(url).catch(() => {});
}
