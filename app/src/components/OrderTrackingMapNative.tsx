import React, { useEffect, useMemo, useRef } from 'react';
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
import { getMartinStyleUrl, getOsmTileUrl, useLiveMapConfig } from '../utils/leafletLoader';
import {
  ScooterPinSvg,
  AssistantScooterPin,
  SlimPin,
  RouteArrowPin,
  computeRouteArrows,
  computeLeadAndTailLines,
} from './MapLibreMarkers';

interface OrderTrackingMapNativeProps {
  isDark?: boolean;
  cameraMode: 'overview' | 'driving';
  cameraToggleSeq: number;
  isHeadingToStore?: boolean;
  onUserPan?: () => void;
  restaurantLocation?: { latitude: number; longitude: number; name?: string } | null;
  customerLocation?: { latitude: number; longitude: number; address?: string } | null;
  driverLocation?: { latitude: number; longitude: number; heading?: number; speed?: number } | null;
  assistants?: Array<{
    id: string;
    driver_name: string;
    driver_latitude?: number | null;
    driver_longitude?: number | null;
    driver_heading?: number;
    driver_speed?: number;
  }>;
  coveredCoords: [number, number][];
  remainingCoords: [number, number][];
}

function buildOsmStyle(tileUrl: string) {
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

export const OrderTrackingMapNative: React.FC<OrderTrackingMapNativeProps> = ({
  isDark = false,
  cameraMode,
  cameraToggleSeq,
  isHeadingToStore = false,
  onUserPan,
  restaurantLocation,
  customerLocation,
  driverLocation,
  assistants = [],
  coveredCoords,
  remainingCoords,
}) => {
  const cameraRef = useRef<CameraRef>(null);
  const liveMapConfig = useLiveMapConfig();
  const mapStyle = useMemo(
    () =>
      liveMapConfig.effective_map_tiles_provider === 'GOOGLE'
        ? buildOsmStyle(getOsmTileUrl(liveMapConfig))
        : getMartinStyleUrl(isDark ? 'dark' : 'light', liveMapConfig),
    [isDark, liveMapConfig.effective_map_tiles_provider, liveMapConfig.map_config_version],
  );

  const hasFittedRef = useRef(false);
  const lastToggleSeqRef = useRef(0);

  const targetPt = useMemo<[number, number] | null>(() => {
    if (isHeadingToStore) {
      return restaurantLocation?.latitude && restaurantLocation?.longitude
        ? [restaurantLocation.latitude, restaurantLocation.longitude]
        : null;
    }
    if (customerLocation?.latitude && customerLocation?.longitude) {
      return [customerLocation.latitude, customerLocation.longitude];
    }
    if (restaurantLocation?.latitude && restaurantLocation?.longitude) {
      return [restaurantLocation.latitude, restaurantLocation.longitude];
    }
    return null;
  }, [isHeadingToStore, restaurantLocation, customerLocation]);

  const { leadCoords, tailCoords } = useMemo(
    () => computeLeadAndTailLines(driverLocation, remainingCoords, targetPt),
    [driverLocation, remainingCoords, targetPt]
  );

  const routeArrows = useMemo(() => computeRouteArrows(remainingCoords), [remainingCoords]);

  const coveredGeoJson = useMemo(() => toLineStringGeoJson(coveredCoords), [coveredCoords]);
  const remainingGeoJson = useMemo(() => toLineStringGeoJson(remainingCoords), [remainingCoords]);
  const leadGeoJson = useMemo(() => toLineStringGeoJson(leadCoords), [leadCoords]);
  const tailGeoJson = useMemo(() => toLineStringGeoJson(tailCoords), [tailCoords]);

  const driverLngLat = useMemo<[number, number] | null>(() => {
    if (!driverLocation?.latitude || !driverLocation?.longitude) return null;
    return [driverLocation.longitude, driverLocation.latitude];
  }, [driverLocation?.latitude, driverLocation?.longitude]);

  const allPtsLatLng = useMemo<[number, number][]>(() => {
    const pts: [number, number][] = [];
    if (restaurantLocation?.latitude && restaurantLocation?.longitude) {
      pts.push([restaurantLocation.latitude, restaurantLocation.longitude]);
    }
    if (customerLocation?.latitude && customerLocation?.longitude) {
      pts.push([customerLocation.latitude, customerLocation.longitude]);
    }
    if (driverLocation?.latitude && driverLocation?.longitude) {
      pts.push([driverLocation.latitude, driverLocation.longitude]);
    }
    if (coveredCoords.length > 1) pts.push(...coveredCoords);
    if (remainingCoords.length > 1) pts.push(...remainingCoords);
    return pts;
  }, [restaurantLocation, customerLocation, driverLocation, coveredCoords, remainingCoords]);

  // Initial fitBounds once (mirrors Leaflet __updateTracking)
  useEffect(() => {
    if (!cameraRef.current || hasFittedRef.current) return;
    if (allPtsLatLng.length > 1) {
      cameraRef.current.fitBounds(getBoundsFromLatLngs(allPtsLatLng), {
        padding: { top: 42, bottom: 42, left: 42, right: 42 },
        duration: 500,
      });
      hasFittedRef.current = true;
    } else if (allPtsLatLng.length === 1) {
      cameraRef.current.easeTo({
        center: [allPtsLatLng[0][1], allPtsLatLng[0][0]],
        zoom: 15,
        duration: 450,
      });
      hasFittedRef.current = true;
    }
  }, [allPtsLatLng]);

  // Explicit camera toggle button (Driving <-> Full Route)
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
    } else if (allPtsLatLng.length === 1) {
      cameraRef.current.easeTo({
        center: [allPtsLatLng[0][1], allPtsLatLng[0][0]],
        zoom: 15,
        duration: 450,
      });
    }
  }, [cameraToggleSeq, cameraMode, driverLngLat, allPtsLatLng]);

  const initialCenter: [number, number] =
    driverLngLat ||
    (customerLocation?.latitude && customerLocation?.longitude
      ? [customerLocation.longitude, customerLocation.latitude]
      : [31.2357, 30.0444]);
  const isMoving = (driverLocation?.speed || 0) > 0.5;

  return (
    <View style={styles.container}>
      <Map
        style={styles.map}
        mapStyle={mapStyle}
        attribution={false}
        logo={false}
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

        <GeoJSONSource id="cust-covered-src" data={coveredGeoJson}>
          <Layer
            id="cust-covered-layer"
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

        <GeoJSONSource id="cust-lead-src" data={leadGeoJson}>
          <Layer
            id="cust-lead-layer"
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

        <GeoJSONSource id="cust-tail-src" data={tailGeoJson}>
          <Layer
            id="cust-tail-layer"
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

        <GeoJSONSource id="cust-glow-src" data={remainingGeoJson}>
          <Layer
            id="cust-glow-layer"
            type="line"
            paint={{
              'line-color': '#EA580C',
              'line-width': 8,
              'line-opacity': 0.2,
            }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="cust-route-src" data={remainingGeoJson}>
          <Layer
            id="cust-route-layer"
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

        {assistants.map((a) =>
          a.driver_latitude && a.driver_longitude ? (
            <ViewAnnotation
              key={`cust-asst-${a.id}`}
              id={`cust-asst-${a.id}`}
              lngLat={[Number(a.driver_longitude), Number(a.driver_latitude)]}
              anchor="center"
            >
              <AssistantScooterPin
                name={a.driver_name || 'مساعد'}
                headingDeg={a.driver_heading || 0}
                isMoving={Number(a.driver_speed || 0) > 0.5}
              />
            </ViewAnnotation>
          ) : null
        )}

        {restaurantLocation?.latitude && restaurantLocation?.longitude ? (
          <ViewAnnotation
            id="cust-pin-restaurant"
            lngLat={[restaurantLocation.longitude, restaurantLocation.latitude]}
            anchor="bottom"
          >
            <SlimPin
              color="#D70F64"
              label={restaurantLocation.name || 'المطعم'}
              kind="restaurant"
            />
          </ViewAnnotation>
        ) : null}

        {customerLocation?.latitude && customerLocation?.longitude ? (
          <ViewAnnotation
            id="cust-pin-customer"
            lngLat={[customerLocation.longitude, customerLocation.latitude]}
            anchor="bottom"
          >
            <SlimPin color="#10B981" label="موقعك" kind="customer" />
          </ViewAnnotation>
        ) : null}

        {driverLngLat ? (
          <ViewAnnotation
            id="cust-pin-scooter"
            lngLat={driverLngLat}
            anchor="center"
          >
            <ScooterPinSvg headingDeg={driverLocation?.heading || 0} isMoving={isMoving} />
          </ViewAnnotation>
        ) : null}
      </Map>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%', height: '100%' },
  map: { flex: 1, width: '100%', height: '100%' },
  assistantBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  assistantBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
});
