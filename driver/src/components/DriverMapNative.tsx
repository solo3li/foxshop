import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  Map,
  Camera,
  GeoJSONSource,
  Layer,
  Marker,
  type CameraRef,
} from '@maplibre/maplibre-react-native';
import { Colors, Fonts } from '../constants/theme';
import { getMartinStyleUrl, getOsmTileUrl, useLiveMapConfig, type LiveMapConfig } from '../utils/leafletLoader';
import type { SettlementMapStop } from './DriverMap';
import {
  ScooterPinSvg,
  TeamScooterPin,
  SlimPin,
  RouteArrowPin,
  computeRouteArrows,
  computeLeadAndTailLines,
} from './MapLibreMarkers';

export interface DriverMapNativeProps {
  isDark: boolean;
  cameraMode: 'overview' | 'driving' | 'free';
  cameraToggleSeq: number;
  hasActiveTrip: boolean;
  onUserPan?: () => void;
  driverLocation?: { latitude: number; longitude: number; heading?: number; speed?: number } | null;
  restaurantLocation?: { latitude: number; longitude: number } | null;
  restaurantName?: string;
  customerLocation?: { latitude: number; longitude: number } | null;
  customerName?: string;
  destinationLocation?: { latitude: number; longitude: number } | null;
  destinationName?: string;
  destinationType?: 'RESTAURANT' | 'CUSTOMER';
  settlementStops?: SettlementMapStop[];
  teamMembers?: Array<{ id: string; name: string; role: 'LEADER' | 'ASSISTANT'; latitude: number; longitude: number; heading?: number; speed?: number }>;
  coveredCoords: [number, number][];
  remainingCoords: [number, number][];
}

function buildMapStyle(isDark: boolean, tileUrl: string, provider: 'OSM' | 'GOOGLE', cfg?: LiveMapConfig, onTrip: boolean = false) {
  if (provider !== 'GOOGLE') {
    return getMartinStyleUrl(isDark ? 'dark' : 'light', cfg, onTrip);
  }

  return {
    version: 8 as const,
    sources: {
      basemap: {
        type: 'raster' as const,
        tiles: [tileUrl],
        tileSize: 256,
      },
    },
    layers: [
      {
        id: 'basemap-tiles',
        type: 'raster' as const,
        source: 'basemap',
        minzoom: 0,
        maxzoom: 19,
      },
    ],
  };
}

function toLineStringGeoJson(coords: [number, number][]) {
  return {
    type: 'FeatureCollection' as const,
    features:
      coords.length >= 2
        ? [
            {
              type: 'Feature' as const,
              properties: {},
              geometry: {
                type: 'LineString' as const,
                coordinates: coords.map(([lat, lng]) => [lng, lat]),
              },
            },
          ]
        : [],
  };
}

function getBoundsFromLatLngs(pts: [number, number][]): [number, number, number, number] {
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lat, lng] of pts) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return [minLng, minLat, maxLng, maxLat];
}

export const DriverMapNative: React.FC<DriverMapNativeProps> = React.memo(({
  isDark,
  cameraMode,
  cameraToggleSeq,
  hasActiveTrip,
  onUserPan,
  driverLocation,
  restaurantLocation,
  restaurantName,
  customerLocation,
  customerName,
  destinationLocation,
  destinationName,
  destinationType = 'CUSTOMER',
  settlementStops = [],
  teamMembers = [],
  coveredCoords,
  remainingCoords,
}) => {
  const colors = isDark ? Colors.dark : Colors.light;
  const cameraRef = useRef<CameraRef>(null);
  const liveMapConfig = useLiveMapConfig();
  // Keep a single persistent mapStyle across active/idle trip transitions so vector tiles NEVER tear down or flash
  const mapStyle = useMemo(
    () =>
      buildMapStyle(
        isDark,
        getOsmTileUrl(liveMapConfig),
        liveMapConfig.effective_map_tiles_provider,
        liveMapConfig,
        false,
      ),
    [isDark, liveMapConfig.effective_map_tiles_provider, liveMapConfig.map_config_version],
  );

  const hasFittedRef = useRef(false);
  const hasFittedRouteRef = useRef(false);
  const lastFitSigRef = useRef('');
  const lastToggleSeqRef = useRef(0);
  const cameraModeRef = useRef(cameraMode);
  cameraModeRef.current = cameraMode;
  const lastFollowedCoordRef = useRef<[number, number] | null>(null);
  const [selectedStop, setSelectedStop] = useState<SettlementMapStop | null>(null);

  const restPin = restaurantLocation || (destinationType === 'RESTAURANT' ? destinationLocation : null);
  const custPin = customerLocation || (destinationType === 'CUSTOMER' ? destinationLocation : null);

  const targetPt = useMemo<[number, number] | null>(() => {
    if (settlementStops && settlementStops.length > 0) {
      const lastStop = [...settlementStops].reverse().find((s) => !s.settled && s.latitude && s.longitude);
      if (lastStop && lastStop.latitude && lastStop.longitude) {
        return [Number(lastStop.latitude), Number(lastStop.longitude)];
      }
    }
    if (destinationType === 'RESTAURANT') {
      return restPin?.latitude && restPin?.longitude ? [restPin.latitude, restPin.longitude] : null;
    }
    if (custPin?.latitude && custPin?.longitude) {
      return [custPin.latitude, custPin.longitude];
    }
    if (restPin?.latitude && restPin?.longitude) {
      return [restPin.latitude, restPin.longitude];
    }
    return null;
  }, [settlementStops, destinationType, restPin, custPin]);

  const { leadCoords, tailCoords } = useMemo(
    () =>
      hasActiveTrip
        ? computeLeadAndTailLines(driverLocation, remainingCoords, targetPt)
        : { leadCoords: [] as [number, number][], tailCoords: [] as [number, number][] },
    [hasActiveTrip, driverLocation, remainingCoords, targetPt]
  );

  const routeArrows = useMemo(
    () => (hasActiveTrip ? computeRouteArrows(remainingCoords) : []),
    [hasActiveTrip, remainingCoords]
  );

  const coveredGeoJson = useMemo(
    () => toLineStringGeoJson(hasActiveTrip ? coveredCoords : []),
    [hasActiveTrip, coveredCoords]
  );
  const remainingGeoJson = useMemo(
    () => toLineStringGeoJson(hasActiveTrip ? remainingCoords : []),
    [hasActiveTrip, remainingCoords]
  );
  const leadGeoJson = useMemo(() => toLineStringGeoJson(leadCoords), [leadCoords]);
  const tailGeoJson = useMemo(() => toLineStringGeoJson(tailCoords), [tailCoords]);

  const driverLngLat = useMemo<[number, number] | null>(() => {
    if (!driverLocation?.latitude || !driverLocation?.longitude) return null;
    return [driverLocation.longitude, driverLocation.latitude];
  }, [driverLocation?.latitude, driverLocation?.longitude]);

  const allPtsLatLng = useMemo<[number, number][]>(() => {
    const pts: [number, number][] = [];
    if (driverLocation?.latitude && driverLocation?.longitude) {
      pts.push([driverLocation.latitude, driverLocation.longitude]);
    }
    if (hasActiveTrip && restPin?.latitude && restPin?.longitude) {
      pts.push([restPin.latitude, restPin.longitude]);
    }
    if (hasActiveTrip && custPin?.latitude && custPin?.longitude) {
      pts.push([custPin.latitude, custPin.longitude]);
    }
    for (const st of settlementStops) {
      if (st.latitude && st.longitude) pts.push([Number(st.latitude), Number(st.longitude)]);
    }
    if (hasActiveTrip) {
      if (coveredCoords.length > 1) pts.push(...coveredCoords);
      if (remainingCoords.length > 1) pts.push(...remainingCoords);
    }
    return pts;
  }, [driverLocation, hasActiveTrip, restPin, custPin, settlementStops, coveredCoords, remainingCoords]);

  // Keep latest geometry in refs so camera effects do not re-trigger on every GPS tick
  const allPtsRef = useRef(allPtsLatLng);
  allPtsRef.current = allPtsLatLng;
  const driverLngLatRef = useRef(driverLngLat);
  driverLngLatRef.current = driverLngLat;

  const hasDriverFix = Boolean(driverLocation?.latitude && driverLocation?.longitude);
  const hasRouteNow = Boolean(hasActiveTrip && (remainingCoords.length > 1 || coveredCoords.length > 1));
  const routeEndPt = remainingCoords.length > 0
    ? remainingCoords[remainingCoords.length - 1]
    : coveredCoords.length > 0
      ? coveredCoords[coveredCoords.length - 1]
      : null;
  const routeTailKey = routeEndPt ? `${routeEndPt[0].toFixed(5)},${routeEndPt[1].toFixed(5)}` : '';
  const stopsSig = useMemo(
    () =>
      settlementStops
        .map((s) => `${s.restaurant_id}:${s.stop_order}:${s.settled ? 1 : 0}`)
        .join('|'),
    [settlementStops]
  );
  const pinsSig = `${restPin?.latitude?.toFixed(5) ?? ''},${restPin?.longitude?.toFixed(5) ?? ''}|${custPin?.latitude?.toFixed(5) ?? ''},${custPin?.longitude?.toFixed(5) ?? ''}`;

  // Initial & trip/stops/route-change fitBounds (never re-fires on routine GPS ticks)
  useEffect(() => {
    if (!cameraRef.current) return;
    if (!hasActiveTrip) {
      hasFittedRouteRef.current = false;
      lastFitSigRef.current = '';
    }

    const activeFitSig = hasActiveTrip
      ? `${hasRouteNow ? 1 : 0}|${routeTailKey}|${stopsSig}|${pinsSig}`
      : '';
    const structureChanged = Boolean(activeFitSig && activeFitSig !== lastFitSigRef.current);
    const pts = allPtsRef.current;
    const isOverview = cameraModeRef.current === 'overview';

    if (
      !hasFittedRef.current ||
      (isOverview && ((hasRouteNow && !hasFittedRouteRef.current) || structureChanged))
    ) {
      if (pts.length > 1) {
        cameraRef.current.fitBounds(getBoundsFromLatLngs(pts), {
          padding: { top: 55, bottom: 55, left: 55, right: 55 },
          duration: 500,
        });
        hasFittedRef.current = true;
        if (hasRouteNow) hasFittedRouteRef.current = true;
        if (activeFitSig) lastFitSigRef.current = activeFitSig;
      } else if (pts.length === 1 && !hasFittedRef.current) {
        cameraRef.current.easeTo({
          center: [pts[0][1], pts[0][0]],
          zoom: 15,
          duration: 450,
        });
        hasFittedRef.current = true;
      }
    }
  }, [hasActiveTrip, hasDriverFix, hasRouteNow, routeTailKey, stopsSig, pinsSig]);

  // Driving auto-follow when cameraMode === 'driving'
  useEffect(() => {
    if (cameraMode !== 'driving') {
      lastFollowedCoordRef.current = null;
      return;
    }
    if (!cameraRef.current || !driverLngLat) return;
    const prevFollowed = lastFollowedCoordRef.current;
    if (
      prevFollowed &&
      Math.abs(prevFollowed[0] - driverLngLat[0]) < 0.00003 &&
      Math.abs(prevFollowed[1] - driverLngLat[1]) < 0.00003
    ) {
      return;
    }
    lastFollowedCoordRef.current = driverLngLat;
    cameraRef.current.easeTo({
      center: driverLngLat,
      zoom: 17,
      duration: 500,
    });
  }, [cameraMode, driverLngLat]);

  // Explicit camera toggle button press (Overview <-> Driving)
  useEffect(() => {
    if (cameraToggleSeq === lastToggleSeqRef.current) return;
    lastToggleSeqRef.current = cameraToggleSeq;
    if (!cameraRef.current) return;

    const currentDriver = driverLngLatRef.current;
    const currentPts = allPtsRef.current;

    if (cameraMode === 'driving' && currentDriver) {
      cameraRef.current.easeTo({
        center: currentDriver,
        zoom: 17,
        duration: 500,
      });
    } else if (currentPts.length > 1) {
      cameraRef.current.fitBounds(getBoundsFromLatLngs(currentPts), {
        padding: { top: 55, bottom: 55, left: 55, right: 55 },
        duration: 550,
      });
    } else if (currentDriver) {
      cameraRef.current.easeTo({
        center: currentDriver,
        zoom: 14,
        duration: 450,
      });
    }
  }, [cameraToggleSeq, cameraMode]);

  const initialCenter: [number, number] = driverLngLat || [31.2357, 30.0444];
  const isMoving = (driverLocation?.speed || 0) > 0.5;

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#0B1120' : colors.background }]}>
      <Map
        style={styles.map}
        mapStyle={mapStyle}
        attribution={false}
        logo={false}
        onPress={() => setSelectedStop(null)}
        onRegionWillChange={(e: any) => {
          const isUser = Boolean(
            e?.nativeEvent?.userInteraction ??
              e?.properties?.isUserInteraction ??
              e?.userInteraction
          );
          if (isUser) {
            onUserPan?.();
          }
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: initialCenter,
            zoom: 15,
          }}
        />

        <GeoJSONSource id="drv-covered-src" data={coveredGeoJson}>
          <Layer
            id="drv-covered-layer"
            type="line"
            paint={{
              'line-color': '#10B981',
              'line-width': 3.5,
              'line-opacity': 0.9,
              'line-dasharray': [5, 5],
            }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="drv-lead-src" data={leadGeoJson}>
          <Layer
            id="drv-lead-layer"
            type="line"
            paint={{
              'line-color': '#38BDF8',
              'line-width': 3.5,
              'line-opacity': 0.65,
              'line-dasharray': [4, 8],
            }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="drv-tail-src" data={tailGeoJson}>
          <Layer
            id="drv-tail-layer"
            type="line"
            paint={{
              'line-color': '#38BDF8',
              'line-width': 3.5,
              'line-opacity': 0.65,
              'line-dasharray': [4, 8],
            }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="drv-glow-src" data={remainingGeoJson}>
          <Layer
            id="drv-glow-layer"
            type="line"
            paint={{
              'line-color': '#EA580C',
              'line-width': 8,
              'line-opacity': isDark ? 0.28 : 0.2,
            }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="drv-route-src" data={remainingGeoJson}>
          <Layer
            id="drv-route-layer"
            type="line"
            paint={{
              'line-color': '#D70F64',
              'line-width': 4,
              'line-opacity': 0.95,
            }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          />
        </GeoJSONSource>

        {routeArrows.map((a) => (
          <Marker
            key={a.id}
            id={a.id}
            lngLat={[a.lng, a.lat]}
            anchor="center"
          >
            <RouteArrowPin deg={a.deg} isDark={isDark} />
          </Marker>
        ))}

        {hasActiveTrip && restPin?.latitude && restPin?.longitude ? (
          <Marker
            id="drv-pin-restaurant"
            lngLat={[restPin.longitude, restPin.latitude]}
            anchor="bottom"
          >
            <SlimPin
              color="#D70F64"
              label={restaurantName || destinationName || 'المتجر'}
              kind="restaurant"
              isDark={isDark}
            />
          </Marker>
        ) : null}

        {hasActiveTrip && custPin?.latitude && custPin?.longitude ? (
          <Marker
            id="drv-pin-customer"
            lngLat={[custPin.longitude, custPin.latitude]}
            anchor="bottom"
          >
            <SlimPin
              color="#10B981"
              label={customerName || destinationName || 'العميل'}
              kind="customer"
              isDark={isDark}
            />
          </Marker>
        ) : null}

        {settlementStops.map((stop) =>
          stop.latitude && stop.longitude ? (
            <Marker
              key={`settlement-stop-${stop.restaurant_id}-${stop.stop_order}`}
              id={`settlement-stop-${stop.restaurant_id}-${stop.stop_order}`}
              lngLat={[Number(stop.longitude), Number(stop.latitude)]}
              anchor="bottom"
              onPress={() => setSelectedStop(stop)}
            >
              <View style={styles.stopPinWrap}>
                <View
                  style={[
                    styles.stopCircle,
                    { backgroundColor: stop.settled ? '#10B981' : '#EA580C' },
                  ]}
                >
                  {stop.settled ? (
                    <Svg width={9} height={9} viewBox="0 0 12 12">
                      <Path
                        d="M2.2 6.2 L5 9 L9.8 3.2"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </Svg>
                  ) : (
                    <Text style={styles.stopNum}>{stop.stop_order}</Text>
                  )}
                </View>
                <View
                  style={[
                    styles.stopStem,
                    { backgroundColor: stop.settled ? '#10B981' : '#EA580C' },
                  ]}
                />
              </View>
            </Marker>
          ) : null
        )}

        {teamMembers.map((tm) =>
          tm.latitude && tm.longitude ? (
            <Marker
              key={`team-member-${tm.id}`}
              id={`team-member-${tm.id}`}
              lngLat={[Number(tm.longitude), Number(tm.latitude)]}
              anchor="center"
            >
              <TeamScooterPin
                name={tm.name}
                role={tm.role}
                headingDeg={tm.heading || 0}
                isMoving={Number(tm.speed || 0) > 0.5}
                idPrefix={`tm_${tm.id}`}
              />
            </Marker>
          ) : null
        )}

        {driverLngLat ? (
          <Marker
            id="drv-pin-scooter"
            lngLat={driverLngLat}
            anchor="center"
          >
            <ScooterPinSvg
              headingDeg={driverLocation?.heading || 0}
              isMoving={isMoving}
              idPrefix="drv_primary"
            />
          </Marker>
        ) : null}
      </Map>

      {selectedStop ? (
        <View
          style={[
            styles.stopPopup,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              shadowColor: colors.shadow,
            },
          ]}
        >
          <Text style={[styles.stopPopupTitle, { color: colors.text }]}>
            {selectedStop.restaurant_name}
          </Text>
          <Text style={[styles.stopPopupAmount, { color: colors.secondary }]}>
            {Math.round(selectedStop.total_goods_amount)} ج.م
          </Text>
        </View>
      ) : null}
    </View>
  );
});
DriverMapNative.displayName = 'DriverMapNative';

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%', height: '100%' },
  map: { flex: 1, width: '100%', height: '100%' },
  stopPinWrap: { width: 20, height: 26, alignItems: 'center', justifyContent: 'flex-end' },
  stopCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopNum: {
    color: '#FFFFFF',
    fontSize: 9,
    fontFamily: Fonts.extraBold,
    lineHeight: 11,
  },
  stopStem: { width: 1.5, height: 9, borderRadius: 1 },
  stopPopup: {
    position: 'absolute',
    top: 88,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 6,
  },
  stopPopupTitle: {
    fontSize: 12,
    fontFamily: Fonts.bold,
  },
  stopPopupAmount: {
    fontSize: 12,
    fontFamily: Fonts.extraBold,
    marginTop: 2,
  },
});
