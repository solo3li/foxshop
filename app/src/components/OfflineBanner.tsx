import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { WifiOff } from 'lucide-react-native';

interface OfflineBannerProps {
  onReconnect?: () => void;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({ onReconnect }) => {
  const [isOffline, setIsOffline] = useState(false);
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    // On Web, NetInfo's isInternetReachable ping fails due to CORS and causes false offline banners.
    // Rely on the native browser navigator.onLine + online/offline events instead.
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const updateFromBrowser = () => {
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        setIsOffline(offline);
        if (wasOfflineRef.current && !offline) {
          onReconnect?.();
        }
        wasOfflineRef.current = offline;
      };
      updateFromBrowser();
      window.addEventListener('online', updateFromBrowser);
      window.addEventListener('offline', updateFromBrowser);
      return () => {
        window.removeEventListener('online', updateFromBrowser);
        window.removeEventListener('offline', updateFromBrowser);
      };
    }

    const unsubscribe = NetInfo.addEventListener((state) => {
      const offline = state.isConnected === false || state.isInternetReachable === false;
      setIsOffline(offline);
      if (wasOfflineRef.current && !offline) {
        onReconnect?.();
      }
      wasOfflineRef.current = offline;
    });
    return () => unsubscribe();
  }, [onReconnect]);

  if (!isOffline) return null;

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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    zIndex: 999,
    paddingTop: Platform.OS === 'ios' ? 44 : 10,
  },
  text: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    fontFamily: 'Tajawal_700Bold',
  },
});
