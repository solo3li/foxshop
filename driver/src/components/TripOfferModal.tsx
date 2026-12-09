import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, ActivityIndicator, Platform, Vibration } from 'react-native';
import { DeliveryTrip, useTripStore } from '../store/tripStore';
import { useThemeStore } from '../store/themeStore';
import { useSoundStore } from '../store/soundStore';
import { Fonts, Radius, Spacing } from '../constants/theme';
import { BellRing, Store, MapPin, DollarSign, Clock, X, Check, Volume2, RotateCcw, User } from 'lucide-react-native';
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
          osc.frequency.setValueAtTime(987.77, ctx.currentTime); // B5 note
          osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.2); // E5 note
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
      Vibration.vibrate([0, 500, 200, 500]);
    } catch {}
    return () => {};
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

  const activeOfferId = offer?.id || returnOffer?.id || null;
  const isReturn = !offer && !!returnOffer;

  useEffect(() => {
    if (!activeOfferId) return;
    setSecondsLeft(30);

    const stopAudio = orderSoundEnabled ? playDispatchRingtone() : () => {};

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
      clearInterval(timer);
      stopAudio();
    };
  }, [activeOfferId]);

  if (!offer && !returnOffer) return null;

  const isUrgent = secondsLeft <= 10;
  const progressPercent = Math.max(0, Math.min(100, (secondsLeft / 30) * 100));
  const loading = isActionLoading || isReturnSubmitting;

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
    <Modal visible={!!activeOfferId} transparent animationType="slide">
      <View style={[styles.backdrop, { backgroundColor: colors.overlay }]}>
        <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          
          {/* Visual Expiry Progress Bar */}
          <View style={[styles.timerProgressTrack, { backgroundColor: colors.surface }]}>
            <View
              style={[
                styles.timerProgressBar,
                {
                  width: `${progressPercent}%`,
                  backgroundColor: isUrgent ? colors.danger : colors.primary,
                },
              ]}
            />
          </View>

          {/* Top Header with Alert and Timer */}
          <View style={styles.header}>
            <View
              style={[
                styles.timerBadge,
                { backgroundColor: isUrgent ? colors.dangerLight : colors.primaryLight },
              ]}
            >
              <Clock size={16} color={isUrgent ? colors.danger : colors.primary} />
              <Text
                style={[
                  styles.timerText,
                  { color: isUrgent ? colors.danger : colors.primary, fontFamily: Fonts.bold },
                ]}
              >
                متبقي {secondsLeft} ثانية
              </Text>
            </View>

            <View style={styles.titleRow}>
              <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                {isReturn ? 'مهمة إرجاع أوردر جديد!' : 'طلب توصيل جديد!'}
              </Text>
              <View
                style={[
                  styles.iconPulse,
                  { backgroundColor: isUrgent ? colors.dangerLight : (isReturn ? '#FFF7ED' : colors.primaryLight) },
                ]}
              >
                {isReturn ? (
                  <RotateCcw size={20} color={isUrgent ? colors.danger : '#EA580C'} />
                ) : (
                  <BellRing size={20} color={isUrgent ? colors.danger : colors.primary} />
                )}
              </View>
            </View>
          </View>

          {/* Big Earnings Callout */}
          <View style={[styles.earningsCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.earningsLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
              {isReturn ? `أرباح رحلة الإرجاع (#${returnOffer?.order_number})` : 'أرباحك المتوقعة من هذا الطلب'}
            </Text>
            <View style={styles.earningsAmountRow}>
              <Text style={[styles.currency, { color: isReturn ? '#EA580C' : colors.primary, fontFamily: Fonts.bold }]}>ج.م</Text>
              <Text style={[styles.earningsAmount, { color: isReturn ? '#EA580C' : colors.primary, fontFamily: Fonts.extraBold }]}>
                {isReturn ? (returnOffer?.driver_earnings || '15.00') : offer?.driver_earnings}
              </Text>
            </View>
            <Text style={[styles.distanceText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              {isReturn
                ? `قيمة المرتجع: ${returnOffer?.refund_amount} ج.م${returnOffer?.items?.length ? ` • ${returnOffer.items.length} أصناف` : ''}`
                : `المسافة المقدرة: ${offer?.distance_km} كم`}
            </Text>
          </View>

          {/* Locations */}
          <View style={styles.routeDetails}>
            {isReturn ? (
              <>
                {/* Return Step 1: Customer */}
                <View style={styles.routeItem}>
                  <View style={[styles.routeIcon, { backgroundColor: '#EFF6FF' }]}>
                    <User size={18} color="#2563EB" />
                  </View>
                  <View style={styles.routeTextContainer}>
                    <Text style={[styles.routeType, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                      1. استلام المرتجع من العميل
                    </Text>
                    <Text style={[styles.routeName, { color: colors.text, fontFamily: Fonts.bold }]}>
                      {returnOffer?.customer_name || 'العميل'}
                    </Text>
                    <Text style={[styles.routeAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                      {returnOffer?.customer_address || 'موقع العميل محدد على الخريطة'}
                    </Text>
                  </View>
                </View>

                <View style={[styles.dividerVertical, { borderColor: colors.border }]} />

                {/* Return Step 2: Store */}
                <View style={styles.routeItem}>
                  <View style={[styles.routeIcon, { backgroundColor: '#FFF7ED' }]}>
                    <Store size={18} color="#EA580C" />
                  </View>
                  <View style={styles.routeTextContainer}>
                    <Text style={[styles.routeType, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                      2. إرجاع الطلب إلى المتجر
                    </Text>
                    <Text style={[styles.routeName, { color: colors.text, fontFamily: Fonts.bold }]}>
                      {returnOffer?.restaurant_name || 'المتجر'}
                    </Text>
                    <Text style={[styles.routeAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                      {returnOffer?.restaurant_address || 'موقع المتجر محدد على الخريطة'}
                    </Text>
                  </View>
                </View>
              </>
            ) : (
              <>
                {/* Store */}
                <View style={styles.routeItem}>
                  <View style={[styles.routeIcon, { backgroundColor: colors.primaryLight }]}>
                    <Store size={18} color={colors.primary} />
                  </View>
                  <View style={styles.routeTextContainer}>
                    <Text style={[styles.routeType, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                      استلام من المطعم
                    </Text>
                    <Text style={[styles.routeName, { color: colors.text, fontFamily: Fonts.bold }]}>
                      {offer?.restaurant?.name || (offer as any)?.restaurant_name || 'المطعم'}
                    </Text>
                    <Text style={[styles.routeAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                      {offer?.restaurant?.address_text || (offer as any)?.restaurant_address || 'العنوان محدد على الخريطة'}
                    </Text>
                  </View>
                </View>

                <View style={[styles.dividerVertical, { borderColor: colors.border }]} />

                {/* Customer */}
                <View style={styles.routeItem}>
                  <View style={[styles.routeIcon, { backgroundColor: colors.secondaryLight }]}>
                    <MapPin size={18} color={colors.secondary} />
                  </View>
                  <View style={styles.routeTextContainer}>
                    <Text style={[styles.routeType, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                      توصيل إلى العميل
                    </Text>
                    <Text style={[styles.routeName, { color: colors.text, fontFamily: Fonts.bold }]}>
                      {offer?.customer
                        ? `${offer.customer.first_name || ''} ${offer.customer.last_name || ''}`.trim()
                        : ((offer as any)?.customer_name || 'العميل')}
                    </Text>
                    <Text style={[styles.routeAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                      {offer?.delivery_address?.street || 'العنوان محدد على الخريطة'}
                    </Text>
                  </View>
                </View>
              </>
            )}
          </View>

          {/* Action Buttons */}
          <View style={styles.actionsRow}>
            <TouchableOpacity
              onPress={handleRejectPress}
              disabled={loading}
              activeOpacity={0.8}
              style={[styles.rejectButton, { borderColor: colors.border, backgroundColor: colors.surface }]}
            >
              <X size={20} color={colors.danger} />
              <Text style={[styles.rejectButtonText, { color: colors.danger, fontFamily: Fonts.bold }]}>
                رفض
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleAcceptPress}
              disabled={loading}
              activeOpacity={0.8}
              style={[styles.acceptButton, { backgroundColor: isReturn ? '#EA580C' : colors.primary }]}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Check size={20} color="#FFFFFF" strokeWidth={2.5} />
                  <Text style={[styles.acceptButtonText, { fontFamily: Fonts.bold }]}>
                    {isReturn ? 'قبول رحلة الإرجاع' : 'قبول الطلب'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.xl,
    elevation: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -5 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    gap: Spacing.md,
  },
  timerProgressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    width: '100%',
    marginBottom: 4,
  },
  timerProgressBar: {
    height: '100%',
    borderRadius: 2,
  },
  header: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  titleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 20,
  },
  iconPulse: {
    width: 38,
    height: 38,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerBadge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
    gap: 4,
  },
  timerText: {
    fontSize: 13,
  },
  earningsCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.md,
    alignItems: 'center',
    gap: 4,
  },
  earningsLabel: {
    fontSize: 13,
  },
  earningsAmountRow: {
    flexDirection: 'row-reverse',
    alignItems: 'baseline',
    gap: 4,
  },
  currency: {
    fontSize: 16,
  },
  earningsAmount: {
    fontSize: 32,
  },
  distanceText: {
    fontSize: 13,
  },
  routeDetails: {
    gap: Spacing.sm,
  },
  routeItem: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  routeIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  routeTextContainer: {
    flex: 1,
    alignItems: 'flex-end',
  },
  routeType: {
    fontSize: 12,
  },
  routeName: {
    fontSize: 15,
  },
  routeAddress: {
    fontSize: 13,
    textAlign: 'right',
  },
  dividerVertical: {
    height: 12,
    borderRightWidth: 2,
    borderStyle: 'dashed',
    marginRight: 17,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    marginTop: Spacing.sm,
  },
  rejectButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: 6,
  },
  rejectButtonText: {
    fontSize: 16,
  },
  acceptButton: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    borderRadius: Radius.lg,
    gap: 6,
    elevation: 4,
    shadowColor: '#D70F64',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  acceptButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
  },
});
