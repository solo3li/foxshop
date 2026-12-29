import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Platform,
  Image,
  KeyboardAvoidingView,
  Linking,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  Store,
  Camera,
  CheckCircle2,
  AlertCircle,
  Clock,
  XCircle,
  Truck,
  Wallet,
  LayoutDashboard,
  ExternalLink,
  Plus,
} from 'lucide-react-native';
import { api } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { useTheme } from '../hooks/use-theme';
import { normalizeMediaUrl } from '../utils/media';
import {
  pickImageCrossPlatform,
  appendMediaToFormData,
  type PickedMedia,
} from '../utils/mediaPicker';
import {
  AnimatedAuthInput,
  AnimatedSubmitButton,
} from '../components/auth/AnimatedAuthFields';
import {
  formatEgyptianPhoneInput,
  looksLikePhoneInput,
  normalizeDigits,
  normalizeEgyptianPhone,
} from '../utils/authValidation';

interface MerchantStore {
  id: string;
  name: string;
  description?: string;
  logo?: string | null;
  cover_image?: string | null;
  store_type?: string;
  business_kind?: string;
  approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejection_reason?: string;
  address_text?: string;
  min_order_amount?: string | number;
  estimated_prep_time_minutes?: number;
  is_active: boolean;
  is_busy: boolean;
}

interface PartnerStatusResp {
  status?: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED';
  store_name?: string;
  approval_status?: string;
  rejection_reason?: string;
  message?: string;
}

const STORE_TYPES = [
  { id: 'RESTAURANT', label: 'مطعم' },
  { id: 'SUPERMARKET', label: 'سوبرماركت' },
  { id: 'PHARMACY', label: 'صيدلية' },
  { id: 'BUTCHERY_VEG', label: 'لحوم وخضار' },
  { id: 'FLOWERS_GIFTS', label: 'زهور وهدايا' },
  { id: 'GENERAL_RETAIL', label: 'متجر عام' },
];

const TAGER_PORTAL_URL = 'https://tager-nawlny.169.58.32.179.nip.io/';

export default function MyStoresScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= 640;
  const { isAuthenticated } = useAuthStore();

  const [stores, setStores] = useState<MerchantStore[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [isLoadingStores, setIsLoadingStores] = useState(true);

  // Store editor state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [storeType, setStoreType] = useState('RESTAURANT');
  const [addressText, setAddressText] = useState('');
  const [prepMinutes, setPrepMinutes] = useState('25');
  const [minOrder, setMinOrder] = useState('0');
  const [storeStatus, setStoreStatus] = useState<'OPEN' | 'BUSY' | 'CLOSED'>('OPEN');
  const [logoMedia, setLogoMedia] = useState<PickedMedia | null>(null);
  const [coverMedia, setCoverMedia] = useState<PickedMedia | null>(null);
  const [isSavingStore, setIsSavingStore] = useState(false);
  const [storeSuccess, setStoreSuccess] = useState<string | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);

  // Application status lookup (when user has no linked stores yet)
  const [statusQuery, setStatusQuery] = useState('');
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusResult, setStatusResult] = useState<PartnerStatusResp | null>(null);

  const populateStoreForm = (s: MerchantStore) => {
    setName(s.name || '');
    setDescription(s.description || '');
    setStoreType(s.store_type || 'RESTAURANT');
    setAddressText(s.address_text || '');
    setPrepMinutes(String(s.estimated_prep_time_minutes ?? 25));
    setMinOrder(String(s.min_order_amount ?? 0));
    setStoreStatus(s.is_active === false ? 'CLOSED' : s.is_busy ? 'BUSY' : 'OPEN');
    setLogoMedia(null);
    setCoverMedia(null);
    setStoreSuccess(null);
    setStoreError(null);
  };

  const fetchStores = useCallback(async () => {
    if (!isAuthenticated) {
      setIsLoadingStores(false);
      return;
    }
    setIsLoadingStores(true);
    const res = await api.get<MerchantStore[]>('/api/v1/merchant/restaurants/');
    setIsLoadingStores(false);
    if (res.data && Array.isArray(res.data)) {
      setStores(res.data);
      if (res.data.length > 0) {
        const current = res.data.find((x) => x.id === selectedStoreId) || res.data[0];
        setSelectedStoreId(current.id);
        populateStoreForm(current);
      }
    }
  }, [isAuthenticated, selectedStoreId]);

  useEffect(() => {
    void fetchStores();
  }, [isAuthenticated]);

  const activeStore = stores.find((s) => s.id === selectedStoreId) || null;

  const handleSelectStore = (s: MerchantStore) => {
    setSelectedStoreId(s.id);
    populateStoreForm(s);
  };

  const handlePickLogo = async () => {
    const picked = await pickImageCrossPlatform();
    if (picked) setLogoMedia(picked);
  };

  const handlePickCover = async () => {
    const picked = await pickImageCrossPlatform();
    if (picked) setCoverMedia(picked);
  };

  const handleStatusChange = async (nextStatus: 'OPEN' | 'BUSY' | 'CLOSED') => {
    if (!activeStore) return;
    setStoreStatus(nextStatus);
    const res = await api.post(`/api/v1/merchant/restaurants/${activeStore.id}/update-status/`, {
      status: nextStatus,
    });
    if (res.data) {
      setStores((prev) =>
        prev.map((s) =>
          s.id === activeStore.id
            ? { ...s, is_active: nextStatus !== 'CLOSED', is_busy: nextStatus === 'BUSY' }
            : s
        )
      );
      setStoreSuccess('تم تحديث حالة المتجر بنجاح.');
    }
  };

  const handleSaveStore = async () => {
    if (!activeStore) return;
    if (!name.trim()) {
      setStoreError('اسم المتجر مطلوب.');
      return;
    }
    setIsSavingStore(true);
    setStoreError(null);
    setStoreSuccess(null);

    const fd = new FormData();
    fd.append('name', name.trim());
    fd.append('description', description.trim());
    fd.append('store_type', storeType);
    fd.append('address_text', addressText.trim());
    fd.append('estimated_prep_time_minutes', String(Math.max(5, parseInt(prepMinutes, 10) || 25)));
    fd.append('min_order_amount', String(Math.max(0, parseFloat(minOrder) || 0)));
    if (logoMedia) await appendMediaToFormData(fd, 'logo', logoMedia);
    if (coverMedia) await appendMediaToFormData(fd, 'cover_image', coverMedia);

    const res = await api.patch<MerchantStore>(`/api/v1/merchant/restaurants/${activeStore.id}/`, fd);
    setIsSavingStore(false);
    if (res.data) {
      setStores((prev) => prev.map((s) => (s.id === activeStore.id ? res.data! : s)));
      populateStoreForm(res.data);
      setStoreSuccess('تم حفظ بيانات المتجر بنجاح.');
    } else {
      setStoreError(res.error || 'تعذر حفظ بيانات المتجر.');
    }
  };

  const handleLookupStatus = async () => {
    const clean = normalizeDigits(statusQuery).replace(/\s+/g, '').trim();
    if (!clean || clean.length < 3) {
      setStatusError('أدخل رقم الموبايل أو اسم المستخدم المسجّل في الطلب.');
      return;
    }
    setStatusError(null);
    setStatusResult(null);
    setCheckingStatus(true);
    try {
      const isPhone = /^\+?\d{7,}$/.test(clean);
      const qs = isPhone
        ? `phone=${encodeURIComponent(normalizeEgyptianPhone(clean) || clean)}`
        : `username=${encodeURIComponent(clean)}`;
      const res = await api.get<PartnerStatusResp>(`/api/v1/auth/partner/check-status/?${qs}`);
      if (res.data) {
        setStatusResult(res.data);
      } else {
        setStatusError(res.error || 'لم يتم العثور على طلب متجر بهذه البيانات.');
      }
    } catch {
      setStatusError('تعذر الاتصال بالخادم، حاول لاحقاً.');
    } finally {
      setCheckingStatus(false);
    }
  };

  const renderApprovalBanner = (store: MerchantStore) => {
    const st = store.approval_status || (store.is_active ? 'APPROVED' : 'PENDING');
    if (st === 'APPROVED') {
      return (
        <View style={[styles.bannerCard, { backgroundColor: theme.successLight, borderColor: `${theme.success}40` }]}>
          <CheckCircle2 size={20} color={theme.success} />
          <View style={styles.bannerBody}>
            <Text style={[styles.bannerTitle, { color: theme.success }]}>متجرك معتمد ونشط</Text>
            <Text style={[styles.bannerSub, { color: theme.textSecondary }]}>
              يمكنك استقبال الطلبات وإدارة المنيو والعروض من بوابة التاجر
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => void Linking.openURL(TAGER_PORTAL_URL)}
            style={[styles.portalBtn, { backgroundColor: theme.success }]}
          >
            <Text style={styles.portalBtnText}>بوابة التاجر</Text>
            <ExternalLink size={13} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      );
    }
    if (st === 'REJECTED') {
      return (
        <View style={[styles.bannerCard, { backgroundColor: theme.errorLight, borderColor: `${theme.error}40` }]}>
          <XCircle size={20} color={theme.error} />
          <View style={styles.bannerBody}>
            <Text style={[styles.bannerTitle, { color: theme.error }]}>تم رفض طلب المتجر</Text>
            <Text style={[styles.bannerSub, { color: theme.textSecondary }]}>
              {store.rejection_reason || 'يرجى مراجعة المستندات وإعادة التقديم.'}
            </Text>
          </View>
        </View>
      );
    }
    return (
      <View style={[styles.bannerCard, { backgroundColor: theme.warningLight, borderColor: `${theme.warning}40` }]}>
        <Clock size={20} color={theme.warning} />
        <View style={styles.bannerBody}>
          <Text style={[styles.bannerTitle, { color: theme.warning }]}>طلب المتجر قيد المراجعة والتدقيق</Text>
          <Text style={[styles.bannerSub, { color: theme.textSecondary }]}>
            يراجع فريق ناولني المستندات الآن وسيصلك إشعار فور الاعتماد والتفعيل.
          </Text>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: isWide ? theme.surface : theme.background }]} edges={['top', 'bottom']}>
      {/* Clean Header */}
      <View style={[styles.header, { backgroundColor: theme.card, borderBottomColor: theme.borderSubtle }]}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/account'))}
          style={styles.backBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <ArrowRight size={22} color={theme.text} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>متاجري والشراكة</Text>
        {stores.length > 0 ? (
          <TouchableOpacity
            onPress={() => router.push('/partner-apply' as any)}
            style={[styles.addBtn, { backgroundColor: theme.primaryLight }]}
          >
            <Plus size={15} color={theme.primary} strokeWidth={2.4} />
            <Text style={[styles.addBtnText, { color: theme.primary }]}>جديد</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView
          contentContainerStyle={[styles.scroll, isWide && styles.scrollWide]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.sheet, isWide && [styles.wideCard, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]]}>
            {isLoadingStores ? (
              <View style={styles.loaderBox}>
                <ActivityIndicator size="large" color={theme.primary} />
              </View>
            ) : stores.length === 0 ? (
              <>
                {/* World-Class Partner Value Proposition */}
                <View style={styles.heroBlock}>
                  <View style={[styles.heroIconWrap, { backgroundColor: theme.primaryLight }]}>
                    <Store size={26} color={theme.primary} strokeWidth={2} />
                  </View>
                  <Text style={[styles.heroTitle, { color: theme.text }]}>
                    انضم لشركاء ناولني وابدأ البيع اليوم
                  </Text>
                  <Text style={[styles.heroSub, { color: theme.textSecondary }]}>
                    سواء كان لديك مطعم، سوبرماركت، صيدلية، أو مشروع منزلي — سجّل خلال دقائق بخطوات بسيطة.
                  </Text>
                </View>

                <View style={[styles.benefitsList, { borderTopColor: theme.borderSubtle, borderBottomColor: theme.borderSubtle }]}>
                  <View style={[styles.benefitRow, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.borderSubtle }]}>
                    <View style={[styles.benefitIcon, { backgroundColor: theme.primaryLight }]}>
                      <Truck size={18} color={theme.primary} />
                    </View>
                    <View style={styles.benefitText}>
                      <Text style={[styles.benefitTitle, { color: theme.text }]}>مرونة كاملة في التوصيل</Text>
                      <Text style={[styles.benefitSub, { color: theme.textSecondary }]}>
                        اعتمد على أسطول ناولني أو استخدم أسطولك الخاص بعمولة 10% فقط
                      </Text>
                    </View>
                  </View>

                  <View style={[styles.benefitRow, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.borderSubtle }]}>
                    <View style={[styles.benefitIcon, { backgroundColor: theme.surface }]}>
                      <Wallet size={18} color={theme.text} />
                    </View>
                    <View style={styles.benefitText}>
                      <Text style={[styles.benefitTitle, { color: theme.text }]}>تحصيل وتسويات شفافة</Text>
                      <Text style={[styles.benefitSub, { color: theme.textSecondary }]}>
                        فواتير دورية واضحة وتحويل مباشر عبر InstaPay أو حسابك البنكي
                      </Text>
                    </View>
                  </View>

                  <View style={styles.benefitRow}>
                    <View style={[styles.benefitIcon, { backgroundColor: theme.surface }]}>
                      <LayoutDashboard size={18} color={theme.text} />
                    </View>
                    <View style={styles.benefitText}>
                      <Text style={[styles.benefitTitle, { color: theme.text }]}>بوابة تاجر متكاملة لحظياً</Text>
                      <Text style={[styles.benefitSub, { color: theme.textSecondary }]}>
                        إدارة الطلبات والمنيو والعروض والتقييمات من هاتفك أو الكمبيوتر
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.ctaWrap}>
                  <AnimatedSubmitButton
                    title="ابدأ تسجيل متجرك أو مشروعك"
                    onPress={() => router.push('/partner-apply' as any)}
                  />
                </View>

                {/* Application Status Lookup */}
                <View style={[styles.trackerSection, { borderTopColor: theme.borderSubtle }]}>
                  <Text style={[styles.sectionTitle, { color: theme.text }]}>
                    قدّمت طلباً سابقاً؟ تابع حالته فوراً
                  </Text>
                  <Text style={[styles.sectionSub, { color: theme.textSecondary }]}>
                    أدخل رقم الموبايل أو اسم المستخدم للاستعلام عن حالة المراجعة
                  </Text>

                  <AnimatedAuthInput
                    label="رقم الموبايل أو اسم المستخدم"
                    placeholder="010 1234 5678"
                    value={statusQuery}
                    onChangeText={(val) => {
                      const v = normalizeDigits(val);
                      setStatusQuery(looksLikePhoneInput(v) ? formatEgyptianPhoneInput(v) : v);
                      if (statusError) setStatusError(null);
                    }}
                    error={statusError}
                    autoCapitalize="none"
                    returnKeyType="search"
                    onSubmitEditing={() => void handleLookupStatus()}
                  />

                  <TouchableOpacity
                    onPress={() => void handleLookupStatus()}
                    disabled={checkingStatus}
                    activeOpacity={0.85}
                    style={[styles.secondaryBtn, { backgroundColor: theme.surface, borderColor: theme.borderSubtle }]}
                  >
                    {checkingStatus ? (
                      <ActivityIndicator size="small" color={theme.primary} />
                    ) : (
                      <Text style={[styles.secondaryBtnText, { color: theme.text }]}>استعلام عن الحالة</Text>
                    )}
                  </TouchableOpacity>

                  {statusResult ? (
                    <View
                      style={[
                        styles.statusBox,
                        {
                          backgroundColor:
                            statusResult.status === 'ACTIVE'
                              ? theme.successLight
                              : statusResult.status === 'REJECTED'
                              ? theme.errorLight
                              : theme.warningLight,
                        },
                      ]}
                    >
                      {statusResult.status === 'ACTIVE' ? (
                        <CheckCircle2 size={20} color={theme.success} />
                      ) : statusResult.status === 'REJECTED' ? (
                        <XCircle size={20} color={theme.error} />
                      ) : (
                        <Clock size={20} color={theme.warning} />
                      )}
                      <View style={styles.bannerBody}>
                        <Text style={[styles.bannerTitle, { color: theme.text }]}>
                          {statusResult.store_name || 'طلب انضمام متجر'}
                        </Text>
                        <Text style={[styles.bannerSub, { color: theme.textSecondary }]}>
                          {statusResult.message}
                        </Text>
                      </View>
                    </View>
                  ) : null}
                </View>
              </>
            ) : (
              <>
                {/* Store Switcher Pills */}
                {stores.length > 1 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillsRow}>
                    {stores.map((s) => {
                      const active = s.id === activeStore?.id;
                      return (
                        <TouchableOpacity
                          key={s.id}
                          onPress={() => handleSelectStore(s)}
                          style={[
                            styles.storePill,
                            {
                              backgroundColor: active ? theme.primary : theme.surface,
                              borderColor: active ? theme.primary : theme.borderSubtle,
                            },
                          ]}
                        >
                          <Text style={[styles.storePillText, { color: active ? '#FFFFFF' : theme.text }]}>
                            {s.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                ) : null}

                {activeStore ? (
                  <View style={styles.editorWrap}>
                    {renderApprovalBanner(activeStore)}

                    {/* Cover + Logo Media Strip */}
                    <View style={styles.mediaStrip}>
                      <TouchableOpacity onPress={handlePickCover} style={[styles.coverBox, { backgroundColor: theme.surface, borderColor: theme.borderSubtle }]}>
                        {coverMedia?.uri || activeStore.cover_image ? (
                          <Image
                            source={{ uri: coverMedia?.uri || normalizeMediaUrl(activeStore.cover_image!) }}
                            style={styles.coverImg}
                            resizeMode="cover"
                          />
                        ) : (
                          <View style={styles.coverPlaceholder}>
                            <Camera size={20} color={theme.textMuted} />
                            <Text style={[styles.mediaHint, { color: theme.textMuted }]}>صورة الغلاف</Text>
                          </View>
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity onPress={handlePickLogo} style={[styles.logoOverlay, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
                        {logoMedia?.uri || activeStore.logo ? (
                          <Image
                            source={{ uri: logoMedia?.uri || normalizeMediaUrl(activeStore.logo!) }}
                            style={styles.logoImg}
                            resizeMode="cover"
                          />
                        ) : (
                          <Camera size={18} color={theme.primary} />
                        )}
                      </TouchableOpacity>
                    </View>

                    {/* Operational Status Switcher (only when approved) */}
                    {(activeStore.approval_status === 'APPROVED' || activeStore.is_active) ? (
                      <View style={styles.statusRow}>
                        {([
                          { id: 'OPEN', label: 'مفتوح', color: theme.success },
                          { id: 'BUSY', label: 'مشغول', color: theme.warning },
                          { id: 'CLOSED', label: 'مغلق', color: theme.error },
                        ] as const).map((st) => {
                          const selected = storeStatus === st.id;
                          return (
                            <TouchableOpacity
                              key={st.id}
                              onPress={() => void handleStatusChange(st.id)}
                              style={[
                                styles.statusOpt,
                                {
                                  backgroundColor: selected ? `${st.color}18` : theme.surface,
                                  borderColor: selected ? st.color : theme.borderSubtle,
                                },
                              ]}
                            >
                              <View style={[styles.statusDot, { backgroundColor: st.color }]} />
                              <Text style={[styles.statusOptText, { color: selected ? st.color : theme.text }]}>
                                {st.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : null}

                    {storeError ? (
                      <View style={[styles.feedbackBox, { backgroundColor: theme.errorLight }]}>
                        <AlertCircle size={16} color={theme.error} />
                        <Text style={[styles.feedbackText, { color: theme.error }]}>{storeError}</Text>
                      </View>
                    ) : null}
                    {storeSuccess ? (
                      <View style={[styles.feedbackBox, { backgroundColor: theme.successLight }]}>
                        <CheckCircle2 size={16} color={theme.success} />
                        <Text style={[styles.feedbackText, { color: theme.success }]}>{storeSuccess}</Text>
                      </View>
                    ) : null}

                    {/* Clean Outlined Floating-Label Fields */}
                    <AnimatedAuthInput
                      label="اسم المتجر"
                      required
                      value={name}
                      onChangeText={(v) => {
                        setName(v);
                        setStoreError(null);
                      }}
                      isValid={name.trim().length >= 2}
                    />

                    <View style={styles.typeGroup}>
                      <Text style={[styles.typeLabel, { color: theme.textSecondary }]}>نوع النشاط</Text>
                      <View style={styles.typeWrap}>
                        {STORE_TYPES.map((t) => {
                          const sel = storeType === t.id;
                          return (
                            <TouchableOpacity
                              key={t.id}
                              onPress={() => setStoreType(t.id)}
                              style={[
                                styles.typeChip,
                                {
                                  backgroundColor: sel ? theme.primaryLight : theme.surface,
                                  borderColor: sel ? theme.primary : theme.borderSubtle,
                                },
                              ]}
                            >
                              <Text style={[styles.typeChipText, { color: sel ? theme.primary : theme.text }]}>
                                {t.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>

                    <AnimatedAuthInput
                      label="وصف المتجر"
                      value={description}
                      onChangeText={setDescription}
                    />

                    <AnimatedAuthInput
                      label="العنوان التفصيلي"
                      value={addressText}
                      onChangeText={setAddressText}
                    />

                    <View style={styles.twoCol}>
                      <View style={styles.flex}>
                        <AnimatedAuthInput
                          label="وقت التحضير (دقيقة)"
                          value={prepMinutes}
                          onChangeText={(v) => setPrepMinutes(normalizeDigits(v).replace(/\D/g, ''))}
                          keyboardType="number-pad"
                        />
                      </View>
                      <View style={styles.flex}>
                        <AnimatedAuthInput
                          label="الحد الأدنى للطلب (ج.م)"
                          value={minOrder}
                          onChangeText={(v) => setMinOrder(normalizeDigits(v).replace(/[^0-9.]/g, ''))}
                          keyboardType="decimal-pad"
                        />
                      </View>
                    </View>

                    <AnimatedSubmitButton
                      title="حفظ بيانات المتجر"
                      loading={isSavingStore}
                      onPress={() => void handleSaveStore()}
                    />
                  </View>
                ) : null}
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontFamily: 'Tajawal_800ExtraBold' },
  headerSpacer: { width: 36 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
  },
  addBtnText: { fontSize: 12.5, fontFamily: 'Tajawal_700Bold' },
  scroll: { flexGrow: 1, paddingHorizontal: 20, paddingVertical: 20 },
  scrollWide: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32 },
  sheet: { width: '100%', maxWidth: 500 },
  wideCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    ...(Platform.OS === 'web' ? ({ boxShadow: '0 8px 30px rgba(15,23,42,0.06)' } as any) : { elevation: 2 }),
  },
  loaderBox: { paddingVertical: 64, alignItems: 'center' },
  heroBlock: { marginBottom: 18 },
  heroIconWrap: {
    width: 50,
    height: 50,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  heroTitle: {
    fontSize: 23,
    fontFamily: 'Tajawal_800ExtraBold',
    textAlign: 'right',
    writingDirection: 'rtl',
    lineHeight: 32,
    marginBottom: 6,
  },
  heroSub: {
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
    writingDirection: 'rtl',
    lineHeight: 22,
  },
  benefitsList: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 20,
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  benefitIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  benefitText: { flex: 1 },
  benefitTitle: { fontSize: 14.5, fontFamily: 'Tajawal_700Bold', textAlign: 'right', writingDirection: 'rtl' },
  benefitSub: { fontSize: 12.5, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl', marginTop: 2, lineHeight: 19 },
  ctaWrap: { marginBottom: 26 },
  trackerSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 20,
  },
  sectionTitle: { fontSize: 16, fontFamily: 'Tajawal_800ExtraBold', textAlign: 'right', writingDirection: 'rtl', marginBottom: 4 },
  sectionSub: { fontSize: 13, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl', marginBottom: 14 },
  secondaryBtn: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { fontSize: 14, fontFamily: 'Tajawal_700Bold' },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    marginTop: 14,
  },
  bannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 16,
  },
  bannerBody: { flex: 1 },
  bannerTitle: { fontSize: 13.5, fontFamily: 'Tajawal_800ExtraBold', textAlign: 'right', writingDirection: 'rtl' },
  bannerSub: { fontSize: 12, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl', marginTop: 2, lineHeight: 18 },
  portalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  portalBtnText: { color: '#FFFFFF', fontSize: 11.5, fontFamily: 'Tajawal_700Bold' },
  pillsRow: { gap: 8, paddingBottom: 14 },
  storePill: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  storePillText: { fontSize: 13, fontFamily: 'Tajawal_700Bold' },
  editorWrap: { gap: 4 },
  mediaStrip: { marginBottom: 24, position: 'relative' },
  coverBox: {
    height: 120,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverImg: { width: '100%', height: '100%' },
  coverPlaceholder: { alignItems: 'center', gap: 4 },
  mediaHint: { fontSize: 12, fontFamily: 'Tajawal_500Medium' },
  logoOverlay: {
    position: 'absolute',
    bottom: -18,
    right: 14,
    width: 60,
    height: 60,
    borderRadius: 16,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImg: { width: '100%', height: '100%' },
  statusRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  statusOpt: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusOptText: { fontSize: 13, fontFamily: 'Tajawal_700Bold' },
  feedbackBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 12,
    marginBottom: 12,
  },
  feedbackText: { flex: 1, fontSize: 13, fontFamily: 'Tajawal_700Bold', textAlign: 'right', writingDirection: 'rtl' },
  typeGroup: { marginBottom: 14 },
  typeLabel: { fontSize: 12.5, fontFamily: 'Tajawal_700Bold', textAlign: 'right', writingDirection: 'rtl', marginBottom: 8 },
  typeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  typeChipText: { fontSize: 12.5, fontFamily: 'Tajawal_700Bold' },
  twoCol: { flexDirection: 'row', gap: 10 },
});
