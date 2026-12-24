const ARABIC_DIGITS_MAP: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

export function normalizeDigits(value: string): string {
  return (value || '').replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGITS_MAP[ch] ?? ch);
}

export function normalizeEgyptianPhone(raw: string): string | null {
  const cleaned = normalizeDigits(raw).replace(/[\s\-()]+/g, '').trim();
  if (!cleaned) return null;

  let e164 = cleaned;
  if (cleaned.startsWith('0020')) {
    e164 = '+20' + cleaned.slice(4);
  } else if (cleaned.startsWith('+200') && cleaned.length === 14) {
    e164 = '+20' + cleaned.slice(4);
  } else if (cleaned.startsWith('20') && cleaned.length === 12) {
    e164 = '+' + cleaned;
  } else if (cleaned.startsWith('0') && cleaned.length === 11) {
    e164 = '+20' + cleaned.slice(1);
  } else if (cleaned.length === 10 && cleaned.startsWith('1')) {
    e164 = '+20' + cleaned;
  }

  return /^\+20(10|11|12|15)\d{8}$/.test(e164) ? e164 : null;
}

export function validateLoginIdentifier(raw: string, locale: 'ar' | 'en' = 'ar'): string | null {
  const clean = normalizeDigits(raw).trim();
  if (!clean) {
    return locale === 'en'
      ? 'Please enter username, phone number, or email'
      : 'يرجى إدخال اسم المستخدم أو رقم الموبايل أو البريد';
  }
  if (clean.length < 3) {
    return locale === 'en'
      ? 'Identifier must be at least 3 characters'
      : 'يجب أن يكون المعرّف 3 أحرف على الأقل';
  }
  return null;
}

export function validateLoginPassword(raw: string, locale: 'ar' | 'en' = 'ar'): string | null {
  if (!raw) return locale === 'en' ? 'Please enter your password' : 'يرجى إدخال كلمة المرور';
  if (raw.length < 6) {
    return locale === 'en'
      ? 'Password must be at least 6 characters'
      : 'كلمة المرور يجب أن تكون 6 أحرف على الأقل';
  }
  return null;
}

export function validatePersonName(
  raw: string,
  label: string,
  required = true,
  locale: 'ar' | 'en' = 'ar'
): string | null {
  const clean = (raw || '').trim();
  if (!clean) {
    return required ? (locale === 'en' ? `${label} is required` : `${label} مطلوب`) : null;
  }
  if (clean.length < 2) {
    return locale === 'en'
      ? `${label} must be at least 2 characters`
      : `${label} يجب أن يكون حرفين على الأقل`;
  }
  if (/[0-9٠-٩@#$%^&*+=~`|\\<>{}[\]]/.test(clean)) {
    return locale === 'en'
      ? `${label} must contain letters only`
      : `${label} يجب أن يحتوي على حروف فقط`;
  }
  return null;
}

export function validateUsername(raw: string, locale: 'ar' | 'en' = 'ar'): string | null {
  const clean = normalizeDigits(raw).trim();
  if (!clean) return locale === 'en' ? 'Username is required' : 'اسم المستخدم مطلوب';
  if (/\s/.test(clean)) {
    return locale === 'en'
      ? 'Username cannot contain spaces'
      : 'اسم المستخدم لا يجب أن يحتوي على مسافات';
  }
  if (!/^[a-zA-Z0-9_.]+$/.test(clean)) {
    return locale === 'en'
      ? 'Use English letters, numbers, (_) or (.) only'
      : 'استخدم حروفاً إنجليزية وأرقاماً و (_) أو (.) فقط';
  }
  if (clean.length < 3 || clean.length > 30) {
    return locale === 'en'
      ? 'Username must be 3–30 characters'
      : 'اسم المستخدم يجب أن يكون بين 3 و 30 حرفاً';
  }
  return null;
}

export function validateEgyptianPhone(raw: string, locale: 'ar' | 'en' = 'ar'): string | null {
  const clean = normalizeDigits(raw).trim();
  if (!clean) return locale === 'en' ? 'Phone number is required' : 'رقم الموبايل مطلوب';
  if (!normalizeEgyptianPhone(clean)) {
    return locale === 'en'
      ? 'Enter a valid Egyptian mobile number (e.g. 010xxxxxxxx)'
      : 'أدخل رقم موبايل مصري صحيح (مثال: 010xxxxxxxx)';
  }
  return null;
}

export interface PasswordStrengthInfo {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  level: 'empty' | 'weak' | 'medium' | 'strong';
  checks: {
    minLength: boolean;
    hasLetter: boolean;
    hasNumber: boolean;
    hasExtra: boolean;
  };
}

export function getPasswordStrength(
  password: string,
  locale: 'ar' | 'en' = 'ar'
): PasswordStrengthInfo {
  const pw = password || '';
  const checks = {
    minLength: pw.length >= 6,
    hasLetter: /[a-zA-Z\u0600-\u06FF]/.test(pw),
    hasNumber: /\d/.test(normalizeDigits(pw)),
    hasExtra: pw.length >= 8 || /[^a-zA-Z0-9\s]/.test(pw),
  };

  if (!pw) return { score: 0, label: '', level: 'empty', checks };

  let score = 0;
  if (checks.minLength) score += 1;
  if (checks.hasLetter) score += 1;
  if (checks.hasNumber) score += 1;
  if (checks.hasExtra && checks.minLength) score += 1;

  const clamped = Math.min(4, Math.max(1, score)) as 1 | 2 | 3 | 4;
  if (!checks.minLength || clamped <= 2) {
    return {
      score: checks.minLength ? 2 : 1,
      label: locale === 'en' ? 'Weak' : 'ضعيفة',
      level: 'weak',
      checks,
    };
  }
  if (clamped === 3) {
    return {
      score: 3,
      label: locale === 'en' ? 'Medium' : 'متوسطة',
      level: 'medium',
      checks,
    };
  }
  return {
    score: 4,
    label: locale === 'en' ? 'Strong' : 'قوية وممتازة',
    level: 'strong',
    checks,
  };
}

export function validateConfirmPassword(
  password: string,
  confirm: string,
  locale: 'ar' | 'en' = 'ar'
): string | null {
  if (!confirm) return locale === 'en' ? 'Please confirm password' : 'يرجى تأكيد كلمة المرور';
  if (password !== confirm) {
    return locale === 'en' ? 'Passwords do not match' : 'كلمتا المرور غير متطابقتين';
  }
  return null;
}
