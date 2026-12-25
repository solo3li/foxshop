'use client';

import { useEffect, useRef } from 'react';
import gsap from 'gsap';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Lightweight GPU-only entrance animation for cards/sections.
 * Uses gsap.fromTo only on transform/opacity with clearProps so elements never get stuck hidden.
 */
export function useGsapEntrance<T extends HTMLElement = HTMLDivElement>(
  deps: React.DependencyList = [],
  opts: { y?: number; duration?: number; stagger?: number; selector?: string; delay?: number } = {}
) {
  const ref = useRef<T | null>(null);
  const { y = 14, duration = 0.34, stagger = 0.035, selector, delay = 0 } = opts;

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const targets = selector ? el.querySelectorAll(selector) : el;
    if (!targets || (targets instanceof NodeList && targets.length === 0)) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        targets,
        { y, opacity: 0.92 },
        {
          y: 0,
          opacity: 1,
          duration,
          stagger,
          delay,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        }
      );
    }, el);

    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return ref;
}

/** Slide/fade animation for drawers and modals when opened. */
export function useGsapOverlay<T extends HTMLElement = HTMLDivElement>(
  isOpen: boolean,
  axis: 'x-left' | 'x-right' | 'y' = 'y'
) {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<T | null>(null);

  useEffect(() => {
    if (!isOpen || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      if (backdropRef.current) {
        gsap.fromTo(
          backdropRef.current,
          { opacity: 0 },
          { opacity: 1, duration: 0.2, ease: 'power1.out' }
        );
      }
      if (panelRef.current) {
        const from =
          axis === 'x-left'
            ? { x: -48, opacity: 0.9 }
            : axis === 'x-right'
            ? { x: 48, opacity: 0.9 }
            : { y: 24, opacity: 0.9 };
        gsap.fromTo(panelRef.current, from, {
          x: 0,
          y: 0,
          opacity: 1,
          duration: 0.28,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        });
      }
    });
    return () => ctx.revert();
  }, [isOpen, axis]);

  return { backdropRef, panelRef };
}
