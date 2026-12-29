'use client';

import React, { useEffect, useId, useState } from 'react';
import { CheckCircle2, ImagePlus, Trash2 } from 'lucide-react';

interface ImageUploadCardProps {
  label: string;
  hint?: string;
  required?: boolean;
  file: File | null;
  onChange: (file: File | null) => void;
  error?: string | null;
}

export function ImageUploadCard({
  label,
  hint,
  required = false,
  file,
  onChange,
  error,
}: ImageUploadCardProps) {
  const inputId = useId();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div className="space-y-1">
      <div
        className={`rounded-2xl border p-3 transition-all ${
          error
            ? 'border-red-500 bg-red-500/5'
            : file
            ? 'border-emerald-500/60 bg-emerald-500/5'
            : 'border-dashed border-zinc-300 dark:border-zinc-700 bg-surface/60 hover:border-[#D70F64]/60'
        }`}
      >
        <div className="flex items-center gap-3">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={label}
              className="w-12 h-12 rounded-xl object-cover shrink-0 border border-subtle"
            />
          ) : (
            <div className="w-12 h-12 rounded-xl bg-card border border-subtle flex items-center justify-center text-brand shrink-0">
              <ImagePlus className="w-5 h-5" />
            </div>
          )}

          <div className="flex-1 min-w-0">
            <label
              htmlFor={inputId}
              className="text-xs font-extrabold text-main block truncate cursor-pointer"
            >
              {label}
              {required && <span className="text-brand ms-0.5">*</span>}
            </label>
            {file ? (
              <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-0.5 truncate">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{file.name}</span>
              </div>
            ) : hint ? (
              <p className="text-[11px] text-sub mt-0.5 line-clamp-1">{hint}</p>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <label
              htmlFor={inputId}
              className="px-3 py-1.5 rounded-xl bg-card border border-subtle hover:border-[#D70F64] text-xs font-bold text-main cursor-pointer transition-colors"
            >
              {file ? 'تغيير' : 'رفع'}
            </label>
            {file && (
              <button
                type="button"
                onClick={() => onChange(null)}
                aria-label="إزالة الصورة"
                className="w-8 h-8 rounded-xl bg-card border border-subtle text-muted hover:text-red-500 flex items-center justify-center transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <input
          id={inputId}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            const picked = e.target.files?.[0] || null;
            if (picked && picked.size > 10 * 1024 * 1024) {
              return;
            }
            onChange(picked);
            e.target.value = '';
          }}
        />
      </div>
      {error && <p className="text-xs font-semibold text-red-600 dark:text-red-400 px-1">{error}</p>}
    </div>
  );
}
