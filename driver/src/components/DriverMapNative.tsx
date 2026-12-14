import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import {
  Map,
  Camera,
  GeoJSONSource,
  Layer,
  ViewAnnotation,
  type CameraRef,
} from '@maplibre/maplibre-react-native';
import { API_BASE_URL } from '../services/api';
import type { SettlementMapStop } from './DriverMap';
import {
  ScooterPinSvg,
  SlimPin,
  RouteArrowPin,
  computeRouteArrows,
  computeLeadAndTailLines,
} from './MapLibreMarkers';

interface DriverMapNativeProps {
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
  teamMembers?: Array<{ id: string; name: string; role: 'LEADER' | 'ASSISTANT'; latitude: number; longitude: number }>;
  coveredCoords: [number, number][];
  remainingCoords: [number, number][];
}

function buildOsmStyle() {
  const tileUrl = `${API_BASE_URL.replace(/\/$/, '')}/api/v1/auth/tiles/{z}/{x}/{y}.png`;
  return {
    version: 8 as const,
    sources: {
      osm: {
        type: 'raster' as const,
        tiles: [tileUrl],
        tileSize: 256,
      },
    },
    layers: [
      {
        id: 'osm-tiles',
        type: 'raster' as const,
        source: 'osm',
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

export const DriverMapNative: React.FC<DriverMapNativeProps> = ({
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
  const cameraRef = useRef<CameraRef>(null);
  const mapStyle = useMemo(() => buildOsmStyle(), []);

  const hasFittedRef = useRef(false);
  const hasFittedRouteRef = useRef(false);
  const lastRemKeyRef = useRef('');
  const lastToggleSeqRef = useRef(0);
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

  // Initial & route-change fitBounds (mirrors Leaflet __updateDriverMap exactly)
  useEffect(() => {
    if (!cameraRef.current) return;
    if (!hasActiveTrip) {
      hasFittedRouteRef.current = false;
      lastRemKeyRef.current = '';
    }
    const remKey =
      settlementStops.length > 0 && remainingCoords.length > 0
        ? `${remainingCoords.length}:${remainingCoords[0][0]},${remainingCoords[remainingCoords.length - 1][0]}`
        : '';
    const routeChanged = !!(remKey && remKey !== lastRemKeyRef.current);
    const hasRouteNow = !!(hasActiveTrip && (remainingCoords.length > 1 || coveredCoords.length > 1));

    if (!hasFittedRef.current || (hasRouteNow && !hasFittedRouteRef.current) || routeChanged) {
      if (allPtsLatLng.length > 1) {
        cameraRef.current.fitBounds(getBoundsFromLatLngs(allPtsLatLng), {
          padding: { top: 55, bottom: 55, left: 55, right: 55 },
          duration: 500,
        });
        hasFittedRef.current = true;
        if (hasRouteNow) hasFittedRouteRef.current = true;
        if (remKey) lastRemKeyRef.current = remKey;
      } else if (allPtsLatLng.length === 1 && !hasFittedRef.current) {
        cameraRef.current.easeTo({
          center: [allPtsLatLng[0][1], allPtsLatLng[0][0]],
          zoom: 15,
          duration: 450,
        });
        hasFittedRef.current = true;
      }
    }
  }, [hasActiveTrip, settlementStops.length, remainingCoords, coveredCoords, allPtsLatLng]);

  // Driving auto-follow when cameraMode === 'driving'
  useEffect(() => {
    if (!cameraRef.current || cameraMode !== 'driving' || !driverLngLat) return;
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

    if (cameraMode === 'driving' && driverLngLat) {
      cameraRef.current.easeTo({
        center: driverLngLat,
        zoom: 17,
        duration: 500,
      });
    } else if (allPtsLatLng.length > 1) {
      cameraRef.current.fitBounds(getBoundsFromLatLngs(allPtsLatLng), {
        padding: { top: 55, bottom: 55, left: 55, right: 55 },
        duration: 550,
      });
    } else if (driverLngLat) {
      cameraRef.current.easeTo({
        center: driverLngLat,
        zoom: 14,
        duration: 450,
      });
    }
  }, [cameraToggleSeq, cameraMode, driverLngLat, allPtsLatLng]);

  const initialCenter: [number, number] = driverLngLat || [31.2357, 30.0444];
  const isMoving = (driverLocation?.speed || 0) > 0.5;

  return (
    <View style={styles.container}>
      <Map
        style={styles.map}
        mapStyle={mapStyle}
        attribution={false}
        logo={false}
        onPress={() => setSelectedStop(null)}
        onRegionWillChange={(e: any) => {
          if (e?.nativeEvent?.userInteraction || e?.userInteraction) {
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
              'line-opacity': 0.2,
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
          <ViewAnnotation
            key={a.id}
            id={a.id}
            lngLat={[a.lng, a.lat]}
            anchor="center"
          >
            <RouteArrowPin deg={a.deg} />
          </ViewAnnotation>
        ))}

        {hasActiveTrip && restPin?.latitude && restPin?.longitude ? (
          <ViewAnnotation
            id="drv-pin-restaurant"
            lngLat={[restPin.longitude, restPin.latitude]}
            anchor="bottom"
          >
            <SlimPin
              color="#D70F64"
              label={restaurantName || destinationName || 'المتجر'}
              kind="restaurant"
            />
          </ViewAnnotation>
        ) : null}

        {hasActiveTrip && custPin?.latitude && custPin?.longitude ? (
          <ViewAnnotation
            id="drv-pin-customer"
            lngLat={[custPin.longitude, custPin.latitude]}
            anchor="bottom"
          >
            <SlimPin
              color="#10B981"
              label={customerName || destinationName || 'العميل'}
              kind="customer"
            />
          </ViewAnnotation>
        ) : null}

        {settlementStops.map((stop) =>
          stop.latitude && stop.longitude ? (
            <ViewAnnotation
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
                  <Text style={styles.stopNum}>{stop.settled ? '✓' : stop.stop_order}</Text>
                </View>
                <View
                  style={[
                    styles.stopStem,
                    { backgroundColor: stop.settled ? '#10B981' : '#EA580C' },
                  ]}
                />
              </View>
            </ViewAnnotation>
          ) : null
        )}

        {teamMembers.map((tm) =>
          tm.latitude && tm.longitude ? (
            <ViewAnnotation
              key={`team-member-${tm.id}`}
              id={`team-member-${tm.id}`}
              lngLat={[Number(tm.longitude), Number(tm.latitude)]}
              anchor="center"
            >
              <View
                style={[
                  styles.teamBadge,
                  { backgroundColor: tm.role === 'LEADER' ? '#D97706' : '#2563EB' },
                ]}
              >
                <Text style={styles.teamBadgeText}>
                  {tm.role === 'LEADER' ? '👑' : '🤝'} {tm.name}
                </Text>
              </View>
            </ViewAnnotation>
          ) : null
        )}

        {driverLngLat ? (
          <ViewAnnotation
            id="drv-pin-scooter"
            lngLat={driverLngLat}
            anchor="center"
          >
            <ScooterPinSvg headingDeg={driverLocation?.heading || 0} isMoving={isMoving} />
          </ViewAnnotation>
        ) : null}
      </Map>

      {selectedStop ? (
        <View style={styles.stopPopup}>
          <Text style={styles.stopPopupTitle}>{selectedStop.restaurant_name}</Text>
          <Text style={styles.stopPopupAmount}>{Math.round(selectedStop.total_goods_amount)} ج.م</Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%', height: '100%' },
  map: { flex: 1, width: '100%', height: '100%' },
  stopPinWrap: { width: 20, height: 26, alignItems: 'center', justifyContent: 'flex-end' },
  teamBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  teamBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  stopCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopNum: { color: '#FFFFFF', fontSize: 9, fontWeight: '800', lineHeight: 11 },
  stopStem: { width: 1.5, height: 9, borderRadius: 1 },
  stopPopup: {
    position: 'absolute',
    top: 88,
    alignSelf: 'center',
    backgroundColor: 'rgba(255,255,255,0.96)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EA580C',
    alignItems: 'center',
  },
  stopPopupTitle: { fontSize: 12, fontWeight: '700', color: '#0F172A' },
  stopPopupAmount: { fontSize: 12, fontWeight: '800', color: '#EA580C' },
});
