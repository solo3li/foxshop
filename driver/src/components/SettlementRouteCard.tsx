import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  ScrollView,
  Alert,
} from 'react-native';
import { Image } from 'expo-image';
import { Store, KeyRound, CheckCircle2, X, MapPin } from 'lucide-react-native';
import { api } from '../services/api';
import { useThemeStore } from '../store/themeStore';
import { Fonts, Radius, Spacing } from '../constants/theme';
import { normalizeMediaUrl } from '../utils/media';
import { formatEGP, formatDistanceKm } from '../utils/currency';

export interface SettlementStop {
  stop_order: number;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_logo?: string | null;
  logo?: string | null;
  address_text?: string;
  phone?: string;
  latitude?: number | null;
  longitude?: number | null;
  orders_count: number;
  total_goods_amount: number;
  pending_settlement_id?: string | null;
  has_otp?: boolean;
  distance_from_prev_km: number;
}

export interface SettlementRouteData {
  stops: SettlementStop[];
  stops_count: number;
  settled_stops?: SettlementStop[];
  settled_count?: number;
  polyline: string;
  total_distance_km: number;
  duration_mins: number;
  cash_in_hand: number;
  cod_max_ceiling: number;
  ceiling_reached: boolean;
  is_settling_custody?: boolean;
}

interface SettlementRouteCardProps {
  routeData: SettlementRouteData;
  onRefreshRoute: (settledStop?: SettlementStop) => Promise<void>;
  onStopSettled?: (stop: SettlementStop) => void;
  onAllSettled: () => void;
  onClose?: () => void;
  onExitMode?: () => void;
}

export const SettlementRouteCard: React.FC<SettlementRouteCardProps> = React.memo(
  ({
    routeData,
    onRefreshRoute,
    onStopSettled,
    onAllSettled,
    onClose,
    onExitMode,
  }) => {
    const colors = useThemeStore((s) => s.colors);
    const [selectedStopId, setSelectedStopId] = useState<string | null>(
      routeData.stops[0]?.restaurant_id || null
    );
    const [otpCode, setOtpCode] = useState('');
    const [errorText, setErrorText] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const activeStop =
      routeData.stops.find((s) => s.restaurant_id === selectedStopId) || routeData.stops[0];

    const handleVerifyStop = async () => {
      if (!activeStop) return;
      if (otpCode.trim().length < 4) {
        setErrorText('يرجى إدخال رمز التسوية (OTP) من التاجر');
        return;
      }
      setIsSubmitting(true);
      setErrorText(null);
      const res = await api.post('/api/v1/driver/settlement/verify-otp/', {
        settlement_id: activeStop.pending_settlement_id || undefined,
        restaurant_id: activeStop.restaurant_id,
        otp_code: otpCode.trim(),
        close_shift_when_done: true,
      });
      setIsSubmitting(false);

      if (res.data) {
        setOtpCode('');
        if (res.data.all_settled) {
          Alert.alert('تم إغلاق الشفت', 'تم تسليم جميع العهد للمتاجر وإغلاق الشفت بنجاح');
          onAllSettled();
        } else {
          onStopSettled?.(activeStop);
          await onRefreshRoute(activeStop);
        }
      } else {
        setErrorText(res.error || 'رمز التسوية غير صحيح');
      }
    };

    const activeStopLogo = activeStop
      ? normalizeMediaUrl(activeStop.restaurant_logo || activeStop.logo)
      : '';

    return (
      <View style={[styles.card, { backgroundColor: colors.card }]}>
        <View
          style={[
            styles.header,
            {
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: colors.border,
              paddingBottom: Spacing.sm,
            },
          ]}
        >
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.extraBold }]}>
              رحلة تخليص العهد ({routeData.stops_count} متاجر)
            </Text>
            <Text style={[styles.sub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              المسار: {formatDistanceKm(routeData.total_distance_km)} · ~{routeData.duration_mins} د · العهدة:{' '}
              {formatEGP(routeData.cash_in_hand)}
            </Text>
          </View>
          {onClose ? (
            <TouchableOpacity
              onPress={onClose}
              hitSlop={6}
              style={[styles.closeBtn, { backgroundColor: colors.surface }]}
              accessibilityLabel="إغلاق تفاصيل تخليص العهد"
            >
              <X size={18} color={colors.text} />
            </TouchableOpacity>
          ) : null}
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          style={{ flex: 1 }}
          contentContainerStyle={{ gap: Spacing.sm, paddingVertical: Spacing.xs }}
        >
          {routeData.stops.map((st) => {
            const isSel = activeStop?.restaurant_id === st.restaurant_id;
            const logoUrl = normalizeMediaUrl(st.restaurant_logo || st.logo);
            return (
              <TouchableOpacity
                key={st.restaurant_id}
                onPress={() => {
                  setSelectedStopId(st.restaurant_id);
                  setOtpCode('');
                  setErrorText(null);
                }}
                style={[
                  styles.stopRowCard,
                  {
                    backgroundColor: isSel ? colors.primaryLight : colors.surface,
                    borderColor: isSel ? colors.primary : colors.border,
                  },
                ]}
              >
                <View style={[styles.stopBadge, { backgroundColor: isSel ? colors.primary : colors.custody }]}>
                  <Text style={[styles.stopChipNum, { color: colors.white, fontFamily: Fonts.extraBold }]}>
                    {st.stop_order}
                  </Text>
                </View>

                {logoUrl ? (
                  <Image
                    source={{ uri: logoUrl }}
                    style={[styles.stopLogoImg, { borderColor: colors.border, backgroundColor: colors.card }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <View style={[styles.stopLogoFallback, { borderColor: colors.border, backgroundColor: colors.card }]}>
                    <Store size={15} color={colors.textSecondary} />
                  </View>
                )}

                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Text style={[styles.stopChipName, { color: colors.text, fontFamily: Fonts.bold }]} numberOfLines={1}>
                    {st.restaurant_name}
                  </Text>
                  <Text style={[styles.stopChipAmt, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    {formatEGP(st.total_goods_amount)} · {st.orders_count} طلب · {formatDistanceKm(st.distance_from_prev_km)}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {activeStop ? (
          <View style={[styles.activeBox, { backgroundColor: colors.surface }]}>
            <View style={styles.stopHeader}>
              {activeStopLogo ? (
                <Image
                  source={{ uri: activeStopLogo }}
                  style={[styles.activeStopLogo, { borderColor: colors.border }]}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : (
                <Store size={18} color={colors.primary} />
              )}
              <Text style={[styles.stopTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                محطة #{activeStop.stop_order}: {activeStop.restaurant_name} — {formatEGP(activeStop.total_goods_amount)}
              </Text>
            </View>
            {activeStop.address_text ? (
              <View style={styles.addrRow}>
                <MapPin size={13} color={colors.textSecondary} />
                <Text style={[styles.addrText, { color: colors.textSecondary, fontFamily: Fonts.regular }]} numberOfLines={1}>
                  {activeStop.address_text}
                </Text>
              </View>
            ) : null}

            <View style={styles.otpRow}>
              <TextInput
                value={otpCode}
                onChangeText={(t) => {
                  setOtpCode(t);
                  setErrorText(null);
                }}
                placeholder="OTP التاجر"
                placeholderTextColor={colors.textMuted}
                keyboardType="number-pad"
                maxLength={6}
                textAlign="center"
                style={[
                  styles.otpInput,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: errorText ? colors.danger : colors.border,
                    color: colors.text,
                    fontFamily: Fonts.extraBold,
                  },
                ]}
              />
              <TouchableOpacity
                onPress={handleVerifyStop}
                disabled={isSubmitting}
                style={[styles.verifyBtn, { backgroundColor: colors.success }]}
              >
                {isSubmitting ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <>
                    <KeyRound size={15} color={colors.white} />
                    <Text style={[styles.verifyText, { color: colors.white, fontFamily: Fonts.bold }]}>
                      تسوية المحطة
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {errorText && (
              <Text style={{ color: colors.danger, fontSize: 11, textAlign: 'right', fontFamily: Fonts.medium }}>
                {errorText}
              </Text>
            )}
          </View>
        ) : (
          <View style={{ alignItems: 'center', paddingVertical: 10, gap: 6 }}>
            <CheckCircle2 size={24} color={colors.success} />
            <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 13 }}>
              لا توجد عهد متبقية على المتاجر
            </Text>
          </View>
        )}

        {onExitMode && (
          <TouchableOpacity onPress={onExitMode} style={[styles.exitBtn, { borderColor: colors.border }]}>
            <Text style={{ color: colors.textSecondary, fontFamily: Fonts.bold, fontSize: 12 }}>
              إيقاف وضع تخليص العهد مؤقتاً
            </Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }
);
SettlementRouteCard.displayName = 'SettlementRouteCard';

const styles = StyleSheet.create({
  card: {
    flex: 1,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 15 },
  sub: { fontSize: 11 },
  stopRowCard: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
    padding: Spacing.sm,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  stopBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  stopLogoImg: {
    width: 34,
    height: 34,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
  stopLogoFallback: {
    width: 34,
    height: 34,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  activeStopLogo: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
  stopChipNum: { fontSize: 13 },
  stopChipName: { fontSize: 13 },
  stopChipAmt: { fontSize: 11 },
  exitBtn: {
    height: 40,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeBox: {
    borderRadius: Radius.lg,
    padding: Spacing.sm,
    gap: 6,
  },
  stopHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  stopTitle: { fontSize: 12, flex: 1, textAlign: 'right' },
  addrRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: 4 },
  addrText: { fontSize: 11, flex: 1, textAlign: 'right' },
  otpRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  otpInput: {
    width: 115,
    height: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    fontSize: 16,
    letterSpacing: 3,
  },
  verifyBtn: {
    flex: 1,
    height: 44,
    borderRadius: Radius.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  verifyText: { fontSize: 12 },
});
