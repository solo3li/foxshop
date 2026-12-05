import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Platform,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  MapPin,
  Home,
  Briefcase,
  Plus,
  Check,
  Trash2,
  Pencil,
  Star,
} from 'lucide-react-native';
import { Address } from '../../services/orderService';
import { useAddressStore } from '../../store/addressStore';
import { useTheme } from '../../hooks/use-theme';

export default function AddressesScreen() {
  const router = useRouter();
  const theme = useTheme();
  const {
    addresses,
    selectedAddress,
    isLoading,
    fetchAddresses,
    selectAddress,
    deleteAddress,
    setDefaultAddress,
  } = useAddressStore();

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [settingDefaultId, setSettingDefaultId] = useState<string | null>(null);

  useEffect(() => {
    fetchAddresses();
  }, []);

  const getAddressIcon = (title: string, isSelected: boolean) => {
    const iconColor = isSelected ? '#FFFFFF' : theme.primary;
    if (title.includes('منزل') || title.toLowerCase().includes('home')) {
      return <Home size={20} color={iconColor} />;
    }
    if (title.includes('عمل') || title.toLowerCase().includes('work')) {
      return <Briefcase size={20} color={iconColor} />;
    }
    return <MapPin size={20} color={iconColor} />;
  };

  const handleSelect = async (addr: Address) => {
    await selectAddress(addr);
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  const handleDelete = async (id: string) => {
    const confirmDelete = async () => {
      setDeletingId(id);
      await deleteAddress(id);
      setDeletingId(null);
    };

    if (Platform.OS === 'web') {
      if (window.confirm('هل أنت متأكد من حذف هذا العنوان؟')) {
        await confirmDelete();
      }
    } else {
      Alert.alert('حذف العنوان', 'هل أنت متأكد من حذف هذا العنوان؟', [
        { text: 'إلغاء', style: 'cancel' },
        { text: 'حذف', style: 'destructive', onPress: confirmDelete },
      ]);
    }
  };

  const handleSetDefault = async (id: string) => {
    setSettingDefaultId(id);
    await setDefaultAddress(id);
    setSettingDefaultId(null);
  };

  const formatDetails = (addr: Address): string => {
    const parts: string[] = [];
    if (addr.building_number) parts.push(`عمارة ${addr.building_number}`);
    if (addr.floor) parts.push(`دور ${addr.floor}`);
    if (addr.apartment_number) parts.push(`شقة ${addr.apartment_number}`);
    return parts.join(' • ');
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]} edges={['top', 'bottom']}>
      {/* Top Header */}
      <View style={[styles.header, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          style={[styles.backBtn, { backgroundColor: theme.surfaceSecondary }]}
          activeOpacity={0.75}
        >
          <ArrowRight size={20} color={theme.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>عناوين التوصيل</Text>
        <View style={{ width: 38 }} />
      </View>

      {/* Addresses List */}
      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {isLoading && addresses.length === 0 ? (
          <View style={styles.centerState}>
            <ActivityIndicator size="large" color={theme.primary} />
            <Text style={[styles.stateText, { color: theme.textSecondary }]}>جاري تحميل العناوين...</Text>
          </View>
        ) : addresses.length === 0 ? (
          <View style={styles.centerState}>
            <View style={[styles.emptyIconCircle, { backgroundColor: theme.primaryLight }]}>
              <MapPin size={34} color={theme.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>لا توجد عناوين محفوظة بعد</Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              حدد موقعك عبر الخريطة لتصلك طلباتك لأدق نقطة في أسرع وقت.
            </Text>
          </View>
        ) : (
          <View style={styles.cardsList}>
            {addresses.map((addr) => {
              const isSelected = selectedAddress?.id === addr.id;
              const isDeleting = deletingId === addr.id;
              const isSettingDefault = settingDefaultId === addr.id;
              const detailsLine = formatDetails(addr);

              return (
                <TouchableOpacity
                  key={addr.id}
                  onPress={() => handleSelect(addr)}
                  activeOpacity={0.85}
                  style={[
                    styles.card,
                    {
                      backgroundColor: isSelected ? theme.primaryLight : theme.card,
                      borderColor: isSelected ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <View style={styles.cardTopRow}>
                    <View
                      style={[
                        styles.iconCircle,
                        { backgroundColor: isSelected ? theme.primary : theme.surfaceSecondary },
                      ]}
                    >
                      {getAddressIcon(addr.title, isSelected)}
                    </View>

                    <View style={styles.cardInfo}>
                      <View style={styles.titleRow}>
                        <Text style={[styles.addrTitle, { color: theme.text }]}>{addr.title}</Text>
                        {addr.is_default && (
                          <View style={[styles.badge, { backgroundColor: theme.surfaceSecondary }]}>
                            <Text style={[styles.badgeText, { color: theme.primary }]}>افتراضي</Text>
                          </View>
                        )}
                        {isSelected && (
                          <View style={[styles.selectedCheck, { backgroundColor: theme.primary }]}>
                            <Check size={12} color="#FFFFFF" />
                          </View>
                        )}
                      </View>

                      <Text style={[styles.streetText, { color: theme.textSecondary }]}>
                        {addr.street}
                      </Text>

                      {detailsLine ? (
                        <Text style={[styles.detailsText, { color: theme.textSecondary }]}>
                          {detailsLine}
                        </Text>
                      ) : null}

                      {addr.delivery_instructions ? (
                        <Text style={[styles.notesText, { color: theme.textMuted }]}>
                          ملاحظة: {addr.delivery_instructions}
                        </Text>
                      ) : null}
                    </View>
                  </View>

                  {/* Actions Row */}
                  <View style={[styles.actionsRow, { borderTopColor: isSelected ? 'rgba(215,15,100,0.12)' : theme.border }]}>
                    {!addr.is_default && !addr.id.startsWith('guest-') ? (
                      <TouchableOpacity
                        onPress={(e) => {
                          e.stopPropagation?.();
                          handleSetDefault(addr.id);
                        }}
                        disabled={isSettingDefault}
                        style={[styles.actionBtn, { backgroundColor: theme.surfaceSecondary }]}
                      >
                        {isSettingDefault ? (
                          <ActivityIndicator size="small" color={theme.primary} />
                        ) : (
                          <>
                            <Star size={14} color={theme.primary} />
                            <Text style={[styles.actionText, { color: theme.primary }]}>تعيين كافتراضي</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    ) : null}

                    <TouchableOpacity
                      onPress={(e) => {
                        e.stopPropagation?.();
                        router.push(`/addresses/pick?id=${encodeURIComponent(addr.id)}` as any);
                      }}
                      style={[styles.actionBtn, { backgroundColor: theme.surfaceSecondary }]}
                    >
                      <Pencil size={14} color={theme.text} />
                      <Text style={[styles.actionText, { color: theme.text }]}>تعديل</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={(e) => {
                        e.stopPropagation?.();
                        handleDelete(addr.id);
                      }}
                      disabled={isDeleting}
                      style={[styles.actionBtn, { backgroundColor: theme.isDark ? '#450A0A' : '#FEF2F2' }]}
                    >
                      {isDeleting ? (
                        <ActivityIndicator size="small" color="#DC2626" />
                      ) : (
                        <>
                          <Trash2 size={14} color="#DC2626" />
                          <Text style={[styles.actionText, { color: '#DC2626' }]}>حذف</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Bottom Sticky Add Button */}
      <View style={[styles.footer, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
        <TouchableOpacity
          onPress={() => router.push('/addresses/pick' as any)}
          activeOpacity={0.85}
          style={[styles.addBtn, { backgroundColor: theme.primary }]}
        >
          <Plus size={20} color="#FFFFFF" />
          <Text style={styles.addBtnText}>إضافة عنوان جديد عبر الخريطة</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 800,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: 'Tajawal_700Bold',
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  centerState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
    paddingHorizontal: 24,
  },
  stateText: {
    marginTop: 12,
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 17,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 8,
  },
  emptySub: {
    fontSize: 14,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'center',
    lineHeight: 22,
  },
  cardsList: {
    gap: 12,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
  },
  cardTopRow: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardInfo: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  addrTitle: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  badgeText: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
  },
  selectedCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 'auto',
  },
  streetText: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
    lineHeight: 20,
  },
  detailsText: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'right',
    marginTop: 4,
  },
  notesText: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'right',
    marginTop: 4,
  },
  actionsRow: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  actionBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  actionText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
  },
  addBtn: {
    height: 52,
    borderRadius: 16,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  addBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
});
