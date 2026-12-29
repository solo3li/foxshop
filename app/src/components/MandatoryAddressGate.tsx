import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import {
  Search,
  X,
  Navigation,
  MapPin,
  ChevronLeft,
  AlertCircle,
} from 'lucide-react-native';
import { useTheme } from '../hooks/use-theme';
import { api } from '../services/api';
import { BackendDeliveryZone } from '../services/restaurantService';
import { useAddressStore } from '../store/addressStore';
import { getCurrentCoordinates } from '../utils/location';
import { LocationPickerModal } from './LocationPickerModal';

interface PlaceResult {
  display_name: string;
  lat: number;
  lng: number;
  is_in_zone?: boolean;
  zone_name?: string | null;
}

const WIDE_BREAKPOINT = 640;

/**
 * Uber Eats / Noon-style clean, fast delivery location selection screen.
 * Live place autocomplete, one-tap current location, map pin picker, and dynamic served zones.
 */
export const MandatoryAddressGate: React.FC = () => {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;

  const { createAddress } = useAddressStore();

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<PlaceResult[]>([]);

  const [zones, setZones] = useState<BackendDeliveryZone[]>([]);
  const [loadingZones, setLoadingZones] = useState(true);

  const [isLocating, setIsLocating] = useState(false);
  const [savingPlaceIdx, setSavingPlaceIdx] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [showMapPicker, setShowMapPicker] = useState(false);
  const [mapInitialCoords, setMapInitialCoords] = useState<
    { latitude: number; longitude: number } | undefined
  >(undefined);

  const searchSeqRef = useRef(0);

  // Load active delivery zones dynamically from backend
  useEffect(() => {
    let active = true;
    api
      .get<{ zones?: BackendDeliveryZone[] }>('/api/v1/customer/zones/')
      .then((res) => {
        if (!active) return;
        const list = (res.data?.zones || []).filter((z) => z.is_active !== false);
        setZones(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingZones(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Debounced live place search
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.get<{ results?: PlaceResult[] }>(
          `/api/v1/auth/geocode-search/?q=${encodeURIComponent(trimmed)}`
        );
        if (seq !== searchSeqRef.current) return;
        setResults((res.data?.results || []).slice(0, 6));
      } catch {
        if (seq === searchSeqRef.current) setResults([]);
      } finally {
        if (seq === searchSeqRef.current) setSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

  const reverseGeocodeStreet = async (lat: number, lng: number): Promise<string> => {
    try {
      const res = await api.get<{ display_name?: string }>(
        `/api/v1/auth/reverse-geocode/?lat=${lat}&lng=${lng}`
      );
      if (res.data?.display_name) return res.data.display_name;
    } catch {
      // Fallback
    }
    return 'موقعي الحالي';
  };

  const handleUseCurrentLocation = async () => {
    if (isLocating) return;
    setErrorMsg(null);
    setIsLocating(true);
    const coords = await getCurrentCoordinates(12000);
    if (!coords) {
      setIsLocating(false);
      setErrorMsg('لم نتمكن من تحديد موقعك تلقائياً. اسمح بصلاحية الموقع أو اختر موقعك على الخريطة.');
      return;
    }

    try {
      const lat = coords.latitude;
      const lng = coords.longitude;
      const street = await reverseGeocodeStreet(lat, lng);
      const saved = await createAddress({
        title: 'موقعي الحالي',
        street,
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
        is_default: true,
      });
      if (!saved) {
        setErrorMsg('تعذر حفظ العنوان، يمكنك تحديد موقعك من الخريطة.');
      }
    } catch {
      setErrorMsg('حدث خطأ أثناء حفظ الموقع، جرّب اختياره من الخريطة.');
    } finally {
      setIsLocating(false);
    }
  };

  const handleSelectSearchResult = async (place: PlaceResult, index: number) => {
    setErrorMsg(null);
    if (place.is_in_zone === false) {
      setMapInitialCoords({ latitude: place.lat, longitude: place.lng });
      setShowMapPicker(true);
      return;
    }

    setSavingPlaceIdx(index);
    try {
      const saved = await createAddress({
        title: place.zone_name || 'عنوان التوصيل',
        street: place.display_name,
        latitude: Number(place.lat.toFixed(6)),
        longitude: Number(place.lng.toFixed(6)),
        is_default: true,
      });
      if (!saved) {
        setErrorMsg('تعذر حفظ العنوان المحدد، جرّب مرة أخرى.');
      }
    } catch {
      setErrorMsg('تعذر حفظ العنوان المحدد، جرّب مرة أخرى.');
    } finally {
      setSavingPlaceIdx(null);
    }
  };

  const handleOpenMapAtZone = (zone?: BackendDeliveryZone) => {
    setErrorMsg(null);
    if (zone?.center?.latitude && zone?.center?.longitude) {
      setMapInitialCoords({
        latitude: zone.center.latitude,
        longitude: zone.center.longitude,
      });
    } else {
      setMapInitialCoords(undefined);
    }
    setShowMapPicker(true);
  };

  const hasQuery = query.trim().length >= 2;
  const searchBorder = searchFocused ? theme.primary : '#D8DDE6';
  const focusRingWeb =
    Platform.OS === 'web' && searchFocused
      ? ({ boxShadow: '0 0 0 3px rgba(215, 15, 100, 0.11)' } as any)
      : null;

  const content = (
    <View style={styles.inner}>
      {/* Subtle Brand Row */}
      <View style={styles.brandRow}>
        <ExpoImage
          source={require('../../assets/images/icon.png')}
          style={styles.logoImg}
          contentFit="cover"
        />
        <Text style={[styles.brandName, { color: theme.text }]}>ناولني</Text>
      </View>

      {/* Clean Friendly Heading */}
      <Text style={[styles.title, { color: theme.text }]}>أين نوصّل طلبك؟</Text>
      <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
        اختر موقعك لنعرض لك المطاعم والمتاجر المتاحة حولك
      </Text>

      {/* Live Outlined Search Field */}
      <View
        style={[
          styles.searchBox,
          {
            backgroundColor: theme.card,
            borderColor: searchBorder,
            borderWidth: searchFocused ? 1.5 : 1,
          },
          focusRingWeb,
        ]}
      >
        <Search
          size={19}
          color={searchFocused ? theme.primary : theme.textMuted}
          strokeWidth={2}
        />
        <TextInput
          value={query}
          onChangeText={(val) => {
            setQuery(val);
            if (errorMsg) setErrorMsg(null);
          }}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          placeholder="ابحث عن الحي، الشارع، أو الكمباوند..."
          placeholderTextColor={theme.textMuted}
          returnKeyType="search"
          style={[styles.searchInput, { color: theme.text }]}
        />
        {searching ? (
          <ActivityIndicator size="small" color={theme.primary} />
        ) : query.length > 0 ? (
          <TouchableOpacity
            onPress={() => {
              setQuery('');
              setResults([]);
            }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={[styles.clearBtn, { backgroundColor: `${theme.textMuted}33` }]}
          >
            <X size={12} color={theme.textSecondary} strokeWidth={2.4} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Inline Error Banner */}
      {errorMsg ? (
        <View style={[styles.errorBox, { backgroundColor: theme.errorLight }]}>
          <AlertCircle size={16} color={theme.error} strokeWidth={2} />
          <Text style={[styles.errorText, { color: theme.error }]}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* Autocomplete Results when typing */}
      {hasQuery ? (
        <View style={styles.resultsSection}>
          {results.length > 0 ? (
            results.map((place, idx) => (
              <TouchableOpacity
                key={`${place.lat}-${place.lng}-${idx}`}
                onPress={() => void handleSelectSearchResult(place, idx)}
                disabled={savingPlaceIdx !== null}
                activeOpacity={0.7}
                style={[
                  styles.resultRow,
                  idx < results.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: theme.borderSubtle,
                  },
                ]}
              >
                <View style={[styles.rowIconWrap, { backgroundColor: theme.surface }]}>
                  {savingPlaceIdx === idx ? (
                    <ActivityIndicator size="small" color={theme.primary} />
                  ) : (
                    <MapPin size={18} color={place.is_in_zone === false ? theme.textMuted : theme.primary} strokeWidth={2} />
                  )}
                </View>
                <View style={styles.rowTextWrap}>
                  <Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={2}>
                    {place.display_name}
                  </Text>
                  {place.zone_name ? (
                    <Text style={[styles.zoneTag, { color: theme.success }]}>
                      داخل نطاق {place.zone_name}
                    </Text>
                  ) : place.is_in_zone === false ? (
                    <Text style={[styles.zoneTag, { color: theme.textMuted }]}>
                      خارج نطاق التوصيل الحالي — اضغط للمعاينة على الخريطة
                    </Text>
                  ) : null}
                </View>
                <ChevronLeft size={18} color={theme.textMuted} />
              </TouchableOpacity>
            ))
          ) : !searching ? (
            <Text style={[styles.noResultsText, { color: theme.textMuted }]}>
              لا توجد نتائج مطابقة — جرّب اسم شارع أو اختر موقعك مباشرة على الخريطة.
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Clean Hairline Action List (Uber Eats / iOS Pattern) */}
      <View style={[styles.actionList, { borderTopColor: theme.borderSubtle, borderBottomColor: theme.borderSubtle }]}>
        <TouchableOpacity
          onPress={() => void handleUseCurrentLocation()}
          disabled={isLocating}
          activeOpacity={0.7}
          style={[
            styles.actionRow,
            { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.borderSubtle },
          ]}
        >
          <View style={[styles.rowIconWrap, { backgroundColor: theme.primaryLight }]}>
            {isLocating ? (
              <ActivityIndicator size="small" color={theme.primary} />
            ) : (
              <Navigation size={18} color={theme.primary} strokeWidth={2.1} />
            )}
          </View>
          <View style={styles.rowTextWrap}>
            <Text style={[styles.actionTitle, { color: theme.primary }]}>
              {isLocating ? 'جارٍ تحديد موقعك...' : 'استخدم موقعي الحالي'}
            </Text>
            <Text style={[styles.actionSub, { color: theme.textSecondary }]}>
              تحديد تلقائي وسريع لأقرب عنوان
            </Text>
          </View>
          <ChevronLeft size={18} color={theme.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => handleOpenMapAtZone(undefined)}
          disabled={isLocating}
          activeOpacity={0.7}
          style={styles.actionRow}
        >
          <View style={[styles.rowIconWrap, { backgroundColor: theme.surface }]}>
            <MapPin size={18} color={theme.text} strokeWidth={2} />
          </View>
          <View style={styles.rowTextWrap}>
            <Text style={[styles.actionTitle, { color: theme.text }]}>
              تحديد الموقع على الخريطة
            </Text>
            <Text style={[styles.actionSub, { color: theme.textSecondary }]}>
              حرّك الدبوس بدقة إلى باب منزلك
            </Text>
          </View>
          <ChevronLeft size={18} color={theme.textMuted} />
        </TouchableOpacity>
      </View>

      {/* Dynamic Active Delivery Zones */}
      {!loadingZones && zones.length > 0 ? (
        <View style={styles.zonesSection}>
          <Text style={[styles.zonesHeading, { color: theme.textSecondary }]}>
            مناطق التوصيل المتاحة حالياً
          </Text>
          <View style={styles.zonesWrap}>
            {zones.map((zone) => (
              <TouchableOpacity
                key={zone.id}
                onPress={() => handleOpenMapAtZone(zone)}
                activeOpacity={0.75}
                style={[
                  styles.zoneChip,
                  { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
                ]}
              >
                <View style={[styles.zoneDot, { backgroundColor: theme.success }]} />
                <Text style={[styles.zoneChipText, { color: theme.text }]}>{zone.name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView
      style={[
        styles.safe,
        { backgroundColor: isWide ? theme.surface : theme.background },
      ]}
      edges={['top', 'bottom']}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={isWide ? styles.wideScroll : styles.phoneScroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {isWide ? (
            <View
              style={[
                styles.wideCard,
                { backgroundColor: theme.card, borderColor: theme.borderSubtle },
              ]}
            >
              {content}
            </View>
          ) : (
            content
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <LocationPickerModal
        visible={showMapPicker}
        mandatory={true}
        initialCoords={mapInitialCoords}
        onClose={() => setShowMapPicker(false)}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  phoneScroll: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 32,
  },
  wideScroll: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    paddingHorizontal: 16,
  },
  wideCard: {
    width: '100%',
    maxWidth: 460,
    borderRadius: 24,
    borderWidth: 1,
    padding: 26,
    ...(Platform.OS === 'web'
      ? ({ boxShadow: '0 8px 30px rgba(15,23,42,0.06)' } as any)
      : { elevation: 2 }),
  },
  inner: {
    width: '100%',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 22,
  },
  logoImg: {
    width: 34,
    height: 34,
    borderRadius: 10,
  },
  brandName: {
    fontSize: 19,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  title: {
    fontSize: 25,
    fontFamily: 'Tajawal_800ExtraBold',
    textAlign: 'right',
    writingDirection: 'rtl',
    lineHeight: 34,
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14.5,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
    writingDirection: 'rtl',
    lineHeight: 22,
    marginBottom: 20,
  },
  searchBox: {
    height: 52,
    borderRadius: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
    writingDirection: 'rtl',
    height: '100%',
    paddingVertical: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as any) : null),
  },
  clearBtn: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
    writingDirection: 'rtl',
    lineHeight: 19,
  },
  resultsSection: {
    marginTop: 10,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    gap: 12,
  },
  noResultsText: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
    writingDirection: 'rtl',
    paddingVertical: 12,
    lineHeight: 20,
  },
  actionList: {
    marginTop: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
    gap: 12,
  },
  rowIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTextWrap: {
    flex: 1,
  },
  actionTitle: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  actionSub: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
    writingDirection: 'rtl',
    marginTop: 2,
  },
  rowTitle: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'right',
    writingDirection: 'rtl',
    lineHeight: 20,
  },
  zoneTag: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
    writingDirection: 'rtl',
    marginTop: 2,
  },
  zonesSection: {
    marginTop: 24,
  },
  zonesHeading: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'right',
    writingDirection: 'rtl',
    marginBottom: 12,
  },
  zonesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  zoneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  zoneDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  zoneChipText: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_700Bold',
  },
});
