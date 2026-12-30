import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { WifiOff } from 'lucide-react-native';
import { useTripStore } from '../store/tripStore';

interface OfflineBannerProps {
  onReconnect?: () => void;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({ onReconnect }) => {
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const wasOfflineRef = useRef(false);
  const hasActiveTrip = useTripStore((s) => Boolean(s.activeTrip));

  useEffect(() => {
    const applyOffline = (offline: boolean) => {
      setIsOffline(offline);
      if (wasOfflineRef.current && !offline) {
        onReconnect?.();
      }
      wasOfflineRef.current = offline;
    };

    const unsubscribe = NetInfo.addEventListener((state) => {
      const offline =
        state.isConnected === false ||
        (Platform.OS !== 'web' && state.isInternetReachable === false);
      applyOffline(offline);
    });

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onOnline = () => applyOffline(false);
      const onOffline = () => applyOffline(true);
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      return () => {
        unsubscribe();
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    }

    return () => unsubscribe();
  }, [onReconnect]);

  if (!isOffline) return null;

  if (hasActiveTrip) {
    return (
      <View style={[styles.banner, styles.bannerCalm]}>
        <WifiOff size={15} color="#92400E" />
        <Text style={[styles.text, styles.textCalm]}>
          انقطاع مؤقت للإنترنت — الملاحة مستمرة على آخر مسار محفوظ
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.banner}>
      <WifiOff size={16} color="#FFFFFF" />
      <Text style={styles.text}>لا يوجد اتصال بالإنترنت — جاري انتظار عودة الشبكة</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    backgroundColor: '#DC2626',
    paddingVertical: 8,
    paddingHorizontal: 14,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    zIndex: 999,
    paddingTop: Platform.OS === 'ios' ? 44 : 10,
  },
  bannerCalm: {
    backgroundColor: '#FEF3C7',
    borderBottomWidth: 1,
    borderBottomColor: '#F59E0B',
  },
  text: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    fontFamily: 'Tajawal_700Bold',
  },
  textCalm: {
    color: '#92400E',
  },
});
