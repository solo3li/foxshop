import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Headphones,
  Search,
  Send,
  Paperclip,
  Mic,
  Square,
  Play,
  Pause,
  Trash2,
  X,
  FileText,
  Download,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertCircle,
  User,
  Bike,
  Store,
  ArrowRight,
  Handshake,
  Camera,
  ChevronDown,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, normalizeMediaUrl } from '../api/client';
import { centrifugo } from '../api/centrifugo';
import type { User as UserType } from '../types';

interface TicketMessage {
  id: string;
  ticket: string;
  sender: string;
  sender_name: string;
  sender_role: string;
  message_text: string;
  attachment?: string | null;
  attachment_type?: 'image' | 'audio' | 'video' | 'file' | null;
  is_internal_note: boolean;
  seen_by_name?: string | null;
  seen_by_role?: string | null;
  seen_at?: string | null;
  created_at: string;
}

interface SupportTicket {
  id: string;
  ticket_number: string;
  user: string;
  user_name: string;
  user_role: string;
  order?: string | null;
  order_number?: string | null;
  category: string;
  category_display: string;
  priority: string;
  priority_display: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED' | 'CLOSED';
  status_display: string;
  subject: string;
  created_at: string;
  updated_at: string;
  messages?: TicketMessage[];
  order_evidence?: {
    order_id: string;
    order_number: string;
    status_display: string;
    total_amount: string;
    estimated_return_driver_earnings?: number;
    pickup_photo_url?: string | null;
    pod_photo_url?: string | null;
  } | null;
  return_requests?: Array<{
    id: string;
    return_type: 'REFUND_ONLY' | 'PHYSICAL_RETURN';
    return_type_display: string;
    status: string;
    status_display: string;
    refund_amount: string;
    liability_display: string;
    driver_name?: string | null;
    return_pickup_otp?: string | null;
    return_store_otp?: string | null;
  }>;
  assistance_request?: {
    id: string;
    trip_id?: string | null;
    order_return_id?: string | null;
    order_number?: string | null;
    requested_count: number;
    approved_count?: number | null;
    reason: string;
    photo_url?: string | null;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    status_display: string;
    review_note?: string;
  } | null;
}

interface SupportDeskProps {
  currentUser: UserType | null;
  onOpenTicketsCountChange?: (count: number) => void;
  initialSearch?: string | null;
  initialRoleFilter?: 'ALL' | 'CUSTOMER' | 'DRIVER' | 'MERCHANT';
}

let sharedAudioCtx: AudioContext | null = null;

const playChime = () => {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') sharedAudioCtx = new AudioCtx();
    const ctx = sharedAudioCtx as AudioContext;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // ignore autoplay restriction
  }
};

const VOICE_LABEL = 'تسجيل صوتي';

const MediaAttachment: React.FC<{ attachment: string; type?: string | null; isMine: boolean }> = ({
  attachment,
  type,
  isMine,
}) => {
  const url = normalizeMediaUrl(attachment);
  const lower = attachment.toLowerCase();
  const isAudio = type === 'audio' || /\.(webm|weba|mp3|ogg|wav|m4a)$/.test(lower) || lower.includes('voice_');
  const isVideo = type === 'video' || /\.(mp4|mov|mkv)$/.test(lower);
  const isImage = !isAudio && !isVideo && (type === 'image' || /\.(png|jpg|jpeg|gif|webp|svg)$/.test(lower));

  if (isAudio) {
    return <audio controls src={url} className="mt-2 w-full max-w-[260px] h-9" />;
  }
  if (isVideo) {
    return <video controls src={url} className="mt-2 max-h-52 rounded-xl w-full bg-black" />;
  }
  if (isImage) {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="block mt-2">
        <img src={url} alt="مرفق" className="max-h-52 rounded-xl object-cover" />
      </a>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className={`mt-2 flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold ${
        isMine ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
      }`}
    >
      <FileText className="w-4 h-4 shrink-0" />
      <span className="truncate flex-1">{attachment.split('/').pop() || 'مستند مرفق'}</span>
      <Download className="w-3.5 h-3.5 shrink-0" />
    </a>
  );
};

export const SupportDesk: React.FC<SupportDeskProps> = ({
  currentUser,
  onOpenTicketsCountChange,
  initialSearch,
  initialRoleFilter,
}) => {
  const { ticketId: routeTicketId } = useParams<{ ticketId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [activeTicket, setActiveTicket] = useState<SupportTicket | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'CUSTOMER' | 'DRIVER' | 'MERCHANT'>(initialRoleFilter || 'ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'CLOSED'>(initialSearch ? 'ALL' : 'OPEN');
  const [searchQuery, setSearchQuery] = useState(initialSearch || '');

  React.useEffect(() => {
    if (initialSearch) {
      setSearchQuery(initialSearch);
      setStatusFilter('ALL');
    }
    if (initialRoleFilter) {
      setRoleFilter(initialRoleFilter);
    }
  }, [initialSearch, initialRoleFilter]);
  const [messageText, setMessageText] = useState('');
  const [wsConnected, setWsConnected] = useState<boolean>(centrifugo.isConnected());
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Voice recording + pre-send preview
  const [isRecording, setIsRecording] = useState(false);
  const [isReviewingAssist, setIsReviewingAssist] = useState(false);
  const [assistApprovedCount, setAssistApprovedCount] = useState<number>(1);
  const [assistReviewNote, setAssistReviewNote] = useState('');

  React.useEffect(() => {
    if (activeTicket?.assistance_request) {
      setAssistApprovedCount(
        activeTicket.assistance_request.approved_count || activeTicket.assistance_request.requested_count || 1
      );
      setAssistReviewNote('');
    }
  }, [activeTicket?.id, activeTicket?.assistance_request?.id]);
  const [showReturnForm, setShowReturnForm] = useState(false);
  const [returnType, setReturnType] = useState<'REFUND_ONLY' | 'PHYSICAL_RETURN'>('PHYSICAL_RETURN');
  const [returnLiability, setReturnLiability] = useState<'MERCHANT' | 'DRIVER' | 'PLATFORM'>('MERCHANT');
  const [returnAmount, setReturnAmount] = useState('');
  const [returnDriverId, setReturnDriverId] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [driversList, setDriversList] = useState<Array<{ id: string; username: string; full_name?: string }>>([]);
  const [isCreatingReturn, setIsCreatingReturn] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedAudioFile, setRecordedAudioFile] = useState<File | null>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [unreadBelowCount, setUnreadBelowCount] = useState(0);
  const isNearBottomRef = useRef(true);
  const prevMsgCountRef = useRef(0);
  const prevTicketIdRef = useRef<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<any>(null);
  const recordedSecondsRef = useRef(0);
  const isCancelledRef = useRef(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordedUrlRef = useRef<string | null>(null);

  activeIdRef.current = activeTicket?.id ?? null;
  recordedUrlRef.current = recordedAudioUrl;

  // Release mic, timers, preview audio and blob URLs on unmount.
  useEffect(() => {
    return () => {
      isCancelledRef.current = true;
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current);
    };
  }, []);

  const fetchTickets = async (silent = false) => {
    if (!silent) setIsLoading(true);
    const res = await api.getSupportTickets();
    if (!silent) setIsLoading(false);
    if (res.data) {
      setTickets(res.data);
      const openCount = res.data.filter((t) => t.status !== 'CLOSED' && t.status !== 'RESOLVED').length;
      onOpenTicketsCountChange?.(openCount);
    }
  };

  const refreshActiveTicket = async (id: string) => {
    const res = await api.getSupportTicketDetail(id);
    if (activeIdRef.current !== id) return; // user switched tickets meanwhile
    if (res.data) {
      setActiveTicket(res.data);
    } else if (res.error) {
      toast.error(res.error);
    }
  };

  const selectTicket = async (ticket: SupportTicket, syncUrl = true) => {
    activeIdRef.current = ticket.id;
    setActiveTicket(ticket);
    setShowReturnForm(false);
    if (syncUrl && routeTicketId !== ticket.id) {
      navigate(`/support/${ticket.id}${location.search}`);
    }
    api.markSupportTicketRead(ticket.id).catch(() => {});
    await refreshActiveTicket(ticket.id);
  };

  useEffect(() => {
    if (!routeTicketId) {
      if (activeIdRef.current) {
        activeIdRef.current = null;
        setActiveTicket(null);
      }
      return;
    }
    if (activeIdRef.current === routeTicketId) return;
    const matched = tickets.find((t) => t.id === routeTicketId);
    if (matched) {
      void selectTicket(matched, false);
    } else {
      activeIdRef.current = routeTicketId;
      void refreshActiveTicket(routeTicketId);
    }
  }, [routeTicketId, tickets.length]);

  useEffect(() => {
    fetchTickets();
  }, []);

  // Live connection status & ensure Centrifugo is connected
  useEffect(() => {
    void centrifugo.connect();
    return centrifugo.onConnectionChange(setWsConnected);
  }, []);

  // Subscribe to global support inbox + internal notes via Centrifugo (Redis engine)
  useEffect(() => {
    const unsubInbox = centrifugo.subscribe('support:inbox', (data) => {
      if (data?.sender_id && data.sender_id !== currentUser?.id) {
        playChime();
        if (data?.ticket_id && data.ticket_id !== activeIdRef.current) {
          const preview = (data.message_text || 'مرفق جديد').slice(0, 60);
          toast.info(`رسالة دعم جديدة #${data.ticket_number || ''}`, {
            description: `${data.sender_name || 'مستخدم'}: ${preview}`,
          });
        }
      } else if (data?.event === 'ticket_created') {
        playChime();
        toast.info(`تذكرة دعم جديدة #${data.ticket_number || ''}`);
      }
      fetchTickets(true);
    });
    const unsubInternal = centrifugo.subscribe('support:internal_notes', (data) => {
      if (data?.message_id && data?.ticket_id && data.ticket_id === activeIdRef.current) {
        const incoming: TicketMessage = {
          id: data.message_id,
          ticket: data.ticket_id,
          sender: data.sender_id,
          sender_name: data.sender_name || 'مشرف',
          sender_role: data.sender_role || 'SUPERVISOR',
          message_text: data.message_text || '',
          attachment: data.attachment || null,
          attachment_type: data.attachment_type || null,
          is_internal_note: true,
          created_at: data.created_at || new Date().toISOString(),
        };
        setActiveTicket((prev) => {
          if (!prev || prev.id !== data.ticket_id) return prev;
          const msgs = prev.messages || [];
          if (msgs.some((m) => m.id === incoming.id)) return prev;
          return { ...prev, messages: [...msgs, incoming] };
        });
      }
    });
    return () => {
      unsubInbox();
      unsubInternal();
    };
  }, [currentUser?.id]);

  // Subscribe to active ticket channel
  useEffect(() => {
    const ticketId = activeTicket?.id;
    if (!ticketId) return;
    const unsubTicket = centrifugo.subscribe(`support:ticket_${ticketId}`, (data) => {
      if (data?.event === 'ticket_messages_seen' && data?.ticket_id === ticketId) {
        refreshActiveTicket(ticketId);
        return;
      }
      if (data?.event === 'ticket_status_changed' && data?.ticket_id === ticketId) {
        setActiveTicket((prev) =>
          prev && prev.id === ticketId
            ? { ...prev, status: data.status, status_display: data.status_display || prev.status_display }
            : prev
        );
        return;
      }
      if (data?.message_id && data?.ticket_id === ticketId) {
        const incoming: TicketMessage = {
          id: data.message_id,
          ticket: data.ticket_id,
          sender: data.sender_id,
          sender_name: data.sender_name || 'مستخدم',
          sender_role: data.sender_role || 'USER',
          message_text: data.message_text || '',
          attachment: data.attachment || null,
          attachment_type: data.attachment_type || null,
          is_internal_note: !!data.is_internal_note,
          created_at: data.created_at || new Date().toISOString(),
        };
        setActiveTicket((prev) => {
          if (!prev || prev.id !== ticketId) return prev;
          const msgs = prev.messages || [];
          if (msgs.some((m) => m.id === incoming.id)) return prev;
          return { ...prev, messages: [...msgs, incoming] };
        });
        if (data.sender_id && data.sender_id !== currentUser?.id) {
          api.markSupportTicketRead(ticketId).catch(() => {});
        }
      }
    });
    return () => {
      unsubTicket();
    };
  }, [activeTicket?.id]);

  const scrollChatToBottom = (smooth = true) => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    isNearBottomRef.current = true;
    setShowScrollDown(false);
    setUnreadBelowCount(0);
  };

  const handleChatScroll = () => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distFromBottom < 96;
    isNearBottomRef.current = nearBottom;
    setShowScrollDown(!nearBottom);
    if (nearBottom) setUnreadBelowCount(0);
  };

  useEffect(() => {
    const msgs = activeTicket?.messages || [];
    const ticketId = activeTicket?.id || null;
    const ticketChanged = ticketId !== prevTicketIdRef.current;
    const prevCount = prevMsgCountRef.current;
    prevTicketIdRef.current = ticketId;
    prevMsgCountRef.current = msgs.length;

    if (!chatScrollRef.current) return;
    if (ticketChanged) {
      scrollChatToBottom(false);
      return;
    }
    if (msgs.length > prevCount) {
      const lastMsg = msgs[msgs.length - 1];
      const sentByMe = lastMsg && (lastMsg.sender === currentUser?.id || lastMsg.sender_role === 'ADMIN');
      if (isNearBottomRef.current || sentByMe) {
        scrollChatToBottom(true);
      } else {
        setUnreadBelowCount((c) => c + (msgs.length - prevCount));
        setShowScrollDown(true);
      }
    }
  }, [activeTicket?.id, activeTicket?.messages?.length, currentUser?.id]);

  const clearAudioPreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    if (recordedAudioUrl) {
      URL.revokeObjectURL(recordedAudioUrl);
    }
    setRecordedAudioUrl(null);
    setRecordedAudioFile(null);
    setRecordedDuration(0);
    setIsPreviewPlaying(false);
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeTicket || isSending) return;
    if (!messageText.trim() && !selectedFile) return;

    setIsSending(true);
    let payload: FormData | { message_text: string };
    if (selectedFile) {
      const fd = new FormData();
      fd.append('message_text', messageText.trim());
      fd.append('attachment', selectedFile);
      payload = fd;
    } else {
      payload = { message_text: messageText.trim() };
    }

    const res = await api.sendSupportMessage(activeTicket.id, payload);
    setIsSending(false);
    if (res.error || !res.data) {
      toast.error(res.error || 'تعذر إرسال الرسالة');
      return;
    }
    setMessageText('');
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (res.data) {
      setActiveTicket((prev) => {
        if (!prev || prev.id !== activeTicket.id) return prev;
        const msgs = prev.messages || [];
        if (msgs.some((m) => m.id === res.data.id)) return prev;
        return { ...prev, messages: [...msgs, res.data] };
      });
    }
  };

  const startRecording = async () => {
    clearAudioPreview();
    isCancelledRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mr = new MediaRecorder(stream);
      mediaRecorderRef.current = mr;
      audioChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (isCancelledRef.current || audioChunksRef.current.length === 0) return;
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const file = new File([blob], `voice_note_${Date.now()}.webm`, { type: 'audio/webm' });
        setRecordedAudioFile(file);
        setRecordedAudioUrl(URL.createObjectURL(blob));
        setRecordedDuration(Math.max(1, recordedSecondsRef.current));
      };
      mr.start();
      setIsRecording(true);
      recordedSecondsRef.current = 0;
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        recordedSecondsRef.current += 1;
        setRecordingSeconds(recordedSecondsRef.current);
      }, 1000);
    } catch {
      toast.error('تعذر الوصول للميكروفون');
    }
  };

  const stopForPreview = () => {
    if (mediaRecorderRef.current && isRecording) {
      isCancelledRef.current = false;
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      clearInterval(recordingTimerRef.current);
    }
  };

  const cancelRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      isCancelledRef.current = true;
      mediaRecorderRef.current.stream?.getTracks().forEach((t) => t.stop());
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      clearInterval(recordingTimerRef.current);
    }
  };

  const togglePreviewPlayback = () => {
    if (!recordedAudioUrl) return;
    if (!previewAudioRef.current) {
      const audio = new Audio(recordedAudioUrl);
      previewAudioRef.current = audio;
      audio.onended = () => setIsPreviewPlaying(false);
    }
    if (isPreviewPlaying) {
      previewAudioRef.current.pause();
      setIsPreviewPlaying(false);
    } else {
      previewAudioRef.current.play().then(() => setIsPreviewPlaying(true)).catch(() => setIsPreviewPlaying(false));
    }
  };

  const sendRecordedAudio = async () => {
    if (!activeTicket || !recordedAudioFile || isSending) return;
    const file = recordedAudioFile;
    setIsSending(true);
    const fd = new FormData();
    fd.append('message_text', VOICE_LABEL);
    fd.append('attachment', file);
    const res = await api.sendSupportMessage(activeTicket.id, fd);
    setIsSending(false);
    if (res.error || !res.data) {
      toast.error(res.error || 'تعذر إرسال التسجيل الصوتي');
      return;
    }
    clearAudioPreview();
    if (res.data) {
      setActiveTicket((prev) => {
        if (!prev || prev.id !== activeTicket.id) return prev;
        const msgs = prev.messages || [];
        if (msgs.some((m) => m.id === res.data.id)) return prev;
        return { ...prev, messages: [...msgs, res.data] };
      });
    }
  };

  const handleStatusChange = async (newStatus: 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED') => {
    if (!activeTicket) return;
    const res = await api.updateSupportTicketStatus(activeTicket.id, newStatus);
    if (res.data) {
      setActiveTicket(res.data);
      fetchTickets();
    } else if (res.error) {
      toast.error(res.error);
    }
  };

  const filteredTickets = tickets.filter((t) => {
    if (roleFilter !== 'ALL' && t.user_role !== roleFilter) return false;
    if (statusFilter === 'OPEN' && (t.status === 'CLOSED' || t.status === 'RESOLVED')) return false;
    if (statusFilter === 'CLOSED' && t.status !== 'CLOSED' && t.status !== 'RESOLVED') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        t.subject.toLowerCase().includes(q) ||
        t.ticket_number.toLowerCase().includes(q) ||
        t.user_name.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const roleBadge = (role: string) => {
    if (role === 'DRIVER') return { label: 'سائق', icon: Bike, cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    if (role === 'MERCHANT') return { label: 'متجر', icon: Store, cls: 'bg-purple-50 text-purple-700 border-purple-200' };
    return { label: 'عميل', icon: User, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  };

  const fmtSec = (s: number) => `${Math.floor(s / 60)}:${s % 60 < 10 ? '0' : ''}${s % 60}`;

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[calc(100dvh-7.5rem)] min-h-[480px] lg:h-[calc(100dvh-8.5rem)]">
      {/* Tickets List Sidebar */}
      <div className={`lg:col-span-4 min-w-0 min-h-0 h-full border-b lg:border-b-0 lg:border-l border-slate-200 flex-col bg-slate-50/50 ${activeTicket ? 'hidden lg:flex' : 'flex'}`}>
        <div className="p-3.5 sm:p-4 border-b border-slate-200 bg-white space-y-3 shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <Headphones className="w-5 h-5 text-primary shrink-0" />
              <h3 className="font-black text-slate-900 text-sm truncate">صندوق تذاكر الدعم المباشر</h3>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                  wsConnected
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
                title={wsConnected ? 'متصل لحظياً عبر Centrifugo' : 'جاري إعادة الاتصال...'}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                {wsConnected ? 'مباشر' : 'إعادة اتصال'}
              </span>
            </div>
            <button
              onClick={() => void fetchTickets(false)}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors shrink-0"
              title="تحديث"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث برقم التذكرة أو الاسم..."
              className="w-full pr-9 pl-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {([
              { id: 'ALL', label: 'الكل' },
              { id: 'CUSTOMER', label: 'العملاء' },
              { id: 'DRIVER', label: 'السائقين' },
              { id: 'MERCHANT', label: 'التجار' },
            ] as const).map((r) => (
              <button
                key={r.id}
                onClick={() => setRoleFilter(r.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  roleFilter === r.id ? 'bg-primary text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="flex gap-1.5">
            {([
              { id: 'OPEN', label: 'النشطة' },
              { id: 'CLOSED', label: 'المغلقة' },
              { id: 'ALL', label: 'الجميع' },
            ] as const).map((s) => (
              <button
                key={s.id}
                onClick={() => setStatusFilter(s.id)}
                className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                  statusFilter === s.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
          {filteredTickets.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-xs font-bold">
              لا توجد تذاكر مطابقة حالياً
            </div>
          ) : (
            filteredTickets.map((t) => {
              const rb = roleBadge(t.user_role);
              const RoleIcon = rb.icon;
              const isSelected = activeTicket?.id === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => selectTicket(t)}
                  className={`w-full text-right p-4 transition-all focus:outline-none ${
                    isSelected
                      ? 'bg-rose-50/90 border-r-4 border-primary ring-1 ring-inset ring-primary/25 shadow-sm'
                      : 'hover:bg-white/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-[11px] font-mono ${
                          isSelected ? 'text-primary font-bold' : 'text-slate-400'
                        }`}
                      >
                        #{t.ticket_number}
                      </span>
                      {isSelected && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-primary text-white">
                          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                          مفتوحة الآن
                        </span>
                      )}
                    </div>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${rb.cls}`}>
                      <RoleIcon className="w-3 h-3" />
                      {rb.label}
                    </span>
                  </div>
                  <p className={`text-xs font-black line-clamp-1 mb-1 ${isSelected ? 'text-slate-950' : 'text-slate-900'}`}>
                    {t.subject}
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className={isSelected ? 'font-bold text-slate-700' : ''}>{t.user_name}</span>
                    <span className="font-bold text-primary">{t.status_display}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Chat Area */}
      <div className={`lg:col-span-8 min-w-0 min-h-0 h-full flex-col bg-white ${activeTicket ? 'flex' : 'hidden lg:flex'}`}>
        {!activeTicket ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
            <Headphones className="w-12 h-12 text-slate-300 mb-3" />
            <p className="text-sm font-bold text-slate-600">اختر تذكرة من القائمة للبدء في الرد الفوري</p>
            <p className="text-xs mt-1">جميع الرسائل والمرفقات الصوتية والمستندات تصل لحظياً</p>
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <div className="p-3.5 sm:p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 bg-slate-50/70 shrink-0">
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTicket(null);
                    navigate(`/support${location.search}`);
                  }}
                  className="lg:hidden mb-2 flex items-center gap-1 text-xs font-bold text-primary"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  رجوع إلى القائمة
                </button>
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h4 className="font-black text-slate-900 text-sm break-words">{activeTicket.subject}</h4>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">#{activeTicket.ticket_number}</span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 break-words">
                  {activeTicket.user_name} • {activeTicket.category_display} •{' '}
                  <span className="font-bold text-primary">{activeTicket.status_display}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                {activeTicket.order && (
                  <button
                    onClick={() => {
                      setReturnAmount(activeTicket.order_evidence?.total_amount || '');
                      setShowReturnForm((prev) => !prev);
                      if (driversList.length === 0) {
                        api.getDriversRoster().then((res) => {
                          const rows = res?.data?.drivers || [];
                          if (Array.isArray(rows)) {
                            setDriversList(rows.map((d: any) => ({ id: String(d.user_id || d.id), username: d.username || d.name || '', full_name: d.name })));
                          }
                        }).catch(() => {});
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-bold"
                  >
                    إنشاء مرتجع / استرداد
                  </button>
                )}
                {activeTicket.status !== 'IN_PROGRESS' && activeTicket.status !== 'CLOSED' && (
                  <button
                    onClick={() => handleStatusChange('IN_PROGRESS')}
                    className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 text-xs font-bold flex items-center gap-1"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    قيد المعالجة
                  </button>
                )}
                {activeTicket.status !== 'RESOLVED' && activeTicket.status !== 'CLOSED' && (
                  <button
                    onClick={() => handleStatusChange('RESOLVED')}
                    className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    تم الحل
                  </button>
                )}
                {activeTicket.status !== 'CLOSED' && (
                  <button
                    onClick={() => handleStatusChange('CLOSED')}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold"
                  >
                    إغلاق
                  </button>
                )}
              </div>
            </div>

            {/* Assistance Request Approval & Count Adjustment Card */}
            {activeTicket.assistance_request && (
              <div className="px-4 py-3 border-b border-blue-200 bg-blue-50/70 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-blue-900 flex items-center gap-1"><Handshake className="w-4 h-4" /> طلب مساعدة كابتن</span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-white border border-blue-200 text-blue-800">
                      {activeTicket.assistance_request.status_display}
                    </span>
                    <span className="text-slate-600">
                      العدد المطلوب: <strong>{activeTicket.assistance_request.requested_count}</strong>
                    </span>
                  </div>
                  {activeTicket.assistance_request.photo_url && (
                    <a
                      href={normalizeMediaUrl(activeTicket.assistance_request.photo_url) || '#'}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-700 font-bold underline"
                    >
                      <span className="inline-flex items-center gap-1"><Camera className="w-3.5 h-3.5" /> عرض صورة الشحنة</span>
                    </a>
                  )}
                </div>
                <div className="text-slate-700 font-medium">
                  السبب: <strong>{activeTicket.assistance_request.reason}</strong>
                </div>
                {activeTicket.assistance_request.status === 'PENDING' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <label className="text-[11px] font-bold text-slate-700">تعديل العدد المعتمد:</label>
                    <select
                      value={assistApprovedCount}
                      onChange={(e) => setAssistApprovedCount(Number(e.target.value))}
                      className="px-2 py-1 rounded-lg border border-blue-300 bg-white text-xs font-bold text-slate-800"
                    >
                      <option value={1}>1 طيار</option>
                      <option value={2}>2 طيارين</option>
                      <option value={3}>3 طيارين</option>
                    </select>
                    <input
                      type="text"
                      value={assistReviewNote}
                      onChange={(e) => setAssistReviewNote(e.target.value)}
                      placeholder="ملاحظة للكابتن (اختياري)..."
                      className="flex-1 min-w-[140px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <button
                      type="button"
                      disabled={isReviewingAssist}
                      onClick={async () => {
                        setIsReviewingAssist(true);
                        const r = await api.reviewAssistanceRequest(activeTicket.assistance_request!.id, {
                          action: 'APPROVE',
                          approved_count: assistApprovedCount,
                          review_note: assistReviewNote,
                        });
                        setIsReviewingAssist(false);
                        if (r.error) toast.error(r.error);
                        else toast.success('تمت الموافقة على طلب المساعدة');
                        await refreshActiveTicket(activeTicket.id);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                    >
                      موافقة وإرسال العروض
                    </button>
                    <button
                      type="button"
                      disabled={isReviewingAssist}
                      onClick={async () => {
                        setIsReviewingAssist(true);
                        const r = await api.reviewAssistanceRequest(activeTicket.assistance_request!.id, {
                          action: 'REJECT',
                          review_note: assistReviewNote,
                        });
                        setIsReviewingAssist(false);
                        if (r.error) toast.error(r.error);
                        else toast.success('تم رفض طلب المساعدة');
                        await refreshActiveTicket(activeTicket.id);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs"
                    >
                      رفض
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Order Proof Photos & Return Status */}
            {activeTicket.order_evidence && (
              <div className="px-3.5 sm:px-4 py-2.5 border-b border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                  <span className="font-bold text-slate-800">
                    طلب #{activeTicket.order_evidence.order_number} ({activeTicket.order_evidence.total_amount} ج.م)
                  </span>
                  {activeTicket.order_evidence.pickup_photo_url && (
                    <a
                      href={normalizeMediaUrl(activeTicket.order_evidence.pickup_photo_url) || '#'}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary font-bold underline"
                    >
                      صورة الاستلام من المطعم
                    </a>
                  )}
                  {activeTicket.order_evidence.pod_photo_url && (
                    <a
                      href={normalizeMediaUrl(activeTicket.order_evidence.pod_photo_url) || '#'}
                      target="_blank"
                      rel="noreferrer"
                      className="text-emerald-700 font-bold underline"
                    >
                      صورة التسليم للعميل
                    </a>
                  )}
                </div>
                {(activeTicket.return_requests || []).map((ret) => (
                  <div key={ret.id} className="flex flex-wrap items-center gap-2 bg-orange-50 border border-orange-200 px-2.5 py-1 rounded-lg">
                    <span className="font-bold text-orange-800">{ret.return_type_display}: {ret.status_display}</span>
                    <span className="text-slate-600">({ret.refund_amount} ج.م)</span>
                    {ret.return_pickup_otp && (
                      <span className="font-mono font-bold text-primary">OTP عميل: {ret.return_pickup_otp}</span>
                    )}
                    {ret.return_store_otp && (
                      <span className="font-mono font-bold text-emerald-700">OTP متجر: {ret.return_store_otp}</span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Create Return Form */}
            {showReturnForm && activeTicket.order && (
              <div className="p-4 border-b border-orange-200 bg-orange-50/50 space-y-3 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                  <select
                    value={returnType}
                    onChange={(e) => setReturnType(e.target.value as any)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white font-bold"
                  >
                    <option value="PHYSICAL_RETURN">إرجاع فعلي عبر كابتن</option>
                    <option value="REFUND_ONLY">استرداد مالي فقط</option>
                  </select>
                  <select
                    value={returnLiability}
                    onChange={(e) => setReturnLiability(e.target.value as any)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white font-bold"
                  >
                    <option value="MERCHANT">على حساب المتجر</option>
                    <option value="DRIVER">على حساب الكابتن</option>
                    <option value="PLATFORM">على حساب المنصة</option>
                  </select>
                  <input
                    type="number"
                    value={returnAmount}
                    onChange={(e) => setReturnAmount(e.target.value)}
                    placeholder="مبلغ الاسترداد"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                  {returnType === 'PHYSICAL_RETURN' && (
                    <select
                      value={returnDriverId}
                      onChange={(e) => setReturnDriverId(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                    >
                      <option value="">اختر كابتن المرتجع (اختياري)</option>
                      {driversList.map((d) => (
                        <option key={d.id} value={d.id}>{d.full_name || d.username}</option>
                      ))}
                    </select>
                  )}
                </div>
                {returnType === 'PHYSICAL_RETURN' && (() => {
                  const estEarn = Number(activeTicket.order_evidence?.estimated_return_driver_earnings || 20);
                  const effAmt = Number(returnAmount || activeTicket.order_evidence?.total_amount || 0);
                  const threshold = estEarn * 2;
                  if (estEarn > 0 && effAmt > 0 && effAmt < threshold) {
                    return (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold">
                          تنبيه اقتصادي: قيمة المرتجع ({effAmt.toFixed(2)} ج.م) أقل من ضعف تكلفة مشوار الكابتن ({threshold.toFixed(2)} ج.م). يُنصح بـ REFUND_ONLY.
                        </span>
                        <button
                          type="button"
                          onClick={() => setReturnType('REFUND_ONLY')}
                          className="px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-bold"
                        >
                          تحويل لاسترداد فقط
                        </button>
                      </div>
                    );
                  }
                  return null;
                })()}
                {returnType === 'PHYSICAL_RETURN' && returnLiability === 'MERCHANT' && (
                  <p className="text-[11px] font-semibold text-emerald-700">
                    تُخصم تكلفة مشوار الإرجاع تلقائياً في فاتورة التاجر عند إصدارها.
                  </p>
                )}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <input
                    type="text"
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder="سبب المرتجع / ملاحظات الدعم..."
                    className="flex-1 min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                  />
                  <button
                    disabled={isCreatingReturn}
                    onClick={async () => {
                      setIsCreatingReturn(true);
                      try {
                        const cr = await api.createTicketReturn(activeTicket.id, {
                          return_type: returnType,
                          liability: returnLiability,
                          refund_amount: returnAmount || activeTicket.order_evidence?.total_amount || 0,
                          reason: returnReason,
                          driver_id: returnDriverId || undefined,
                        });
                        if (cr.error) {
                          toast.error(cr.error);
                        } else {
                          toast.success('تم إنشاء طلب الإرجاع');
                          setShowReturnForm(false);
                          setReturnReason('');
                          await refreshActiveTicket(activeTicket.id);
                        }
                      } catch (err: any) {
                        toast.error(err?.message || 'تعذر إنشاء طلب الإرجاع');
                      } finally {
                        setIsCreatingReturn(false);
                      }
                    }}
                    className="px-4 py-1.5 rounded-lg bg-primary text-white font-bold shrink-0 w-full sm:w-auto"
                  >
                    {isCreatingReturn ? 'جاري التنفيذ...' : 'تأكيد المرتجع'}
                  </button>
                </div>
              </div>
            )}

            {/* Messages */}
            <div className="relative flex-1 min-h-0 flex flex-col">
              <div
                ref={chatScrollRef}
                onScroll={handleChatScroll}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-3 bg-slate-50/40"
              >
                {(activeTicket.messages || []).map((msg) => {
                  const isMine = msg.sender === currentUser?.id || msg.sender_role === 'ADMIN';
                  return (
                    <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[88%] sm:max-w-[78%] min-w-0 break-words rounded-2xl px-3.5 py-2.5 shadow-sm ${
                          isMine
                            ? 'bg-primary text-white rounded-br-sm'
                            : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                        }`}
                      >
                        <p className={`text-[11px] font-bold mb-1 ${isMine ? 'text-white/90' : 'text-primary'}`}>
                          {msg.sender_name} ({msg.sender_role === 'ADMIN' || msg.sender_role === 'SUPERVISOR' ? 'الدعم' : msg.sender_role === 'DRIVER' ? 'كابتن' : msg.sender_role === 'MERCHANT' ? 'تاجر' : msg.sender_role === 'AGENCY_MANAGER' ? 'مدير مكتب' : 'عميل'})
                        </p>
                        {msg.message_text && msg.message_text !== VOICE_LABEL && !msg.message_text.startsWith(VOICE_LABEL) && (
                          <p className="text-xs leading-relaxed whitespace-pre-wrap">{msg.message_text}</p>
                        )}
                        {msg.attachment && (
                          <MediaAttachment attachment={msg.attachment} type={msg.attachment_type} isMine={isMine} />
                        )}
                        <div className={`text-[10px] mt-1 flex flex-wrap items-center justify-between gap-2 ${isMine ? 'text-white/75' : 'text-slate-400'}`}>
                          <span>{new Date(msg.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
                          {msg.seen_by_name && msg.seen_at && (
                            <span className="font-bold">
                              شوهد: {msg.seen_by_name} ({new Date(msg.seen_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {showScrollDown && (
                <button
                  type="button"
                  onClick={() => scrollChatToBottom(true)}
                  className="absolute bottom-3 left-4 z-10 px-3 py-1.5 rounded-full bg-slate-900/90 hover:bg-slate-900 text-white text-[11px] font-extrabold shadow-lg flex items-center gap-1.5 cursor-pointer transition"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>{unreadBelowCount > 0 ? `${unreadBelowCount} رسالة جديدة` : 'النزول لآخر رسالة'}</span>
                </button>
              )}
            </div>

            {/* File input */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip,application/pdf"
              className="hidden"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
            />

            {selectedFile && (
              <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700 truncate">مرفق جاهز: {selectedFile.name}</span>
                <button
                  onClick={() => {
                    setSelectedFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="text-slate-400 hover:text-rose-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Recording Bar */}
            {isRecording && (
              <div className="p-3 border-t border-slate-200 bg-rose-50/50 flex items-center justify-between">
                <button onClick={cancelRecording} className="p-2 rounded-full bg-white text-rose-600 shadow-sm">
                  <Trash2 className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-2 text-rose-600 text-xs font-bold">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                  <span>جاري التسجيل: {fmtSec(recordingSeconds)}</span>
                </div>
                <button onClick={stopForPreview} className="p-2 rounded-full bg-primary text-white shadow-sm">
                  <Square className="w-4 h-4 fill-current" />
                </button>
              </div>
            )}

            {/* Pre-send Audio Preview */}
            {!isRecording && recordedAudioUrl && activeTicket.status !== 'CLOSED' && (
              <div className="p-2.5 sm:p-3 border-t border-slate-200 bg-slate-50 flex items-center gap-2 sm:gap-3 shrink-0">
                <button onClick={clearAudioPreview} className="p-2 rounded-full bg-white text-rose-600 shadow-sm shrink-0">
                  <Trash2 className="w-4 h-4" />
                </button>
                <div className="flex-1 min-w-0 flex items-center gap-2 sm:gap-3 bg-white border border-slate-200 rounded-full px-3 py-1.5">
                  <button
                    onClick={togglePreviewPlayback}
                    className="w-7 h-7 rounded-full bg-primary text-white flex items-center justify-center shrink-0"
                  >
                    {isPreviewPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <span className="text-xs font-bold text-slate-600 truncate">تسجيل صوتي جاهز ({fmtSec(recordedDuration)})</span>
                </div>
                <button
                  onClick={sendRecordedAudio}
                  disabled={isSending}
                  className="p-2.5 rounded-full bg-primary text-white shadow-sm disabled:opacity-50 shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Footer Input */}
            {activeTicket.status === 'CLOSED' ? (
              <div className="p-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-center gap-2 text-xs font-bold text-slate-500 shrink-0">
                <AlertCircle className="w-4 h-4" />
                <span>هذه التذكرة مغلقة</span>
              </div>
            ) : (
              !isRecording &&
              !recordedAudioUrl && (
                <form onSubmit={handleSend} className="p-2 sm:p-3 border-t border-slate-200 flex items-center gap-1.5 sm:gap-2 bg-white shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 shrink-0"
                    title="إرفاق ملف أو صورة أو فيديو"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={startRecording}
                    className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-primary shrink-0"
                    title="تسجيل رسالة صوتية"
                  >
                    <Mic className="w-4 h-4" />
                  </button>
                  <input
                    type="text"
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    placeholder="اكتب ردك الفوري..."
                    className="flex-1 min-w-0 px-3 sm:px-4 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-primary"
                  />
                  <button
                    type="submit"
                    disabled={isSending || (!messageText.trim() && !selectedFile)}
                    className="px-3 sm:px-4 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    <Send className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">إرسال</span>
                  </button>
                </form>
              )
            )}
          </>
        )}
      </div>
    </div>
  );
};
