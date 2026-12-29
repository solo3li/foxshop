'use client';

import React from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useT } from '@/store/uiStore';

export interface WebStepShellProps {
  step: number;
  totalSteps: number;
  title: string;
  subtitle?: string;
  onBack?: () => void;
  showLogo?: boolean;
  topAction?: React.ReactNode;
  maxWidthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function WebStepShell({
  step,
  totalSteps,
  title,
  subtitle,
  onBack,
  showLogo = false,
  topAction,
  maxWidthClass = 'max-w-[440px]',
  children,
  footer,
}: WebStepShellProps) {
  const { locale, isRtl } = useT();
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const pct = Math.min(100, Math.max(0, (step / Math.max(1, totalSteps)) * 100));

  return (
    <div className="min-h-[calc(100vh-64px)] bg-card sm:bg-surface/60 dark:sm:bg-app flex flex-col items-center justify-start sm:justify-center sm:px-4 sm:py-10">
      <div
        className={`w-full ${maxWidthClass} bg-card sm:rounded-3xl sm:border sm:border-subtle sm:shadow-[0_12px_40px_rgba(0,0,0,0.06)] overflow-hidden`}
      >
        {/* Top thin progress bar */}
        {totalSteps > 1 && (
          <div className="w-full h-[3px] bg-surface-2 overflow-hidden">
            <div
              className="h-full bg-brand transition-all duration-300 ease-out"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}

        <div className="p-5 sm:p-8 space-y-5">
          {/* Top navigation row */}
          {(onBack || totalSteps > 1 || topAction) && (
            <div className="flex items-center justify-between gap-2 min-h-[36px]">
              <div className="flex items-center gap-2.5">
                {onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    aria-label={locale === 'en' ? 'Back' : 'رجوع'}
                    className="w-9 h-9 rounded-full bg-surface hover:bg-surface-2 text-main flex items-center justify-center transition-colors"
                  >
                    <BackIcon className="w-[18px] h-[18px]" />
                  </button>
                )}
                {totalSteps > 1 && (
                  <span className="text-xs font-bold text-sub">
                    {locale === 'en'
                      ? `Step ${step} of ${totalSteps}`
                      : `خطوة ${step} من ${totalSteps}`}
                  </span>
                )}
              </div>
              {topAction ? <div>{topAction}</div> : null}
            </div>
          )}

          {/* Header */}
          <div className="space-y-1.5">
            {showLogo && (
              <img
                src="/nawlny-logo.png"
                alt="Nawlny"
                className="w-12 h-12 rounded-2xl shadow-sm mb-3 object-cover"
              />
            )}
            <h1 className="text-2xl font-extrabold text-main tracking-tight leading-snug">
              {title}
            </h1>
            {subtitle && (
              <p className="text-sm text-sub leading-relaxed">{subtitle}</p>
            )}
          </div>

          {/* Step body */}
          <div key={step} className="animate-nawlny-step space-y-4">
            {children}
          </div>

          {footer && (
            <div className="pt-4 border-t border-subtle">{footer}</div>
          )}
        </div>
      </div>
    </div>
  );
}

export function IdentityPill({
  value,
  onChangeClick,
}: {
  value: string;
  onChangeClick: () => void;
}) {
  const { locale } = useT();
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-surface border border-subtle">
      <span dir="ltr" className="text-sm font-bold text-main truncate">
        {value}
      </span>
      <button
        type="button"
        onClick={onChangeClick}
        className="text-xs font-extrabold text-brand hover:underline shrink-0"
      >
        {locale === 'en' ? 'Change' : 'تغيير'}
      </button>
    </div>
  );
}
