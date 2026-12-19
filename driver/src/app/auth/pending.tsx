import React, { useCallback, useEffect, useState } from 'react';
import {
  AppState,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { Clock, CheckCircle2, MessageSquare, RefreshCw, XCircle } from 'lucide-react-native';
import { centrifugo } from '../../services/centrifugo';
import {
  presentLocalDriverStatusNotification,
  registerDriverPushToken,
} from '../../services/pushOfferService';

export default function DriverPendingApprovalScreen() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const user = useAuthStore((s) => s.user);
  const pendingToken = useAuthStore((s) => s.pendingToken);
  const approvalStatus = useAuthStore((s) => s.approvalStatus);
  const rejectionReason = useAuthStore((s) => s.rejectionReason);
  const logout = useAuthStore((s) => s.logout);
  const checkApprovalStatus = useAuthStore((s) => s.checkApprovalStatus);
  const setApproved = useAuthStore((s) => s.setApproved);
  const setRejected = useAuthStore((s) => s.setRejected);

  const [isChecking, setIsChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);

  const isRejected = approvalStatus === 'REJECTED';

  const syncStatusNow = useCallback(
    async (showMessage = false) => {
      const outcome = await checkApprovalStatus();
      if (outcome === 'ACTIVE') {
        router.replace('/(tabs)');
        return;
      }
      if (outcome === 'NEEDS_LOGIN') {
        setCheckMessage('تم تفعيل حسابك بنجاح! يمكنك الآن تسجيل الدخول للبدء.');
        await logout({ skipRemote: true });
        router.replace('/auth/login');
        return;
      }
      if (showMessage) {
        if (outcome === 'REJECTED') {
          setCheckMessage('تم رفض طلب الانضمام. يمكنك التواصل مع الدعم الفني.');
        } else {
          setCheckMessage('الحساب لا يزال قيد المراجعة والتدقيق الإداري. سنرسل لك إشعاراً فور تفعيله.');
        }
      }
    },
    [checkApprovalStatus, logout, router]
  );

  // Bind push token + real-time Centrifugo listener for instant activation or rejection
  useEffect(() => {
    if (!user?.id) return;

    if (pendingToken) {
      void registerDriverPushToken(pendingToken);
    }

    centrifugo.connect(user.id, pendingToken || undefined);

    const channel = `orders:driver_${user.id}`;
    const unsubscribe = centrifugo.subscribe(channel, (data) => {
      if (data?.event === 'DRIVER_APPROVED') {
        void presentLocalDriverStatusNotification(
          'تم قبول وتفعيل حساب الكابتن 🎉',
          data?.message || 'تهانينا! تم اعتماد حسابك ويمكنك الآن بدء العمل واستقبال الطلبات.'
        );
        void setApproved().then(() => {
          const state = useAuthStore.getState();
          if (state.isAuthenticated) {
            router.replace('/(tabs)');
          } else if (!state.isPendingApproval) {
            router.replace('/auth/login');
          }
        });
      } else if (data?.event === 'DRIVER_REJECTED') {
        const reason = data?.rejection_reason || '';
        void presentLocalDriverStatusNotification(
          'تحديث بخصوص طلب الانضمام',
          data?.message || 'تعذر قبول طلب انضمامك حالياً، يرجى مراجعة التفاصيل في التطبيق.'
        );
        void setRejected(reason);
      }
    });

    void syncStatusNow(false);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        centrifugo.connect(user.id, pendingToken || undefined);
        void syncStatusNow(false);
      }
    });

    const intervalId = setInterval(() => {
      void syncStatusNow(false);
    }, 12000);

    return () => {
      unsubscribe();
      appStateSub.remove();
      clearInterval(intervalId);
    };
  }, [user?.id, pendingToken, setApproved, setRejected, syncStatusNow, router]);

  const handleManualCheck = async () => {
    setIsChecking(true);
    setCheckMessage(null);
    await syncStatusNow(true);
    setIsChecking(false);
  };

  const handleSupportContact = () => {
    router.push('/support' as any);
  };

  const handleBackToLogin = async () => {
    await logout({ skipRemote: true });
    router.replace('/auth/login');
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.card,
            Shadows.soft,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View
            style={[
              styles.iconContainer,
              { backgroundColor: isRejected ? colors.dangerLight : colors.warningLight },
            ]}
          >
            {isRejected ? (
              <XCircle size={52} color={colors.danger} strokeWidth={2.2} />
            ) : (
              <Clock size={52} color={colors.warning} strokeWidth={2.2} />
            )}
          </View>

          <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.extraBold }]}>
            {isRejected ? 'تعذر قبول طلب الانضمام' : 'طلبك قيد المراجعة والتدقيق'}
          </Text>

          <Text style={[styles.description, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
            {isRejected
              ? `مرحباً ${user?.first_name || 'كابتن'}، تم مراجعة طلبك من قِبل الإدارة وتعذر اعتماده في الوقت الحالي.`
              : `مرحباً كابتن ${user?.first_name || ''}! يقوم فريق الإدارة حالياً بمراجعة بياناتك ووسيلة التوصيل.`}
          </Text>

          {isRejected ? (
            <View style={[styles.infoBox, { backgroundColor: colors.dangerLight, borderColor: colors.danger }]}>
              <XCircle size={20} color={colors.danger} />
              <Text style={[styles.infoText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                {rejectionReason
                  ? `سبب الرفض: ${rejectionReason}`
                  : 'يرجى التواصل مع مركز الدعم لمعرفة التفاصيل أو إعادة تقديم البيانات.'}
              </Text>
            </View>
          ) : (
            <View style={[styles.infoBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <CheckCircle2 size={20} color={colors.primary} />
              <Text style={[styles.infoText, { color: colors.text, fontFamily: Fonts.medium }]}>
                سيصلك إشعار فوري بمجرد قبول طلبك وتفعيله من لوحة المشرف، وسيفتح التطبيق تلقائياً على شاشة العمل.
              </Text>
            </View>
          )}

          {checkMessage ? (
            <View style={[styles.checkBanner, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.checkBannerText, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                {checkMessage}
              </Text>
            </View>
          ) : null}

          {/* Check Status Button */}
          <TouchableOpacity
            onPress={handleManualCheck}
            disabled={isChecking}
            activeOpacity={0.85}
            style={[styles.actionBtn, { backgroundColor: colors.primary }]}
          >
            {isChecking ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <>
                <RefreshCw size={18} color={colors.white} />
                <Text style={[styles.actionBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                  التحقق من حالة الطلب الآن
                </Text>
              </>
            )}
          </TouchableOpacity>

          {/* In-App Support Button */}
          <TouchableOpacity
            onPress={handleSupportContact}
            activeOpacity={0.85}
            style={[styles.actionBtn, { backgroundColor: colors.success }]}
          >
            <MessageSquare size={18} color={colors.white} />
            <Text style={[styles.actionBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
              تواصل مع مركز الدعم والمساعدة
            </Text>
          </TouchableOpacity>

          {/* Return to Login */}
          <TouchableOpacity
            onPress={handleBackToLogin}
            activeOpacity={0.8}
            style={[styles.returnBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
          >
            <Text style={[styles.returnBtnText, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
              العودة لصفحة تسجيل الدخول
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: Spacing.xl,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  card: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
  },
  iconContainer: {
    width: 96,
    height: 96,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  title: {
    fontSize: 22,
    textAlign: 'center',
  },
  description: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 22,
  },
  infoBox: {
    flexDirection: 'row-reverse',
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    gap: Spacing.sm,
    marginVertical: Spacing.xs,
    width: '100%',
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'right',
  },
  checkBanner: {
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    width: '100%',
  },
  checkBannerText: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  actionBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: 50,
    borderRadius: Radius.lg,
    gap: 8,
  },
  actionBtnText: {
    fontSize: 15,
  },
  returnBtn: {
    width: '100%',
    paddingVertical: 12,
    paddingHorizontal: Spacing.md,
    borderWidth: 1,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.xs,
  },
  returnBtnText: {
    fontSize: 13,
  },
});
