'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HelpCircle, Plus, MessageSquare } from 'lucide-react';
import { toast } from 'sonner';
import { supportService } from '@/services/supportService';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';

export default function SupportPage() {
  const { t, locale } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const [showNew, setShowNew] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('ORDER_ISSUE');
  const [message, setMessage] = useState('');
  const [creating, setCreating] = useState(false);

  const { data: tickets = [], isLoading } = useQuery({
    queryKey: ['support-tickets'],
    queryFn: async () => (await supportService.getTickets()).data || [],
    enabled: isAuthenticated,
  });

  if (!isAuthenticated) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center space-y-4">
        <HelpCircle className="w-12 h-12 mx-auto text-brand" />
        <h1 className="text-xl font-extrabold">{t('guestTitle')}</h1>
        <Link href="/login" className="inline-flex h-11 px-6 rounded-2xl bg-brand text-white text-sm font-extrabold items-center">
          {t('login')}
        </Link>
      </div>
    );
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    setCreating(true);
    const res = await supportService.createTicket({
      subject: subject.trim(),
      category,
      initial_message: message.trim(),
    });
    setCreating(false);
    if (res.data) {
      queryClient.invalidateQueries({ queryKey: ['support-tickets'] });
      toast.success(locale === 'ar' ? 'تم فتح التذكرة بنجاح' : 'Ticket created');
      router.push(`/support/${res.data.id}`);
    } else toast.error(res.error || 'Error');
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold text-main">{t('support')}</h1>
        <button
          onClick={() => setShowNew((v) => !v)}
          className="h-10 px-4 rounded-xl bg-brand text-white text-xs font-extrabold flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          {locale === 'ar' ? 'تذكرة جديدة' : 'New ticket'}
        </button>
      </div>

      {showNew && (
        <form onSubmit={handleCreate} className="p-5 rounded-3xl bg-card border border-subtle space-y-3">
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            required
            placeholder={locale === 'ar' ? 'عنوان المشكلة *' : 'Subject *'}
            className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none"
          >
            <option value="ORDER_ISSUE">{locale === 'ar' ? 'مشكلة في طلب' : 'Order issue'}</option>
            <option value="PAYMENT">{locale === 'ar' ? 'دفع أو محفظة' : 'Payment / wallet'}</option>
            <option value="DELIVERY">{locale === 'ar' ? 'توصيل أو كابتن' : 'Delivery / captain'}</option>
            <option value="OTHER">{locale === 'ar' ? 'استفسار عام' : 'General inquiry'}</option>
          </select>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            required
            rows={3}
            placeholder={locale === 'ar' ? 'اكتب تفاصيل مشكلتك...' : 'Describe your issue...'}
            className="w-full p-4 rounded-xl bg-surface text-sm outline-none"
          />
          <button
            disabled={creating}
            className="h-11 px-6 rounded-xl bg-brand text-white text-sm font-extrabold"
          >
            {creating ? t('loading') : locale === 'ar' ? 'إرسال التذكرة' : 'Submit ticket'}
          </button>
        </form>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-surface animate-pulse" />
          ))}
        </div>
      ) : tickets.length === 0 ? (
        <div className="p-12 rounded-3xl bg-surface text-center text-sub font-bold">
          {locale === 'ar' ? 'لا توجد تذاكر دعم حالياً' : 'No support tickets yet'}
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map((tk) => (
            <Link
              key={tk.id}
              href={`/support/${tk.id}`}
              className="block p-4 rounded-2xl bg-card border border-subtle hover:shadow-sm transition-shadow"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 font-extrabold text-sm text-main">
                  <MessageSquare className="w-4 h-4 text-brand shrink-0" />
                  <span>{tk.subject}</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-surface text-[11px] font-bold text-sub">
                  {tk.status_display}
                </span>
              </div>
              {tk.last_message && (
                <p className="text-xs text-sub mt-1.5 line-clamp-1">{tk.last_message.message_text}</p>
              )}
              <div className="text-[10px] text-muted mt-1">#{tk.ticket_number}</div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
