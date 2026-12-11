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
import { Store, Home, Navigation } from 'lucide-react-native';

interface OrderTrackingMapNativeProps {
  isDark?: boolean;
  cameraMode: 'overview' | 'driving' | 'free';
  onUserPan?: () => void;
  restaurantLocation?: { latitude: number; longitude: number; name?: string } | null;
  customerLocation?: { latitude: number; longitude: number; address?: string } | null;
  driverLocation?: { latitude: number; longitude: number; heading?: number } | null;
  coveredCoords: [number, number][];
  remainingCoords: [number, number][];
  tailCoords?: [number, number][];
}

function buildOsmStyle(isDark: boolean) {
  const tileUrl = isDark
    ? 'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png'
    : 'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png';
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

export const OrderTrackingMapNative: React.FC<OrderTrackingMapNativeProps> = ({
  isDark = false,
  cameraMode,
  onUserPan,
  restaurantLocation,
  customerLocation,
  driverLocation,
  coveredCoords,
  remainingCoords,
  tailCoords = [],
}) => {
  const cameraRef = useRef<CameraRef>(null);
  const mapStyle = useMemo(() => buildOsmStyle(isDark), [isDark]);

  const coveredGeoJson = useMemo(() => toLineStringGeoJson(coveredCoords), [coveredCoords]);
  const remainingGeoJson = useMemo(() => toLineStringGeoJson(remainingCoords), [remainingCoords]);
  const tailGeoJson = useMemo(() => toLineStringGeoJson(tailCoords), [tailCoords]);

  const driverLngLat = useMemo<[number, number] | null>(() => {
    if (!driverLocation?.latitude || !driverLocation?.longitude) return null;
    return [driverLocation.longitude, driverLocation.latitude];
  }, [driverLocation?.latitude, driverLocation?.longitude]);

  const allPointsLngLat = useMemo<[number, number][]>(() => {
    const pts: [number, number][] = [];
    if (driverLngLat) pts.push(driverLngLat);
    if (restaurantLocation?.latitude && restaurantLocation?.longitude) {
      pts.push([restaurantLocation.longitude, restaurantLocation.latitude]);
    }
    if (customerLocation?.latitude && customerLocation?.longitude) {
      pts.push([customerLocation.longitude, customerLocation.latitude]);
    }
    for (const [lat, lng] of remainingCoords) {
      pts.push([lng, lat]);
    }
    return pts;
  }, [driverLngLat, restaurantLocation, customerLocation, remainingCoords]);

  useEffect(() => {
    if (!cameraRef.current) return;

    if (cameraMode === 'driving' && driverLngLat) {
      cameraRef.current.easeTo({
        center: driverLngLat,
        zoom: 17,
        pitch: 35,
        bearing: driverLocation?.heading || 0,
        duration: 500,
      });
    } else if (cameraMode === 'overview') {
      if (allPointsLngLat.length >= 2) {
        let minLng = Infinity;
        let maxLng = -Infinity;
        let minLat = Infinity;
        let maxLat = -Infinity;
        for (const [lng, lat] of allPointsLngLat) {
          if (lng < minLng) minLng = lng;
          if (lng > maxLng) maxLng = lng;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
        cameraRef.current.fitBounds(
          [minLng, minLat, maxLng, maxLat],
          { padding: { top: 90, bottom: 90, left: 50, right: 50 }, duration: 550 }
        );
      } else if (driverLngLat) {
        cameraRef.current.easeTo({
          center: driverLngLat,
          zoom: 15,
          pitch: 0,
          bearing: 0,
          duration: 500,
        });
      }
    }
  }, [cameraMode, driverLngLat, driverLocation?.heading, allPointsLngLat]);

  const initialCenter: [number, number] =
    driverLngLat ||
    (customerLocation?.latitude && customerLocation?.longitude
      ? [customerLocation.longitude, customerLocation.latitude]
      : [31.2357, 30.0444]);

  return (
    <Map
      style={styles.map}
      mapStyle={mapStyle}
      attribution={false}
      logo={false}
      onRegionWillChange={(e: any) => {
        if (e?.userInteraction) onUserPan?.();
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
          paint={{ 'line-color': '#10B981', 'line-width': 5, 'line-opacity': 0.9 }}
          layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        />
      </GeoJSONSource>

      <GeoJSONSource id="cust-remaining-src" data={remainingGeoJson}>
        <Layer
          id="cust-remaining-layer"
          type="line"
          paint={{ 'line-color': '#D70F64', 'line-width': 5, 'line-opacity': 0.92 }}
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
            'line-dasharray': [2, 2],
            'line-opacity': 0.95,
          }}
          layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        />
      </GeoJSONSource>

      {restaurantLocation?.latitude && restaurantLocation?.longitude ? (
        <ViewAnnotation
          id="cust-map-restaurant"
          lngLat={[restaurantLocation.longitude, restaurantLocation.latitude]}
        >
          <View style={styles.pinWrap}>
            <View style={[styles.pinLabel, { backgroundColor: '#D70F64' }]}>
              <Text style={styles.pinLabelText}>{restaurantLocation.name || 'المطعم'}</Text>
            </View>
            <View style={[styles.pinCircle, { backgroundColor: '#D70F64' }]}>
              <Store size={15} color="#FFFFFF" />
            </View>
          </View>
        </ViewAnnotation>
      ) : null}

      {customerLocation?.latitude && customerLocation?.longitude ? (
        <ViewAnnotation
          id="cust-map-customer"
          lngLat={[customerLocation.longitude, customerLocation.latitude]}
        >
          <View style={styles.pinWrap}>
            <View style={[styles.pinLabel, { backgroundColor: '#10B981' }]}>
              <Text style={styles.pinLabelText}>موقعك</Text>
            </View>
            <View style={[styles.pinCircle, { backgroundColor: '#10B981' }]}>
              <Home size={15} color="#FFFFFF" />
            </View>
          </View>
        </ViewAnnotation>
      ) : null}

      {driverLngLat ? (
        <ViewAnnotation id="cust-map-driver" lngLat={driverLngLat}>
          <View
            style={[
              styles.driverBadge,
              { transform: [{ rotate: `${driverLocation?.heading || 0}deg` }] },
            ]}
          >
            <Navigation size={16} color="#FFFFFF" />
          </View>
        </ViewAnnotation>
      ) : null}
    </Map>
  );
};

const styles = StyleSheet.create({
  map: { flex: 1, width: '100%', height: '100%' },
  pinWrap: { alignItems: 'center', gap: 3 },
  pinLabel: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  pinLabelText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  pinCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#0F172A',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
