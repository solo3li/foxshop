'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { useT } from '@/store/uiStore';
import type { ValidationRule } from '@/lib/authValidation';

export type InputStatus = 'idle' | 'checking' | 'valid' | 'invalid';

export interface OutlinedFloatingInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onEnter?: () => void;
  id?: string;
  name?: string;
  type?: 'text' | 'tel' | 'email' | 'password' | 'search';
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  autoComplete?: string;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  spellCheck?: boolean;
  enterKeyHint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';
  dir?: 'rtl' | 'ltr' | 'auto';
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  placeholder?: string;
  error?: string | null;
  helperText?: string | null;
  status?: InputStatus;
  statusMessage?: string | null;
  rules?: ValidationRule[];
  showRules?: boolean;
  counter?: { current: number; max: number };
  clearable?: boolean;
  isPassword?: boolean;
  shakeKey?: number;
  className?: string;
}

/**
 * Airbnb / Uber style Inside-Top Outlined Floating Label input for Nawlny Web.
 * - Height 58px, 14px radius, zero leading icons, clean trailing clear / eye / status.
 * - Explicit RTL/LTR alignment so floating label never drifts or collides with trailing controls.
 * - Accessible <label htmlFor>, aria-invalid, conditional aria-describedby only while error/helper is shown.
 */
export function OutlinedFloatingInput({
  label,
  value,
  onChange,
  onBlur,
  onEnter,
  id: explicitId,
  name,
  type = 'text',
  inputMode,
  autoComplete,
  autoCapitalize,
  spellCheck,
  enterKeyHint,
  dir,
  required = false,
  disabled = false,
  readOnly = false,
  autoFocus = false,
  maxLength,
  placeholder,
  error,
  helperText,
  status = 'idle',
  statusMessage,
  rules,
  showRules = false,
  counter,
  clearable = false,
  isPassword = false,
  shakeKey = 0,
  className = '',
}: OutlinedFloatingInputProps) {
  const { isRtl } = useT();
  const autoId = useId();
  const inputId = explicitId || `nawlny-field-${autoId}`;
  const errorId = `${inputId}-error`;
  const helperId = `${inputId}-helper`;
  const rulesId = `${inputId}-rules`;

  const inputRef = useRef<HTMLInputElement | null>(null);
  const [focused, setFocused] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [shaking, setShaking] = useState(false);

  const isFloated = focused || Boolean(value);
  const hasError = Boolean(error);
  const effectiveType = isPassword ? (showPw ? 'text' : 'password') : type;

  useEffect(() => {
    if (shakeKey > 0 && hasError) {
      setShaking(true);
      const t = setTimeout(() => setShaking(false), 380);
      return () => clearTimeout(t);
    }
  }, [shakeKey, hasError]);

  const describedByIds: string[] = [];
  if (hasError) describedByIds.push(errorId);
  else if (helperText || statusMessage) describedByIds.push(helperId);
  if (showRules && rules?.length) describedByIds.push(rulesId);

  const borderClasses = hasError
    ? 'border-[1.5px] border-red-500 ring-[3px] ring-red-500/12'
    : focused
    ? 'border-[1.5px] border-[#D70F64] ring-[3px] ring-[#D70F64]/12'
    : status === 'valid'
    ? 'border border-emerald-500/75'
    : 'border border-zinc-300 dark:border-zinc-700 hover:border-zinc-400 dark:hover:border-zinc-600';

  const labelColorClass = hasError
    ? 'text-red-600 dark:text-red-400'
    : focused
    ? 'text-brand'
    : 'text-sub';

  const showClearBtn = clearable && Boolean(value) && focused && !isPassword && !disabled && !readOnly;
  const hasTrailing =
    isPassword ||
    showClearBtn ||
    status === 'checking' ||
    (status === 'valid' && !hasError) ||
    status === 'invalid' ||
    hasError;

  return (
    <div className={`w-full ${className}`}>
      <div
        onClick={() => {
          if (!disabled && !readOnly) inputRef.current?.focus();
        }}
        className={`relative flex items-center h-[58px] rounded-[14px] bg-card transition-all cursor-text ${borderClasses} ${
          disabled ? 'opacity-60 cursor-not-allowed bg-surface' : ''
        } ${shaking ? 'animate-nawlny-shake' : ''}`}
      >
        <label
          htmlFor={inputId}
          className={`pointer-events-none absolute start-4 end-11 truncate select-none transition-all duration-150 ease-out ${
            isRtl ? 'text-right' : 'text-left'
          } ${labelColorClass} ${
            isFloated
              ? 'top-[8px] text-[11px] font-bold leading-none'
              : 'top-1/2 -translate-y-1/2 text-[14.5px] font-medium leading-tight'
          }`}
        >
          {label}
          {required && <span className="text-brand ms-0.5">*</span>}
        </label>

        <input
          ref={inputRef}
          id={inputId}
          name={name || inputId}
          type={effectiveType}
          inputMode={inputMode}
          autoComplete={autoComplete}
          autoCapitalize={autoCapitalize}
          spellCheck={spellCheck}
          enterKeyHint={enterKeyHint}
          dir={dir}
          value={value}
          disabled={disabled}
          readOnly={readOnly}
          autoFocus={autoFocus}
          maxLength={maxLength}
          required={required}
          placeholder={focused ? placeholder : undefined}
          aria-invalid={hasError ? 'true' : 'false'}
          aria-describedby={describedByIds.length ? describedByIds.join(' ') : undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && onEnter) {
              e.preventDefault();
              onEnter();
            }
          }}
          className={`flex-1 min-w-0 h-full bg-transparent outline-none px-4 pt-[22px] pb-[6px] text-[15px] font-semibold text-main placeholder:text-muted/75 placeholder:font-normal rounded-[14px] ${
            isRtl ? 'text-right' : 'text-left'
          }`}
        />

        {/* Dedicated non-overlapping flex trailing slot */}
        {hasTrailing && (
          <div className="shrink-0 flex items-center gap-1 pe-2.5">
            {isPassword ? (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowPw((v) => !v);
                }}
                aria-label={showPw ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="w-8 h-8 rounded-full flex items-center justify-center text-sub hover:text-main hover:bg-surface transition-colors"
              >
                {showPw ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
              </button>
            ) : showClearBtn ? (
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onChange('');
                  inputRef.current?.focus();
                }}
                aria-label="مسح"
                className="w-6 h-6 rounded-full bg-surface-2 text-sub hover:text-main flex items-center justify-center transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : status === 'checking' ? (
              <Loader2 className="w-4 h-4 text-brand animate-spin me-1" aria-label="جاري التحقق" />
            ) : status === 'valid' && !hasError ? (
              <CheckCircle2 className="w-[18px] h-[18px] text-emerald-600 dark:text-emerald-400 me-1" aria-hidden="true" />
            ) : status === 'invalid' || hasError ? (
              <AlertCircle className="w-[18px] h-[18px] text-red-500 me-1" aria-hidden="true" />
            ) : null}
          </div>
        )}
      </div>

      {/* Error / status / counter row */}
      {(hasError || statusMessage || helperText || counter) && (
        <div className="mt-1.5 px-1 flex items-start justify-between gap-2 min-h-[18px]">
          <div className="flex-1 min-w-0">
            {hasError ? (
              <p id={errorId} className="text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-1">
                <span>{error}</span>
              </p>
            ) : statusMessage ? (
              <p
                id={helperId}
                className={`text-xs font-semibold ${
                  status === 'valid'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : status === 'invalid'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-sub'
                }`}
              >
                {statusMessage}
              </p>
            ) : helperText ? (
              <p id={helperId} className="text-xs text-sub">
                {helperText}
              </p>
            ) : null}
          </div>
          {counter && (
            <span
              dir="ltr"
              className={`text-[11px] font-bold shrink-0 tabular-nums ${
                counter.current === counter.max
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-muted'
              }`}
            >
              {counter.current}/{counter.max}
            </span>
          )}
        </div>
      )}

      {/* Live interactive green validation rules */}
      {showRules && rules && rules.length > 0 && (
        <ul id={rulesId} className="mt-2 px-1 space-y-1">
          {rules.map((rule) => (
            <li
              key={rule.label}
              className={`text-xs flex items-center gap-1.5 transition-colors ${
                rule.met ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-muted'
              }`}
            >
              <span
                className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                  rule.met
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-surface-2 text-muted'
                }`}
              >
                <Check className="w-2.5 h-2.5" strokeWidth={3} />
              </span>
              <span>{rule.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export interface OutlinedFloatingTextareaProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  name?: string;
  rows?: number;
  required?: boolean;
  error?: string | null;
  helperText?: string | null;
  autoComplete?: string;
  className?: string;
}

export function OutlinedFloatingTextarea({
  label,
  value,
  onChange,
  id: explicitId,
  name,
  rows = 3,
  required = false,
  error,
  helperText,
  autoComplete,
  className = '',
}: OutlinedFloatingTextareaProps) {
  const autoId = useId();
  const fieldId = explicitId || `nawlny-textarea-${autoId}`;
  const errorId = `${fieldId}-error`;
  const [focused, setFocused] = useState(false);
  const isFloated = focused || Boolean(value);
  const hasError = Boolean(error);

  return (
    <div className={`w-full ${className}`}>
      <div
        className={`relative rounded-[14px] bg-card transition-all ${
          hasError
            ? 'border-[1.5px] border-red-500 ring-[3px] ring-red-500/12'
            : focused
            ? 'border-[1.5px] border-[#D70F64] ring-[3px] ring-[#D70F64]/12'
            : 'border border-zinc-300 dark:border-zinc-700 hover:border-zinc-400 dark:hover:border-zinc-600'
        }`}
      >
        <label
          htmlFor={fieldId}
          className={`pointer-events-none absolute start-4 end-4 truncate select-none transition-all duration-150 ${
            hasError ? 'text-red-600 dark:text-red-400' : focused ? 'text-brand' : 'text-sub'
          } ${
            isFloated
              ? 'top-[8px] text-[11px] font-bold leading-none'
              : 'top-[18px] text-[14.5px] font-medium leading-tight'
          }`}
        >
          {label}
          {required && <span className="text-brand ms-0.5">*</span>}
        </label>
        <textarea
          id={fieldId}
          name={name || fieldId}
          rows={rows}
          value={value}
          required={required}
          autoComplete={autoComplete}
          aria-invalid={hasError ? 'true' : 'false'}
          aria-describedby={hasError ? errorId : undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-transparent outline-none px-4 pt-[26px] pb-3 text-[15px] font-semibold text-main rounded-[14px] resize-y min-h-[84px]"
        />
      </div>
      {hasError ? (
        <p id={errorId} className="mt-1.5 px-1 text-xs font-semibold text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : helperText ? (
        <p className="mt-1.5 px-1 text-xs text-sub">{helperText}</p>
      ) : null}
    </div>
  );
}
