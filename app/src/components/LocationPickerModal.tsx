import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  MapPin,
  X,
  Crosshair,
  Home,
  Briefcase,
  Search,
  Check,
  ArrowRight,
  Pencil,
  FileText,
  AlertCircle,
} from 'lucide-react-native';
import { api, API_BASE_URL } from '../services/api';
import { restaurantService, BackendDeliveryZone } from '../services/restaurantService';
import { loadLeaflet, attachOsmTileLayer, getMapVendorBaseUrl, getMartinStyleUrl, getOsmTileUrl } from '../utils/leafletLoader';
import { Address } from '../services/orderService';
import { useAddressStore } from '../store/addressStore';
import { CreativeLocationPin } from './CreativeLocationPin';
import { DEFAULT_COORDINATES } from '../constants/config';
import { getCurrentCoordinates } from '../utils/location';

let NativeWebView: any = null;
if (Platform.OS !== 'web') {
  NativeWebView = require('react-native-webview').WebView;
}

interface LocationPickerModalProps {
  visible: boolean;
  onClose: () => void;
  onLocationSaved?: (address: Address) => void;
  initialCoords?: { latitude: number; longitude: number };
  editingAddress?: Address | null;
  mandatory?: boolean;
  embedded?: boolean;
}

export const LocationPickerModal: React.FC<LocationPickerModalProps> = ({
  visible,
  onClose,
  onLocationSaved,
  initialCoords,
  editingAddress,
  mandatory = false,
  embedded = false,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const webViewRef = useRef<any>(null);
  const mapInstanceRef = useRef<any>(null);
  const mapEngineRef = useRef<'google' | 'leaflet'>('leaflet');
  const googleGeocoderRef = useRef<any>(null);
  const geocodeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const geocodeReqIdRef = useRef<number>(0);
  const lastGeocodedRef = useRef<{ lat: number; lng: number } | null>(null);
  const hasUserMovedMapRef = useRef<boolean>(false);
  const isManualAddressRef = useRef<boolean>(false);
  const isManualBuildingRef = useRef<boolean>(false);
  const isProgrammaticMoveRef = useRef<boolean>(false);
  const programmaticTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const beginProgrammaticMove = () => {
    isProgrammaticMoveRef.current = true;
    if (programmaticTimerRef.current) {
      clearTimeout(programmaticTimerRef.current);
    }
    programmaticTimerRef.current = setTimeout(() => {
      isProgrammaticMoveRef.current = false;
      programmaticTimerRef.current = null;
    }, 350);
  };

  const [step, setStep] = useState<'map' | 'details'>('map');
  const [mapReady, setMapReady] = useState(false);
  const [loadingMap, setLoadingMap] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [isGeocoding, setIsGeocoding] = useState(false);

  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lng: number }>({
    lat: initialCoords?.latitude || DEFAULT_COORDINATES.latitude,
    lng: initialCoords?.longitude || DEFAULT_COORDINATES.longitude,
  });
  const [addressTitle, setAddressTitle] = useState<'المنزل' | 'العمل' | 'أخرى'>('المنزل');
  const [customTitle, setCustomTitle] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [buildingNumber, setBuildingNumber] = useState('');
  const [floor, setFloor] = useState('');
  const [apartmentNumber, setApartmentNumber] = useState('');
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [zones, setZones] = useState<BackendDeliveryZone[]>([]);
  const [detectedZone, setDetectedZone] = useState<BackendDeliveryZone | null>(null);
  const [checkingZone, setCheckingZone] = useState(false);
  const [searchResults, setSearchResults] = useState<Array<{
    display_name: string;
    lat: number;
    lng: number;
    is_in_zone?: boolean;
    is_current_zone?: boolean;
    zone_name?: string | null;
  }>>([]);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const mapPolygonsRef = useRef<any[]>([]);
  const zoneDetectReqRef = useRef<number>(0);
  const zonesRef = useRef<BackendDeliveryZone[]>([]);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchReqIdRef = useRef<number>(0);

  const { createAddress, updateAddress } = useAddressStore();

  const haversineKmLocal = (lat1: number, lng1: number, lat2: number, lng2: number) => {
    const toRad = (v: number) => (v * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const getZoneCenter = (z: BackendDeliveryZone): { lat: number; lng: number } | null => {
    if (z.center?.latitude != null && z.center?.longitude != null) {
      return { lat: Number(z.center.latitude), lng: Number(z.center.longitude) };
    }
    const poly = z.polygon_coordinates || [];
    if (poly.length >= 3) {
      const lat = poly.reduce((s, p) => s + Number(p[0]), 0) / poly.length;
      const lng = poly.reduce((s, p) => s + Number(p[1]), 0) / poly.length;
      return { lat, lng };
    }
    return null;
  };

  const isPointInPolygon = (lat: number, lng: number, polygon: Array<[number, number]>) => {
    if (!polygon || polygon.length < 3) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = Number(polygon[i][0]);
      const yi = Number(polygon[i][1]);
      const xj = Number(polygon[j][0]);
      const yj = Number(polygon[j][1]);
      const intersect = yi > lng !== yj > lng && lat < ((xj - xi) * (lng - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  };

  const findZoneLocally = (lat: number, lng: number, list: BackendDeliveryZone[]): BackendDeliveryZone | null => {
    for (const z of list) {
      if (z.polygon_coordinates && z.polygon_coordinates.length >= 3 && isPointInPolygon(lat, lng, z.polygon_coordinates)) {
        return z;
      }
    }
    return null;
  };

  const checkZoneForCoords = async (lat: number, lng: number, forceFetch: boolean = false) => {
    if (!forceFetch && zonesRef.current.length > 0) {
      const localMatch = findZoneLocally(lat, lng, zonesRef.current);
      setDetectedZone(localMatch);
      setCheckingZone(false);
      return localMatch;
    }
    const reqId = ++zoneDetectReqRef.current;
    setCheckingZone(true);
    try {
      const res = await restaurantService.detectZone(lat, lng);
      if (reqId !== zoneDetectReqRef.current) return null;
      if (res.data) {
        if (Array.isArray(res.data.zones)) {
          zonesRef.current = res.data.zones;
          setZones(res.data.zones);
        }
        const matched = res.data.matched_zone || (zonesRef.current.length > 0 ? findZoneLocally(lat, lng, zonesRef.current) : null);
        setDetectedZone(matched);
        return matched;
      }
    } catch {
      // ignore transient network failure
    } finally {
      if (reqId === zoneDetectReqRef.current) {
        setCheckingZone(false);
      }
    }
    return null;
  };

  // Reset or populate fields when modal opens
  useEffect(() => {
    if (visible) {
      setStep('map');
      hasUserMovedMapRef.current = false;
      lastGeocodedRef.current = null;
      if (editingAddress) {
        const lat = Number(editingAddress.latitude) || DEFAULT_COORDINATES.latitude;
        const lng = Number(editingAddress.longitude) || DEFAULT_COORDINATES.longitude;
        setSelectedCoords({ lat, lng });
        lastGeocodedRef.current = { lat, lng };
        isManualAddressRef.current = Boolean(editingAddress.street);
        isManualBuildingRef.current = Boolean(editingAddress.building_number);
        setStreetAddress(editingAddress.street || '');
        setBuildingNumber(editingAddress.building_number || '');
        setFloor(editingAddress.floor || '');
        setApartmentNumber(editingAddress.apartment_number || '');
        setDeliveryInstructions(editingAddress.delivery_instructions || '');
        if (editingAddress.title === 'المنزل' || editingAddress.title === 'العمل') {
          setAddressTitle(editingAddress.title);
          setCustomTitle('');
        } else {
          setAddressTitle('أخرى');
          setCustomTitle(editingAddress.title || '');
        }
      } else {
        isManualAddressRef.current = false;
        isManualBuildingRef.current = false;
        setStreetAddress('');
        setBuildingNumber('');
        setFloor('');
        setApartmentNumber('');
        setDeliveryInstructions('');
        setAddressTitle('المنزل');
        setCustomTitle('');
        setSearchQuery('');
        if (initialCoords?.latitude && initialCoords?.longitude) {
          setSelectedCoords({
            lat: Number(initialCoords.latitude),
            lng: Number(initialCoords.longitude),
          });
        }
      }
    }
  }, [visible, editingAddress, initialCoords?.latitude, initialCoords?.longitude]);

  // Load Google Maps first if key exists, otherwise load clean Carto Voyager OSM via Leaflet
  useEffect(() => {
    if (!visible) return;
    const resolvedLat = editingAddress
      ? Number(editingAddress.latitude) || DEFAULT_COORDINATES.latitude
      : initialCoords?.latitude || selectedCoords.lat || DEFAULT_COORDINATES.latitude;
    const resolvedLng = editingAddress
      ? Number(editingAddress.longitude) || DEFAULT_COORDINATES.longitude
      : initialCoords?.longitude || selectedCoords.lng || DEFAULT_COORDINATES.longitude;

    if (Platform.OS !== 'web') {
      let cancelled = false;
      setLoadingMap(true);
      setMapReady(true);
      if (!editingAddress && !initialCoords) {
        getCurrentCoordinates(7000).then((coords) => {
          if (cancelled || hasUserMovedMapRef.current) return;
          if (coords) {
            const userPos = { lat: coords.latitude, lng: coords.longitude };
            setSelectedCoords(userPos);
            panMapTo(userPos.lat, userPos.lng, 16);
            reverseGeocode(userPos.lat, userPos.lng);
            checkZoneForCoords(userPos.lat, userPos.lng);
          } else {
            const fallbackZoneCenter = zonesRef.current.find((z) => z.center?.latitude && z.center?.longitude)?.center;
            const fbLat = fallbackZoneCenter?.latitude || resolvedLat;
            const fbLng = fallbackZoneCenter?.longitude || resolvedLng;
            setSelectedCoords({ lat: fbLat, lng: fbLng });
            panMapTo(fbLat, fbLng, 14);
            reverseGeocode(fbLat, fbLng);
            checkZoneForCoords(fbLat, fbLng);
          }
        });
      } else {
        panMapTo(resolvedLat, resolvedLng, initialCoords ? 14 : 16);
        if (!editingAddress?.street) {
          reverseGeocode(resolvedLat, resolvedLng);
        }
        checkZoneForCoords(resolvedLat, resolvedLng);
      }
      return () => {
        cancelled = true;
      };
    }
    let isMounted = true;
    setLoadingMap(true);
    setMapReady(false);

    (async () => {
      try {
        await loadLeaflet();
        if (isMounted) {
          mapEngineRef.current = 'leaflet';
          setMapReady(true);
          setLoadingMap(false);
        }
      } catch {
        if (isMounted) setLoadingMap(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [visible, initialCoords?.latitude, initialCoords?.longitude, editingAddress?.id]);

  const isSameCoord = (lat: number, lng: number) => {
    const prev = lastGeocodedRef.current;
    if (!prev) return false;
    return Math.abs(prev.lat - lat) < 0.00005 && Math.abs(prev.lng - lng) < 0.00005;
  };

  const reverseGeocode = async (lat: number, lng: number) => {
    const reqId = ++geocodeReqIdRef.current;
    lastGeocodedRef.current = { lat, lng };
    setIsGeocoding(true);
    try {
      const apiResp = await api.get<{
        display_name?: string;
        house_number?: string;
      }>(
        `/api/v1/auth/reverse-geocode/?lat=${lat}&lng=${lng}`
      );
      if (reqId !== geocodeReqIdRef.current) return;
      if (apiResp.data?.display_name && !isManualAddressRef.current) {
        setStreetAddress(apiResp.data.display_name);
      }
      if (!isManualBuildingRef.current) {
        setBuildingNumber((apiResp.data?.house_number || '').trim());
      }
    } catch {
      // keep existing street input
    } finally {
      if (reqId === geocodeReqIdRef.current) {
        setIsGeocoding(false);
      }
    }
  };

  const scheduleReverseGeocode = (lat: number, lng: number) => {
    // 1. Zero-network local polygon check immediately
    let insideZone = true;
    if (zonesRef.current.length > 0) {
      const localMatch = findZoneLocally(lat, lng, zonesRef.current);
      setDetectedZone(localMatch);
      setCheckingZone(false);
      insideZone = Boolean(localMatch);
    }

    if (geocodeDebounceRef.current) {
      clearTimeout(geocodeDebounceRef.current);
      geocodeDebounceRef.current = null;
    }

    // 2. Skip reverseGeocode completely when outside all delivery polygons
    if (!insideZone) {
      geocodeReqIdRef.current++;
      setIsGeocoding(false);
      return;
    }

    if (isSameCoord(lat, lng)) return;
    geocodeDebounceRef.current = setTimeout(() => {
      if (zonesRef.current.length === 0) {
        checkZoneForCoords(lat, lng);
      }
      reverseGeocode(lat, lng);
    }, 250);
  };

  // Initialize Map (Google Maps or Carto Voyager OSM fallback)
  useEffect(() => {
    if (!visible || step !== 'map' || !mapReady || !mapContainerRef.current || Platform.OS !== 'web') return;

    let cancelled = false;
    let ro: ResizeObserver | null = null;
    let t1: any;
    let t2: any;

    const startLat = editingAddress
      ? Number(editingAddress.latitude) || DEFAULT_COORDINATES.latitude
      : initialCoords?.latitude || selectedCoords.lat || DEFAULT_COORDINATES.latitude;
    const startLng = editingAddress
      ? Number(editingAddress.longitude) || DEFAULT_COORDINATES.longitude
      : initialCoords?.longitude || selectedCoords.lng || DEFAULT_COORDINATES.longitude;
    const startZoom = initialCoords && !editingAddress ? 14 : 16;

    if (mapEngineRef.current === 'google' && (window as any).google?.maps?.Map) {
      const g = (window as any).google.maps;
      const map = new g.Map(mapContainerRef.current, {
        center: { lat: startLat, lng: startLng },
        zoom: startZoom,
        disableDefaultUI: true,
        zoomControl: false,
        gestureHandling: 'greedy',
      });
      mapInstanceRef.current = map;

      map.addListener('dragstart', () => {
        hasUserMovedMapRef.current = true;
        isManualAddressRef.current = false;
      });

      map.addListener('idle', () => {
        if (cancelled) return;
        const c = map.getCenter();
        if (c) {
          const pos = { lat: c.lat(), lng: c.lng() };
          if (!isSameCoord(pos.lat, pos.lng)) {
            setSelectedCoords(pos);
            scheduleReverseGeocode(pos.lat, pos.lng);
          }
        }
      });
    } else if ((window as any).L) {
      const L = (window as any).L;
      if (mapInstanceRef.current?.remove) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
      const map = L.map(mapContainerRef.current, {
        center: [startLat, startLng],
        zoom: startZoom,
        zoomControl: false,
        attributionControl: false,
      });

      attachOsmTileLayer(L, map);

      mapInstanceRef.current = map;

      t1 = setTimeout(() => {
        if (!cancelled) {
          beginProgrammaticMove();
          map.invalidateSize({ pan: false, animate: false });
        }
      }, 150);
      t2 = setTimeout(() => {
        if (!cancelled) {
          beginProgrammaticMove();
          map.invalidateSize({ pan: false, animate: false });
        }
      }, 450);

      let lastW = 0;
      let lastH = 0;
      if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
        ro = new ResizeObserver((entries) => {
          if (cancelled) return;
          const rect = entries?.[0]?.contentRect;
          if (rect) {
            const w = Math.round(rect.width);
            const h = Math.round(rect.height);
            if (w <= 0 || h <= 0 || (w === lastW && h === lastH)) return;
            lastW = w;
            lastH = h;
          }
          beginProgrammaticMove();
          map.invalidateSize({ pan: false, animate: false });
        });
        ro.observe(mapContainerRef.current);
      }

      map.on('movestart', () => {
        if (isProgrammaticMoveRef.current) return;
        hasUserMovedMapRef.current = true;
        isManualAddressRef.current = false;
        isManualBuildingRef.current = false;
      });

      map.on('moveend', () => {
        if (cancelled) return;
        if (isProgrammaticMoveRef.current) {
          isProgrammaticMoveRef.current = false;
          return;
        }
        const c = map.getCenter();
        if (c) {
          const pos = { lat: c.lat, lng: c.lng };
          if (!isSameCoord(pos.lat, pos.lng)) {
            setSelectedCoords(pos);
            scheduleReverseGeocode(pos.lat, pos.lng);
          }
        }
      });
    }

    if (navigator.geolocation && !initialCoords && !editingAddress) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled || hasUserMovedMapRef.current) return;
          const userPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          panMapTo(userPos.lat, userPos.lng, 16);
          setSelectedCoords(userPos);
          reverseGeocode(userPos.lat, userPos.lng);
          checkZoneForCoords(userPos.lat, userPos.lng);
        },
        () => {
          if (!cancelled && !hasUserMovedMapRef.current) {
            const fallbackZoneCenter = zonesRef.current.find((z) => z.center?.latitude && z.center?.longitude)?.center;
            const fbLat = fallbackZoneCenter?.latitude || startLat;
            const fbLng = fallbackZoneCenter?.longitude || startLng;
            if (fallbackZoneCenter) {
              panMapTo(fbLat, fbLng, 14);
              setSelectedCoords({ lat: fbLat, lng: fbLng });
            }
            reverseGeocode(fbLat, fbLng);
            checkZoneForCoords(fbLat, fbLng);
          }
        },
        { enableHighAccuracy: true, timeout: 7000, maximumAge: 30000 }
      );
    } else {
      setSelectedCoords({ lat: startLat, lng: startLng });
      if (!editingAddress?.street) {
        reverseGeocode(startLat, startLng);
      }
      checkZoneForCoords(startLat, startLng);
    }

    return () => {
      cancelled = true;
      clearTimeout(t1);
      clearTimeout(t2);
      if (geocodeDebounceRef.current) {
        clearTimeout(geocodeDebounceRef.current);
        geocodeDebounceRef.current = null;
      }
      if (programmaticTimerRef.current) {
        clearTimeout(programmaticTimerRef.current);
        programmaticTimerRef.current = null;
      }
      if (ro) ro.disconnect();
      mapPolygonsRef.current.forEach((p) => {
        try {
          if (p?.setMap) p.setMap(null);
          else if (p?.remove) p.remove();
        } catch {}
      });
      mapPolygonsRef.current = [];
      if (mapEngineRef.current === 'google' && (window as any).google?.maps?.event && mapInstanceRef.current) {
        (window as any).google.maps.event.clearInstanceListeners(mapInstanceRef.current);
        mapInstanceRef.current = null;
      } else if (mapEngineRef.current === 'leaflet' && mapInstanceRef.current?.remove) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [visible, step, mapReady, initialCoords?.latitude, initialCoords?.longitude, editingAddress?.id]);

  // Fetch & draw active DeliveryZone polygons on the map
  useEffect(() => {
    if (!visible || step !== 'map') return;
    const lat = editingAddress
      ? Number(editingAddress.latitude) || selectedCoords.lat
      : initialCoords?.latitude || selectedCoords.lat;
    const lng = editingAddress
      ? Number(editingAddress.longitude) || selectedCoords.lng
      : initialCoords?.longitude || selectedCoords.lng;
    checkZoneForCoords(lat, lng);
  }, [visible, step, initialCoords?.latitude, initialCoords?.longitude, editingAddress?.id]);

  useEffect(() => {
    if (!visible || step !== 'map' || zones.length === 0) return;

    if (Platform.OS !== 'web') {
      if (webViewRef.current) {
        const compactZones = zones
          .filter((z) => z.polygon_coordinates && z.polygon_coordinates.length >= 3)
          .map((z) => ({ id: z.id, name: z.name, coords: z.polygon_coordinates }));
        webViewRef.current.injectJavaScript(
          `window.__setZones && window.__setZones(${JSON.stringify(compactZones)}, ${JSON.stringify(detectedZone?.id || null)}); true;`
        );
      }
      return;
    }

    if (!mapReady || !mapInstanceRef.current) return;

    mapPolygonsRef.current.forEach((p) => {
      try {
        if (p?.setMap) p.setMap(null);
        else if (p?.remove) p.remove();
      } catch {}
    });
    mapPolygonsRef.current = [];

    if (mapEngineRef.current === 'google' && (window as any).google?.maps) {
      const g = (window as any).google.maps;
      const map = mapInstanceRef.current;
      zones.forEach((z) => {
        if (z.polygon_coordinates && z.polygon_coordinates.length >= 3) {
          const isMatched = detectedZone?.id === z.id;
          const poly = new g.Polygon({
            paths: z.polygon_coordinates.map(([lat, lng]) => ({ lat, lng })),
            strokeColor: isMatched ? '#D70F64' : '#64748B',
            strokeOpacity: 0.85,
            strokeWeight: isMatched ? 2.2 : 1.2,
            fillColor: isMatched ? '#D70F64' : '#94A3B8',
            fillOpacity: isMatched ? 0.14 : 0.05,
            clickable: false,
          });
          poly.setMap(map);
          mapPolygonsRef.current.push(poly);
        }
      });
    } else if ((window as any).L) {
      const L = (window as any).L;
      const map = mapInstanceRef.current;
      zones.forEach((z) => {
        if (z.polygon_coordinates && z.polygon_coordinates.length >= 3) {
          const isMatched = detectedZone?.id === z.id;
          const poly = L.polygon(z.polygon_coordinates, {
            color: isMatched ? '#D70F64' : '#64748B',
            weight: isMatched ? 2.2 : 1.2,
            fillColor: isMatched ? '#D70F64' : '#94A3B8',
            fillOpacity: isMatched ? 0.14 : 0.05,
          }).addTo(map);
          mapPolygonsRef.current.push(poly);
        }
      });
    }
  }, [visible, step, mapReady, zones, detectedZone?.id]);

  const panMapTo = (lat: number, lng: number, zoom: number = 16) => {
    if (Platform.OS !== 'web') {
      if (webViewRef.current) {
        webViewRef.current.injectJavaScript(`window.__panTo && window.__panTo(${lat}, ${lng}, ${zoom}); true;`);
      }
      return;
    }
    const map = mapInstanceRef.current;
    if (!map) return;
    beginProgrammaticMove();
    if (mapEngineRef.current === 'google') {
      if (map.getZoom && map.getZoom() !== zoom) {
        map.setZoom(zoom);
      }
      map.setCenter({ lat, lng });
    } else if (map.setView) {
      map.invalidateSize({ pan: false, animate: false });
      map.setView([lat, lng], zoom, { animate: false });
    }
  };

  const handleCurrentLocation = async () => {
    setIsLocating(true);
    const coords = await getCurrentCoordinates(8000);
    setIsLocating(false);
    if (coords) {
      const userPos = { lat: coords.latitude, lng: coords.longitude };
      panMapTo(userPos.lat, userPos.lng, 17);
      setSelectedCoords(userPos);
      reverseGeocode(userPos.lat, userPos.lng);
      checkZoneForCoords(userPos.lat, userPos.lng);
    } else {
      const msg = 'تعذر تحديد موقعك الحالي. يرجى تفعيل إذن الموقع (GPS) والمحاولة مرة أخرى.';
      if (Platform.OS === 'web') {
        alert(msg);
      } else {
        Alert.alert('تنبيه', msg);
      }
    }
  };

  const handleSearchAddress = async (queryOverride?: string, silent: boolean = false) => {
    const qText = (queryOverride !== undefined ? queryOverride : searchQuery).trim();
    if (qText.length < 2) {
      setSearchResults([]);
      setShowSearchResults(false);
      return;
    }
    const reqId = ++searchReqIdRef.current;
    setIsSearchingPlaces(true);
    try {
      const res = await api.get(
        `/api/v1/auth/geocode-search/?q=${encodeURIComponent(qText)}&lat=${selectedCoords.lat}&lng=${selectedCoords.lng}`
      );
      if (reqId !== searchReqIdRef.current) return;
      const results = res.data?.results || [];
      if (Array.isArray(results) && results.length > 0) {
        setSearchResults(results);
        setShowSearchResults(true);
        const firstValid = results.find((r: any) => r.is_in_zone !== false);
        if (!silent && firstValid && results.length === 1) {
          const targetPos = { lat: Number(firstValid.lat), lng: Number(firstValid.lng) };
          lastGeocodedRef.current = targetPos;
          isManualAddressRef.current = true;
          isManualBuildingRef.current = false;
          panMapTo(targetPos.lat, targetPos.lng, 16);
          setSelectedCoords(targetPos);
          setStreetAddress(firstValid.display_name || qText);
          checkZoneForCoords(targetPos.lat, targetPos.lng);
          reverseGeocode(targetPos.lat, targetPos.lng);
          setShowSearchResults(false);
        }
      } else {
        setSearchResults([]);
        setShowSearchResults(false);
        if (!silent) {
          alert('لم يتم العثور على المكان، يرجى كتابة اسم مدينة أو حي معروف.');
        }
      }
    } catch {
      if (!silent && reqId === searchReqIdRef.current) {
        alert('تعذر البحث عن العنوان حالياً.');
      }
    } finally {
      if (reqId === searchReqIdRef.current) {
        setIsSearchingPlaces(false);
      }
    }
  };

  // Real-time debounced autocomplete search as the user types each letter
  useEffect(() => {
    if (!visible || step !== 'map') return;
    const trimmed = searchQuery.trim();
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    if (trimmed.length < 2) {
      searchReqIdRef.current++;
      setSearchResults([]);
      setShowSearchResults(false);
      setIsSearchingPlaces(false);
      return;
    }
    searchDebounceRef.current = setTimeout(() => {
      handleSearchAddress(trimmed, true);
    }, 350);

    return () => {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
    };
  }, [visible, step, searchQuery]);

  const handleSelectSearchSuggestion = (item: {
    display_name: string;
    lat: number;
    lng: number;
    is_in_zone?: boolean;
  }) => {
    if (item.is_in_zone === false) return;
    const targetPos = { lat: Number(item.lat), lng: Number(item.lng) };
    lastGeocodedRef.current = targetPos;
    isManualAddressRef.current = true;
    isManualBuildingRef.current = false;
    panMapTo(targetPos.lat, targetPos.lng, 16);
    setSelectedCoords(targetPos);
    setStreetAddress(item.display_name);
    setShowSearchResults(false);
    checkZoneForCoords(targetPos.lat, targetPos.lng);
    reverseGeocode(targetPos.lat, targetPos.lng);
  };

  const handleSaveAddress = async () => {
    if (!detectedZone) {
      alert('التوصيل غير متوفر في هذه المنطقة في الوقت الحالي، يرجى تحديد موقع داخل مناطق التوصيل.');
      return;
    }
    if (!streetAddress.trim()) {
      alert('يرجى تحديد الشارع أو الموقع على الخريطة.');
      return;
    }

    const finalTitle = addressTitle === 'أخرى' && customTitle.trim() ? customTitle.trim() : addressTitle;

    setIsSubmitting(true);
    const payload = {
      title: finalTitle,
      street: streetAddress.trim(),
      building_number: buildingNumber.trim(),
      floor: floor.trim(),
      apartment_number: apartmentNumber.trim(),
      delivery_instructions: deliveryInstructions.trim(),
      latitude: Number(selectedCoords.lat.toFixed(6)),
      longitude: Number(selectedCoords.lng.toFixed(6)),
      is_default: true,
    };

    const savedAddress = editingAddress?.id
      ? await updateAddress(editingAddress.id, payload)
      : await createAddress(payload);

    setIsSubmitting(false);
    if (savedAddress) {
      if (onLocationSaved) onLocationSaved(savedAddress);
      onClose();
    } else {
      alert('تعذر حفظ موقع التوصيل. يرجى إعادة المحاولة.');
    }
  };

  const nativeHtml = useMemo(() => {
    if (Platform.OS === 'web') return '';
    const vendorBase = getMapVendorBaseUrl();
    const tileUrl = getOsmTileUrl();
    const styleUrl = getMartinStyleUrl('light');
    return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no"/>
      <link rel="stylesheet" href="${vendorBase}/leaflet.css"/>
      <link rel="stylesheet" href="${vendorBase}/maplibre-gl.css"/>
      <script src="${vendorBase}/leaflet.js"></script>
      <script src="${vendorBase}/maplibre-gl.js"></script>
      <script src="${vendorBase}/leaflet-maplibre-gl.js"></script>
      <style>html,body,#map{margin:0;padding:0;width:100%;height:100%;}</style></head>
      <body><div id="map"></div><script>
        var map = L.map('map',{zoomControl:false,attributionControl:false}).setView([${selectedCoords.lat},${selectedCoords.lng}],16);
        try {
          if (window.maplibregl && typeof maplibregl.setRTLTextPlugin === 'function') {
            maplibregl.setRTLTextPlugin('${vendorBase}/mapbox-gl-rtl-text.js', true);
          }
          L.maplibreGL({ style: '${styleUrl}', interactive: false }).addTo(map);
        } catch(e) {
          L.tileLayer('${tileUrl}',{maxZoom:19}).addTo(map);
        }
        var isProgrammatic = false;
        var zoneLayers = [];
        window.__setZones = function(zonesList, activeId) {
          zoneLayers.forEach(function(l){ try{ map.removeLayer(l); }catch(e){} });
          zoneLayers = [];
          (zonesList || []).forEach(function(z){
            if (!z.coords || z.coords.length < 3) return;
            var isMatched = activeId && String(z.id) === String(activeId);
            var poly = L.polygon(z.coords, {
              color: isMatched ? '#D70F64' : '#64748B',
              weight: isMatched ? 2.2 : 1.2,
              fillColor: isMatched ? '#D70F64' : '#94A3B8',
              fillOpacity: isMatched ? 0.16 : 0.08,
            }).addTo(map);
            zoneLayers.push(poly);
          });
        };
        window.__panTo = function(lat,lng,z){ isProgrammatic = true; map.invalidateSize({pan:false,animate:false}); map.setView([lat,lng], z||16, {animate:false}); setTimeout(function(){isProgrammatic=false;},350); };
        var syncViewport = function(){ isProgrammatic = true; map.invalidateSize({pan:false,animate:false}); setTimeout(function(){isProgrammatic=false;},250); };
        window.addEventListener('resize', syncViewport);
        if (typeof ResizeObserver !== 'undefined') {
          new ResizeObserver(syncViewport).observe(document.getElementById('map'));
        }
        map.on('moveend', function(){
          if (isProgrammatic) return;
          var c = map.getCenter();
          window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({type:'move',lat:c.lat,lng:c.lng}));
        });
      </script></body></html>`;
  }, []);

  if (!visible) return null;

  const content = (
    <SafeAreaView edges={['top', 'bottom']} style={styles.modalRoot}>
      <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.modalRoot}
    >
        {/* Top Header */}
        <View style={styles.topBar}>
          {step === 'details' ? (
            <TouchableOpacity onPress={() => setStep('map')} style={styles.closeBtn}>
              <ArrowRight size={20} color="#111827" />
            </TouchableOpacity>
          ) : mandatory ? (
            <View style={{ width: 38 }} />
          ) : (
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={20} color="#111827" />
            </TouchableOpacity>
          )}
          <Text style={styles.topBarTitle}>
            {step === 'map'
              ? mandatory
                ? 'حدد موقعك لعرض المتاجر القريبة'
                : 'تحديد موقع التوصيل'
              : 'تفاصيل العنوان'}
          </Text>
          <View style={{ width: 38 }} />
        </View>

        {step === 'map' ? (
          <>
            {/* Unified Sleek Search Input + Prioritized Zone Results */}
            <View style={styles.searchBarRow}>
              <View style={styles.searchBox}>
                <TouchableOpacity onPress={() => handleSearchAddress()} style={styles.searchIconInner}>
                  {isSearchingPlaces ? (
                    <ActivityIndicator size="small" color="#D70F64" />
                  ) : (
                    <Search size={18} color="#6B7280" />
                  )}
                </TouchableOpacity>
                <TextInput
                  placeholder="ابحث عن حي، شارع، أو معلم..."
                  placeholderTextColor="#9CA3AF"
                  value={searchQuery}
                  onChangeText={(txt) => {
                    setSearchQuery(txt);
                    if (!txt.trim()) setShowSearchResults(false);
                  }}
                  onSubmitEditing={() => handleSearchAddress()}
                  style={[styles.searchInput, { outlineStyle: 'none' } as any]}
                />
              </View>

              {showSearchResults && searchResults.length > 0 && (
                <ScrollView style={styles.searchDropdown} keyboardShouldPersistTaps="handled">
                  {searchResults.map((resItem, idx) => {
                    const outOfZone = resItem.is_in_zone === false;
                    return (
                      <TouchableOpacity
                        key={`${resItem.lat}-${resItem.lng}-${idx}`}
                        disabled={outOfZone}
                        onPress={() => handleSelectSearchSuggestion(resItem)}
                        style={[
                          styles.searchResultRow,
                          outOfZone && { opacity: 0.55 },
                        ]}
                      >
                        <MapPin size={15} color={outOfZone ? '#9CA3AF' : '#D70F64'} />
                        <Text style={styles.searchResultText} numberOfLines={2}>
                          {resItem.display_name}
                        </Text>
                        <View
                          style={[
                            styles.searchResultBadge,
                            {
                              backgroundColor: outOfZone
                                ? '#F3F4F6'
                                : resItem.is_current_zone
                                ? '#ECFDF5'
                                : '#FDF2F8',
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.searchResultBadgeText,
                              {
                                color: outOfZone
                                  ? '#6B7280'
                                  : resItem.is_current_zone
                                  ? '#059669'
                                  : '#D70F64',
                              },
                            ]}
                          >
                            {outOfZone
                              ? 'خارج نطاق التوصيل'
                              : resItem.is_current_zone
                              ? 'منطقتك الحالية'
                              : resItem.zone_name || 'متاح'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
            </View>

            {/* Full 75% Map Area */}
            <View style={styles.mapWrapper}>
              {Platform.OS === 'web' ? (
                <div ref={mapContainerRef as any} style={{ width: '100%', height: '100%' }} />
              ) : NativeWebView ? (
                <NativeWebView
                  ref={webViewRef}
                  originWhitelist={['*']}
                  style={{ flex: 1 }}
                  javaScriptEnabled
                  domStorageEnabled
                  mixedContentMode="compatibility"
                  userAgent="NawlnyApp/1.1 (Mobile; Android/iOS)"
                  onLoadEnd={() => {
                    setLoadingMap(false);
                    if (webViewRef.current && zones.length > 0) {
                      const compactZones = zones
                        .filter((z) => z.polygon_coordinates && z.polygon_coordinates.length >= 3)
                        .map((z) => ({ id: z.id, name: z.name, coords: z.polygon_coordinates }));
                      webViewRef.current.injectJavaScript(
                        `window.__setZones && window.__setZones(${JSON.stringify(compactZones)}, ${JSON.stringify(detectedZone?.id || null)}); true;`
                      );
                    }
                  }}
                  onMessage={(event: any) => {
                    try {
                      const data = JSON.parse(event.nativeEvent.data);
                      if (data.type === 'move' && typeof data.lat === 'number' && typeof data.lng === 'number') {
                        hasUserMovedMapRef.current = true;
                        isManualAddressRef.current = false;
                        isManualBuildingRef.current = false;
                        setSelectedCoords({ lat: data.lat, lng: data.lng });
                        scheduleReverseGeocode(data.lat, data.lng);
                      }
                    } catch {}
                  }}
                  source={{
                    html: nativeHtml,
                    baseUrl: 'https://nawlny.app',
                  }}
                />
              ) : null}

              {loadingMap && (
                <View style={styles.loadingOverlay}>
                  <ActivityIndicator size="large" color="#D70F64" />
                </View>
              )}

              {/* Clean Ultra-Thin Needle Pin */}
              <View pointerEvents="none" style={styles.centerMarkerContainer}>
                <CreativeLocationPin
                  size={10}
                  color={!checkingZone && !detectedZone ? '#DC2626' : '#D70F64'}
                />
              </View>

              {/* GPS Button */}
              <TouchableOpacity
                onPress={handleCurrentLocation}
                style={styles.gpsButton}
                disabled={isLocating}
                activeOpacity={0.85}
              >
                {isLocating ? (
                  <ActivityIndicator size="small" color="#D70F64" />
                ) : (
                  <Crosshair size={20} color="#111827" />
                )}
              </TouchableOpacity>

              {/* Floating Out-of-Zone Overlay (never resizes map container!) */}
              {!checkingZone && !detectedZone && zones.length > 0 && (() => {
                const jumpableZones = zones
                  .map((z) => {
                    const c = getZoneCenter(z);
                    if (!c) return null;
                    const distKm = haversineKmLocal(selectedCoords.lat, selectedCoords.lng, c.lat, c.lng);
                    return { zone: z, center: c, distKm };
                  })
                  .filter((x): x is { zone: BackendDeliveryZone; center: { lat: number; lng: number }; distKm: number } => Boolean(x))
                  .sort((a, b) => a.distKm - b.distKm);

                return (
                  <View style={styles.outOfZoneFloatingOverlay}>
                    <View style={styles.outOfZoneTopRow}>
                      <AlertCircle size={15} color="#DC2626" />
                      <Text style={styles.outOfZoneText}>
                        خارج نطاق التوصيل — اسحب الدبوس داخل المنطقة المحددة
                      </Text>
                    </View>
                    {jumpableZones.length > 0 && (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.zoneJumpRow}
                      >
                        {jumpableZones.map(({ zone: z, center, distKm }, idx) => (
                          <TouchableOpacity
                            key={z.id}
                            style={[styles.zoneJumpPill, idx === 0 && { borderWidth: 1, borderColor: '#D70F64' }]}
                            onPress={() => {
                              panMapTo(center.lat, center.lng, 13);
                              setSelectedCoords(center);
                              checkZoneForCoords(center.lat, center.lng);
                              reverseGeocode(center.lat, center.lng);
                            }}
                          >
                            <MapPin size={12} color="#D70F64" />
                            <Text style={styles.zoneJumpPillText}>
                              {idx === 0 ? `أقرب منطقة: ${z.name} (${distKm.toFixed(1)} كم)` : z.name}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    )}
                  </View>
                );
              })()}
            </View>

            {/* Compact Step 1 Confirmation Footer with Manual Address Edit + Note */}
            <View style={styles.mapFooter}>
              <View style={styles.footerInputBox}>
                <MapPin size={18} color="#D70F64" />
                <TextInput
                  placeholder={isGeocoding ? 'جاري تحديد العنوان...' : 'اكتب أو عدّل العنوان يدوياً...'}
                  placeholderTextColor="#9CA3AF"
                  value={streetAddress}
                  onChangeText={(val) => {
                    isManualAddressRef.current = true;
                    setStreetAddress(val);
                  }}
                  style={[styles.footerTextInput, { outlineStyle: 'none' } as any]}
                />
                {isGeocoding ? (
                  <ActivityIndicator size="small" color="#D70F64" />
                ) : (
                  <Pencil size={15} color="#9CA3AF" />
                )}
              </View>

              <View style={styles.footerInputBox}>
                <FileText size={17} color="#6B7280" />
                <TextInput
                  placeholder="إضافة ملاحظة للمندوب (اختياري)..."
                  placeholderTextColor="#9CA3AF"
                  value={deliveryInstructions}
                  onChangeText={setDeliveryInstructions}
                  style={[styles.footerTextInput, { outlineStyle: 'none' } as any]}
                />
              </View>

              {(() => {
                const isOutOfZone = !checkingZone && !detectedZone;
                const nearest = isOutOfZone
                  ? zones
                      .map((z) => {
                        const c = getZoneCenter(z);
                        if (!c) return null;
                        return {
                          zone: z,
                          center: c,
                          distKm: haversineKmLocal(selectedCoords.lat, selectedCoords.lng, c.lat, c.lng),
                        };
                      })
                      .filter((x): x is { zone: BackendDeliveryZone; center: { lat: number; lng: number }; distKm: number } => Boolean(x))
                      .sort((a, b) => a.distKm - b.distKm)[0] || null
                  : null;
                return (
                  <TouchableOpacity
                    onPress={() => {
                      if (isOutOfZone) {
                        if (nearest) {
                          panMapTo(nearest.center.lat, nearest.center.lng, 13);
                          setSelectedCoords(nearest.center);
                          checkZoneForCoords(nearest.center.lat, nearest.center.lng);
                          reverseGeocode(nearest.center.lat, nearest.center.lng);
                        }
                        return;
                      }
                      setStep('details');
                    }}
                    disabled={checkingZone || (isOutOfZone && !nearest)}
                    style={[
                      styles.primaryBtn,
                      checkingZone && { backgroundColor: '#D1D5DB' },
                      isOutOfZone && { backgroundColor: '#DC2626' },
                    ]}
                    activeOpacity={0.9}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                      {isOutOfZone && <AlertCircle size={17} color="#FFFFFF" />}
                      <Text style={styles.primaryBtnText}>
                        {checkingZone
                          ? 'جاري التحقق من المنطقة...'
                          : isOutOfZone
                          ? 'خارج مناطق التوصيل'
                          : 'تأكيد الموقع'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })()}
            </View>
          </>
        ) : (
          /* Step 2: Clean Address Details Form */
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.formScroll}>
            {/* Selected Location Summary */}
            <TouchableOpacity
              onPress={() => setStep('map')}
              activeOpacity={0.8}
              style={styles.selectedSummaryCard}
            >
              <View style={styles.summaryIconCircle}>
                <MapPin size={18} color="#D70F64" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.summaryTitle} numberOfLines={2}>
                  {streetAddress || 'الموقع المحدد على الخريطة'}
                </Text>
                <Text style={styles.summaryChangeLink}>تغيير الموقع من الخريطة</Text>
              </View>
            </TouchableOpacity>

            {/* Address Type */}
            <Text style={styles.fieldLabel}>نوع العنوان</Text>
            <View style={styles.titleButtonsRow}>
              <TouchableOpacity
                onPress={() => setAddressTitle('المنزل')}
                style={[styles.titleBadge, addressTitle === 'المنزل' && styles.titleBadgeActive]}
              >
                <Home size={15} color={addressTitle === 'المنزل' ? '#D70F64' : '#4B5563'} />
                <Text style={[styles.titleBadgeText, addressTitle === 'المنزل' && styles.titleBadgeTextActive]}>
                  المنزل
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setAddressTitle('العمل')}
                style={[styles.titleBadge, addressTitle === 'العمل' && styles.titleBadgeActive]}
              >
                <Briefcase size={15} color={addressTitle === 'العمل' ? '#D70F64' : '#4B5563'} />
                <Text style={[styles.titleBadgeText, addressTitle === 'العمل' && styles.titleBadgeTextActive]}>
                  العمل
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setAddressTitle('أخرى')}
                style={[styles.titleBadge, addressTitle === 'أخرى' && styles.titleBadgeActive]}
              >
                <MapPin size={15} color={addressTitle === 'أخرى' ? '#D70F64' : '#4B5563'} />
                <Text style={[styles.titleBadgeText, addressTitle === 'أخرى' && styles.titleBadgeTextActive]}>
                  أخرى
                </Text>
              </TouchableOpacity>
            </View>

            {addressTitle === 'أخرى' && (
              <TextInput
                placeholder="اسم مخصص (مثال: منزل العائلة)"
                placeholderTextColor="#9CA3AF"
                value={customTitle}
                onChangeText={setCustomTitle}
                style={[styles.inputField, { marginTop: 10, outlineStyle: 'none' } as any]}
              />
            )}

            {/* Street */}
            <Text style={styles.fieldLabel}>الشارع والحي</Text>
            <TextInput
              placeholder="اسم الشارع أو الحي"
              placeholderTextColor="#9CA3AF"
              value={streetAddress}
              onChangeText={setStreetAddress}
              style={[styles.inputField, { outlineStyle: 'none' } as any]}
            />

            {/* Building / Floor / Apt */}
            <View style={styles.inputsRow}>
              <View style={styles.rowField}>
                <Text style={styles.fieldLabelSmall}>رقم العمارة</Text>
                <TextInput
                  placeholder="14"
                  placeholderTextColor="#9CA3AF"
                  value={buildingNumber}
                  onChangeText={(val) => {
                    isManualBuildingRef.current = true;
                    setBuildingNumber(val);
                  }}
                  style={[styles.inputField, { outlineStyle: 'none' } as any]}
                />
              </View>

              <View style={styles.rowField}>
                <Text style={styles.fieldLabelSmall}>الدور</Text>
                <TextInput
                  placeholder="3"
                  placeholderTextColor="#9CA3AF"
                  value={floor}
                  onChangeText={setFloor}
                  style={[styles.inputField, { outlineStyle: 'none' } as any]}
                />
              </View>

              <View style={styles.rowField}>
                <Text style={styles.fieldLabelSmall}>الشقة</Text>
                <TextInput
                  placeholder="5"
                  placeholderTextColor="#9CA3AF"
                  value={apartmentNumber}
                  onChangeText={setApartmentNumber}
                  style={[styles.inputField, { outlineStyle: 'none' } as any]}
                />
              </View>
            </View>

            {/* Delivery Instructions */}
            <Text style={styles.fieldLabel}>تعليمات للمندوب (اختياري)</Text>
            <TextInput
              placeholder="مثال: الجرس لا يعمل، اتصل عند الوصول"
              placeholderTextColor="#9CA3AF"
              value={deliveryInstructions}
              onChangeText={setDeliveryInstructions}
              style={[styles.inputField, { outlineStyle: 'none' } as any]}
            />

            <TouchableOpacity
              onPress={handleSaveAddress}
              style={[styles.primaryBtn, { marginTop: 20 }]}
              disabled={isSubmitting}
              activeOpacity={0.9}
            >
              {isSubmitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <View style={styles.saveBtnInner}>
                  <Check size={18} color="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>حفظ العنوان</Text>
                </View>
              )}
            </TouchableOpacity>
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );

  if (embedded) return content;

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={mandatory ? () => {} : onClose}>
      {content}
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  topBar: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    backgroundColor: '#FFFFFF',
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  searchBarRow: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: '#FFFFFF',
    position: 'relative',
    zIndex: 1000,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 10,
  },
  searchIconInner: {
    padding: 6,
  },
  searchInput: {
    flex: 1,
    height: 42,
    paddingHorizontal: 8,
    fontSize: 14,
    color: '#111827',
    textAlign: 'right',
  },
  searchDropdown: {
    position: 'absolute',
    top: 48,
    left: 16,
    right: 16,
    maxHeight: 220,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    zIndex: 1001,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 8,
  },
  searchResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 0.5,
    borderBottomColor: '#F3F4F6',
  },
  searchResultText: {
    flex: 1,
    fontSize: 12,
    color: '#111827',
    textAlign: 'right',
  },
  searchResultBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  searchResultBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  outOfZoneBanner: {
    backgroundColor: '#FEF2F2',
    padding: 10,
    borderRadius: 12,
    marginBottom: 8,
    gap: 8,
  },
  outOfZoneFloatingOverlay: {
    position: 'absolute',
    bottom: 14,
    left: 12,
    right: 64,
    backgroundColor: 'rgba(254, 242, 242, 0.96)',
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 10,
    borderRadius: 12,
    gap: 8,
    zIndex: 45,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 5,
  },
  outOfZoneTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  outOfZoneText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
    textAlign: 'right',
  },
  zoneJumpRow: {
    flexDirection: 'row',
    gap: 6,
  },
  zoneJumpPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  zoneJumpPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#D70F64',
  },
  mapWrapper: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#F3F4F6',
    overflow: 'hidden',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#F9FAFB',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 950,
  },
  centerMarkerContainer: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 24,
    height: 28,
    marginLeft: -12,
    marginTop: -26,
    alignItems: 'center',
    justifyContent: 'flex-end',
    zIndex: 900,
  },
  gpsButton: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
    zIndex: 900,
  },
  mapFooter: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    gap: 10,
  },
  footerInputBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F9FAFB',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 10,
    height: 42,
  },
  footerTextInput: {
    flex: 1,
    height: 40,
    fontSize: 13,
    color: '#111827',
    textAlign: 'right',
    fontWeight: '600',
  },
  primaryBtn: {
    backgroundColor: '#D70F64',
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  saveBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  formScroll: {
    padding: 16,
    paddingBottom: 32,
  },
  selectedSummaryCard: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 16,
  },
  summaryIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FDF2F8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryTitle: {
    fontSize: 13,
    color: '#111827',
    fontWeight: '600',
    textAlign: 'right',
  },
  summaryChangeLink: {
    fontSize: 12,
    color: '#D70F64',
    fontWeight: '700',
    textAlign: 'right',
    marginTop: 3,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
    marginBottom: 6,
    marginTop: 12,
    textAlign: 'right',
  },
  fieldLabelSmall: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    marginBottom: 4,
    textAlign: 'right',
  },
  titleButtonsRow: {
    flexDirection: 'row-reverse',
    gap: 8,
  },
  titleBadge: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  titleBadgeActive: {
    backgroundColor: '#FDF2F8',
    borderColor: '#D70F64',
  },
  titleBadgeText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4B5563',
  },
  titleBadgeTextActive: {
    color: '#D70F64',
  },
  inputField: {
    height: 44,
    backgroundColor: '#F9FAFB',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#111827',
    textAlign: 'right',
  },
  inputsRow: {
    flexDirection: 'row-reverse',
    gap: 10,
    marginTop: 12,
  },
  rowField: {
    flex: 1,
  },
});
