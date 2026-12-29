import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowRight, Headphones, Lock, Upload } from 'lucide-react-native';
import { useThemeStore } from '../store/themeStore';
import { useAuthStore } from '../store/authStore';
import { Fonts, Shadows } from '../constants/theme';

interface PendingLockedFeatureViewProps {
  title: string;
  description: string;
}

export function PendingLockedFeatureView({
  title,
  description,
}: PendingLockedFeatureViewProps) {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const approvalStatus = useAuthStore((s) => s.approvalStatus);
  const isSuspended = useAuthStore((s) => s.isSuspended);
  const suspensionType = useAuthStore((s) => s.suspensionType);
  const isRejected = !isSuspended && approvalStatus === 'REJECTED';
  const isPermanentBan = isSuspended && suspensionType === 'PERMANENT';
  const isTempSusp = isSuspended && suspensionType === 'TEMPORARY';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          Shadows.soft,
          { backgroundColor: colors.card, borderBottomColor: colors.borderLight },
        ]}
      >
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          activeOpacity={0.8}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>{title}</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.center}>
        <View
          style={[
            styles.card,
            Shadows.soft,
            { backgroundColor: colors.card, borderColor: colors.borderLight },
          ]}
        >
          <View
            style={[
              styles.lockCircle,
              {
                backgroundColor:
                  isRejected || (isSuspended && !isTempSusp)
                    ? `${colors.danger}14`
                    : isTempSusp
                      ? `${colors.warning}16`
                      : colors.primaryLight,
              },
            ]}
          >
            <Lock
              size={28}
              color={
                isRejected || (isSuspended && !isTempSusp)
                  ? colors.danger
                  : isTempSusp
                    ? colors.warning
                    : colors.primary
              }
            />
          </View>

          <Text style={[styles.title, { color: colors.text }]}>
            {isPermanentBan
              ? 'القسم مقفول — الحساب معطّل نهائياً'
              : isSuspended
                ? 'القسم مقفول — الحساب موقوف عن العمل حالياً'
                : isRejected
                  ? 'القسم مقفول — الحساب بحاجة لتحديث المستندات'
                  : 'القسم مقفول حتى اعتماد الحساب'}
          </Text>

          <Text style={[styles.desc, { color: colors.textSecondary }]}>{description}</Text>

          <View style={styles.actions}>
            {isRejected ? (
              <TouchableOpacity
                onPress={() => router.push('/auth/resubmit' as any)}
                activeOpacity={0.85}
                style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
              >
                <Upload size={16} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>تعديل وإعادة إرسال المستندات</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => router.replace('/(tabs)')}
                activeOpacity={0.85}
                style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.primaryBtnText}>متابعة حالة الطلب</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={() => router.push('/support' as any)}
              activeOpacity={0.8}
              style={[
                styles.secondaryBtn,
                { backgroundColor: colors.surface, borderColor: colors.borderLight },
              ]}
            >
              <Headphones size={16} color={colors.text} />
              <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
                تواصل مع الدعم الفني
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontFamily: Fonts.bold,
  },
  headerSpacer: {
    width: 38,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 12,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  lockCircle: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 17,
    fontFamily: Fonts.extraBold,
    textAlign: 'center',
  },
  desc: {
    fontSize: 13.5,
    fontFamily: Fonts.regular,
    textAlign: 'center',
    lineHeight: 21,
  },
  actions: {
    width: '100%',
    gap: 10,
    marginTop: 8,
  },
  primaryBtn: {
    height: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontFamily: Fonts.extraBold,
  },
  secondaryBtn: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontFamily: Fonts.bold,
  },
});
