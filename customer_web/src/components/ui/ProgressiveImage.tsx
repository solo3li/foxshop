'use client';

import React, { useState, useEffect, useRef } from 'react';

const B83 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';

function decode83(str: string): number {
  let value = 0;
  for (let i = 0; i < str.length; i++) {
    const idx = B83.indexOf(str[i]);
    if (idx < 0) return 0;
    value = value * 83 + idx;
  }
  return value;
}

/** Extract dominant DC color from a standard BlurHash string in O(1) with zero dependencies. */
export function blurhashToColor(blurhash?: string | null): string | undefined {
  if (!blurhash || blurhash.length < 6) return undefined;
  const val = decode83(blurhash.slice(2, 6));
  const r = val >> 16;
  const g = (val >> 8) & 255;
  const b = val & 255;
  return `rgb(${r}, ${g}, ${b})`;
}

interface ProgressiveImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  blurhash?: string | null;
  priority?: boolean;
}

/**
 * Progressive image with instant BlurHash dominant-color fill, hydration-safe
 * complete check (never gets stuck at opacity-0 on SSR), and priority loading.
 */
export function ProgressiveImage({
  blurhash,
  priority = false,
  className = '',
  style,
  src,
  alt = '',
  onLoad,
  onError,
  ...rest
}: ProgressiveImageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(priority);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    const el = imgRef.current;
    // Catch SSR-loaded or browser-cached images whose load event fired before React hydration
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else if (!priority) {
      setLoaded(false);
    }
  }, [src, priority]);

  const bgColor = blurhashToColor(blurhash);

  return (
    <div
      className="relative w-full h-full overflow-hidden"
      style={bgColor ? { backgroundColor: bgColor } : undefined}
    >
      {!loaded && !failed && (
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-pulse"
          style={{
            background: bgColor
              ? `linear-gradient(120deg, ${bgColor} 0%, rgba(255,255,255,0.22) 50%, ${bgColor} 100%)`
              : 'linear-gradient(120deg, rgba(148,163,184,0.18) 0%, rgba(255,255,255,0.28) 50%, rgba(148,163,184,0.18) 100%)',
          }}
        />
      )}
      {!failed && src && (
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          onLoad={(e) => {
            setLoaded(true);
            onLoad?.(e);
          }}
          onError={(e) => {
            setFailed(true);
            onError?.(e);
          }}
          className={`${className} transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`}
          style={style}
          {...rest}
        />
      )}
    </div>
  );
}
