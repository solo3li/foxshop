'use client';

import React, { use, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, Paperclip, Mic, Square } from 'lucide-react';
import { toast } from 'sonner';
import { supportService } from '@/services/supportService';
import { centrifugo } from '@/services/centrifugo';
import { normalizeMediaUrl } from '@/lib/media';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';

export default function SupportTicketPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { locale } = useT();
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const { data: ticket } = useQuery({
    queryKey: ['support-ticket', id],
    queryFn: async () => (await supportService.getTicketDetail(id)).data,
  });

  useEffect(() => {
    if (!user?.id) return;
    centrifugo.connect();

    const handleRealtimeEvent = (data: any) => {
      if (!data) return;
      if (data.message_id && String(data.ticket_id) === String(id)) {
        queryClient.setQueryData(['support-ticket', id], (prev: any) => {
          if (!prev) return prev;
          const msgs = Array.isArray(prev.messages) ? prev.messages : [];
          if (msgs.some((m: any) => String(m.id) === String(data.message_id))) return prev;
          return {
            ...prev,
            messages: [
              ...msgs,
              {
                id: data.message_id,
                ticket: data.ticket_id,
                sender: data.sender_id,
                sender_name: data.sender_name || (locale === 'ar' ? 'فريق الدعم' : 'Support'),
                sender_role: data.sender_role || 'STAFF',
                message_text: data.message_text || '',
                attachment: data.attachment || null,
                attachment_url: data.attachment || null,
                attachment_type: data.attachment_type || null,
                created_at: data.created_at || new Date().toISOString(),
              },
            ],
          };
        });
        return;
      }
      if (data.event === 'ticket_status_changed' && String(data.ticket_id) === String(id)) {
        queryClient.setQueryData(['support-ticket', id], (prev: any) =>
          prev
            ? {
                ...prev,
                status: data.status || prev.status,
                status_display: data.status_display || prev.status_display,
              }
            : prev
        );
        return;
      }
      queryClient.invalidateQueries({ queryKey: ['support-ticket', id] });
    };

    const unsubTicket = centrifugo.subscribe(`support:ticket_${id}`, handleRealtimeEvent);
    const unsubUser = centrifugo.subscribe(`support:user_${user.id}`, handleRealtimeEvent);
    return () => {
      unsubTicket();
      unsubUser();
    };
  }, [user?.id, id, locale, queryClient]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [ticket?.messages?.length]);

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    const res = await supportService.addMessage(id, text.trim());
    setSending(false);
    if (res.data) {
      setText('');
      queryClient.invalidateQueries({ queryKey: ['support-ticket', id] });
    } else toast.error(res.error || 'Error');
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('message_text', file.name);
    fd.append('attachment', file);
    setSending(true);
    const res = await supportService.addMessage(id, fd);
    setSending(false);
    e.target.value = '';
    if (res.data) queryClient.invalidateQueries({ queryKey: ['support-ticket', id] });
    else toast.error(res.error || 'Upload failed');
  };

  const toggleRecord = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const fd = new FormData();
        fd.append('message_text', locale === 'ar' ? 'رسالة صوتية' : 'Voice note');
        fd.append('attachment', blob, `voice-${Date.now()}.webm`);
        setSending(true);
        const res = await supportService.addMessage(id, fd);
        setSending(false);
        if (res.data) queryClient.invalidateQueries({ queryKey: ['support-ticket', id] });
        else toast.error(res.error || 'Voice upload failed');
      };
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
    } catch {
      toast.error(locale === 'ar' ? 'تعذر الوصول للميكروفون' : 'Microphone access denied');
    }
  };

  if (!ticket) {
    return (
      <div className="max-w-3xl mx-auto p-6">
        <div className="h-96 rounded-3xl bg-surface animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 flex flex-col h-[calc(100vh-140px)] min-h-[520px]">
      <div className="p-4 rounded-t-3xl bg-card border border-subtle flex items-center justify-between">
        <div>
          <h1 className="font-extrabold text-base text-main">{ticket.subject}</h1>
          <div className="text-xs text-muted">
            #{ticket.ticket_number} · {ticket.status_display}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-surface border-x border-subtle">
        {(ticket.messages || []).map((m) => {
          const isMe = m.sender_role === 'CUSTOMER';
          const attUrl = normalizeMediaUrl(m.attachment_url || m.attachment || m.voice_note_url || m.voice_note);
          const isAudio =
            attUrl && (/\.(webm|ogg|mp3|m4a|wav)$/i.test(attUrl) || m.attachment_type === 'audio');
          const isImg = attUrl && /\.(png|jpe?g|webp|gif)$/i.test(attUrl);
          return (
            <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm space-y-1.5 ${
                  isMe ? 'bg-brand text-white' : 'bg-card text-main border border-subtle'
                }`}
              >
                <div className={`text-[10px] font-bold ${isMe ? 'text-white/75' : 'text-muted'}`}>
                  {m.sender_name}
                </div>
                {isImg && (
                  <img src={attUrl} alt="attachment" className="rounded-xl max-h-56 object-cover" />
                )}
                {isAudio && <audio controls src={attUrl} className="max-w-full" />}
                {attUrl && !isImg && !isAudio && (
                  <a href={attUrl} target="_blank" rel="noopener noreferrer" className="underline text-xs">
                    {locale === 'ar' ? 'فتح المرفق' : 'Open attachment'}
                  </a>
                )}
                <p className="whitespace-pre-wrap">{m.message_text}</p>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={handleSendText}
        className="p-3 rounded-b-3xl bg-card border border-subtle flex items-center gap-2"
      >
        <input ref={fileRef} type="file" hidden onChange={handleFile} />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="w-10 h-10 rounded-xl bg-surface hover:bg-surface-2 flex items-center justify-center text-sub shrink-0"
        >
          <Paperclip className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={toggleRecord}
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            recording ? 'bg-red-500 text-white animate-pulse' : 'bg-surface text-sub'
          }`}
          title={locale === 'ar' ? 'تسجيل صوتي' : 'Voice note'}
        >
          {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={locale === 'ar' ? 'اكتب رسالتك...' : 'Type your message...'}
          className="flex-1 h-10 px-4 rounded-xl bg-surface text-sm outline-none"
        />
        <button
          disabled={sending || !text.trim()}
          className="w-10 h-10 rounded-xl bg-brand disabled:opacity-50 text-white flex items-center justify-center shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
