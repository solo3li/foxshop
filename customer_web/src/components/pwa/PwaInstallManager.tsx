'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Compass,
  Copy,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePwaStore } from '@/store/pwaStore';
import { useT } from '@/store/uiStore';

export function PwaInstallManager() {
  const pathname = usePathname();
  const { locale } = useT();
  const init = usePwaStore((s) => s.init);
  const deferredPrompt = usePwaStore((s) => s.deferredPrompt);
  const isInstalled = usePwaStore((s) => s.isInstalled);
  const isIos = usePwaStore((s) => s.isIos);
  const iosBrowser = usePwaStore((s) => s.iosBrowser);
  const bannerDismissed = usePwaStore((s) => s.bannerDismissed);
  const guideOpen = usePwaStore((s) => s.guideOpen);
  const setGuideOpen = usePwaStore((s) => s.setGuideOpen);
  const dismissBanner = usePwaStore((s) => s.dismissBanner);
  const triggerInstall = usePwaStore((s) => s.triggerInstall);

  const [readyForBanner, setReadyForBanner] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const cleanup = init();
    const timer = setTimeout(() => setReadyForBanner(true), 2500);
    return () => {
      clearTimeout(timer);
      cleanup();
    };
  }, [init]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (guideOpen) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [guideOpen]);

  const hiddenOnRoute =
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/partner');

  const showSmartBanner =
    readyForBanner &&
    !hiddenOnRoute &&
    !isInstalled &&
    !bannerDismissed &&
    (Boolean(deferredPrompt) || isIos);

  const handleInstallClick = async () => {
    const outcome = await triggerInstall();
    if (outcome === 'accepted') {
      toast.success(
        locale === 'en'
          ? 'Nawlny app is being added to your home screen!'
          : 'جاري تثبيت تطبيق ناولني على شاشتك الرئيسية!'
      );
    }
  };

  const handleCopyCurrentUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      toast.success(locale === 'en' ? 'Link copied — open Safari and paste it' : 'تم نسخ الرابط — افتح Safari والصقه');
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      toast.info(window.location.origin);
    }
  };

  const isOutsideDialog = (e: React.PointerEvent<HTMLDialogElement>) => {
    const el = dialogRef.current;
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  // Position dialog smartly on iOS: anchored at bottom for Safari (pointing down to Share),
  // anchored at top for Chrome/Edge iOS (pointing up to Share in address bar), centered otherwise.
  const dialogPositionClass =
    isIos && iosBrowser === 'safari'
      ? 'mt-auto mb-3 mx-auto'
      : isIos && (iosBrowser === 'chrome' || iosBrowser === 'edge')
      ? 'mt-3 mb-auto mx-auto'
      : 'm-auto';

  return (
    <>
      {/* Calm, non-intrusive Smart Install Banner */}
      {showSmartBanner && (
        <div
          role="region"
          aria-label={locale === 'en' ? 'Install Nawlny App' : 'تثبيت تطبيق ناولني'}
          className="fixed bottom-[76px] md:bottom-5 inset-x-3 md:inset-x-auto md:end-5 md:w-[370px] z-30 animate-nawlny-step"
        >
          <div className="bg-card border border-subtle rounded-2xl shadow-[0_10px_34px_rgba(0,0,0,0.12)] px-3.5 py-3 flex items-center gap-3">
            <img
              src="/icons/icon-192.png"
              alt="Nawlny"
              className="w-10 h-10 rounded-xl object-cover shrink-0 shadow-xs"
            />
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-extrabold text-main truncate">
                {locale === 'en' ? 'Install Nawlny App' : 'ثبّت تطبيق ناولني'}
              </div>
              <div className="text-[11px] text-sub truncate">
                {locale === 'en'
                  ? 'Faster ordering & full-screen experience'
                  : 'وصول أسرع بملء الشاشة بدون متجر'}
              </div>
            </div>
            <button
              type="button"
              onClick={handleInstallClick}
              className="h-9 px-3.5 rounded-xl bg-brand hover:opacity-95 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 transition-opacity"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{locale === 'en' ? 'Install' : 'تثبيت'}</span>
            </button>
            <button
              type="button"
              onClick={dismissBanner}
              aria-label={locale === 'en' ? 'Dismiss' : 'إغلاق'}
              className="w-7 h-7 rounded-full text-muted hover:text-main hover:bg-surface flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Native <dialog> Browser-Aware Install Guide */}
      <dialog
        ref={dialogRef}
        aria-labelledby="pwa-guide-title"
        onClose={() => {
          if (guideOpen) setGuideOpen(false);
        }}
        onPointerDown={(e) => {
          if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
            return;
          }
          pressedOutsideRef.current = isOutsideDialog(e);
        }}
        onPointerUp={(e) => {
          if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
            return;
          }
          if (pressedOutsideRef.current && isOutsideDialog(e)) {
            setGuideOpen(false);
          }
          pressedOutsideRef.current = false;
        }}
        {...({ closedby: 'any' } as any)}
        className={`nawlny-dialog ${dialogPositionClass} w-[calc(100%-1.5rem)] max-w-sm`}
      >
        {/* Top pointer indicator for Chrome / Edge on iOS */}
        {isIos && (iosBrowser === 'chrome' || iosBrowser === 'edge') && (
          <div className="flex justify-end pe-6 pb-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand text-white text-[11px] font-extrabold shadow-lg animate-bounce">
              <ArrowUp className="w-3.5 h-3.5" />
              <span>{locale === 'en' ? 'Share icon is up here' : 'أيقونة المشاركة هنا بالأعلى'}</span>
            </div>
          </div>
        )}

        <div className="bg-card rounded-3xl border border-subtle shadow-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <img
                src="/icons/icon-192.png"
                alt="Nawlny"
                className="w-11 h-11 rounded-2xl shadow-sm shrink-0"
              />
              <div>
                <h1 id="pwa-guide-title" className="text-base font-extrabold text-main">
                  {isIos && iosBrowser === 'in-app'
                    ? locale === 'en'
                      ? 'Open in Safari to install'
                      : 'افتح الرابط في Safari للتثبيت'
                    : locale === 'en'
                    ? 'Add Nawlny to Home Screen'
                    : 'تثبيت ناولني على جهازك'}
                </h1>
                <p className="text-xs text-sub mt-0.5">
                  {isIos && iosBrowser === 'in-app'
                    ? locale === 'en'
                      ? 'In-app browsers do not support installing apps'
                      : 'متصفحات التطبيقات (واتساب/فيسبوك/إنستغرام) لا تدعم التثبيت مباشرة'
                    : locale === 'en'
                    ? 'Two quick taps — works full-screen'
                    : 'خطوتان في 3 ثوانٍ — يعمل كتطبيق بملء الشاشة'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              aria-label={locale === 'en' ? 'Close' : 'إغلاق'}
              className="w-8 h-8 rounded-full bg-surface hover:bg-surface-2 text-main flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {isIos && iosBrowser === 'in-app' ? (
            <div className="space-y-3">
              <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-surface">
                <div className="w-8 h-8 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                  <Compass className="w-4 h-4" />
                </div>
                <div className="text-xs text-main leading-relaxed">
                  <span className="font-extrabold block">
                    {locale === 'en'
                      ? '1. Tap "Open in Safari" or copy the link'
                      : '1. اضغط على «فتح في Safari» أو انسخ الرابط'}
                  </span>
                  <span className="text-sub">
                    {locale === 'en'
                      ? 'Then tap Share → Add to Home Screen inside Safari.'
                      : 'ثم اضغط مشاركة ← إضافة إلى الشاشة الرئيسية داخل Safari.'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyCurrentUrl}
                className="w-full h-11 rounded-2xl bg-brand hover:opacity-95 text-white text-sm font-extrabold flex items-center justify-center gap-2 transition-opacity"
              >
                {copiedUrl ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>
                  {copiedUrl
                    ? locale === 'en'
                      ? 'Link copied!'
                      : 'تم نسخ الرابط!'
                    : locale === 'en'
                    ? 'Copy link for Safari'
                    : 'نسخ الرابط لفتحه في Safari'}
                </span>
              </button>
            </div>
          ) : isIos && (iosBrowser === 'chrome' || iosBrowser === 'edge') ? (
            <ol className="space-y-2.5 text-sm">
              <li className="flex items-start gap-3 p-3 rounded-2xl bg-surface">
                <div className="w-8 h-8 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                  <Share className="w-4 h-4" />
                </div>
                <div className="text-xs text-main leading-relaxed">
                  <span className="font-extrabold block">
                    {locale === 'en'
                      ? '1. Tap Share in the top address bar'
                      : '1. اضغط أيقونة المشاركة بالأعلى بجانب الرابط'}
                  </span>
                  <span className="text-sub">
                    {locale === 'en'
                      ? 'Top right corner next to the URL.'
                      : 'موجودة أعلى الشاشة في شريط العنوان.'}
                  </span>
                </div>
              </li>
              <li className="flex items-start gap-3 p-3 rounded-2xl bg-surface">
                <div className="w-8 h-8 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                  <PlusSquare className="w-4 h-4" />
                </div>
                <div className="text-xs text-main leading-relaxed">
                  <span className="font-extrabold block">
                    {locale === 'en'
                      ? '2. Choose "Add to Home Screen"'
                      : '2. اختر «إضافة إلى الشاشة الرئيسية»'}
                  </span>
                  <span className="text-sub">
                    {locale === 'en'
                      ? 'Then tap "Add" to pin Nawlny.'
                      : 'ثم اضغط «إضافة» وسيظهر ناولني بأيقونته.'}
                  </span>
                </div>
              </li>
            </ol>
          ) : isIos ? (
            <ol className="space-y-2.5 text-sm">
              <li className="flex items-start gap-3 p-3 rounded-2xl bg-surface">
                <div className="w-8 h-8 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                  <Share className="w-4 h-4" />
                </div>
                <div className="text-xs text-main leading-relaxed">
                  <span className="font-extrabold block">
                    {locale === 'en'
                      ? '1. Tap the Share button below'
                      : '1. اضغط على زر المشاركة بالأسفل'}
                  </span>
                  <span className="text-sub">
                    {locale === 'en'
                      ? 'In the middle of Safari bottom bar.'
                      : 'مباشرة في منتصف الشريط السفلي لمتصفح Safari.'}
                  </span>
                </div>
              </li>
              <li className="flex items-start gap-3 p-3 rounded-2xl bg-surface">
                <div className="w-8 h-8 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                  <PlusSquare className="w-4 h-4" />
                </div>
                <div className="text-xs text-main leading-relaxed">
                  <span className="font-extrabold block">
                    {locale === 'en'
                      ? '2. Tap "Add to Home Screen"'
                      : '2. اختر «إضافة إلى الشاشة الرئيسية»'}
                  </span>
                  <span className="text-sub">
                    {locale === 'en'
                      ? 'Then tap "Add" to launch Nawlny full-screen.'
                      : 'ثم اضغط «إضافة» وسيفتح ناولني بملء الشاشة.'}
                  </span>
                </div>
              </li>
            </ol>
          ) : (
            <ol className="space-y-2.5 text-sm">
              <li className="flex items-start gap-3 p-3 rounded-2xl bg-surface">
                <div className="w-8 h-8 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                  <MoreVertical className="w-4 h-4" />
                </div>
                <div className="text-xs text-main leading-relaxed">
                  <span className="font-extrabold block">
                    {locale === 'en' ? '1. Open browser menu (⋮)' : '1. افتح قائمة المتصفح (⋮) بالأعلى'}
                  </span>
                  <span className="text-sub">
                    {locale === 'en'
                      ? 'Chrome, Edge, or Samsung Internet.'
                      : 'في متصفح Chrome أو Edge أو Samsung Internet.'}
                  </span>
                </div>
              </li>
              <li className="flex items-start gap-3 p-3 rounded-2xl bg-surface">
                <div className="w-8 h-8 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div className="text-xs text-main leading-relaxed">
                  <span className="font-extrabold block">
                    {locale === 'en'
                      ? '2. Tap "Install app" or "Add to Home screen"'
                      : '2. اختر «تثبيت التطبيق» أو «إضافة للشاشة الرئيسية»'}
                  </span>
                  <span className="text-sub">
                    {locale === 'en'
                      ? 'Nawlny will appear with its icon on your device.'
                      : 'سيظهر ناولني بأيقونته مباشرة على شاشتك.'}
                  </span>
                </div>
              </li>
            </ol>
          )}

          {!(isIos && iosBrowser === 'in-app') && (
            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full h-11 rounded-2xl bg-brand hover:opacity-95 text-white text-sm font-extrabold transition-opacity"
            >
              {locale === 'en' ? 'Got it' : 'فهمت'}
            </button>
          )}
        </div>

        {/* Bottom pointer indicator pointing directly down toward Safari's Share icon */}
        {isIos && iosBrowser === 'safari' && (
          <div className="flex justify-center pt-2">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-brand text-white text-[11px] font-extrabold shadow-lg animate-bounce">
              <ArrowDown className="w-3.5 h-3.5" />
              <span>{locale === 'en' ? 'Tap Share right below' : 'اضغط زر المشاركة بالأسفل هنا'}</span>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
