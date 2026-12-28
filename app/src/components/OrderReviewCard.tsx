import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import { Star, CheckCircle2 } from 'lucide-react-native';
import { useTheme } from '../hooks/use-theme';
import { api } from '../services/api';

export const OrderReviewCard: React.FC<{ orderId: string }> = ({ orderId }) => {
  const theme = useTheme();
  const [loading, setLoading] = useState(true);
  const [existing, setExisting] = useState<any>(null);
  const [foodRating, setFoodRating] = useState(5);
  const [packagingRating, setPackagingRating] = useState(5);
  const [driverRating, setDriverRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await api.get<any>(`/api/v1/reviews/customer/orders/${orderId}/review/`);
        if (active && res.data?.review) setExisting(res.data.review);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [orderId]);

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const res = await api.post<any>(`/api/v1/reviews/customer/orders/${orderId}/review/`, {
        food_rating: foodRating,
        packaging_rating: packagingRating,
        driver_rating: driverRating,
        restaurant_comment: comment.trim(),
      });
      if (res.error) {
        if (Platform.OS === 'web') window.alert(res.error);
        else Alert.alert('تعذّر إرسال التقييم', res.error);
      } else if (res.data?.review) {
        setExisting(res.data.review);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return null;

  const renderPicker = (label: string, value: number, onChange: (v: number) => void) => (
    <View style={styles.pickerRow}>
      <Text style={[styles.pickerLabel, { color: theme.text }]}>{label}</Text>
      <View style={styles.starsRow}>
        {[1, 2, 3, 4, 5].map((n) => (
          <TouchableOpacity key={n} onPress={() => onChange(n)} hitSlop={4}>
            <Star
              size={22}
              color={n <= value ? '#F59E0B' : theme.textMuted}
              fill={n <= value ? '#F59E0B' : 'transparent'}
            />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  if (existing) {
    return (
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
        <View style={styles.doneHeader}>
          <CheckCircle2 size={16} color="#059669" />
          <Text style={[styles.title, { color: theme.text, marginBottom: 0 }]}>تقييمك الموثّق لهذا الطلب</Text>
        </View>
        <Text style={[styles.meta, { color: theme.textSecondary }]}>
          الجودة: {existing.food_rating}/5 • التغليف: {existing.packaging_rating}/5
          {existing.driver_rating ? ` • الكابتن: ${existing.driver_rating}/5` : ''}
        </Text>
        {existing.restaurant_comment ? (
          <Text style={[styles.commentView, { color: theme.text }]}>{existing.restaurant_comment}</Text>
        ) : null}
        {existing.merchant_reply ? (
          <View style={[styles.replyBox, { borderStartColor: theme.textSecondary }]}>
            <Text style={[styles.replyTitle, { color: theme.text }]}>رد المتجر</Text>
            <Text style={[styles.replyText, { color: theme.textSecondary }]}>{existing.merchant_reply}</Text>
          </View>
        ) : null}
        {existing.supervisor_reply ? (
          <View style={[styles.replyBox, { borderStartColor: theme.primary }]}>
            <Text style={[styles.replyTitle, { color: theme.primary }]}>إدارة ناولني</Text>
            <Text style={[styles.replyText, { color: theme.textSecondary }]}>{existing.supervisor_reply}</Text>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
      <Text style={[styles.title, { color: theme.text }]}>كيف كانت تجربتك مع الطلب؟</Text>
      <Text style={[styles.meta, { color: theme.textSecondary }]}>
        تقييمك الموثّق يساعد باقي العملاء ويظهر بشفافية على صفحة المتجر.
      </Text>
      {renderPicker('جودة الطلب', foodRating, setFoodRating)}
      {renderPicker('التغليف والنظافة', packagingRating, setPackagingRating)}
      {renderPicker('تقييم الكابتن', driverRating, setDriverRating)}
      <TextInput
        value={comment}
        onChangeText={setComment}
        placeholder="اكتب تعليقك عن التجربة (اختياري)..."
        placeholderTextColor={theme.textMuted}
        multiline
        style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceSecondary }]}
      />
      <TouchableOpacity
        disabled={submitting}
        onPress={handleSubmit}
        activeOpacity={0.85}
        style={[styles.submitBtn, { backgroundColor: theme.primary, opacity: submitting ? 0.6 : 1 }]}
      >
        {submitting ? (
          <ActivityIndicator size="small" color="#FFF" />
        ) : (
          <Text style={styles.submitText}>إرسال التقييم</Text>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    marginBottom: 14,
    gap: 10,
  },
  doneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: 15.5,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'left',
  },
  meta: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'left',
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pickerLabel: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_500Medium',
  },
  starsRow: {
    flexDirection: 'row',
    gap: 4,
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
    minHeight: 68,
    textAlign: 'right',
  },
  submitBtn: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  submitText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  commentView: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'left',
    lineHeight: 20,
  },
  replyBox: {
    borderStartWidth: 2,
    paddingStart: 10,
    marginTop: 4,
    gap: 2,
  },
  replyTitle: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_700Bold',
  },
  replyText: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'left',
  },
});
