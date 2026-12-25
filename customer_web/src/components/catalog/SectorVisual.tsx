'use client';

import React, { useState } from 'react';
import { LayoutGrid } from 'lucide-react';
import { sanitizeImageUrl } from '@/lib/media';
import { SECTOR_EMOJI } from '@/lib/sectors';
import { ProgressiveImage, blurhashToColor } from '@/components/ui/ProgressiveImage';
import type { StoreSector } from '@/types/models';

/**
 * Talabat-style rounded photo tile for Home sector strip.
 * Uses backend `image` + `image_blurhash`, falling back to emoji only if missing.
 */
export function SectorTile({
  label,
  sector,
  active,
  onClick,
  priority = false,
}: {
  label: string;
  sector?: StoreSector;
  active: boolean;
  onClick: () => void;
  priority?: boolean;
}) {
  const imgUrl = sector ? sanitizeImageUrl(sector.image) : null;
  const bg = blurhashToColor(sector?.image_blurhash);

  return (
    <button
      type="button"
      onClick={onClick}
      className="group shrink-0 w-[78px] sm:w-[92px] flex flex-col items-center gap-1.5 text-center focus:outline-none"
    >
      <div
        className={`relative w-[68px] h-[68px] sm:w-[82px] sm:h-[82px] rounded-2xl overflow-hidden transition-all duration-200 flex items-center justify-center ${
          active
            ? 'ring-2 ring-[#D70F64] ring-offset-2 ring-offset-[var(--bg)] shadow-md scale-[1.03]'
            : 'border border-subtle shadow-sm group-hover:shadow-md group-hover:-translate-y-0.5'
        } ${!sector ? (active ? 'bg-brand text-white' : 'bg-surface text-brand') : 'bg-surface'}`}
        style={sector && bg ? { backgroundColor: bg } : undefined}
      >
        {!sector ? (
          <LayoutGrid className="w-7 h-7 sm:w-8 sm:h-8" />
        ) : imgUrl ? (
          <ProgressiveImage
            src={imgUrl}
            alt={label}
            blurhash={sector.image_blurhash}
            priority={priority}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <span className="text-2xl sm:text-3xl">{SECTOR_EMOJI[sector.code] || '🛍️'}</span>
        )}
      </div>
      <span
        className={`text-[11px] sm:text-xs font-bold leading-tight line-clamp-2 transition-colors ${
          active ? 'text-brand' : 'text-main group-hover:text-brand'
        }`}
      >
        {label}
      </span>
    </button>
  );
}

/**
 * Compact rounded image thumbnail for sector pill chips on /stores and /search.
 */
export function SectorThumb({
  sector,
  alt,
  size = 'sm',
}: {
  sector?: StoreSector;
  alt: string;
  size?: 'xs' | 'sm';
}) {
  const [failed, setFailed] = useState(false);
  const dim = size === 'xs' ? 'w-5 h-5' : 'w-6 h-6';

  if (!sector) {
    return (
      <span className={`${dim} rounded-md flex items-center justify-center shrink-0`}>
        <LayoutGrid className={size === 'xs' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
      </span>
    );
  }

  const imgUrl = sanitizeImageUrl(sector.image);
  const bg = blurhashToColor(sector.image_blurhash);

  if (!imgUrl || failed) {
    return (
      <span className="text-sm leading-none shrink-0">
        {SECTOR_EMOJI[sector.code] || '🛍️'}
      </span>
    );
  }

  return (
    <span
      className={`${dim} rounded-md overflow-hidden shrink-0 inline-block bg-surface`}
      style={bg ? { backgroundColor: bg } : undefined}
    >
      <img
        src={imgUrl}
        alt={alt}
        loading="eager"
        decoding="async"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </span>
  );
}
