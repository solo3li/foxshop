/**
 * DriverMap — Compact Hatly Destination & External Google Maps Card
 *
 * Clean, zero-redundancy layout:
 *  - Active trip: compact destination name, single-line OSRM distance/ETA, and primary #D70F64 Google Maps CTA
 *  - Standby: minimal ready-for-orders card with clean GPS connected status (no raw lat/lng clutter)
 */

import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Linking,
  Animated,
} from 'react-native';
import { useThemeStore } from '../store/themeStore';
import { useShiftStore } from '../store/shiftStore';
import { useSoundStore, playRadarSonarPing } from '../store/soundStore';
import { useTripStore, NavigationStep } from '../store/tripStore';
import { Fonts, Radius, Spacing } from '../constants/theme';
import {
  Navigation,
  ExternalLink,
  CornerUpRight,
  CornerUpLeft,
  ArrowUpRight,
  ArrowUpLeft,
  ArrowUp,
  RotateCw,
  Undo2,
  MapPin,
  Store,
  Clock,
  Route,
  RefreshCw,
} from 'lucide-react-native';

export interface DriverMapProps {
  driverLocation?: { latitude: number; longitude: number; heading?: number } | null;
  destinationLocation?: { latitude: number; longitude: number } | null;
  destinationName?: string;
  destinationType?: 'RESTAURANT' | 'CUSTOMER';
  routePolyline?: string;
  distanceKm?: number;
  durationMins?: number;
  steps?: NavigationStep[];
  onRouteCalculated?: (stats: { distanceText: string; durationText: string }) => void;
  onRerouteNeeded?: () => void;
  hasActiveTrip?: boolean;
  isTripCardOpen?: boolean;
  onToggleTripCard?: () => void;
}

export function renderManeuverIcon(maneuver?: string, color: string = '#FFFFFF', size: number = 24) {
  const m = (maneuver || '').toLowerCase();
  if (m.includes('uturn')) return <Undo2 size={size} color={color} />;
  if (m.includes('roundabout')) return <RotateCw size={size} color={color} />;
  if (m.includes('sharp-left') || m === 'turn-left') return <CornerUpLeft size={size} color={color} />;
  if (m.includes('slight-left') || m.includes('keep-left') || m.includes('ramp-left'))
    return <ArrowUpLeft size={size} color={color} />;
  if (m.includes('sharp-right') || m === 'turn-right') return <CornerUpRight size={size} color={color} />;
  if (m.includes('slight-right') || m.includes('keep-right') || m.includes('ramp-right'))
    return <ArrowUpRight size={size} color={color} />;
  return <ArrowUp size={size} color={color} />;
}

export const DriverMap: React.FC<DriverMapProps> = ({
  driverLocation,
  destinationLocation,
  destinationName,
  destinationType,
  distanceKm,
  durationMins,
  onRerouteNeeded,
  hasActiveTrip = false,
}) => {
  const { colors } = useThemeStore();
  const { isOnline, status } = useShiftStore();
  const { radarSoundEnabled } = useSoundStore();
  const { incomingOffer } = useTripStore();

  const pulseScale = useRef(new Animated.Value(1)).current;
  const pulseOpacity = useRef(new Animated.Value(0.45)).current;
  const pulseScale2 = useRef(new Animated.Value(1)).current;
  const pulseOpacity2 = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    if (isOnline && !hasActiveTrip) {
      const makeWave = (scaleVal: Animated.Value, opacityVal: Animated.Value, delayMs: number) =>
        Animated.loop(
          Animated.sequence([
            Animated.delay(delayMs),
            Animated.parallel([
              Animated.timing(scaleVal, {
                toValue: 11,
                duration: 2400,
                useNativeDriver: Platform.OS !== 'web',
              }),
              Animated.timing(opacityVal, {
                toValue: 0,
                duration: 2400,
                useNativeDriver: Platform.OS !== 'web',
              }),
            ]),
            Animated.parallel([
              Animated.timing(scaleVal, {
                toValue: 1,
                duration: 0,
                useNativeDriver: Platform.OS !== 'web',
              }),
              Animated.timing(opacityVal, {
                toValue: 0.45,
                duration: 0,
                useNativeDriver: Platform.OS !== 'web',
              }),
            ]),
          ])
        );

      const wave1 = makeWave(pulseScale, pulseOpacity, 0);
      const wave2 = makeWave(pulseScale2, pulseOpacity2, 1200);
      wave1.start();
      wave2.start();
      return () => {
        wave1.stop();
        wave2.stop();
      };
    } else {
      pulseScale.setValue(1);
      pulseOpacity.setValue(0);
      pulseScale2.setValue(1);
      pulseOpacity2.setValue(0);
    }
  }, [isOnline, hasActiveTrip]);

  // Synchronized soft sonar sound every 2.4s while radar is actively searching
  useEffect(() => {
    if (isOnline && !hasActiveTrip && !incomingOffer && radarSoundEnabled) {
      playRadarSonarPing();
      const soundInterval = setInterval(() => {
        playRadarSonarPing();
      }, 2400);
      return () => clearInterval(soundInterval);
    }
  }, [isOnline, hasActiveTrip, !!incomingOffer, radarSoundEnabled]);

  const openExternalGoogleMaps = () => {
    if (!destinationLocation) return;
    const { latitude, longitude } = destinationLocation;
    const url = `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving`;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      Linking.openURL(url).catch(() => {});
    }
  };

  const isStore = destinationType === 'RESTAURANT';
  const phaseColor = isStore ? colors.secondary : colors.success;
  const phaseBg = isStore ? colors.secondaryLight : colors.successLight;

  if (hasActiveTrip && destinationLocation) {
    return (
      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.card,
          },
        ]}
      >
        {/* Compact Destination Header */}
        <View style={styles.destHeaderRow}>
          <View style={styles.destMetaCol}>
            <View style={[styles.destIconPill, { backgroundColor: phaseBg }]}>
              {isStore ? (
                <Store size={15} color={phaseColor} />
              ) : (
                <MapPin size={15} color={phaseColor} />
              )}
              <Text style={[styles.destTypeLabel, { color: phaseColor, fontFamily: Fonts.bold }]}>
                {isStore ? 'نقطة الاستلام' : 'وجهة التسليم'}
              </Text>
            </View>
            <Text
              style={[styles.destTitle, { color: colors.text, fontFamily: Fonts.extraBold }]}
              numberOfLines={1}
            >
              {destinationName || (isStore ? 'المتجر' : 'موقع العميل')}
            </Text>
          </View>

          {onRerouteNeeded && (
            <TouchableOpacity
              onPress={onRerouteNeeded}
              style={[styles.refreshBtn, { backgroundColor: colors.surface }]}
              accessibilityLabel="تحديث المسار"
            >
              <RefreshCw size={15} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>

        {/* Single-line OSRM Distance & ETA */}
        <View style={[styles.metricsStrip, { backgroundColor: colors.surface }]}>
          <View style={styles.metricItem}>
            <Route size={15} color={colors.primary} />
            <Text style={[styles.metricValue, { color: colors.text, fontFamily: Fonts.bold }]}>
              {distanceKm !== undefined ? `${distanceKm.toFixed(1)} كم` : '—'}
            </Text>
          </View>

          <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />

          <View style={styles.metricItem}>
            <Clock size={15} color={colors.secondary} />
            <Text style={[styles.metricValue, { color: colors.text, fontFamily: Fonts.bold }]}>
              {durationMins !== undefined ? `${durationMins} دقيقة` : '—'}
            </Text>
          </View>
        </View>

        {/* Primary Hatly Brand Action: Open Google Maps */}
        <TouchableOpacity
          onPress={openExternalGoogleMaps}
          activeOpacity={0.88}
          style={[styles.primaryNavBtn, { backgroundColor: colors.primary }]}
        >
          <Navigation size={17} color="#FFFFFF" />
          <Text style={[styles.primaryNavText, { fontFamily: Fonts.extraBold }]}>
            فتح الملاحة في خرائط جوجل
          </Text>
          <ExternalLink size={14} color="rgba(255,255,255,0.85)" />
        </TouchableOpacity>
      </View>
    );
  }

  const isBreak = status === 'BREAK';

  return (
    <View style={styles.standbyCanvas}>
      {/* Minimal Radar Dot */}
      <View style={styles.radarCenterBox}>
        {isOnline && (
          <>
            <Animated.View
              style={[
                styles.radarPulseWave,
                {
                  borderColor: colors.primary,
                  transform: [{ scale: pulseScale }],
                  opacity: pulseOpacity,
                },
              ]}
            />
            <Animated.View
              style={[
                styles.radarPulseWave,
                {
                  borderColor: colors.primary,
                  transform: [{ scale: pulseScale2 }],
                  opacity: pulseOpacity2,
                },
              ]}
            />
          </>
        )}
        <View
          style={[
            styles.radarOuterHalo,
            {
              backgroundColor: isOnline
                ? 'rgba(215, 15, 100, 0.14)'
                : isBreak
                ? 'rgba(245, 158, 11, 0.14)'
                : 'rgba(148, 163, 184, 0.16)',
            },
          ]}
        >
          <View
            style={[
              styles.radarCoreDot,
              {
                backgroundColor: isOnline
                  ? colors.primary
                  : isBreak
                  ? colors.warning
                  : colors.textMuted,
              },
            ]}
          />
        </View>
      </View>

      <Text style={[styles.standbyTitle, { color: colors.text, fontFamily: Fonts.extraBold }]}>
        {isOnline
          ? 'جاري البحث عن طلبات...'
          : isBreak
          ? 'أنت في وقت استراحة'
          : 'أنت غير متصل حالياً'}
      </Text>

      <Text style={[styles.standbySub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
        {isOnline
          ? 'ابقَ متصلاً، سيصلك إشعار فور توفر طلب قريب منك.'
          : 'فعّل حالة الاتصال من الأعلى لبدء استقبال طلبات التوصيل.'}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.sm + 2,
  },
  destHeaderRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  destMetaCol: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 4,
  },
  destIconPill: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  destTypeLabel: {
    fontSize: 11,
  },
  destTitle: {
    fontSize: 18,
    textAlign: 'right',
  },
  refreshBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricsStrip: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    borderRadius: Radius.md,
    paddingVertical: 9,
  },
  metricItem: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  metricDivider: {
    width: 1,
    height: 18,
  },
  metricValue: {
    fontSize: 14,
  },
  primaryNavBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: Radius.md,
  },
  primaryNavText: {
    color: '#FFFFFF',
    fontSize: 15,
  },
  standbyCanvas: {
    width: '100%',
    paddingVertical: 88,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    overflow: 'visible',
  },
  radarCenterBox: {
    width: 84,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    overflow: 'visible',
  },
  radarPulseWave: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    backgroundColor: 'rgba(215, 15, 100, 0.08)',
  },
  radarOuterHalo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarCoreDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  standbyTitle: {
    fontSize: 20,
    textAlign: 'center',
  },
  standbySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 280,
  },
});
