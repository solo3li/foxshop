import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  AppState,
  Platform,
  Vibration,
  Animated,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DeliveryTrip, useTripStore } from '../store/tripStore';
import { useThemeStore } from '../store/themeStore';
import { useSoundStore } from '../store/soundStore';
import { Fonts, Radius } from '../constants/theme';
import { BellRing, Store, MapPin, Clock, X, Check, RotateCcw, User } from 'lucide-react-native';
import { DriverReturnTask } from './ActiveReturnCard';

interface TripOfferModalProps {
  offer: DeliveryTrip | null;
  onAccept: (tripId: string) => Promise<void>;
  onReject: (tripId: string) => Promise<void>;
  returnOffer?: DriverReturnTask | null;
  onAcceptReturn?: (returnId: string) => Promise<void>;
  onRejectReturn?: (returnId: string) => Promise<void>;
}

function playDispatchRingtone() {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return () => {};
      const ctx = new AudioCtx();
      let active = true;

      const playBeep = () => {
        if (!active || ctx.state === 'closed') return;
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(987.77, ctx.currentTime);
          osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.2);
          gain.gain.setValueAtTime(0.25, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.22);
          osc.start();
          osc.stop(ctx.currentTime + 0.25);
        } catch {}
      };

      playBeep();
      const interval = setInterval(playBeep, 800);
      return () => {
        active = false;
        clearInterval(interval);
        ctx.close().catch(() => {});
      };
    } catch {
      return () => {};
    }
  } else {
    try {
      Vibration.vibrate([0, 500, 300, 500], true);
    } catch {}
    return () => {
      try {
        Vibration.cancel();
      } catch {}
    };
  }
}

export const TripOfferModal: React.FC<TripOfferModalProps> = ({
  offer,
  onAccept,
  onReject,
  returnOffer,
  onAcceptReturn,
  onRejectReturn,
}) => {
  const { colors } = useThemeStore();
  const { orderSoundEnabled } = useSoundStore();
  const { isActionLoading } = useTripStore();
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [isReturnSubmitting, setIsReturnSubmitting] = useState(false);

  const pulseAnim = useRef(new Animated.Value(1)).current;

  const activeOfferId = offer?.id || returnOffer?.id || null;
  const isReturn = !offer && !!returnOffer;

  useEffect(() => {
    if (!activeOfferId) return;
    setSecondsLeft(30);

    let pulseLoop: Animated.CompositeAnimation | null = null;
    try {
      pulseLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.18, duration: 650, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 650, useNativeDriver: true }),
        ])
      );
      pulseLoop.start();
    } catch {}

    const stopAudio =
      orderSoundEnabled && AppState.currentState === 'active'
        ? playDispatchRingtone()
        : () => {};

    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          stopAudio();
          if (offer) {
            onReject(offer.id);
          } else if (returnOffer && onRejectReturn) {
            onRejectReturn(returnOffer.id);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      try {
        pulseLoop?.stop();
      } catch {}
      clearInterval(timer);
      stopAudio();
    };
  }, [activeOfferId]);

  if (!offer && !returnOffer) return null;

  const isUrgent = secondsLeft <= 10;
  const progressPercent = Math.max(0, Math.min(100, (secondsLeft / 30) * 100));
  const loading = isActionLoading || isReturnSubmitting;
  const isAssistantOffer = !isReturn && offer?.offer_role === 'ASSISTANT';
  const isLargeOrder = !isReturn && Boolean(offer?.is_large_order);
  const accentColor = isReturn ? '#EA580C' : (isAssistantOffer ? '#2563EB' : colors.primary);
  const orderNumber = isReturn
    ? returnOffer?.order_number
    : (offer?.order_number || (offer as any)?.order?.order_number);

  const handleRejectPress = async () => {
    if (offer) {
      await onReject(offer.id);
    } else if (returnOffer && onRejectReturn) {
      setIsReturnSubmitting(true);
      try {
        await onRejectReturn(returnOffer.id);
      } finally {
        setIsReturnSubmitting(false);
      }
    }
  };

  const handleAcceptPress = async () => {
    if (offer) {
      await onAccept(offer.id);
    } else if (returnOffer && onAcceptReturn) {
      setIsReturnSubmitting(true);
      try {
        await onAcceptReturn(returnOffer.id);
      } finally {
        setIsReturnSubmitting(false);
      }
    }
  };

  return (
    <Modal visible={!!activeOfferId} transparent={false} animationType="slide">
      <SafeAreaView
        edges={['top', 'bottom']}
        style={[styles.fullScreen, { backgroundColor: colors.card }]}
      >
        {/* Top Countdown Progress Track */}
        <View style={[styles.timerProgressTrack, { backgroundColor: colors.surface }]}>
          <View
            style={[
              styles.timerProgressBar,
              {
                width: `${progressPercent}%`,
                backgroundColor: isUrgent ? colors.danger : accentColor,
              },
            ]}
          />
        </View>

        {/* Top Bar: Countdown Timer + Order Number */}
        <View style={styles.topMetaRow}>
          <View
            style={[
              styles.timerBadge,
              { backgroundColor: isUrgent ? colors.dangerLight : colors.surface },
            ]}
          >
            <Clock size={15} color={isUrgent ? colors.danger : accentColor} />
            <Text
              style={[
                styles.timerText,
                { color: isUrgent ? colors.danger : colors.text, fontFamily: Fonts.bold },
              ]}
            >
              متبقي {secondsLeft} ثانية
            </Text>
          </View>

          {orderNumber ? (
            <Text style={[styles.orderNumText, { color: colors.textSecondary, fontFamily: Fonts.bold }]}>
              #{orderNumber}
            </Text>
          ) : null}
        </View>

        {/* Incoming Call Pulse Header */}
        <View style={styles.callHeader}>
          <Animated.View
            style={[
              styles.pulseOuterRing,
              {
                borderColor: isUrgent ? colors.danger : accentColor,
                transform: [{ scale: pulseAnim }],
              },
            ]}
          >
            <View
              style={[
                styles.pulseInnerCircle,
                { backgroundColor: isUrgent ? colors.dangerLight : colors.surface },
              ]}
            >
              {isReturn ? (
                <RotateCcw size={34} color={isUrgent ? colors.danger : '#EA580C'} />
              ) : (
                <BellRing size={34} color={isUrgent ? colors.danger : colors.primary} />
              )}
            </View>
          </Animated.View>

          <Text style={[styles.callTitle, { color: colors.text, fontFamily: Fonts.extraBold }]}>
            {isReturn
              ? 'مهمة إرجاع واردة'
              : isAssistantOffer
                ? 'طلب مساعدة كابتن'
                : isLargeOrder
                  ? 'أوردر كبير وارد'
                  : 'طلب توصيل وارد'}
          </Text>
          <Text style={[styles.callSubtitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            {isReturn
              ? 'استلام المرتجع من العميل وإرجاعه للمتجر'
              : isAssistantOffer
                ? `مساعدة القائد ${offer?.leader_name || 'الكابتن'} في توصيل أوردر كبير`
                : isLargeOrder
                  ? 'أنت قائد الرحلة — سيتم إسناد مساعدين لك عند القبول'
                  : 'استلام الطلب من المتجر وتوصيله للعميل'}
          </Text>
        </View>

        <View style={[styles.hairline, { backgroundColor: colors.border }]} />

        {/* Seamless Earnings Section */}
        <View style={styles.earningsSection}>
          <Text style={[styles.earningsLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            أرباحك المتوقعة
          </Text>
          <View style={styles.earningsAmountRow}>
            <Text style={[styles.currency, { color: accentColor, fontFamily: Fonts.bold }]}>ج.م</Text>
            <Text style={[styles.earningsAmount, { color: accentColor, fontFamily: Fonts.extraBold }]}>
              {isReturn ? (returnOffer?.driver_earnings || '15.00') : offer?.driver_earnings}
            </Text>
          </View>
          <Text style={[styles.distanceText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
            {isReturn
              ? `قيمة المرتجع: ${returnOffer?.refund_amount} ج.م`
              : `المسافة المقدرة: ${offer?.distance_km} كم`}
          </Text>
        </View>

        <View style={[styles.hairline, { backgroundColor: colors.border }]} />

        {/* Seamless 2-Stop Route Section */}
        <View style={styles.routeSection}>
          {isReturn ? (
            <>
              <View style={styles.routeItem}>
                <View style={[styles.routeDot, { backgroundColor: '#2563EB' }]}>
                  <User size={16} color="#FFFFFF" />
                </View>
                <View style={styles.routeTextContainer}>
                  <Text style={[styles.routeType, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    1. استلام المرتجع من العميل
                  </Text>
                  <Text style={[styles.routeName, { color: colors.text, fontFamily: Fonts.bold }]} numberOfLines={1}>
                    {returnOffer?.customer_name || 'العميل'}
                  </Text>
                  <Text style={[styles.routeAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]} numberOfLines={2}>
                    {returnOffer?.customer_address || 'موقع العميل محدد على الخريطة'}
                  </Text>
                </View>
              </View>

              <View style={[styles.hairline, { backgroundColor: colors.border, marginVertical: 14 }]} />

              <View style={styles.routeItem}>
                <View style={[styles.routeDot, { backgroundColor: '#EA580C' }]}>
                  <Store size={16} color="#FFFFFF" />
                </View>
                <View style={styles.routeTextContainer}>
                  <Text style={[styles.routeType, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    2. إرجاع الطلب إلى المتجر
                  </Text>
                  <Text style={[styles.routeName, { color: colors.text, fontFamily: Fonts.bold }]} numberOfLines={1}>
                    {returnOffer?.restaurant_name || 'المتجر'}
                  </Text>
                  <Text style={[styles.routeAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]} numberOfLines={2}>
                    {returnOffer?.restaurant_address || 'موقع المتجر محدد على الخريطة'}
                  </Text>
                </View>
              </View>
            </>
          ) : (
            <>
              <View style={styles.routeItem}>
                <View style={[styles.routeDot, { backgroundColor: colors.primary }]}>
                  <Store size={16} color="#FFFFFF" />
                </View>
                <View style={styles.routeTextContainer}>
                  <Text style={[styles.routeType, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    1. الاستلام من المطعم
                  </Text>
                  <Text style={[styles.routeName, { color: colors.text, fontFamily: Fonts.bold }]} numberOfLines={1}>
                    {offer?.restaurant?.name || (offer as any)?.restaurant_name || 'المطعم'}
                  </Text>
                  <Text style={[styles.routeAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]} numberOfLines={2}>
                    {offer?.restaurant?.address_text || (offer as any)?.restaurant_address || 'العنوان محدد على الخريطة'}
                  </Text>
                </View>
              </View>

              <View style={[styles.hairline, { backgroundColor: colors.border, marginVertical: 14 }]} />

              <View style={styles.routeItem}>
                <View style={[styles.routeDot, { backgroundColor: '#10B981' }]}>
                  <MapPin size={16} color="#FFFFFF" />
                </View>
                <View style={styles.routeTextContainer}>
                  <Text style={[styles.routeType, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    2. التوصيل إلى العميل
                  </Text>
                  <Text style={[styles.routeName, { color: colors.text, fontFamily: Fonts.bold }]} numberOfLines={1}>
                    {offer?.customer
                      ? `${offer.customer.first_name || ''} ${offer.customer.last_name || ''}`.trim()
                      : ((offer as any)?.customer_name || 'العميل')}
                  </Text>
                  <Text style={[styles.routeAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]} numberOfLines={2}>
                    {offer?.delivery_address?.street || 'العنوان محدد على الخريطة'}
                  </Text>
                </View>
              </View>
            </>
          )}
        </View>

        {/* Bottom Circular Incoming-Call Action Buttons */}
        <View style={styles.callActionsFooter}>
          <View style={styles.callActionCol}>
            <TouchableOpacity
              onPress={handleRejectPress}
              disabled={loading}
              activeOpacity={0.8}
              style={[styles.circleRejectBtn, { backgroundColor: colors.danger }]}
              accessibilityLabel="رفض"
            >
              <X size={30} color="#FFFFFF" strokeWidth={2.6} />
            </TouchableOpacity>
            <Text style={[styles.circleBtnLabel, { color: colors.danger, fontFamily: Fonts.bold }]}>
              رفض
            </Text>
          </View>

          <View style={styles.callActionCol}>
            <TouchableOpacity
              onPress={handleAcceptPress}
              disabled={loading}
              activeOpacity={0.8}
              style={[styles.circleAcceptBtn, { backgroundColor: '#10B981' }]}
              accessibilityLabel="قبول"
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" size="large" />
              ) : (
                <Check size={34} color="#FFFFFF" strokeWidth={2.8} />
              )}
            </TouchableOpacity>
            <Text style={[styles.circleBtnLabel, { color: '#10B981', fontFamily: Fonts.bold }]}>
              {isReturn ? 'قبول الإرجاع' : 'قبول الطلب'}
            </Text>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  fullScreen: {
    flex: 1,
    justifyContent: 'space-between',
  },
  timerProgressTrack: {
    height: 4,
    width: '100%',
  },
  timerProgressBar: {
    height: '100%',
  },
  topMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  timerBadge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  timerText: {
    fontSize: 13,
  },
  orderNumText: {
    fontSize: 14,
  },
  callHeader: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 14,
  },
  pulseOuterRing: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  pulseInnerCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callTitle: {
    fontSize: 22,
    textAlign: 'center',
  },
  callSubtitle: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: 4,
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
    opacity: 0.75,
  },
  earningsSection: {
    alignItems: 'center',
    paddingVertical: 18,
    paddingHorizontal: 20,
  },
  earningsLabel: {
    fontSize: 12,
    marginBottom: 4,
  },
  earningsAmountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  earningsAmount: {
    fontSize: 40,
    lineHeight: 46,
  },
  currency: {
    fontSize: 18,
  },
  distanceText: {
    fontSize: 13,
    marginTop: 4,
  },
  routeSection: {
    paddingHorizontal: 22,
    paddingVertical: 18,
  },
  routeItem: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
  },
  routeDot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeTextContainer: {
    flex: 1,
    alignItems: 'flex-end',
  },
  routeType: {
    fontSize: 11,
  },
  routeName: {
    fontSize: 16,
    marginTop: 1,
    textAlign: 'right',
  },
  routeAddress: {
    fontSize: 12,
    marginTop: 2,
    textAlign: 'right',
  },
  callActionsFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 24,
  },
  callActionCol: {
    alignItems: 'center',
    gap: 8,
  },
  circleRejectBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleAcceptBtn: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleBtnLabel: {
    fontSize: 14,
  },
});
