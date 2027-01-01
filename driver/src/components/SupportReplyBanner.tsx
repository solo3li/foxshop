import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { centrifugo } from '../services/centrifugo';
import { queryClient } from '../services/monitoring';
import { Fonts } from '../constants/theme';

interface BannerState {
  ticketId: string;
  title: string;
  body: string;
}

export const SupportReplyBanner: React.FC<{ userId?: string | null }> = ({ userId }) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [banner, setBanner] = useState<BannerState | null>(null);

  useEffect(() => {
    if (!userId) return;
    centrifugo.connect(userId);
    const unsub = centrifugo.subscribe(`support:user_${userId}`, (data: any) => {
      if (!data) return;
      if (data.event === 'new_message' && data.sender_id && String(data.sender_id) !== String(userId)) {
        const preview = (data.message_text || 'تم إرسال مرفق جديد').trim();
        setBanner({
          ticketId: String(data.ticket_id),
          title: `رد من الدعم — تذكرة #${data.ticket_number || ''}`,
          body: preview,
        });
        queryClient.invalidateQueries({ queryKey: ['driver-notifications'] });
      } else if (data.event === 'ticket_status_changed' && data.ticket_id) {
        setBanner({
          ticketId: String(data.ticket_id),
          title: `تحديث تذكرة #${data.ticket_number || ''}`,
          body: `الحالة الجديدة: ${data.status_display || data.status || ''}`,
        });
        queryClient.invalidateQueries({ queryKey: ['driver-notifications'] });
      }
    });
    return () => unsub();
  }, [userId]);

  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 6500);
    return () => clearTimeout(t);
  }, [banner]);

  if (!banner) return null;

  return (
    <View style={[styles.wrap, { top: Math.max(insets.top + 8, 12) }]} pointerEvents="box-none">
      <Pressable
        style={styles.card}
        onPress={() => {
          const tid = banner.ticketId;
          setBanner(null);
          router.push(`/support/${tid}` as any);
        }}
      >
        <TouchableOpacity
          onPress={() => setBanner(null)}
          hitSlop={8}
          style={styles.closeBtn}
          accessibilityLabel="إغلاق التنبيه"
        >
          <X size={16} color="#64748B" />
        </TouchableOpacity>
        <View style={styles.textCol}>
          <Text style={[styles.title, { fontFamily: Fonts.bold }]} numberOfLines={1}>
            {banner.title}
          </Text>
          <Text style={[styles.body, { fontFamily: Fonts.regular }]} numberOfLines={2}>
            {banner.body}
          </Text>
        </View>
        <Image source={require('../../assets/images/icon.png')} style={styles.logo} />
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 9999,
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FBCFE8',
    paddingHorizontal: 12,
    paddingVertical: 11,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 10,
  },
  logo: {
    width: 36,
    height: 36,
    borderRadius: 10,
  },
  textCol: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 2,
  },
  title: {
    fontSize: 12.5,
    color: '#0F172A',
    textAlign: 'right',
  },
  body: {
    fontSize: 11.5,
    color: '#475569',
    textAlign: 'right',
  },
  closeBtn: {
    padding: 4,
  },
});
