import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { Clock, CheckCircle2, MessageSquare, RefreshCw } from 'lucide-react-native';
import { centrifugo } from '../../services/centrifugo';

export default function DriverPendingApprovalScreen() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const checkApprovalStatus = useAuthStore((s) => s.checkApprovalStatus);
  const setApproved = useAuthStore((s) => s.setApproved);

  const [isChecking, setIsChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);

  // Real-time listener via Centrifugo for instant auto-approval
  useEffect(() => {
    if (!user?.id) return;
    centrifugo.connect(user.id);

    const channel = `orders:driver_${user.id}`;
    const unsubscribe = centrifugo.subscribe(channel, (data) => {
      if (data?.event === 'DRIVER_APPROVED') {
        setApproved();
        router.replace('/(tabs)');
      }
    });

    return () => {
      unsubscribe();
    };
  }, [user?.id, setApproved, router]);

  const handleManualCheck = async () => {
    setIsChecking(true);
    setCheckMessage(null);
    const isApproved = await checkApprovalStatus();
    setIsChecking(false);

    if (isApproved) {
      router.replace('/(tabs)');
    } else {
      setCheckMessage('الحساب لا يزال قيد المراجعة والتدقيق الإداري. سنرسل لك إشعاراً فور تفعيله.');
    }
  };

  const handleSupportContact = () => {
    router.push('/support' as any);
  };

  const handleBackToLogin = async () => {
    await logout();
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
          <View style={[styles.iconContainer, { backgroundColor: colors.warningLight }]}>
            <Clock size={52} color={colors.warning} strokeWidth={2.2} />
          </View>

          <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.extraBold }]}>
            طلبك قيد المراجعة والتدقيق
          </Text>

          <Text style={[styles.description, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
            مرحباً كابتن {user?.first_name || ''}! يقوم فريق الإدارة حالياً بمراجعة بياناتك ووسيلة التوصيل.
          </Text>

          <View style={[styles.infoBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <CheckCircle2 size={20} color={colors.primary} />
            <Text style={[styles.infoText, { color: colors.text, fontFamily: Fonts.medium }]}>
              يتم فحص الطلبات بسرعة، وسيتم تفعيل حسابك ونقلك لشاشة العمل تلقائياً فور موافقة الإدارة.
            </Text>
          </View>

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
                  التحقق من تفعيل الحساب الآن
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
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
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
