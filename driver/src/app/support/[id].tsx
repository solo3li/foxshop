import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Platform,
  Alert,
  KeyboardAvoidingView,
  Animated,
} from 'react-native';
import { FlashList, FlashListRef } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSupportStore, TicketMessage } from '../../store/supportStore';
import { api } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { ColorPalette, Fonts, Radius, Spacing } from '../../constants/theme';
import {
  ArrowRight,
  Send,
  Paperclip,
  Mic,
  Square,
  X,
  CheckCheck,
  AlertCircle,
  Play,
  Pause,
  Trash2,
} from 'lucide-react-native';
import { MediaAttachmentView } from '../../components/MediaAttachmentView';
import { centrifugo } from '../../services/centrifugo';
import { pickFileCrossPlatform, pickImageCrossPlatform } from '../../utils/mediaPicker';
import {
  useAudioRecorder,
  useAudioPlayer,
  useAudioPlayerStatus,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  RecordingPresets,
} from 'expo-audio';

const VOICE_NOTE_PLACEHOLDERS = new Set(['تسجيل صوتي', 'تسجيل صوتي 🎙️']);

function showAlert(title: string, message: string) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      window.alert(message);
    }
  } else {
    Alert.alert(title, message);
  }
}

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

interface MessageBubbleProps {
  message: TicketMessage;
  isMe: boolean;
  colors: ColorPalette;
}

const MessageBubble = React.memo<MessageBubbleProps>(({ message, isMe, colors }) => {
  const trimmedText = (message.message_text || '').trim();
  const showMessageText = Boolean(trimmedText) && !VOICE_NOTE_PLACEHOLDERS.has(trimmedText);

  const formattedTime = useMemo(
    () =>
      new Date(message.created_at).toLocaleTimeString('ar-EG', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    [message.created_at]
  );

  return (
    <View style={[styles.messageRow, isMe ? styles.messageRowMe : styles.messageRowOther]}>
      <View
        style={[
          styles.bubble,
          isMe
            ? [styles.bubbleMe, { backgroundColor: colors.primary }]
            : [styles.bubbleOther, { backgroundColor: colors.card, borderColor: colors.border }],
        ]}
      >
        {!isMe ? (
          <Text style={[styles.senderName, { color: colors.primary, fontFamily: Fonts.bold }]}>
            {message.sender_name || 'فريق الدعم'}
          </Text>
        ) : null}

        {showMessageText ? (
          <Text
            style={[
              styles.messageText,
              {
                color: isMe ? colors.white : colors.text,
                fontFamily: Fonts.regular,
              },
            ]}
          >
            {trimmedText}
          </Text>
        ) : null}

        {message.attachment ? (
          <MediaAttachmentView
            attachment={message.attachment}
            type={message.attachment_type}
            isDriver={isMe}
          />
        ) : null}

        <View style={styles.bubbleFooter}>
          <Text
            style={[
              styles.bubbleTime,
              {
                color: isMe ? 'rgba(255, 255, 255, 0.75)' : colors.textMuted,
                fontFamily: Fonts.regular,
              },
            ]}
          >
            {formattedTime}
          </Text>
          {isMe ? <CheckCheck size={13} color="rgba(255, 255, 255, 0.75)" /> : null}
        </View>
      </View>
    </View>
  );
});

const BlinkingDot = React.memo<{ color: string }>(({ color }) => {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.25, duration: 550, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 550, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [opacity]);

  return <Animated.View style={[styles.blinkingDot, { backgroundColor: color, opacity }]} />;
});

interface ChatComposerProps {
  ticketId: string | undefined;
  isClosed: boolean;
  onMessageSent: () => void;
}

const ChatComposer = React.memo<ChatComposerProps>(({ ticketId, isClosed, onMessageSent }) => {
  const colors = useThemeStore((s) => s.colors);
  const isSending = useSupportStore((s) => s.isSending);
  const sendMessage = useSupportStore((s) => s.sendMessage);

  const [messageText, setMessageText] = useState('');
  const [selectedFile, setSelectedFile] = useState<any>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);

  // Audio recording & pre-send preview state (isolated here so ticks never re-render chat bubbles)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedAudioFile, setRecordedAudioFile] = useState<any>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [recordedDuration, setRecordedDuration] = useState(0);

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const previewPlayer = useAudioPlayer(recordedAudioUrl || null);
  const previewStatus = useAudioPlayerStatus(previewPlayer);

  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordedSecondsRef = useRef(0);
  const isRecordingRef = useRef(false);
  const recordedAudioUrlRef = useRef<string | null>(null);
  recordedAudioUrlRef.current = recordedAudioUrl;

  const isPreviewPlaying = Boolean(previewStatus.playing);
  const previewPositionSec = Math.floor(previewStatus.currentTime || 0);
  const effectiveDuration =
    previewStatus.duration && isFinite(previewStatus.duration) && previewStatus.duration > 0
      ? Math.max(1, Math.round(previewStatus.duration))
      : recordedDuration;

  const clearAudioPreview = useCallback(() => {
    try {
      previewPlayer.pause();
    } catch {}
    const currentUrl = recordedAudioUrlRef.current;
    if (currentUrl && Platform.OS === 'web' && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      try {
        URL.revokeObjectURL(currentUrl);
      } catch {}
    }
    setRecordedAudioUrl(null);
    setRecordedAudioFile(null);
    setRecordedDuration(0);
  }, [previewPlayer]);

  // Clean up recorder, timer, preview player, and web object URL on unmount
  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      if (isRecordingRef.current) {
        isRecordingRef.current = false;
        try {
          void audioRecorder.stop();
        } catch {}
      }
      try {
        previewPlayer.pause();
      } catch {}
      const currentUrl = recordedAudioUrlRef.current;
      if (currentUrl && Platform.OS === 'web' && typeof URL !== 'undefined' && URL.revokeObjectURL) {
        try {
          URL.revokeObjectURL(currentUrl);
        } catch {}
      }
    };
  }, [audioRecorder, previewPlayer]);

  const clearSelectedFile = useCallback(() => {
    setSelectedFile(null);
    setFilePreview(null);
  }, []);

  const handlePickFile = useCallback(async () => {
    const applyPicked = (picked: any) => {
      setSelectedFile(picked);
      if (picked.type?.startsWith('image/')) {
        setFilePreview(picked.uri);
      } else {
        setFilePreview(null);
      }
    };

    if (Platform.OS === 'web') {
      const picked = await pickFileCrossPlatform();
      if (picked) applyPicked(picked);
      return;
    }

    Alert.alert('إرفاق مرفق', 'اختر نوع المرفق الذي تريد إرساله:', [
      {
        text: 'صورة من المعرض',
        onPress: async () => {
          const picked = await pickImageCrossPlatform();
          if (picked) applyPicked(picked);
        },
      },
      {
        text: 'ملف أو مستند',
        onPress: async () => {
          const picked = await pickFileCrossPlatform();
          if (picked) applyPicked(picked);
        },
      },
      { text: 'إلغاء', style: 'cancel' },
    ]);
  }, []);

  const handleSend = useCallback(async () => {
    if (!ticketId) return;
    if (!messageText.trim() && !selectedFile) return;

    const textToSend = messageText.trim();
    const fileToSend = selectedFile;

    const ok = await sendMessage(ticketId, textToSend, fileToSend);
    if (ok) {
      setMessageText('');
      clearSelectedFile();
      onMessageSent();
    } else {
      const errMsg = useSupportStore.getState().error || 'تعذر إرسال الرسالة أو المرفق. حاول مرة أخرى.';
      showAlert('فشل الإرسال', errMsg);
    }
  }, [ticketId, messageText, selectedFile, sendMessage, clearSelectedFile, onMessageSent]);

  const startRecording = useCallback(async () => {
    clearAudioPreview();

    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        showAlert('تنبيه', 'يرجى السماح بصلاحية الميكروفون لتسجيل رسالة صوتية.');
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();

      isRecordingRef.current = true;
      setIsRecording(true);
      recordedSecondsRef.current = 0;
      setRecordingSeconds(0);

      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = setInterval(() => {
        recordedSecondsRef.current += 1;
        setRecordingSeconds(recordedSecondsRef.current);
      }, 1000);
    } catch {
      showAlert('خطأ', 'تعذر الوصول إلى الميكروفون. يرجى التأكد من منح الإذن للتطبيق.');
    }
  }, [audioRecorder, clearAudioPreview]);

  const stopForPreview = useCallback(async () => {
    if (!isRecordingRef.current) return;
    isRecordingRef.current = false;
    setIsRecording(false);
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }

    try {
      await audioRecorder.stop();
      const statusInfo: any = typeof audioRecorder.getStatus === 'function' ? audioRecorder.getStatus() : null;
      const uri = audioRecorder.uri || statusInfo?.url;
      if (uri) {
        const isWeb = Platform.OS === 'web';
        setRecordedAudioFile({
          uri,
          name: isWeb ? `voice_note_${Date.now()}.webm` : `voice_note_${Date.now()}.m4a`,
          type: isWeb ? 'audio/webm' : 'audio/mp4',
        });
        setRecordedAudioUrl(uri);
        setRecordedDuration(Math.max(1, recordedSecondsRef.current));
      } else {
        showAlert('تنبيه', 'لم يتم العثور على ملف التسجيل الصوتي.');
      }
    } catch {
      showAlert('خطأ', 'تعذر حفظ التسجيل الصوتي.');
    }
  }, [audioRecorder]);

  const cancelRecording = useCallback(async () => {
    if (!isRecordingRef.current) return;
    isRecordingRef.current = false;
    setIsRecording(false);
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    try {
      await audioRecorder.stop();
    } catch {}
    clearAudioPreview();
  }, [audioRecorder, clearAudioPreview]);

  const togglePreviewPlayback = useCallback(() => {
    if (!recordedAudioUrl) return;
    try {
      if (previewStatus.playing) {
        previewPlayer.pause();
      } else {
        if (previewStatus.didJustFinish) {
          previewPlayer.seekTo(0);
        }
        previewPlayer.play();
      }
    } catch {}
  }, [recordedAudioUrl, previewStatus.playing, previewStatus.didJustFinish, previewPlayer]);

  const sendRecordedAudio = useCallback(async () => {
    if (!ticketId || !recordedAudioFile || isSending) return;
    try {
      previewPlayer.pause();
    } catch {}
    const fileToSend = recordedAudioFile;
    const ok = await sendMessage(ticketId, 'تسجيل صوتي', fileToSend);
    if (ok) {
      clearAudioPreview();
      onMessageSent();
    } else {
      const errMsg = useSupportStore.getState().error || 'تعذر إرسال التسجيل الصوتي. حاول مرة أخرى.';
      showAlert('فشل الإرسال', errMsg);
    }
  }, [ticketId, recordedAudioFile, isSending, previewPlayer, sendMessage, clearAudioPreview, onMessageSent]);

  if (isClosed) {
    return (
      <View style={[styles.closedBanner, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
        <AlertCircle size={18} color={colors.textSecondary} />
        <Text style={[styles.closedBannerText, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
          هذه التذكرة تم إغلاقها وحلها بنجاح.
        </Text>
      </View>
    );
  }

  return (
    <>
      {/* Selected Media File Preview Bar */}
      {selectedFile ? (
        <View style={[styles.previewBar, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          <TouchableOpacity onPress={clearSelectedFile} style={styles.clearFileBtn}>
            <X size={16} color={colors.textSecondary} />
          </TouchableOpacity>
          {filePreview ? (
            <Image
              source={{ uri: filePreview }}
              style={[styles.previewThumb, { borderColor: colors.border }]}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : null}
          <Text
            numberOfLines={1}
            style={[styles.previewFileName, { color: colors.text, fontFamily: Fonts.medium }]}
          >
            مرفق جاهز: {selectedFile.name}
          </Text>
        </View>
      ) : null}

      {/* Active Audio Recording Bar */}
      {isRecording ? (
        <View style={[styles.recordingBar, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          <TouchableOpacity
            onPress={cancelRecording}
            style={[styles.cancelRecordBtn, { backgroundColor: colors.surface }]}
          >
            <Trash2 size={18} color={colors.danger} />
          </TouchableOpacity>

          <View style={styles.recordingCenter}>
            <BlinkingDot color={colors.danger} />
            <Text style={[styles.recordingTimer, { color: colors.danger, fontFamily: Fonts.bold }]}>
              جاري التسجيل: {formatSeconds(recordingSeconds)}
            </Text>
          </View>

          <TouchableOpacity
            onPress={stopForPreview}
            style={[styles.sendRecordBtn, { backgroundColor: colors.primary }]}
          >
            <Square size={16} color={colors.white} fill={colors.white} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Audio Pre-Send Preview Bar */}
      {!isRecording && recordedAudioUrl ? (
        <View style={[styles.recordingBar, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          <TouchableOpacity
            onPress={clearAudioPreview}
            style={[styles.cancelRecordBtn, { backgroundColor: colors.surface }]}
          >
            <Trash2 size={18} color={colors.danger} />
          </TouchableOpacity>

          <View
            style={[
              styles.audioPreviewPill,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <TouchableOpacity
              onPress={togglePreviewPlayback}
              style={[styles.audioPreviewPlayBtn, { backgroundColor: colors.primary }]}
            >
              {isPreviewPlaying ? (
                <Pause size={15} color={colors.white} fill={colors.white} />
              ) : (
                <Play size={15} color={colors.white} fill={colors.white} />
              )}
            </TouchableOpacity>

            <View style={styles.audioPreviewTrackWrap}>
              <View style={[styles.audioPreviewTrack, { backgroundColor: colors.border }]}>
                <View
                  style={[
                    styles.audioPreviewFill,
                    {
                      backgroundColor: colors.primary,
                      width: `${
                        effectiveDuration > 0
                          ? Math.min(100, Math.round((previewPositionSec / effectiveDuration) * 100))
                          : 0
                      }%`,
                    },
                  ]}
                />
              </View>
            </View>

            <Text style={[styles.audioPreviewDuration, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
              {formatSeconds(isPreviewPlaying ? previewPositionSec : effectiveDuration)}
            </Text>
          </View>

          <TouchableOpacity
            onPress={sendRecordedAudio}
            disabled={isSending}
            style={[styles.sendRecordBtn, { backgroundColor: colors.primary }]}
          >
            {isSending ? (
              <ActivityIndicator size="small" color={colors.white} />
            ) : (
              <Send size={17} color={colors.white} />
            )}
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Standard Text Input Bar */}
      {!isRecording && !recordedAudioUrl ? (
        <View style={[styles.inputBar, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          <TouchableOpacity
            onPress={handlePickFile}
            activeOpacity={0.7}
            style={[styles.actionIconBtn, { backgroundColor: colors.surface }]}
          >
            <Paperclip size={20} color={colors.textSecondary} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={startRecording}
            activeOpacity={0.7}
            style={[styles.actionIconBtn, { backgroundColor: colors.surface }]}
          >
            <Mic size={20} color={colors.primary} />
          </TouchableOpacity>

          <TextInput
            value={messageText}
            onChangeText={setMessageText}
            placeholder="اكتب رسالتك للدعم..."
            placeholderTextColor={colors.textMuted}
            multiline
            style={[
              styles.chatInput,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.text,
                fontFamily: Fonts.regular,
              },
            ]}
          />

          <TouchableOpacity
            onPress={handleSend}
            disabled={isSending || (!messageText.trim() && !selectedFile)}
            activeOpacity={0.8}
            style={[
              styles.sendBtn,
              {
                backgroundColor: !messageText.trim() && !selectedFile ? colors.border : colors.primary,
              },
            ]}
          >
            {isSending ? (
              <ActivityIndicator size="small" color={colors.white} />
            ) : (
              <Send size={18} color={colors.white} />
            )}
          </TouchableOpacity>
        </View>
      ) : null}
    </>
  );
});

export default function TicketChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const userId = useAuthStore((s) => s.user?.id);
  const pendingToken = useAuthStore((s) => s.pendingToken);
  const activeTicket = useSupportStore((s) => s.activeTicket);
  const isLoading = useSupportStore((s) => s.isLoading);
  const fetchTicketDetail = useSupportStore((s) => s.fetchTicketDetail);
  const closeTicket = useSupportStore((s) => s.closeTicket);
  const addIncomingMessage = useSupportStore((s) => s.addIncomingMessage);
  const applyTicketEvent = useSupportStore((s) => s.applyTicketEvent);
  const clearActiveTicket = useSupportStore((s) => s.clearActiveTicket);

  const listRef = useRef<FlashListRef<TicketMessage> | null>(null);
  const scrollTimeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const scheduleScrollToEnd = useCallback((delayMs = 150) => {
    const timer = setTimeout(() => {
      scrollTimeoutsRef.current.delete(timer);
      listRef.current?.scrollToEnd({ animated: true });
    }, delayMs);
    scrollTimeoutsRef.current.add(timer);
  }, []);

  // Clear stale ticket on mount/id-change and on unmount so ticket A never flashes when opening ticket B
  useEffect(() => {
    clearActiveTicket();
    if (id) {
      void fetchTicketDetail(id);
    }
    return () => {
      clearActiveTicket();
      scrollTimeoutsRef.current.forEach((t) => clearTimeout(t));
      scrollTimeoutsRef.current.clear();
    };
  }, [id, clearActiveTicket, fetchTicketDetail]);

  // Centrifugo realtime subscription
  useEffect(() => {
    if (!id) return;

    if (userId) {
      centrifugo.connect(userId, pendingToken || undefined);
    }

    const channel = `support:ticket_${id}`;
    const unsubscribe = centrifugo.subscribe(channel, (data) => {
      if (data?.event === 'ticket_status_changed' && data?.ticket_id === id) {
        applyTicketEvent(data);
        return;
      }
      if (data?.message_id && data?.ticket_id === id) {
        const incomingMsg: TicketMessage = {
          id: data.message_id,
          ticket: data.ticket_id,
          sender: data.sender_id,
          sender_name: data.sender_name || 'خدمة العملاء',
          sender_role: data.sender_role || 'STAFF',
          message_text: data.message_text || '',
          attachment: data.attachment || null,
          attachment_type: data.attachment_type || null,
          is_internal_note: !!data.is_internal_note,
          created_at: data.created_at || new Date().toISOString(),
        };
        addIncomingMessage(id, incomingMsg);
        if (data.sender_id && data.sender_id !== userId) {
          api.post(`/api/v1/support/tickets/${id}/mark-read/`, {}).catch(() => {});
        }
        scheduleScrollToEnd(100);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [id, userId, addIncomingMessage, applyTicketEvent, scheduleScrollToEnd]);

  const messages = useMemo(
    () => (activeTicket?.id === id ? activeTicket?.messages || [] : []),
    [activeTicket, id]
  );

  // Auto scroll when messages count grows
  useEffect(() => {
    if (messages.length > 0) {
      scheduleScrollToEnd(200);
    }
  }, [messages.length, scheduleScrollToEnd]);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/support' as any);
    }
  }, [router]);

  const handleCloseTicket = useCallback(() => {
    if (!id) return;
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm('هل تود بالتأكيد إغلاق هذه التذكرة وحلها؟')) {
        void closeTicket(id);
      }
      return;
    }

    Alert.alert('إغلاق التذكرة', 'هل تود بالتأكيد إغلاق هذه التذكرة وحلها؟', [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'نعم، إغلاق',
        style: 'destructive',
        onPress: async () => {
          await closeTicket(id);
        },
      },
    ]);
  }, [id, closeTicket]);

  const renderMessage = useCallback(
    ({ item }: { item: TicketMessage }) => {
      const isMe = item.sender === userId || item.sender_role === 'DRIVER';
      return <MessageBubble message={item} isMe={isMe} colors={colors} />;
    },
    [userId, colors]
  );

  const keyExtractor = useCallback((item: TicketMessage) => item.id, []);

  const currentTicket = activeTicket?.id === id ? activeTicket : null;
  const isClosed = currentTicket?.status === 'CLOSED';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={handleBack}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>

        <View style={styles.headerInfo}>
          <Text numberOfLines={1} style={[styles.ticketTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
            {currentTicket?.subject || 'جاري تحميل التذكرة...'}
          </Text>
          <View style={styles.ticketSubRow}>
            <Text style={[styles.ticketNumText, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
              #{currentTicket?.ticket_number || ''}
            </Text>
            <Text style={[styles.dot, { color: colors.border }]}>•</Text>
            <Text
              style={[
                styles.ticketStatusText,
                {
                  color: isClosed ? colors.textSecondary : colors.success,
                  fontFamily: Fonts.bold,
                },
              ]}
            >
              {currentTicket?.status_display || (isClosed ? 'مغلقة' : 'نشطة')}
            </Text>
          </View>
        </View>

        {!isClosed && currentTicket ? (
          <TouchableOpacity
            onPress={handleCloseTicket}
            style={[styles.closeActionBtn, { backgroundColor: colors.surface }]}
          >
            <Text style={[styles.closeActionText, { color: colors.danger, fontFamily: Fonts.medium }]}>
              إغلاق
            </Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      {/* Messages & Composer Area */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {isLoading && !currentTicket ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color={colors.primary} size="large" />
          </View>
        ) : (
          <FlashList
            ref={listRef}
            data={messages}
            renderItem={renderMessage}
            keyExtractor={keyExtractor}
            contentContainerStyle={styles.messagesContainer}
            showsVerticalScrollIndicator={false}
          />
        )}

        <ChatComposer
          ticketId={id}
          isClosed={isClosed}
          onMessageSent={() => scheduleScrollToEnd(150)}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    gap: 8,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: {
    width: 36,
  },
  headerInfo: {
    flex: 1,
    alignItems: 'flex-end',
  },
  ticketTitle: {
    fontSize: 15,
  },
  ticketSubRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  ticketNumText: {
    fontSize: 11,
  },
  dot: {
    fontSize: 10,
  },
  ticketStatusText: {
    fontSize: 11,
  },
  closeActionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  closeActionText: {
    fontSize: 12,
  },
  messagesContainer: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  loadingBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  messageRow: {
    flexDirection: 'row',
    marginVertical: 4,
  },
  messageRowMe: {
    justifyContent: 'flex-end',
  },
  messageRowOther: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '82%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.xl,
  },
  bubbleMe: {
    borderBottomRightRadius: 2,
  },
  bubbleOther: {
    borderBottomLeftRadius: 2,
    borderWidth: 1,
  },
  senderName: {
    fontSize: 11,
    marginBottom: 4,
    textAlign: 'right',
  },
  messageText: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'right',
  },
  bubbleFooter: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    marginTop: 4,
  },
  bubbleTime: {
    fontSize: 10,
  },
  previewBar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderTopWidth: 1,
    gap: 8,
  },
  previewThumb: {
    width: 40,
    height: 40,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  clearFileBtn: {
    padding: 4,
  },
  previewFileName: {
    fontSize: 12,
    flex: 1,
    textAlign: 'right',
  },
  recordingBar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  cancelRecordBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingCenter: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  blinkingDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  recordingTimer: {
    fontSize: 14,
  },
  sendRecordBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioPreviewPill: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    paddingHorizontal: 8,
    marginHorizontal: 8,
    gap: 8,
  },
  audioPreviewPlayBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioPreviewTrackWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  audioPreviewTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  audioPreviewFill: {
    height: '100%',
    borderRadius: 2,
  },
  audioPreviewDuration: {
    fontSize: 12,
    minWidth: 34,
    textAlign: 'center',
  },
  closedBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderTopWidth: 1,
    gap: 8,
  },
  closedBannerText: {
    fontSize: 13,
  },
  inputBar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderTopWidth: 1,
    gap: 8,
  },
  actionIconBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatInput: {
    flex: 1,
    maxHeight: 100,
    minHeight: 40,
    borderRadius: Radius.xl,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    textAlign: 'right',
    fontSize: 13,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
