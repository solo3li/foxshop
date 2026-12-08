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
import { Store, KeyRound, CheckCircle2, Navigation, X, MapPin } from 'lucide-react-native';
import { api } from '../services/api';
import { useThemeStore } from '../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../constants/theme';

export interface SettlementStop {
  stop_order: number;
  restaurant_id: string;
  restaurant_name: string;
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
  onClose: () => void;
  onExitMode?: () => void;
}

export const SettlementRouteCard: React.FC<SettlementRouteCardProps> = ({
  routeData,
  onRefreshRoute,
  onStopSettled,
  onAllSettled,
  onClose,
  onExitMode,
}) => {
  const { colors } = useThemeStore();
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
        Alert.alert('تم إغلاق الشفت', 'تم تسليم جميع العهد للمتاجر وإغلاق الشفت بنجاح ✅');
        onAllSettled();
      } else {
        onStopSettled?.(activeStop);
        await onRefreshRoute(activeStop);
      }
    } else {
      setErrorText(res.error || 'رمز التسوية غير صحيح');
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card }]}>
      <View style={[styles.header, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, paddingBottom: Spacing.sm }]}>
        <TouchableOpacity onPress={onClose} style={[styles.closeBtn, { backgroundColor: colors.surface }]}>
          <X size={16} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.extraBold }]}>
            رحلة تخليص العهد ({routeData.stops_count} متاجر)
          </Text>
          <Text style={[styles.sub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
            المسار: {routeData.total_distance_km} كم • ~{routeData.duration_mins} د • العهدة: {routeData.cash_in_hand.toFixed(0)} ج.م
          </Text>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ gap: Spacing.sm, paddingVertical: Spacing.xs }}>
        {routeData.stops.map((st) => {
          const isSel = activeStop?.restaurant_id === st.restaurant_id;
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
              <View style={[styles.stopBadge, { backgroundColor: isSel ? colors.primary : '#EA580C' }]}>
                <Text style={[styles.stopChipNum, { color: '#FFFFFF', fontFamily: Fonts.extraBold }]}>
                  {st.stop_order}
                </Text>
              </View>
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Text style={[styles.stopChipName, { color: colors.text, fontFamily: Fonts.bold }]} numberOfLines={1}>
                  {st.restaurant_name}
                </Text>
                <Text style={[styles.stopChipAmt, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                  {st.total_goods_amount} ج.م • {st.orders_count} طلب • {st.distance_from_prev_km} كم
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {activeStop ? (
        <View style={[styles.activeBox, { backgroundColor: colors.surface }]}>
          <View style={styles.stopHeader}>
            <Store size={18} color={colors.primary} />
            <Text style={[styles.stopTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
              محطة #{activeStop.stop_order}: {activeStop.restaurant_name} — {activeStop.total_goods_amount} ج.م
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
                  backgroundColor: colors.card,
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
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <KeyRound size={15} color="#FFFFFF" />
                  <Text style={[styles.verifyText, { fontFamily: Fonts.bold }]}>تسوية المحطة</Text>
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
};

const styles = StyleSheet.create({
  card: {
    flex: 1,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  closeBtn: {
    width: 32,
    height: 32,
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
  },
  stopChipNum: { fontSize: 13 },
  stopChipName: { fontSize: 13 },
  stopChipAmt: { fontSize: 11 },
  exitBtn: {
    height: 38,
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
    height: 40,
    borderRadius: Radius.md,
    borderWidth: 1,
    fontSize: 16,
    letterSpacing: 3,
  },
  verifyBtn: {
    flex: 1,
    height: 40,
    borderRadius: Radius.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  verifyText: { color: '#FFFFFF', fontSize: 12 },
});
