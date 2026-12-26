import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Platform,
  Image,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  Store,
  Camera,
  MapPin,
  Clock,
  DollarSign,
  AtSign,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  PlusCircle,
  ShieldCheck,
} from 'lucide-react-native';
import { api } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { useTheme } from '../hooks/use-theme';
import { normalizeMediaUrl } from '../utils/media';

interface MerchantStore {
  id: string;
  name: string;
  description?: string;
  logo?: string | null;
  cover_image?: string | null;
  store_type?: string;
  address_text?: string;
  min_order_amount?: string | number;
  estimated_prep_time_minutes?: number;
  is_active: boolean;
  is_busy: boolean;
}

const STORE_TYPES = [
  { id: 'RESTAURANT', label: 'مطعم' },
  { id: 'SUPERMARKET', label: 'سوبر ماركت' },
  { id: 'PHARMACY', label: 'صيدلية' },
  { id: 'ELECTRONICS', label: 'إلكترونيات' },
  { id: 'OTHER', label: 'أخرى' },
];

export default function MyStoresScreen() {
  const router = useRouter();
  const colors = useTheme();
  const { user, isAuthenticated, updateProfile, changePassword } = useAuthStore();

  const [stores, setStores] = useState<MerchantStore[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [isLoadingStores, setIsLoadingStores] = useState(true);

  // Store form fields
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [storeType, setStoreType] = useState('RESTAURANT');
  const [addressText, setAddressText] = useState('');
  const [prepMinutes, setPrepMinutes] = useState('25');
  const [minOrder, setMinOrder] = useState('0');
  const [storeStatus, setStoreStatus] = useState<'OPEN' | 'BUSY' | 'CLOSED'>('OPEN');
  const [logoFile, setLogoFile] = useState<any>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [coverFile, setCoverFile] = useState<any>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [isSavingStore, setIsSavingStore] = useState(false);
  const [storeSuccess, setStoreSuccess] = useState<string | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);

  // Account credentials (username + password)
  const [username, setUsername] = useState('');
  const [isSavingUsername, setIsSavingUsername] = useState(false);
  const [credSuccess, setCredSuccess] = useState<string | null>(null);
  const [credError, setCredError] = useState<string | null>(null);

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showOldPass, setShowOldPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [isChangingPass, setIsChangingPass] = useState(false);
  const [passSuccess, setPassSuccess] = useState<string | null>(null);
  const [passError, setPassError] = useState<string | null>(null);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  const populateStoreForm = (s: MerchantStore) => {
    setName(s.name || '');
    setDescription(s.description || '');
    setStoreType(s.store_type || 'RESTAURANT');
    setAddressText(s.address_text || '');
    setPrepMinutes(String(s.estimated_prep_time_minutes ?? 25));
    setMinOrder(String(s.min_order_amount ?? 0));
    setStoreStatus(s.is_active === false ? 'CLOSED' : s.is_busy ? 'BUSY' : 'OPEN');
    setLogoFile(null);
    setLogoPreview(null);
    setCoverFile(null);
    setCoverPreview(null);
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
    fetchStores();
  }, [isAuthenticated]);

  useEffect(() => {
    if (user) {
      setUsername(user.username || '');
    }
  }, [user]);

  const activeStore = stores.find((s) => s.id === selectedStoreId) || null;

  const handleSelectStore = (s: MerchantStore) => {
    setSelectedStoreId(s.id);
    populateStoreForm(s);
  };

  const handleStatusChange = async (nextStatus: 'OPEN' | 'BUSY' | 'CLOSED') => {
    if (!activeStore) return;
    setStoreStatus(nextStatus);
    const res = await api.post(`/api/v1/merchant/restaurants/${activeStore.id}/update-status/`, {
      status: nextStatus,
    });
    if (res.data) {
      setStores((prev) =>
        prev.map((st) =>
          st.id === activeStore.id
            ? { ...st, is_active: nextStatus !== 'CLOSED', is_busy: nextStatus === 'BUSY' }
            : st
        )
      );
      setStoreSuccess('تم تحديث حالة المتجر بنجاح');
    } else {
      setStoreError(res.error || 'تعذر تحديث حالة المتجر');
    }
  };

  const handleSaveStore = async () => {
    if (!activeStore) return;
    setStoreSuccess(null);
    setStoreError(null);

    if (!name.trim()) {
      setStoreError('يرجى إدخال اسم المتجر');
      return;
    }

    setIsSavingStore(true);
    let res;
    if (logoFile || coverFile) {
      const fd = new FormData();
      fd.append('name', name.trim());
      fd.append('description', description.trim());
      fd.append('store_type', storeType);
      fd.append('address_text', addressText.trim());
      fd.append('estimated_prep_time_minutes', String(parseInt(prepMinutes, 10) || 25));
      fd.append('min_order_amount', String(parseFloat(minOrder) || 0));
      if (logoFile) fd.append('logo', logoFile);
      if (coverFile) fd.append('cover_image', coverFile);
      res = await api.patch<MerchantStore>(`/api/v1/merchant/restaurants/${activeStore.id}/`, fd);
    } else {
      res = await api.patch<MerchantStore>(`/api/v1/merchant/restaurants/${activeStore.id}/`, {
        name: name.trim(),
        description: description.trim(),
        store_type: storeType,
        address_text: addressText.trim(),
        estimated_prep_time_minutes: parseInt(prepMinutes, 10) || 25,
        min_order_amount: parseFloat(minOrder) || 0,
      });
    }
    setIsSavingStore(false);

    if (res.data) {
      setStores((prev) => prev.map((st) => (st.id === activeStore.id ? res.data! : st)));
      setLogoFile(null);
      setCoverFile(null);
      setStoreSuccess('تم حفظ خصائص المتجر بنجاح');
    } else {
      setStoreError(res.error || 'فشل تحديث بيانات المتجر');
    }
  };

  const handleSaveUsername = async () => {
    setCredSuccess(null);
    setCredError(null);
    if (!username.trim()) {
      setCredError('يرجى إدخال اسم المستخدم');
      return;
    }
    setIsSavingUsername(true);
    const ok = await updateProfile({ username: username.trim() });
    setIsSavingUsername(false);
    if (ok) {
      setCredSuccess('تم تحديث اسم المستخدم بنجاح');
    } else {
      setCredError('تعذر تحديث اسم المستخدم (قد يكون مستخدماً بالفعل)');
    }
  };

  const handleUpdatePassword = async () => {
    setPassSuccess(null);
    setPassError(null);
    if (!oldPassword || !newPassword || !confirmPassword) {
      setPassError('يرجى ملء جميع حقول كلمة المرور');
      return;
    }
    if (newPassword.length < 6) {
      setPassError('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassError('كلمة المرور الجديدة وتأكيدها غير متطابقتين');
      return;
    }

    setIsChangingPass(true);
    const res = await changePassword({
      old_password: oldPassword,
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
    setIsChangingPass(false);

    if (res.ok) {
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPassSuccess('تم تغيير كلمة المرور بنجاح');
    } else {
      setPassError(res.error || 'تعذر تغيير كلمة المرور');
    }
  };

  const logoUri = logoPreview || (activeStore?.logo ? normalizeMediaUrl(activeStore.logo) : '');
  const coverUri = coverPreview || (activeStore?.cover_image ? normalizeMediaUrl(activeStore.cover_image) : '');

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.borderSubtle }]}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/account'))}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>متاجري وإدارة المتجر</Text>
        <View style={{ width: 38 }} />
      </View>

      {Platform.OS === 'web' && (
        <>
          <input
            ref={logoInputRef as any}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e: any) => {
              const f = e.target.files?.[0];
              if (f) {
                setLogoFile(f);
                setLogoPreview(URL.createObjectURL(f));
              }
            }}
          />
          <input
            ref={coverInputRef as any}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e: any) => {
              const f = e.target.files?.[0];
              if (f) {
                setCoverFile(f);
                setCoverPreview(URL.createObjectURL(f));
              }
            }}
          />
        </>
      )}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {isLoadingStores ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : stores.length === 0 ? (
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.borderSubtle, alignItems: 'center', paddingVertical: 32 }]}>
              <View style={[styles.emptyIconBox, { backgroundColor: colors.primaryLight }]}>
                <Store size={34} color={colors.primary} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>لا توجد متاجر مرتبطة بحسابك</Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                يمكنك تقديم طلب تسجيل متجر جديد والانضمام لشركاء ناولني بسهولة.
              </Text>
              <TouchableOpacity
                onPress={() => router.push('/partner-apply' as any)}
                style={[styles.primaryBtn, { backgroundColor: colors.primary, paddingHorizontal: 24, marginTop: 8 }]}
              >
                <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 8 }}>
                  <PlusCircle size={18} color="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>سجّل متجرك الآن</Text>
                </View>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* Store Selector if multiple */}
              {stores.length > 1 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storeTabs}>
                  {stores.map((s) => {
                    const selected = s.id === activeStore?.id;
                    return (
                      <TouchableOpacity
                        key={s.id}
                        onPress={() => handleSelectStore(s)}
                        style={[
                          styles.storeTabPill,
                          {
                            backgroundColor: selected ? colors.primary : colors.card,
                            borderColor: selected ? colors.primary : colors.borderSubtle,
                          },
                        ]}
                      >
                        <Text style={[styles.storeTabText, { color: selected ? '#FFFFFF' : colors.text }]}>
                          {s.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              {/* Store Cover & Logo */}
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.borderSubtle, padding: 0, overflow: 'hidden' }]}>
                <TouchableOpacity
                  onPress={() => Platform.OS === 'web' && coverInputRef.current?.click()}
                  activeOpacity={0.85}
                  style={[styles.coverBox, { backgroundColor: colors.surface }]}
                >
                  {coverUri ? (
                    <Image source={{ uri: coverUri }} style={styles.coverImg} resizeMode="cover" />
                  ) : (
                    <Text style={[styles.coverPlaceholder, { color: colors.textMuted }]}>صورة الغلاف</Text>
                  )}
                  <View style={styles.coverCameraBtn}>
                    <Camera size={14} color="#FFFFFF" />
                    <Text style={styles.coverCameraText}>تغيير الغلاف</Text>
                  </View>
                </TouchableOpacity>

                <View style={styles.logoRow}>
                  <TouchableOpacity
                    onPress={() => Platform.OS === 'web' && logoInputRef.current?.click()}
                    activeOpacity={0.85}
                    style={[styles.logoBox, { backgroundColor: colors.primaryLight, borderColor: colors.card }]}
                  >
                    {logoUri ? (
                      <Image source={{ uri: logoUri }} style={styles.logoImg} resizeMode="cover" />
                    ) : (
                      <Store size={26} color={colors.primary} />
                    )}
                    <View style={[styles.logoCameraBadge, { backgroundColor: colors.primary }]}>
                      <Camera size={11} color="#FFFFFF" />
                    </View>
                  </TouchableOpacity>

                  <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    <Text style={[styles.storeHeaderName, { color: colors.text }]}>{activeStore?.name}</Text>
                    <Text style={[styles.storeHeaderType, { color: colors.textSecondary }]}>
                      {STORE_TYPES.find((t) => t.id === storeType)?.label || storeType}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Store Status Pills */}
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.borderSubtle }]}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>حالة استقبال الطلبات</Text>
                <View style={styles.statusRow}>
                  {([
                    { id: 'OPEN', label: 'مفتوح', color: colors.success, bg: colors.successLight },
                    { id: 'BUSY', label: 'مشغول', color: colors.warning, bg: colors.warningLight },
                    { id: 'CLOSED', label: 'مغلق', color: colors.error, bg: colors.errorLight },
                  ] as const).map((st) => {
                    const active = storeStatus === st.id;
                    return (
                      <TouchableOpacity
                        key={st.id}
                        onPress={() => handleStatusChange(st.id)}
                        style={[
                          styles.statusPill,
                          {
                            backgroundColor: active ? st.bg : colors.surface,
                            borderColor: active ? st.color : colors.borderSubtle,
                          },
                        ]}
                      >
                        <Text style={[styles.statusPillText, { color: active ? st.color : colors.textSecondary }]}>
                          {st.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Store Properties Form */}
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.borderSubtle }]}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>خصائص المتجر</Text>

                {storeError && (
                  <View style={[styles.alertBox, { backgroundColor: colors.errorLight }]}>
                    <AlertCircle size={16} color={colors.error} />
                    <Text style={[styles.alertText, { color: colors.error }]}>{storeError}</Text>
                  </View>
                )}
                {storeSuccess && (
                  <View style={[styles.alertBox, { backgroundColor: colors.successLight }]}>
                    <CheckCircle2 size={16} color={colors.success} />
                    <Text style={[styles.alertText, { color: colors.success }]}>{storeSuccess}</Text>
                  </View>
                )}

                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>اسم المتجر *</Text>
                  <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                    <Store size={16} color={colors.textMuted} />
                    <TextInput
                      style={[styles.input, { color: colors.text }]}
                      value={name}
                      onChangeText={setName}
                      placeholder="اسم المتجر"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>وصف المتجر</Text>
                  <TextInput
                    style={[styles.textArea, { backgroundColor: colors.surface, borderColor: colors.borderSubtle, color: colors.text }]}
                    value={description}
                    onChangeText={setDescription}
                    placeholder="نبذة عن المتجر..."
                    placeholderTextColor={colors.textMuted}
                    multiline
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>تصنيف المتجر</Text>
                  <View style={styles.chipsWrap}>
                    {STORE_TYPES.map((t) => {
                      const active = storeType === t.id;
                      return (
                        <TouchableOpacity
                          key={t.id}
                          onPress={() => setStoreType(t.id)}
                          style={[
                            styles.typeChip,
                            {
                              backgroundColor: active ? colors.primaryLight : colors.surface,
                              borderColor: active ? colors.primary : colors.borderSubtle,
                            },
                          ]}
                        >
                          <Text style={[styles.typeChipText, { color: active ? colors.primary : colors.textSecondary }]}>
                            {t.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>العنوان التفصيلي</Text>
                  <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                    <MapPin size={16} color={colors.textMuted} />
                    <TextInput
                      style={[styles.input, { color: colors.text }]}
                      value={addressText}
                      onChangeText={setAddressText}
                      placeholder="عنوان المتجر"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                </View>

                <View style={styles.twoCols}>
                  <View style={[styles.fieldGroup, { flex: 1 }]}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>وقت التجهيز (دقيقة)</Text>
                    <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                      <Clock size={16} color={colors.textMuted} />
                      <TextInput
                        style={[styles.input, { color: colors.text }]}
                        value={prepMinutes}
                        onChangeText={setPrepMinutes}
                        keyboardType="numeric"
                      />
                    </View>
                  </View>

                  <View style={[styles.fieldGroup, { flex: 1 }]}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>الحد الأدنى للطلب</Text>
                    <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                      <DollarSign size={16} color={colors.textMuted} />
                      <TextInput
                        style={[styles.input, { color: colors.text }]}
                        value={minOrder}
                        onChangeText={setMinOrder}
                        keyboardType="decimal-pad"
                      />
                    </View>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={handleSaveStore}
                  disabled={isSavingStore}
                  style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                >
                  {isSavingStore ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>حفظ خصائص المتجر</Text>
                  )}
                </TouchableOpacity>
              </View>
            </>
          )}

          {/* Username & Password Management Section */}
          {isAuthenticated && (
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.borderSubtle }]}>
              <View style={styles.sectionHeader}>
                <ShieldCheck size={18} color={colors.primary} />
                <Text style={[styles.sectionTitle, { color: colors.text }]}>بيانات الدخول (اليوزر وكلمة المرور)</Text>
              </View>

              {credError && (
                <View style={[styles.alertBox, { backgroundColor: colors.errorLight }]}>
                  <AlertCircle size={16} color={colors.error} />
                  <Text style={[styles.alertText, { color: colors.error }]}>{credError}</Text>
                </View>
              )}
              {credSuccess && (
                <View style={[styles.alertBox, { backgroundColor: colors.successLight }]}>
                  <CheckCircle2 size={16} color={colors.success} />
                  <Text style={[styles.alertText, { color: colors.success }]}>{credSuccess}</Text>
                </View>
              )}

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>اسم المستخدم (Username)</Text>
                <View style={styles.usernameRow}>
                  <TouchableOpacity
                    onPress={handleSaveUsername}
                    disabled={isSavingUsername}
                    style={[styles.inlineSaveBtn, { backgroundColor: colors.primary }]}
                  >
                    {isSavingUsername ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.inlineSaveText}>حفظ</Text>
                    )}
                  </TouchableOpacity>
                  <View style={[styles.inputBox, { flex: 1, backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                    <AtSign size={16} color={colors.textMuted} />
                    <TextInput
                      style={[styles.input, { color: colors.text }]}
                      value={username}
                      onChangeText={setUsername}
                      autoCapitalize="none"
                    />
                  </View>
                </View>
              </View>

              <View style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />

              {passError && (
                <View style={[styles.alertBox, { backgroundColor: colors.errorLight }]}>
                  <AlertCircle size={16} color={colors.error} />
                  <Text style={[styles.alertText, { color: colors.error }]}>{passError}</Text>
                </View>
              )}
              {passSuccess && (
                <View style={[styles.alertBox, { backgroundColor: colors.successLight }]}>
                  <CheckCircle2 size={16} color={colors.success} />
                  <Text style={[styles.alertText, { color: colors.success }]}>{passSuccess}</Text>
                </View>
              )}

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>كلمة المرور الحالية</Text>
                <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                  <Lock size={16} color={colors.textMuted} />
                  <TextInput
                    style={[styles.input, { color: colors.text }]}
                    value={oldPassword}
                    onChangeText={setOldPassword}
                    secureTextEntry={!showOldPass}
                    placeholder="••••••••"
                    placeholderTextColor={colors.textMuted}
                  />
                  <TouchableOpacity onPress={() => setShowOldPass((v) => !v)}>
                    {showOldPass ? <EyeOff size={16} color={colors.textMuted} /> : <Eye size={16} color={colors.textMuted} />}
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>كلمة المرور الجديدة</Text>
                <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                  <Lock size={16} color={colors.textMuted} />
                  <TextInput
                    style={[styles.input, { color: colors.text }]}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry={!showNewPass}
                    placeholder="6 أحرف على الأقل"
                    placeholderTextColor={colors.textMuted}
                  />
                  <TouchableOpacity onPress={() => setShowNewPass((v) => !v)}>
                    {showNewPass ? <EyeOff size={16} color={colors.textMuted} /> : <Eye size={16} color={colors.textMuted} />}
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>تأكيد كلمة المرور الجديدة</Text>
                <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                  <Lock size={16} color={colors.textMuted} />
                  <TextInput
                    style={[styles.input, { color: colors.text }]}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry={!showConfirmPass}
                    placeholder="أعد إدخال كلمة المرور"
                    placeholderTextColor={colors.textMuted}
                  />
                  <TouchableOpacity onPress={() => setShowConfirmPass((v) => !v)}>
                    {showConfirmPass ? <EyeOff size={16} color={colors.textMuted} /> : <Eye size={16} color={colors.textMuted} />}
                  </TouchableOpacity>
                </View>
              </View>

              <TouchableOpacity
                onPress={handleUpdatePassword}
                disabled={isChangingPass}
                style={[styles.secondaryBtn, { backgroundColor: colors.primaryLight }]}
              >
                {isChangingPass ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <Text style={[styles.secondaryBtnText, { color: colors.primary }]}>تحديث كلمة المرور</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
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
    fontSize: 17,
    fontFamily: 'Tajawal_700Bold',
  },
  scrollContent: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  centerBox: {
    paddingVertical: 60,
    alignItems: 'center',
  },
  card: {
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    gap: 12,
  },
  emptyIconBox: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'center',
    maxWidth: 280,
    lineHeight: 20,
  },
  storeTabs: {
    flexDirection: 'row-reverse',
    gap: 8,
  },
  storeTabPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  storeTabText: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  coverBox: {
    height: 130,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  coverImg: {
    width: '100%',
    height: '100%',
  },
  coverPlaceholder: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
  },
  coverCameraBtn: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  coverCameraText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
  },
  logoRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  logoBox: {
    width: 64,
    height: 64,
    borderRadius: 18,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  logoImg: {
    width: '100%',
    height: '100%',
    borderRadius: 16,
  },
  logoCameraBadge: {
    position: 'absolute',
    bottom: -4,
    right: -4,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storeHeaderName: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
  },
  storeHeaderType: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
  },
  sectionHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'right',
  },
  statusRow: {
    flexDirection: 'row-reverse',
    gap: 8,
  },
  statusPill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  statusPillText: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  alertBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
  },
  alertText: {
    flex: 1,
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  fieldGroup: { gap: 6 },
  label: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  inputBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 46,
    gap: 10,
  },
  input: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  textArea: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 78,
    fontSize: 13.5,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'right',
    textAlignVertical: 'top',
  },
  chipsWrap: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: 8,
  },
  typeChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  typeChipText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  twoCols: {
    flexDirection: 'row-reverse',
    gap: 10,
  },
  usernameRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  inlineSaveBtn: {
    height: 46,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineSaveText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  divider: {
    height: 1,
    marginVertical: 4,
  },
  primaryBtn: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
  secondaryBtn: {
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
});
