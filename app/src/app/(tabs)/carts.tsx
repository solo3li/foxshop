import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Platform,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Plus,
  Minus,
  Trash2,
  MapPin,
  ChevronDown,
  ChevronUp,
  Tag,
  X,
  ShoppingBag,
  Store,
  Clock,
  Banknote,
  Wallet,
  MessageSquare,
  AlertCircle,
  Bike,
  CheckCircle2,
} from 'lucide-react-native';
import { BackButton } from '../../components/BackButton';
import { useCartStore, getCartDisplayCount } from '../../store/cartStore';
import {
  computeLineTotal,
  formatQuantityDisplay,
  getMinOrderQuantity,
  isWeightedUnit,
  roundQty,
} from '../../utils/quantity';
import { useAuthStore } from '../../store/authStore';
import { useAddressStore } from '../../store/addressStore';
import {
  orderService,
  CheckoutPayload,
  ValidateCouponResult,
  OrderQuoteResponse,
} from '../../services/orderService';
import {
  restaurantService,
  BackendRestaurant,
  sanitizeImageUrl,
} from '../../services/restaurantService';
import { useTheme } from '../../hooks/use-theme';
import { formatCurrency, roundDeliveryFee } from '../../constants/config';
import { PRICING_UNIT_LABELS } from '../../constants/sectors';

export default function CartScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {
    items,
    restaurantId: cartRestaurantId,
    restaurantName: cartRestaurantName,
    addItem,
    removeItem,
    clearCart,
    getTotalPrice,
  } = useCartStore();
  const { isAuthenticated } = useAuthStore();
  const { selectedAddress, fetchAddresses, createAddress } = useAddressStore();

  const [isPlacingOrder, setIsPlacingOrder] = React.useState(false);
  const [brokenImages, setBrokenImages] = React.useState<Record<string, boolean>>({});

  // Store detail for dynamic delivery fee, min order, prep time, and zone check
  const [storeDetail, setStoreDetail] = React.useState<BackendRestaurant | null>(null);

  // Collapsible Promo & Notes state
  const [isPromoExpanded, setIsPromoExpanded] = React.useState(false);
  const [couponCodeInput, setCouponCodeInput] = React.useState('');
  const [appliedCoupon, setAppliedCoupon] = React.useState<ValidateCouponResult | null>(null);
  const [isValidatingCoupon, setIsValidatingCoupon] = React.useState(false);
  const [couponError, setCouponError] = React.useState<string | null>(null);

  const [isNotesExpanded, setIsNotesExpanded] = React.useState(false);
  const [customerNotes, setCustomerNotes] = React.useState('');
  const [walletBalance, setWalletBalance] = React.useState<number>(0);
  const [paymentMethod, setPaymentMethod] = React.useState<'COD' | 'WALLET'>('COD');
  const [quote, setQuote] = React.useState<OrderQuoteResponse | null>(null);

  const lastValidatedKeyRef = React.useRef<string | null>(null);

  const targetRestaurantId = cartRestaurantId || items[0]?.restaurantId || null;

  // Refresh addresses and refunded wallet balance on mount and whenever auth state changes
  React.useEffect(() => {
    fetchAddresses();
    if (!isAuthenticated) {
      setWalletBalance(0);
      setPaymentMethod('COD');
      return;
    }
    orderService
      .getWallet()
      .then((res) => {
        if (res.data) {
          setWalletBalance(Number(res.data.balance || 0));
        }
      })
      .catch(() => {});
  }, [isAuthenticated]);

  // Reset transient cart UI state whenever cart becomes empty (e.g. removing last item via stepper)
  React.useEffect(() => {
    if (items.length === 0) {
      setAppliedCoupon(null);
      setCouponCodeInput('');
      setCouponError(null);
      setIsPromoExpanded(false);
      setCustomerNotes('');
      setIsNotesExpanded(false);
      setBrokenImages({});
      setQuote(null);
      lastValidatedKeyRef.current = null;
    }
  }, [items.length]);

  // Fetch store details with selected address coordinates for accurate delivery fee & zone validation
  React.useEffect(() => {
    let cancelled = false;
    if (!targetRestaurantId) {
      setStoreDetail(null);
      return;
    }

    if (storeDetail && storeDetail.id !== targetRestaurantId) {
      setStoreDetail(null);
    }

    const coords = selectedAddress
      ? { lat: selectedAddress.latitude, lng: selectedAddress.longitude }
      : undefined;

    restaurantService
      .getRestaurantDetail(targetRestaurantId, coords)
      .then((res) => {
        if (!cancelled && res.data) {
          setStoreDetail(res.data);
        }
      })
      .catch(() => {
        // Keep fallback store state on transient network error
      });

    return () => {
      cancelled = true;
    };
  }, [targetRestaurantId, selectedAddress?.latitude, selectedAddress?.longitude]);

  const subtotal = getTotalPrice();
  const { itemsDiscountSavings, eligibleSubtotal, totalWeightKg, totalUnitsCount } = React.useMemo(() => {
    let savings = 0;
    let eligible = 0;
    let weightKg = 0;
    let units = 0;
    for (const item of items) {
      const effectiveBase =
        item.basePrice !== undefined ? Number(item.basePrice) : Number(item.price) || 0;
      const modifiersDelta = (item.selectedModifiers || []).reduce(
        (sum, m) => sum + (Number(m.price_delta) || 0),
        0
      );
      const effLine = computeLineTotal(
        effectiveBase,
        modifiersDelta,
        item.quantity,
        item.pricing_unit
      );
      if (isWeightedUnit(item.pricing_unit)) {
        units += 1;
        const rawW = Number(item.quantity) || 0;
        weightKg += item.pricing_unit === 'GRAM' ? rawW / 1000 : rawW;
      } else {
        units += Math.max(1, Math.round(Number(item.quantity) || 1));
      }
      if (item.hasDiscount && item.originalPrice && item.originalPrice > effectiveBase) {
        const origLine = computeLineTotal(
          Number(item.originalPrice),
          modifiersDelta,
          item.quantity,
          item.pricing_unit
        );
        savings += Math.max(0, origLine - effLine);
      } else {
        eligible += effLine;
      }
    }
    return {
      itemsDiscountSavings: Number(savings.toFixed(2)),
      eligibleSubtotal: Number(eligible.toFixed(2)),
      totalWeightKg: Number(weightKg.toFixed(3)),
      totalUnitsCount: units,
    };
  }, [items]);
  // Fetch live customer-safe pricing quote (decoupled delivery fee, subsidy hint, service fee)
  React.useEffect(() => {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!targetRestaurantId || !uuidRegex.test(targetRestaurantId) || items.length === 0) {
      setQuote(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      const addrId = selectedAddress?.id && uuidRegex.test(selectedAddress.id)
        ? selectedAddress.id
        : undefined;
      orderService
        .getOrderQuote({
          restaurant_id: targetRestaurantId,
          address_id: addrId,
          latitude: selectedAddress?.latitude,
          longitude: selectedAddress?.longitude,
          subtotal,
          total_weight_kg: totalWeightKg,
          total_items_count: totalUnitsCount,
          coupon_code: appliedCoupon?.code || undefined,
        })
        .then((res) => {
          if (!cancelled && res.data) {
            setQuote(res.data);
          }
        })
        .catch(() => {
          // Keep fallback fee on transient network error
        });
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    targetRestaurantId,
    selectedAddress?.id,
    selectedAddress?.latitude,
    selectedAddress?.longitude,
    subtotal,
    totalWeightKg,
    totalUnitsCount,
    appliedCoupon?.code,
    items.length,
  ]);

  const fallbackDeliveryFee =
    storeDetail?.delivery_fee !== undefined && storeDetail?.delivery_fee !== null
      ? roundDeliveryFee(storeDetail.delivery_fee)
      : 15;
  const deliveryFee =
    quote?.delivery_fee !== undefined && quote?.delivery_fee !== null
      ? Number(quote.delivery_fee)
      : fallbackDeliveryFee;
  const originalDeliveryFee =
    quote?.original_delivery_fee !== undefined && quote?.original_delivery_fee !== null
      ? Number(quote.original_delivery_fee)
      : deliveryFee;
  const serviceFee =
    quote?.service_fee !== undefined && quote?.service_fee !== null
      ? Number(quote.service_fee)
      : 0;
  const heavyOrderFee =
    quote?.heavy_order_fee !== undefined && quote?.heavy_order_fee !== null
      ? Number(quote.heavy_order_fee)
      : 0;
  const subsidyHint = quote?.subsidy_hint ?? null;
  const minOrderAmount =
    quote?.min_order_amount !== undefined && quote?.min_order_amount !== null
      ? Number(quote.min_order_amount)
      : 0;
  const isOutOfZone = storeDetail?.is_deliverable === false;
  const isBelowMinOrder =
    quote?.below_min_order !== undefined
      ? Boolean(quote.below_min_order)
      : minOrderAmount > 0 && subtotal < minOrderAmount;

  const discountAmount = appliedCoupon ? Number(appliedCoupon.discount_amount) || 0 : 0;
  const total = Math.max(0, subtotal + deliveryFee + serviceFee + heavyOrderFee - discountAmount);
  const canPayWithWallet = isAuthenticated && walletBalance > 0 && walletBalance >= total;

  React.useEffect(() => {
    if (paymentMethod === 'WALLET' && !canPayWithWallet) {
      setPaymentMethod('COD');
    }
  }, [paymentMethod, canPayWithWallet]);
  const totalItemsCount = getCartDisplayCount(items);

  // Re-validate / recalculate applied coupon when subtotal or deliveryFee changes (e.g. PERCENT coupons)
  React.useEffect(() => {
    if (!appliedCoupon || !appliedCoupon.code) {
      lastValidatedKeyRef.current = null;
      return;
    }

    const minRequired = Number(appliedCoupon.coupon?.min_order_amount) || 0;
    if (subtotal < minRequired) {
      lastValidatedKeyRef.current = null;
      setAppliedCoupon(null);
      setIsPromoExpanded(true);
      setCouponError(`تم إلغاء الكوبون لأن المجموع الفرعي أصبح أقل من ${formatCurrency(minRequired)}`);
      return;
    }

    const validationKey = `${appliedCoupon.code}:${subtotal}:${eligibleSubtotal}:${deliveryFee}:${targetRestaurantId || ''}`;
    if (lastValidatedKeyRef.current === validationKey || !isAuthenticated) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await orderService.validateCoupon({
          code: appliedCoupon.code,
          subtotal,
          eligible_subtotal: eligibleSubtotal,
          delivery_fee: deliveryFee,
          restaurant_id: targetRestaurantId || undefined,
        });
        if (cancelled) return;
        if (res.data && res.data.valid) {
          lastValidatedKeyRef.current = validationKey;
          setAppliedCoupon(res.data);
          setCouponError(null);
        } else {
          lastValidatedKeyRef.current = null;
          setAppliedCoupon(null);
          setIsPromoExpanded(true);
          setCouponError(res.error || 'لم يعد الكوبون صالحاً لهذا الطلب');
        }
      } catch {
        // Keep existing coupon state on transient network error
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [subtotal, eligibleSubtotal, deliveryFee, appliedCoupon?.code, isAuthenticated, targetRestaurantId]);

  const applyCouponCode = async (codeToApply: string) => {
    if (!isAuthenticated) {
      router.push('/auth/login');
      return;
    }

    const code = codeToApply.trim().toUpperCase();
    if (!code) {
      setCouponError('يرجى إدخال كود الكوبون');
      return;
    }

    setCouponCodeInput(code);
    setIsValidatingCoupon(true);
    setCouponError(null);

    try {
      const res = await orderService.validateCoupon({
        code,
        subtotal,
        eligible_subtotal: eligibleSubtotal,
        delivery_fee: deliveryFee,
        restaurant_id: targetRestaurantId || undefined,
      });

      if (res.data && res.data.valid) {
        lastValidatedKeyRef.current = `${res.data.code}:${subtotal}:${eligibleSubtotal}:${deliveryFee}:${targetRestaurantId || ''}`;
        setAppliedCoupon(res.data);
        setCouponError(null);
      } else {
        lastValidatedKeyRef.current = null;
        setAppliedCoupon(null);
        setCouponError(res.error || 'كوبون الخصم غير صالح أو منتهي الصلاحية');
      }
    } catch (err: any) {
      lastValidatedKeyRef.current = null;
      setAppliedCoupon(null);
      setCouponError(err?.message || 'تعذر التحقق من الكوبون');
    } finally {
      setIsValidatingCoupon(false);
    }
  };

  const handleApplyCoupon = () => applyCouponCode(couponCodeInput);

  const handleRemoveCoupon = () => {
    lastValidatedKeyRef.current = null;
    setAppliedCoupon(null);
    setCouponCodeInput('');
    setCouponError(null);
  };

  const handleClearCart = () => {
    const performClear = () => {
      clearCart();
      setAppliedCoupon(null);
      setCouponCodeInput('');
      setCouponError(null);
      setCustomerNotes('');
      lastValidatedKeyRef.current = null;
    };

    if (Platform.OS === 'web') {
      const confirmed = window.confirm('هل أنت متأكد من تفريغ سلة المشتريات بالكامل؟');
      if (confirmed) performClear();
    } else {
      Alert.alert('مسح السلة', 'هل أنت متأكد من حذف جميع المنتجات من السلة؟', [
        { text: 'إلغاء', style: 'cancel' },
        { text: 'مسح', style: 'destructive', onPress: performClear },
      ]);
    }
  };

  const handleCheckout = async () => {
    if (!isAuthenticated) {
      router.push('/auth/login');
      return;
    }

    if (isOutOfZone || isBelowMinOrder) {
      return;
    }

    if (!selectedAddress) {
      const msg = 'يرجى تحديد عنوان التوصيل أولاً قبل إتمام الطلب';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('تنبيه', msg);
      router.push('/addresses' as any);
      return;
    }

    try {
      setIsPlacingOrder(true);

      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!targetRestaurantId || !uuidRegex.test(targetRestaurantId) || items.some((i) => !uuidRegex.test(i.id))) {
        clearCart();
        throw new Error('بيانات السلة غير صالحة أو قديمة، تم تحديث السلة يرجى إعادة إضافة المنتج.');
      }

      let addressId = selectedAddress.id;
      if (!uuidRegex.test(addressId)) {
        const synced = await createAddress({
          title: selectedAddress.title,
          street: selectedAddress.street,
          building_number: selectedAddress.building_number,
          floor: selectedAddress.floor,
          apartment_number: selectedAddress.apartment_number,
          delivery_instructions: selectedAddress.delivery_instructions,
          latitude: selectedAddress.latitude,
          longitude: selectedAddress.longitude,
          is_default: true,
        });
        if (!synced || !uuidRegex.test(synced.id)) {
          throw new Error('تعذر مزامنة عنوان التوصيل، يرجى اختيار أو إضافة عنوان جديد.');
        }
        addressId = synced.id;
      }

      const trimmedNotes = customerNotes.trim();
      const payload: CheckoutPayload = {
        restaurant_id: targetRestaurantId,
        items: items.map((i) => {
          const weighted = isWeightedUnit(i.pricing_unit);
          return {
            menu_item_id: i.id,
            quantity: weighted ? 1 : Math.max(1, Math.round(i.quantity)),
            ...(weighted ? { requested_weight: roundQty(i.quantity) } : {}),
            modifier_ids: i.selectedModifiers?.map((m) => m.id) || [],
          };
        }),
        delivery_address_id: addressId,
        delivery_fee: deliveryFee,
        payment_method: canPayWithWallet ? paymentMethod : 'COD',
        coupon_code: appliedCoupon?.code,
        customer_notes: trimmedNotes ? trimmedNotes : undefined,
      };

      const res = await orderService.createOrder(payload);

      if (res.data) {
        clearCart();
        setAppliedCoupon(null);
        setCustomerNotes('');
        lastValidatedKeyRef.current = null;
        router.push(`/order/${res.data.id}` as any);
      } else {
        const errMessage = res.error || 'حدث خطأ أثناء تنفيذ طلبك، يرجى المحاولة مرة أخرى.';
        if (Platform.OS === 'web') window.alert(errMessage);
        else Alert.alert('فشل إتمام الطلب', errMessage);
      }
    } catch (err: any) {
      const msg = err.message || 'حدث خطأ غير متوقع';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('خطأ', msg);
    } finally {
      setIsPlacingOrder(false);
    }
  };

  const canvasBg = theme.background;
  const bandBg = theme.surface;

  const handleGoBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };

  if (items.length === 0) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: canvasBg }]}>
        <View style={styles.webContainer}>
          <View style={[styles.header, { borderBottomColor: theme.borderSubtle }]}>
            <BackButton onPress={handleGoBack} variant="ghost" />
            <Text style={[styles.headerTitle, { color: theme.text }]}>سلة المشتريات</Text>
            <View style={styles.headerSpacer} />
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.emptyScrollContent}>
            <View style={styles.emptyContent}>
              <View style={[styles.emptyIconCircle, { backgroundColor: theme.surfaceSecondary }]}>
                <ShoppingBag size={32} color={theme.textSecondary} strokeWidth={1.7} />
              </View>
              <Text style={[styles.emptyText, { color: theme.text }]}>سلتك فارغة حالياً</Text>
              <Text style={[styles.emptySubtext, { color: theme.textSecondary }]}>
                أضف منتجاتك المفضلة من المتاجر القريبة لتبدأ طلبك
              </Text>
              <TouchableOpacity
                style={[styles.startBrowsingBtn, { backgroundColor: theme.primary }]}
                onPress={() => router.push('/(tabs)')}
                activeOpacity={0.88}
              >
                <Text style={styles.startBrowsingText}>تصفح المتاجر</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.ordersLinkBtn}
                onPress={() => router.push('/(tabs)/orders')}
                activeOpacity={0.7}
              >
                <Text style={[styles.ordersLinkText, { color: theme.textSecondary }]}>عرض طلباتي</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </SafeAreaView>
    );
  }

  const displayStoreName =
    cartRestaurantName || items[0]?.restaurantName || storeDetail?.name || 'المتجر';
  const storeLogoUrl = sanitizeImageUrl(storeDetail?.logo || storeDetail?.cover_image || '');

  const isCheckoutBlocked = isAuthenticated && (isOutOfZone || isBelowMinOrder);
  const checkoutButtonLabel = !isAuthenticated
    ? 'سجّل الدخول لإتمام الطلب'
    : isOutOfZone
    ? 'خارج نطاق التوصيل'
    : isBelowMinOrder
    ? `الحد الأدنى للطلب ${formatCurrency(minOrderAmount)}`
    : 'تأكيد الطلب';
  const showPriceInCta = !isCheckoutBlocked;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: canvasBg }]}>
      <View style={styles.webContainer}>
        {/* Clean Minimal Header */}
        <View style={[styles.header, { borderBottomColor: theme.borderSubtle }]}>
          <BackButton onPress={handleGoBack} variant="ghost" />

          <Text style={[styles.headerTitle, { color: theme.text }]}>
            سلة المشتريات ({totalItemsCount})
          </Text>

          <TouchableOpacity
            onPress={handleClearCart}
            style={styles.headerGhostBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            activeOpacity={0.7}
            accessibilityLabel="تفريغ السلة"
          >
            <Trash2 color={theme.textSecondary} size={19} strokeWidth={1.8} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.scrollView}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {/* ── Section 1: Store Context & Cart Items (Unified White Sheet) ── */}
          <View style={[styles.sectionBlock, { backgroundColor: canvasBg }]}>
            <View style={[styles.storeStrip, { borderBottomColor: theme.borderSubtle }]}>
              <View style={styles.storeInfoSide}>
                {storeLogoUrl ? (
                  <View
                    style={[
                      styles.storeLogoWrap,
                      {
                        borderColor: theme.borderSubtle,
                        backgroundColor: theme.surfaceSecondary,
                      },
                    ]}
                  >
                    <ExpoImage
                      source={{ uri: storeLogoUrl }}
                      style={styles.storeLogoImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      transition={120}
                    />
                  </View>
                ) : (
                  <View style={[styles.storeIconBadge, { backgroundColor: theme.surfaceSecondary }]}>
                    <Store size={18} color={theme.textSecondary} strokeWidth={1.8} />
                  </View>
                )}
                <View style={styles.storeTextCol}>
                  <Text style={[styles.storeNameText, { color: theme.text }]} numberOfLines={1}>
                    {displayStoreName}
                  </Text>
                  {storeDetail?.estimated_prep_time_minutes ? (
                    <View style={styles.prepTimeRow}>
                      <Clock size={12} color={theme.textMuted} strokeWidth={1.8} />
                      <Text style={[styles.prepTimeText, { color: theme.textSecondary }]}>
                        التحضير خلال {storeDetail.estimated_prep_time_minutes} دقيقة
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>

              {targetRestaurantId ? (
                <TouchableOpacity
                  onPress={() => router.push(`/restaurant/${targetRestaurantId}` as any)}
                  style={styles.addMoreLink}
                  activeOpacity={0.7}
                >
                  <Plus size={14} color={theme.primary} strokeWidth={2.2} />
                  <Text style={[styles.addMoreText, { color: theme.primary }]}>أضف المزيد</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Cart Items List with Hairline Dividers */}
            {items.map((item, index) => {
              const itemKey = item.cartKey || item.id;
              const normalizedItemImg = sanitizeImageUrl(item.image || '');
              const imageErrorKey = `${itemKey}:${normalizedItemImg || ''}`;
              const hasValidImage = Boolean(normalizedItemImg) && !brokenImages[imageErrorKey];
              const unitLabel = item.pricing_unit ? PRICING_UNIT_LABELS[item.pricing_unit] || '' : '';
              const maxStock =
                item.is_stock_tracked && item.stock_quantity !== undefined
                  ? item.stock_quantity
                  : Infinity;
              const totalItemQty = items
                .filter((i) => i.id === item.id)
                .reduce((sum, i) => sum + i.quantity, 0);
              const isAtMaxStock = totalItemQty >= maxStock;

              return (
                <View
                  key={itemKey}
                  style={[
                    styles.cartItemRow,
                    index > 0 && { borderTopWidth: 1, borderTopColor: theme.borderSubtle },
                  ]}
                >
                  {hasValidImage ? (
                    <ExpoImage
                      source={{ uri: normalizedItemImg! }}
                      style={[styles.itemImage, { backgroundColor: theme.surfaceSecondary }]}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      transition={120}
                      onError={() => setBrokenImages((prev) => ({ ...prev, [imageErrorKey]: true }))}
                    />
                  ) : (
                    <View
                      style={[
                        styles.itemImage,
                        styles.itemImageFallback,
                        { backgroundColor: theme.surfaceSecondary },
                      ]}
                    >
                      <ShoppingBag size={20} color={theme.textMuted} strokeWidth={1.7} />
                    </View>
                  )}

                  <View style={styles.itemInfo}>
                    <TouchableOpacity
                      onPress={() => router.push(`/item/${item.id}` as any)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.itemName, { color: theme.text }]} numberOfLines={2}>
                        {`\u200F${item.name}`}
                      </Text>
                    </TouchableOpacity>

                    {item.selectedModifiers && item.selectedModifiers.length > 0 ? (
                      <Text
                        style={[styles.itemModifiersText, { color: theme.textSecondary }]}
                        numberOfLines={2}
                      >
                        {item.selectedModifiers.map((m) => m.name).join(' · ')}
                      </Text>
                    ) : null}

                    <View style={styles.itemPriceRow}>
                      <Text style={[styles.itemPrice, { color: theme.text }]}>
                        {formatCurrency(
                          computeLineTotal(
                            item.basePrice !== undefined ? Number(item.basePrice) : Number(item.price) || 0,
                            (item.selectedModifiers || []).reduce(
                              (sum, m) => sum + (Number(m.price_delta) || 0),
                              0
                            ),
                            item.quantity,
                            item.pricing_unit
                          )
                        )}
                      </Text>
                      {item.hasDiscount &&
                      item.originalPrice &&
                      item.originalPrice >
                        (item.basePrice !== undefined ? Number(item.basePrice) : Number(item.price) || 0) ? (
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontFamily: 'Tajawal_500Medium',
                            color: theme.textMuted,
                            textDecorationLine: 'line-through',
                          }}
                        >
                          {formatCurrency(
                            computeLineTotal(
                              Number(item.originalPrice),
                              (item.selectedModifiers || []).reduce(
                                (sum, m) => sum + (Number(m.price_delta) || 0),
                                0
                              ),
                              item.quantity,
                              item.pricing_unit
                            )
                          )}
                        </Text>
                      ) : null}
                      {unitLabel ? (
                        <Text style={[styles.itemUnitLabel, { color: theme.textMuted }]}>
                          {unitLabel}
                        </Text>
                      ) : null}
                    </View>
                  </View>

                  <View
                    style={[
                      styles.stepper,
                      {
                        backgroundColor: theme.card,
                        borderColor: theme.borderSubtle,
                      },
                    ]}
                  >
                    <TouchableOpacity
                      style={styles.stepperBtn}
                      onPress={() => removeItem(itemKey)}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      activeOpacity={0.65}
                    >
                      {item.quantity <= getMinOrderQuantity(item) ? (
                        <Trash2 size={14} color={theme.textSecondary} strokeWidth={1.9} />
                      ) : (
                        <Minus size={14} color={theme.text} strokeWidth={2} />
                      )}
                    </TouchableOpacity>

                    <Text style={[styles.qtyText, { color: theme.text }]}>
                      {formatQuantityDisplay(item.quantity, item.pricing_unit)}
                    </Text>

                    <TouchableOpacity
                      style={[
                        styles.stepperBtn,
                        isAtMaxStock && styles.stepperBtnDisabled,
                      ]}
                      onPress={() => {
                        if (!isAtMaxStock) {
                          addItem(item, item.restaurantId, item.restaurantName, item.selectedModifiers);
                        }
                      }}
                      disabled={isAtMaxStock}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      activeOpacity={0.65}
                    >
                      <Plus size={15} color={theme.primary} strokeWidth={2.2} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>

          <View style={[styles.sectionBand, { backgroundColor: bandBg }]} />

          {/* ── Section 2: Delivery Address ── */}
          <TouchableOpacity
            style={[styles.sectionBlock, styles.addressSection, { backgroundColor: canvasBg }]}
            onPress={() => router.push('/addresses' as any)}
            activeOpacity={0.78}
          >
            <View style={styles.addressMainRow}>
              <MapPin size={20} color={theme.text} strokeWidth={1.85} />
              <View style={styles.addressTextContainer}>
                {selectedAddress ? (
                  <>
                    <Text style={[styles.addressTitleText, { color: theme.text }]} numberOfLines={1}>
                      {selectedAddress.title}
                    </Text>
                    <Text
                      style={[styles.addressStreetText, { color: theme.textSecondary }]}
                      numberOfLines={1}
                    >
                      {selectedAddress.street}
                    </Text>
                  </>
                ) : (
                  <Text style={[styles.noAddressSelectedText, { color: theme.primary }]}>
                    تحديد عنوان التوصيل
                  </Text>
                )}
              </View>
              <Text style={[styles.changeAddressText, { color: theme.primary }]}>
                {selectedAddress ? 'تغيير' : 'تحديد'}
              </Text>
            </View>

            {isOutOfZone ? (
              <View style={[styles.inlineAlertBanner, { backgroundColor: theme.errorLight }]}>
                <AlertCircle size={15} color={theme.error} strokeWidth={1.85} />
                <Text style={[styles.inlineAlertText, { color: theme.error }]}>
                  {storeDetail?.delivery_restriction_message ||
                    'عنوان التوصيل خارج نطاق توصيل هذا المتجر'}
                </Text>
              </View>
            ) : isBelowMinOrder ? (
              <View style={[styles.inlineAlertBanner, { backgroundColor: theme.warningLight }]}>
                <AlertCircle size={15} color={theme.warning} strokeWidth={1.85} />
                <Text style={[styles.inlineAlertText, { color: theme.warning }]}>
                  الحد الأدنى للطلب{quote?.zone_name ? ` في منطقة ${quote.zone_name}` : ''} هو {formatCurrency(minOrderAmount)} (متبقي{' '}
                  {formatCurrency(quote?.min_order_remaining !== undefined ? Number(quote.min_order_remaining) : Math.max(0, minOrderAmount - subtotal))})
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>

          <View style={[styles.sectionBand, { backgroundColor: bandBg }]} />

          {/* ── Section 3: Coupon, Payment & Notes (Unified List) ── */}
          <View style={[styles.sectionBlock, { backgroundColor: canvasBg }]}>
            {/* Promo Code Row */}
            <View style={styles.optionRowWrap}>
              {appliedCoupon ? (
                <View style={[styles.appliedCouponCard, { backgroundColor: theme.successLight }]}>
                  <View style={styles.appliedCouponInfo}>
                    <View
                      style={[
                        styles.appliedBadge,
                        {
                          backgroundColor: theme.isDark ? 'rgba(16, 185, 129, 0.2)' : theme.card,
                        },
                      ]}
                    >
                      <Text style={[styles.appliedCodeText, { color: theme.success }]}>
                        {appliedCoupon.code}
                      </Text>
                    </View>
                    <View style={styles.appliedDetails}>
                      <Text style={[styles.appliedDiscountText, { color: theme.success }]}>
                        تم تطبيق الخصم: -{formatCurrency(discountAmount)}
                      </Text>
                      {appliedCoupon.coupon?.first_order_only ? (
                        <Text style={[styles.firstOrderTag, { color: theme.warning }]}>
                          للطلب الأول فقط
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={handleRemoveCoupon}
                    style={[styles.removeCouponBtn, { backgroundColor: theme.card }]}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  >
                    <X size={15} color={theme.textSecondary} strokeWidth={2} />
                  </TouchableOpacity>
                </View>
              ) : (
                <>
                  <TouchableOpacity
                    style={styles.collapsibleHeader}
                    onPress={() => setIsPromoExpanded((prev) => !prev)}
                    activeOpacity={0.75}
                  >
                    <View style={styles.collapsibleTitleRow}>
                      <Tag size={18} color={theme.textSecondary} strokeWidth={1.8} />
                      <Text style={[styles.collapsibleTitle, { color: theme.text }]}>
                        هل لديك كود خصم؟
                      </Text>
                    </View>
                    {isPromoExpanded ? (
                      <ChevronUp size={18} color={theme.textMuted} strokeWidth={1.8} />
                    ) : (
                      <ChevronDown size={18} color={theme.textMuted} strokeWidth={1.8} />
                    )}
                  </TouchableOpacity>

                  {isPromoExpanded ? (
                    <View style={styles.collapsibleBody}>
                      <View style={styles.couponInputRow}>
                        <TextInput
                          style={[
                            styles.couponInput,
                            {
                              backgroundColor: theme.surfaceSecondary,
                              color: theme.text,
                              borderColor: theme.borderSubtle,
                              borderWidth: 1,
                            },
                          ]}
                          placeholder="أدخل كود الكوبون"
                          placeholderTextColor={theme.textMuted}
                          value={couponCodeInput}
                          onChangeText={(text) => {
                            setCouponCodeInput(text.toUpperCase());
                            if (couponError) setCouponError(null);
                          }}
                          autoCapitalize="characters"
                          editable={!isValidatingCoupon}
                        />
                        <TouchableOpacity
                          style={[
                            styles.applyCouponBtn,
                            { backgroundColor: theme.text },
                            (!couponCodeInput.trim() || isValidatingCoupon) &&
                              styles.applyCouponBtnDisabled,
                          ]}
                          onPress={handleApplyCoupon}
                          disabled={!couponCodeInput.trim() || isValidatingCoupon}
                          activeOpacity={0.8}
                        >
                          {isValidatingCoupon ? (
                            <ActivityIndicator size="small" color={theme.background} />
                          ) : (
                            <Text style={[styles.applyCouponText, { color: theme.background }]}>
                              تطبيق
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>
                      {couponError ? (
                        <Text style={[styles.couponErrorText, { color: theme.error }]}>
                          {couponError}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </>
              )}
            </View>

            {/* Payment Method (Cash on Delivery + optional Refunded Wallet balance) */}
            <View style={[styles.paymentRowWrap, { borderTopWidth: 1, borderTopColor: theme.borderSubtle }]}>
              <View style={styles.paymentRowHeader}>
                <View style={styles.collapsibleTitleRow}>
                  <Banknote size={18} color={theme.textSecondary} strokeWidth={1.8} />
                  <Text style={[styles.collapsibleTitle, { color: theme.text }]}>طريقة الدفع</Text>
                </View>
                {walletBalance <= 0 && (
                  <Text style={[styles.paymentValueText, { color: theme.textSecondary }]}>
                    الدفع عند الاستلام (كاش)
                  </Text>
                )}
              </View>

              {isAuthenticated && walletBalance > 0 ? (
                <View style={styles.paymentOptionsCol}>
                  <View style={styles.paymentOptionsRow}>
                    <TouchableOpacity
                      style={[
                        styles.paymentPill,
                        {
                          borderColor: paymentMethod === 'COD' ? theme.primary : theme.borderSubtle,
                          backgroundColor:
                            paymentMethod === 'COD' ? theme.primaryLight : theme.surfaceSecondary,
                        },
                      ]}
                      onPress={() => setPaymentMethod('COD')}
                      activeOpacity={0.8}
                    >
                      <Banknote
                        size={16}
                        color={paymentMethod === 'COD' ? theme.primary : theme.textSecondary}
                      />
                      <Text
                        style={[
                          styles.paymentPillText,
                          { color: paymentMethod === 'COD' ? theme.primary : theme.text },
                        ]}
                      >
                        كاش عند الاستلام
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.paymentPill,
                        {
                          borderColor: paymentMethod === 'WALLET' ? theme.primary : theme.borderSubtle,
                          backgroundColor:
                            paymentMethod === 'WALLET' ? theme.primaryLight : theme.surfaceSecondary,
                          opacity: canPayWithWallet ? 1 : 0.55,
                        },
                      ]}
                      onPress={() => canPayWithWallet && setPaymentMethod('WALLET')}
                      disabled={!canPayWithWallet}
                      activeOpacity={0.8}
                    >
                      <Wallet
                        size={16}
                        color={paymentMethod === 'WALLET' ? theme.primary : theme.textSecondary}
                      />
                      <Text
                        style={[
                          styles.paymentPillText,
                          { color: paymentMethod === 'WALLET' ? theme.primary : theme.text },
                        ]}
                      >
                        رصيد المحفظة ({formatCurrency(walletBalance)})
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {!canPayWithWallet && (
                    <Text style={[styles.walletHintText, { color: theme.textSecondary }]}>
                      رصيد المستردات الحالي ({formatCurrency(walletBalance)}) أقل من إجمالي الطلب؛ يمكنك اختيار الدفع كاش عند الاستلام.
                    </Text>
                  )}
                </View>
              ) : null}
            </View>

            {/* Notes Row */}
            <View style={{ borderTopWidth: 1, borderTopColor: theme.borderSubtle }}>
              <TouchableOpacity
                style={styles.notesHeader}
                onPress={() => setIsNotesExpanded((prev) => !prev)}
                activeOpacity={0.75}
              >
                <View style={styles.collapsibleTitleRow}>
                  <MessageSquare size={18} color={theme.textSecondary} strokeWidth={1.8} />
                  <Text style={[styles.collapsibleTitle, { color: theme.text }]}>
                    إضافة ملاحظة للمتجر أو الكابتن
                  </Text>
                </View>
                {isNotesExpanded ? (
                  <ChevronUp size={18} color={theme.textMuted} strokeWidth={1.8} />
                ) : (
                  <ChevronDown size={18} color={theme.textMuted} strokeWidth={1.8} />
                )}
              </TouchableOpacity>

              {isNotesExpanded ? (
                <View style={styles.notesBody}>
                  <TextInput
                    style={[
                      styles.notesInput,
                      {
                        backgroundColor: theme.surfaceSecondary,
                        color: theme.text,
                        borderColor: theme.borderSubtle,
                        borderWidth: 1,
                      },
                    ]}
                    placeholder="مثال: بدون بصل، أو الاتصال عند الوصول..."
                    placeholderTextColor={theme.textMuted}
                    value={customerNotes}
                    onChangeText={setCustomerNotes}
                    multiline
                    numberOfLines={2}
                    textAlignVertical="top"
                  />
                </View>
              ) : null}
            </View>
          </View>

          <View style={[styles.sectionBand, { backgroundColor: bandBg }]} />

          {/* ── AOV Booster Subsidy Progress Bar ── */}
          {subsidyHint ? (
            <View
              style={[
                styles.subsidyBanner,
                {
                  backgroundColor: subsidyHint.unlocked_min_fee
                    ? theme.successLight
                    : theme.primaryLight,
                  borderColor: subsidyHint.unlocked_min_fee
                    ? theme.success
                    : theme.primary,
                },
              ]}
            >
              <View style={styles.subsidyHeaderRow}>
                {subsidyHint.unlocked_min_fee ? (
                  <CheckCircle2 size={16} color={theme.success} />
                ) : (
                  <Bike size={16} color={theme.primary} />
                )}
                <Text
                  style={[
                    styles.subsidyBannerText,
                    { color: subsidyHint.unlocked_min_fee ? theme.success : theme.primary },
                  ]}
                >
                  {subsidyHint.message}
                </Text>
              </View>
              <View
                style={[
                  styles.subsidyTrack,
                  { backgroundColor: theme.isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.1)' },
                ]}
              >
                <View
                  style={[
                    styles.subsidyFill,
                    {
                      width: `${Math.max(4, Math.min(100, subsidyHint.progress_percent))}%`,
                      backgroundColor: subsidyHint.unlocked_min_fee ? theme.success : theme.primary,
                    },
                  ]}
                />
              </View>
            </View>
          ) : null}

          {/* ── Section 4: Payment Summary ── */}
          <View style={[styles.sectionBlock, styles.summaryContainer, { backgroundColor: canvasBg }]}>
            <Text style={[styles.summaryHeading, { color: theme.text }]}>ملخص الدفع</Text>

            <View style={styles.summaryRow}>
              <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>
                المجموع الفرعي
              </Text>
              <Text style={[styles.summaryValue, { color: theme.text }]}>
                {formatCurrency(subtotal)}
              </Text>
            </View>

            <View style={styles.summaryRow}>
              <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>رسوم التوصيل</Text>
              <View style={styles.deliveryFeePair}>
                {originalDeliveryFee > deliveryFee ? (
                  <Text style={[styles.strikeFee, { color: theme.textMuted }]}>
                    {formatCurrency(originalDeliveryFee)}
                  </Text>
                ) : null}
                <Text
                  style={[
                    styles.summaryValue,
                    { color: deliveryFee === 0 || originalDeliveryFee > deliveryFee ? theme.success : theme.text },
                  ]}
                >
                  {deliveryFee === 0 ? 'مجاناً' : formatCurrency(deliveryFee)}
                </Text>
              </View>
            </View>

            {serviceFee > 0 ? (
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>رسوم الخدمة</Text>
                <Text style={[styles.summaryValue, { color: theme.text }]}>
                  {formatCurrency(serviceFee)}
                </Text>
              </View>
            ) : null}

            {heavyOrderFee > 0 ? (
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>
                  رسوم طلب كبير / وزن إضافي
                </Text>
                <Text style={[styles.summaryValue, { color: theme.text }]}>
                  {formatCurrency(heavyOrderFee)}
                </Text>
              </View>
            ) : null}

            {itemsDiscountSavings > 0 ? (
              <View style={styles.summaryRow}>
                <Text style={[styles.discountLabel, { color: theme.success }]}>
                  توفير عروض المنتجات
                </Text>
                <Text style={[styles.discountValue, { color: theme.success }]}>
                  -{formatCurrency(itemsDiscountSavings)}
                </Text>
              </View>
            ) : null}

            {appliedCoupon && discountAmount > 0 ? (
              <View style={styles.summaryRow}>
                <Text style={[styles.discountLabel, { color: theme.success }]}>
                  خصم الكوبون ({appliedCoupon.code})
                </Text>
                <Text style={[styles.discountValue, { color: theme.success }]}>
                  -{formatCurrency(discountAmount)}
                </Text>
              </View>
            ) : null}

            <View
              style={[
                styles.totalRow,
                { borderTopWidth: 1, borderTopColor: theme.borderSubtle },
              ]}
            >
              <Text style={[styles.totalLabel, { color: theme.text }]}>الإجمالي النهائي</Text>
              <Text style={[styles.totalValue, { color: theme.text }]}>
                {formatCurrency(total)}
              </Text>
            </View>
          </View>
        </ScrollView>

        {/* Flex-Docked Bottom Checkout Bar */}
        <View
          style={[
            styles.footer,
            {
              backgroundColor: canvasBg,
              borderTopColor: theme.borderSubtle,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          <TouchableOpacity
            style={[
              styles.checkoutBtn,
              { backgroundColor: theme.primary },
              showPriceInCta && styles.checkoutBtnSplit,
              isCheckoutBlocked && { opacity: 0.5 },
              isPlacingOrder && { opacity: 0.8 },
            ]}
            onPress={handleCheckout}
            disabled={isPlacingOrder || isCheckoutBlocked}
            activeOpacity={0.88}
          >
            {isPlacingOrder ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : showPriceInCta ? (
              <>
                <Text style={styles.checkoutText}>{checkoutButtonLabel}</Text>
                <Text style={styles.checkoutPricePill}>{formatCurrency(total)}</Text>
              </>
            ) : (
              <Text style={styles.checkoutText}>{checkoutButtonLabel}</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  webContainer: {
    flex: 1,
    width: '100%',
    maxWidth: 800,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: Platform.OS === 'web' ? 12 : 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerGhostBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerSpacer: {
    width: 40,
    height: 40,
  },
  headerTitle: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
  },
  emptyScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  emptyContent: {
    alignItems: 'center',
    padding: 16,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyText: {
    fontSize: 19,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySubtext: {
    fontSize: 14,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'center',
    marginBottom: 28,
    lineHeight: 21,
  },
  startBrowsingBtn: {
    paddingHorizontal: 32,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  startBrowsingText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
  ordersLinkBtn: {
    marginTop: 14,
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  ordersLinkText: {
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  sectionBlock: {
    width: '100%',
  },
  sectionBand: {
    height: 8,
    width: '100%',
  },
  storeStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 10,
  },
  storeInfoSide: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  storeLogoWrap: {
    width: 42,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
  },
  storeLogoImg: {
    width: '100%',
    height: '100%',
  },
  storeIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  storeTextCol: {
    flex: 1,
    alignItems: 'flex-start',
  },
  storeNameText: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
  prepTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  prepTimeText: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
  },
  addMoreLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  addMoreText: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  addressSection: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 10,
  },
  addressMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  addressTextContainer: {
    flex: 1,
    alignItems: 'flex-start',
  },
  addressTitleText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 2,
  },
  addressStreetText: {
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
  },
  noAddressSelectedText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  changeAddressText: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  inlineAlertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
  },
  inlineAlertText: {
    flex: 1,
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    textAlign: Platform.OS === 'web' ? 'right' : 'left',
  },
  cartItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  itemImage: {
    width: 60,
    height: 60,
    borderRadius: 10,
  },
  itemImageFallback: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemInfo: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 3,
  },
  itemName: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    lineHeight: 20,
  },
  itemModifiersText: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
    lineHeight: 16,
  },
  itemPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 2,
  },
  itemPrice: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  itemUnitLabel: {
    fontSize: 11,
    fontFamily: 'Tajawal_400Regular',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 2,
    gap: 4,
  },
  stepperBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperBtnDisabled: {
    opacity: 0.35,
  },
  qtyText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    minWidth: 18,
    textAlign: 'center',
  },
  optionRowWrap: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  collapsibleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  collapsibleTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  collapsibleTitle: {
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
  },
  collapsibleBody: {
    marginTop: 12,
  },
  couponInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  couponInput: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'left',
    letterSpacing: 0.8,
  },
  applyCouponBtn: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  applyCouponBtnDisabled: {
    opacity: 0.45,
  },
  applyCouponText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  couponErrorText: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    marginTop: 8,
    textAlign: Platform.OS === 'web' ? 'right' : 'left',
  },
  appliedCouponCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 10,
    padding: 10,
    gap: 10,
  },
  appliedCouponInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  appliedBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  appliedCodeText: {
    fontFamily: 'Tajawal_700Bold',
    fontSize: 13,
    letterSpacing: 0.5,
  },
  appliedDetails: {
    flex: 1,
    alignItems: 'flex-start',
  },
  appliedDiscountText: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  firstOrderTag: {
    fontSize: 11,
    fontFamily: 'Tajawal_500Medium',
    marginTop: 2,
  },
  removeCouponBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  paymentRowWrap: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
  },
  paymentRowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  paymentValueText: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
  },
  paymentOptionsCol: {
    gap: 8,
  },
  paymentOptionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  paymentPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1.2,
  },
  paymentPillText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  walletHintText: {
    fontSize: 11,
    fontFamily: 'Tajawal_400Regular',
    lineHeight: 16,
  },
  notesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  notesBody: {
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  notesInput: {
    minHeight: 68,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
    textAlign: Platform.OS === 'web' ? 'right' : 'left',
  },
  summaryContainer: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 10,
  },
  summaryHeading: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 4,
    textAlign: Platform.OS === 'web' ? 'right' : 'left',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 14,
    fontFamily: 'Tajawal_400Regular',
  },
  summaryValue: {
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
  },
  deliveryFeePair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  strikeFee: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
    textDecorationLine: 'line-through',
  },
  subsidyBanner: {
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  subsidyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  subsidyBannerText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: 'Tajawal_700Bold',
    textAlign: Platform.OS === 'web' ? 'right' : 'left',
  },
  subsidyTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  subsidyFill: {
    height: '100%',
    borderRadius: 999,
  },
  discountLabel: {
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
  },
  discountValue: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    paddingTop: 12,
  },
  totalLabel: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
  },
  totalValue: {
    fontSize: 18,
    fontFamily: 'Tajawal_700Bold',
  },
  footer: {
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  checkoutBtn: {
    height: 52,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  checkoutBtnSplit: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  checkoutText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
  checkoutPricePill: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
});
