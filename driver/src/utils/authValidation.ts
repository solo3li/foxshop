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
  } else if (cleaned.startsWith('0') && len11(cleaned)) {
    e164 = '+20' + cleaned.slice(1);
  } else if (cleaned.length === 10 && cleaned.startsWith('1')) {
    e164 = '+20' + cleaned;
  }

  return /^\+20(10|11|12|15)\d{8}$/.test(e164) ? e164 : null;
}

function len11(s: string): boolean {
  return s.length === 11;
}

export function validateLoginIdentifier(raw: string): string | null {
  const clean = normalizeDigits(raw).trim();
  if (!clean) return 'يرجى إدخال اسم المستخدم أو رقم الموبايل أو البريد';
  if (clean.length < 3) return 'يجب أن يكون المعرّف 3 أحرف على الأقل';
  return null;
}

export function validateLoginPassword(raw: string): string | null {
  if (!raw) return 'يرجى إدخال كلمة المرور';
  if (raw.length < 6) return 'كلمة المرور يجب أن تكون 6 أحرف على الأقل';
  return null;
}

export function validatePersonName(raw: string, label: string, required = true): string | null {
  const clean = (raw || '').trim();
  if (!clean) return required ? `${label} مطلوب` : null;
  if (clean.length < 2) return `${label} يجب أن يكون حرفين على الأقل`;
  if (/[0-9٠-٩@#$%^&*+=~`|\\<>{}[\]]/.test(clean)) {
    return `${label} يجب أن يحتوي على حروف فقط`;
  }
  return null;
}

export function validateUsername(raw: string): string | null {
  const clean = normalizeDigits(raw).trim();
  if (!clean) return 'اسم المستخدم مطلوب';
  if (/\s/.test(clean)) return 'اسم المستخدم لا يجب أن يحتوي على مسافات';
  if (!/^[a-zA-Z0-9_.]+$/.test(clean)) {
    return 'استخدم حروفاً إنجليزية وأرقاماً و (_) أو (.) فقط';
  }
  if (clean.length < 3 || clean.length > 30) {
    return 'اسم المستخدم يجب أن يكون بين 3 و 30 حرفاً';
  }
  return null;
}

export function validateEgyptianPhone(raw: string): string | null {
  const clean = normalizeDigits(raw).trim();
  if (!clean) return 'رقم الموبايل مطلوب';
  if (!normalizeEgyptianPhone(clean)) {
    return 'أدخل رقم موبايل مصري صحيح (مثال: 010xxxxxxxx)';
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

export function getPasswordStrength(password: string): PasswordStrengthInfo {
  const pw = password || '';
  const checks = {
    minLength: pw.length >= 6,
    hasLetter: /[a-zA-Z\u0600-\u06FF]/.test(pw),
    hasNumber: /\d/.test(normalizeDigits(pw)),
    hasExtra: pw.length >= 8 || /[^a-zA-Z0-9\s]/.test(pw),
  };

  if (!pw) {
    return { score: 0, label: '', level: 'empty', checks };
  }

  let score = 0;
  if (checks.minLength) score += 1;
  if (checks.hasLetter) score += 1;
  if (checks.hasNumber) score += 1;
  if (checks.hasExtra && checks.minLength) score += 1;

  const clamped = Math.min(4, Math.max(1, score)) as 1 | 2 | 3 | 4;
  if (!checks.minLength || clamped <= 2) {
    return { score: checks.minLength ? 2 : 1, label: 'ضعيفة', level: 'weak', checks };
  }
  if (clamped === 3) {
    return { score: 3, label: 'متوسطة', level: 'medium', checks };
  }
  return { score: 4, label: 'قوية وممتازة', level: 'strong', checks };
}

export function validateNewPassword(raw: string): string | null {
  if (!raw) return 'كلمة المرور مطلوبة';
  if (raw.length < 6) return 'كلمة المرور يجب أن تكون 6 أحرف على الأقل';
  return null;
}

export function validateConfirmPassword(password: string, confirm: string): string | null {
  if (!confirm) return 'يرجى تأكيد كلمة المرور';
  if (password !== confirm) return 'كلمتا المرور غير متطابقتين';
  return null;
}

export function validateLicensePlate(plate: string, vehicleType: string): string | null {
  if (vehicleType === 'BICYCLE') return null;
  const clean = normalizeDigits(plate).trim();
  if (!clean) return 'رقم اللوحة المرورية مطلوب للموتوسيكل والسيارة';
  if (clean.length < 2) return 'أدخل رقم لوحة صحيحاً (حرفين أو رقمين على الأقل)';
  return null;
}

export function validateEgyptianWhatsapp(raw: string): string | null {
  const clean = normalizeDigits(raw).trim();
  if (!clean) return 'رقم الواتساب مطلوب';
  if (!normalizeEgyptianPhone(clean)) {
    return 'أدخل رقم واتساب مصري صحيح (مثال: 010xxxxxxxx)';
  }
  return null;
}

export type IdDocType = 'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE';

export function validateNationalId(raw: string, docType: IdDocType = 'NATIONAL_ID'): string | null {
  const clean = normalizeDigits(raw).replace(/\s+/g, '').trim();
  if (!clean) {
    return docType === 'PASSPORT' ? 'رقم جواز السفر مطلوب' : 'الرقم القومي مطلوب (14 رقماً)';
  }
  if (docType === 'PASSPORT') {
    if (!/^[a-zA-Z0-9]{6,20}$/.test(clean)) {
      return 'رقم جواز السفر يجب أن يكون من 6 إلى 20 حرفاً أو رقماً';
    }
    return null;
  }
  if (!/^[23]\d{13}$/.test(clean)) {
    return 'الرقم القومي يجب أن يتكون من 14 رقماً صحيحاً ويبدأ بـ 2 أو 3';
  }
  return null;
}

// ── Live (as-you-type) helpers ──────────────────────────────────────────

export interface LiveRule {
  text: string;
  ok: boolean;
}

/** Formats Egyptian mobile while typing: 010 1234 5678 */
export function formatEgyptianPhoneInput(raw: string): string {
  let d = normalizeDigits(raw || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+200')) d = '0' + d.slice(4);
  else if (d.startsWith('+20')) d = '0' + d.slice(3);
  else if (d.startsWith('0020')) d = '0' + d.slice(4);
  d = d.replace(/\D/g, '');
  if (d.startsWith('200') && d.length === 13) d = '0' + d.slice(3);
  else if (d.startsWith('20') && d.length > 11) d = '0' + d.slice(2);
  d = d.slice(0, 11);
  return [d.slice(0, 3), d.slice(3, 7), d.slice(7, 11)].filter(Boolean).join(' ');
}

/** True when the text is an in-progress phone number (digits / spaces / leading +). */
export function looksLikePhoneInput(raw: string): boolean {
  const t = normalizeDigits(raw || '').trim();
  return /^\+?[\d\s]{3,}$/.test(t) && /\d{3,}/.test(t.replace(/\s/g, ''));
}

export function getUsernameRules(raw: string): LiveRule[] {
  const v = normalizeDigits(raw || '').trim();
  return [
    { text: '3 أحرف على الأقل', ok: v.length >= 3 },
    { text: 'حروف إنجليزية وأرقام و (_) أو (.)', ok: v.length > 0 && /^[a-zA-Z0-9_.]+$/.test(v) },
    { text: 'بدون مسافات', ok: v.length > 0 && !/\s/.test(raw || '') },
  ];
}

export function getPasswordRules(raw: string): LiveRule[] {
  return [{ text: '6 أحرف على الأقل', ok: (raw || '').length >= 6 }];
}
