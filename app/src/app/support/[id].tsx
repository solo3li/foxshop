import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Platform,
  Alert,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSupportStore, TicketMessage } from '../../store/supportStore';
import { api } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { useTheme } from '../../hooks/use-theme';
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

export default function CustomerTicketChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useTheme();
  const { user } = useAuthStore();
  const {
    activeTicket,
    isLoading,
    isSending,
    fetchTicketDetail,
    sendMessage,
    closeTicket,
    addIncomingMessage,
    applyTicketEvent,
  } = useSupportStore();

  const [messageText, setMessageText] = useState('');
  const [selectedFile, setSelectedFile] = useState<any>(null);
  const scrollTimeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const scheduleScrollToEnd = (delayMs: number) => {
    const t = setTimeout(() => {
      scrollTimeoutsRef.current.delete(t);
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, delayMs);
    scrollTimeoutsRef.current.add(t);
  };

  useEffect(() => {
    const timers = scrollTimeoutsRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  // Audio recording & pre-send preview state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedAudioFile, setRecordedAudioFile] = useState<any>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [previewPositionSec, setPreviewPositionSec] = useState(0);

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const previewPlayer = useAudioPlayer(recordedAudioUrl || null);
  const previewStatus = useAudioPlayerStatus(previewPlayer);

  const recordingTimerRef = useRef<any>(null);
  const recordedSecondsRef = useRef(0);

  const scrollViewRef = useRef<ScrollView | null>(null);

  useEffect(() => {
    setIsPreviewPlaying(Boolean(previewStatus.playing));
    if (previewStatus.currentTime !== undefined) {
      setPreviewPositionSec(Math.floor(previewStatus.currentTime || 0));
    }
    if (previewStatus.duration && isFinite(previewStatus.duration) && previewStatus.duration > 0) {
      setRecordedDuration(Math.max(1, Math.round(previewStatus.duration)));
    }
  }, [previewStatus.playing, previewStatus.currentTime, previewStatus.duration]);

  useEffect(() => {
    if (id) {
      fetchTicketDetail(id);
    }
  }, [id]);

  // Centrifugo realtime subscription
  useEffect(() => {
    if (!id) return;

    if (user?.id) {
      centrifugo.connect(user.id);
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
        if (data.sender_id && data.sender_id !== user?.id) {
          api.post(`/api/v1/support/tickets/${id}/mark-read/`, {}).catch(() => {});
        }
        scheduleScrollToEnd(100);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [id, user?.id]);

  // Auto scroll on messages change
  useEffect(() => {
    if (activeTicket?.messages && activeTicket.messages.length > 0) {
      scheduleScrollToEnd(200);
    }
  }, [activeTicket?.messages?.length]);

  const handlePickFile = async () => {
    if (Platform.OS === 'web') {
      const picked = await pickFileCrossPlatform();
      if (picked) setSelectedFile(picked);
      return;
    }

    Alert.alert('إرفاق مرفق', 'اختر نوع المرفق الذي تريد إرساله:', [
      {
        text: 'صورة من المعرض',
        onPress: async () => {
          const picked = await pickImageCrossPlatform();
          if (picked) setSelectedFile(picked);
        },
      },
      {
        text: 'ملف أو مستند',
        onPress: async () => {
          const picked = await pickFileCrossPlatform();
          if (picked) setSelectedFile(picked);
        },
      },
      { text: 'إلغاء', style: 'cancel' },
    ]);
  };

  const clearSelectedFile = () => {
    setSelectedFile(null);
  };

  const handleSend = async () => {
    if (!id) return;
    if (!messageText.trim() && !selectedFile) return;

    const textToSend = messageText.trim();
    const fileToSend = selectedFile;

    const ok = await sendMessage(id, textToSend, fileToSend);
    if (ok) {
      setMessageText('');
      clearSelectedFile();
      scheduleScrollToEnd(150);
    } else {
      const errMsg = useSupportStore.getState().error || 'تعذر إرسال الرسالة أو المرفق. حاول مرة أخرى.';
      if (Platform.OS === 'web') window.alert(errMsg);
      else Alert.alert('فشل الإرسال', errMsg);
    }
  };

  const clearAudioPreview = () => {
    try {
      previewPlayer.pause();
    } catch {}
    if (recordedAudioUrl && Platform.OS === 'web' && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      try {
        URL.revokeObjectURL(recordedAudioUrl);
      } catch {}
    }
    setIsPreviewPlaying(false);
    setPreviewPositionSec(0);
    setRecordedAudioUrl(null);
    setRecordedAudioFile(null);
    setRecordedDuration(0);
  };

  useEffect(() => {
    return () => {
      clearInterval(recordingTimerRef.current);
      if (recordedAudioUrl && Platform.OS === 'web' && typeof URL !== 'undefined' && URL.revokeObjectURL) {
        try {
          URL.revokeObjectURL(recordedAudioUrl);
        } catch {}
      }
    };
  }, [recordedAudioUrl]);

  // Cross-platform voice recording (Android, iOS, Web)
  const startRecording = async () => {
    clearAudioPreview();

    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('تنبيه', 'يرجى السماح بصلاحية الميكروفون لتسجيل رسالة صوتية.');
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();

      setIsRecording(true);
      recordedSecondsRef.current = 0;
      setRecordingSeconds(0);

      recordingTimerRef.current = setInterval(() => {
        recordedSecondsRef.current += 1;
        setRecordingSeconds(recordedSecondsRef.current);
      }, 1000);
    } catch {
      Alert.alert('خطأ', 'تعذر الوصول إلى الميكروفون. يرجى التأكد من منح الإذن للتطبيق.');
    }
  };

  const stopForPreview = async () => {
    if (!isRecording) return;
    setIsRecording(false);
    clearInterval(recordingTimerRef.current);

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
        setPreviewPositionSec(0);
        setIsPreviewPlaying(false);
      } else {
        Alert.alert('تنبيه', 'لم يتم العثور على ملف التسجيل الصوتي.');
      }
    } catch {
      Alert.alert('خطأ', 'تعذر حفظ التسجيل الصوتي.');
    }
  };

  const cancelRecording = async () => {
    if (!isRecording) return;
    setIsRecording(false);
    clearInterval(recordingTimerRef.current);
    try {
      await audioRecorder.stop();
    } catch {}
    clearAudioPreview();
  };

  const togglePreviewPlayback = () => {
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
  };

  const sendRecordedAudio = async () => {
    if (!id || !recordedAudioFile || isSending) return;
    try {
      previewPlayer.pause();
    } catch {}
    setIsPreviewPlaying(false);
    const fileToSend = recordedAudioFile;
    const ok = await sendMessage(id, 'تسجيل صوتي', fileToSend);
    if (ok) {
      clearAudioPreview();
      setTimeout(() => {
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }, 150);
    } else {
      const errMsg = useSupportStore.getState().error || 'تعذر إرسال التسجيل الصوتي. حاول مرة أخرى.';
      if (Platform.OS === 'web') window.alert(errMsg);
      else Alert.alert('فشل الإرسال', errMsg);
    }
  };

  const handleCloseTicket = async () => {
    if (Platform.OS === 'web') {
      if (window.confirm('هل تود بالتأكيد إغلاق هذه التذكرة وحلها؟')) {
        if (id) await closeTicket(id);
      }
      return;
    }

    Alert.alert('إغلاق التذكرة', 'هل تود بالتأكيد إغلاق هذه التذكرة وحلها؟', [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'نعم، إغلاق',
        style: 'destructive',
        onPress: async () => {
          if (id) await closeTicket(id);
        },
      },
    ]);
  };

  const formatSeconds = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const isClosed = activeTicket?.status === 'CLOSED';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.borderSubtle }]}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/help'))}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>

        <View style={styles.headerInfo}>
          <Text numberOfLines={1} style={[styles.ticketTitle, { color: colors.text }]}>
            {activeTicket?.subject || 'جاري تحميل التذكرة...'}
          </Text>
          <View style={styles.ticketSubRow}>
            <Text style={[styles.ticketNumText, { color: colors.textSecondary }]}>
              #{activeTicket?.ticket_number || ''}
            </Text>
            <Text style={[styles.dot, { color: colors.borderSubtle }]}>•</Text>
            <Text
              style={[
                styles.ticketStatusText,
                {
                  color: isClosed ? colors.textSecondary : colors.success,
                },
              ]}
            >
              {activeTicket?.status_display || (isClosed ? 'مغلقة' : 'نشطة')}
            </Text>
          </View>
        </View>

        {!isClosed && (
          <TouchableOpacity
            onPress={handleCloseTicket}
            style={[styles.closeActionBtn, { backgroundColor: colors.surface }]}
          >
            <Text style={[styles.closeActionText, { color: colors.error }]}>
              إغلاق
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Messages Scroll Area */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={styles.messagesContainer}
          showsVerticalScrollIndicator={false}
        >
          {isLoading && !activeTicket && (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={colors.primary} size="large" />
            </View>
          )}

          {/* Messages List */}
          {(activeTicket?.messages || []).map((msg) => {
            const isMe = msg.sender === user?.id || msg.sender_role === 'CUSTOMER';

            return (
              <View
                key={msg.id}
                style={[
                  styles.messageRow,
                  isMe ? styles.messageRowMe : styles.messageRowOther,
                ]}
              >
                <View
                  style={[
                    styles.bubble,
                    isMe
                      ? [styles.bubbleMe, { backgroundColor: colors.primary }]
                      : [styles.bubbleOther, { backgroundColor: colors.card, borderColor: colors.borderSubtle }],
                  ]}
                >
                  {!isMe && (
                    <Text style={[styles.senderName, { color: colors.primary }]}>
                      {msg.sender_name || 'فريق الدعم'}
                    </Text>
                  )}

                  {msg.message_text && msg.message_text.trim() && msg.message_text !== 'تسجيل صوتي 🎙️' ? (
                    <Text
                      style={[
                        styles.messageText,
                        { color: isMe ? '#FFFFFF' : colors.text },
                      ]}
                    >
                      {msg.message_text}
                    </Text>
                  ) : null}

                  {msg.attachment ? (
                    <MediaAttachmentView
                      attachment={msg.attachment}
                      type={msg.attachment_type}
                      isMe={isMe}
                    />
                  ) : null}

                  <View style={styles.bubbleFooter}>
                    <Text
                      style={[
                        styles.bubbleTime,
                        { color: isMe ? 'rgba(255, 255, 255, 0.75)' : colors.textMuted },
                      ]}
                    >
                      {new Date(msg.created_at).toLocaleTimeString('ar-EG', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </Text>
                    {isMe && <CheckCheck size={13} color="rgba(255, 255, 255, 0.75)" />}
                  </View>
                </View>
              </View>
            );
          })}
        </ScrollView>

        {/* Selected Media File Preview Bar */}
        {selectedFile && (
          <View style={[styles.previewBar, { backgroundColor: colors.card, borderTopColor: colors.borderSubtle }]}>
            <TouchableOpacity onPress={clearSelectedFile} style={styles.clearFileBtn}>
              <X size={16} color={colors.textSecondary} />
            </TouchableOpacity>
            <Text numberOfLines={1} style={[styles.previewFileName, { color: colors.text }]}>
              مرفق جاهز: {selectedFile.name}
            </Text>
          </View>
        )}

        {/* Active Audio Recording Bar */}
        {isRecording && (
          <View
            style={[
              styles.recordingBar,
              { backgroundColor: colors.card, borderTopColor: colors.borderSubtle },
            ]}
          >
            <TouchableOpacity
              onPress={cancelRecording}
              style={[styles.cancelRecordBtn, { backgroundColor: colors.surface }]}
            >
              <Trash2 size={18} color={colors.error} />
            </TouchableOpacity>

            <View style={styles.recordingCenter}>
              <View style={styles.blinkingDot} />
              <Text style={[styles.recordingTimer, { color: colors.error }]}>
                جاري التسجيل: {formatSeconds(recordingSeconds)}
              </Text>
            </View>

            <TouchableOpacity
              onPress={stopForPreview}
              style={[styles.sendRecordBtn, { backgroundColor: colors.primary }]}
            >
              <Square size={16} color="#FFFFFF" fill="#FFFFFF" />
            </TouchableOpacity>
          </View>
        )}

        {/* Audio Pre-Send Preview Bar */}
        {!isRecording && recordedAudioUrl && !isClosed && (
          <View
            style={[
              styles.recordingBar,
              { backgroundColor: colors.card, borderTopColor: colors.borderSubtle },
            ]}
          >
            <TouchableOpacity
              onPress={clearAudioPreview}
              style={[styles.cancelRecordBtn, { backgroundColor: colors.surface }]}
            >
              <Trash2 size={18} color={colors.error} />
            </TouchableOpacity>

            <View
              style={[
                styles.audioPreviewPill,
                { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
              ]}
            >
              <TouchableOpacity
                onPress={togglePreviewPlayback}
                style={[styles.audioPreviewPlayBtn, { backgroundColor: colors.primary }]}
              >
                {isPreviewPlaying ? (
                  <Pause size={15} color="#FFFFFF" fill="#FFFFFF" />
                ) : (
                  <Play size={15} color="#FFFFFF" fill="#FFFFFF" />
                )}
              </TouchableOpacity>

              <View style={styles.audioPreviewTrackWrap}>
                <View style={[styles.audioPreviewTrack, { backgroundColor: colors.borderSubtle }]}>
                  <View
                    style={[
                      styles.audioPreviewFill,
                      {
                        backgroundColor: colors.primary,
                        width: `${
                          recordedDuration > 0
                            ? Math.min(100, Math.round((previewPositionSec / recordedDuration) * 100))
                            : 0
                        }%`,
                      },
                    ]}
                  />
                </View>
              </View>

              <Text style={[styles.audioPreviewDuration, { color: colors.textSecondary }]}>
                {formatSeconds(isPreviewPlaying ? previewPositionSec : recordedDuration)}
              </Text>
            </View>

            <TouchableOpacity
              onPress={sendRecordedAudio}
              disabled={isSending}
              style={[styles.sendRecordBtn, { backgroundColor: colors.primary }]}
            >
              {isSending ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Send size={17} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* Footer Input Bar */}
        {isClosed ? (
          <View style={[styles.closedBanner, { backgroundColor: colors.surface, borderTopColor: colors.borderSubtle }]}>
            <AlertCircle size={18} color={colors.textSecondary} />
            <Text style={[styles.closedBannerText, { color: colors.textSecondary }]}>
              هذه التذكرة تم إغلاقها وحلها بنجاح.
            </Text>
          </View>
        ) : (
          !isRecording &&
          !recordedAudioUrl && (
            <View
              style={[
                styles.inputBar,
                { backgroundColor: colors.card, borderTopColor: colors.borderSubtle },
              ]}
            >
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
                    borderColor: colors.borderSubtle,
                    color: colors.text,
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
                    backgroundColor:
                      !messageText.trim() && !selectedFile ? colors.borderSubtle : colors.primary,
                  },
                ]}
              >
                {isSending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Send size={18} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            </View>
          )
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerInfo: {
    flex: 1,
    alignItems: 'flex-end',
  },
  ticketTitle: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
  ticketSubRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  ticketNumText: {
    fontSize: 11,
    fontFamily: 'Tajawal_500Medium',
  },
  dot: {
    fontSize: 10,
  },
  ticketStatusText: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
  },
  closeActionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  closeActionText: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
  },
  messagesContainer: {
    padding: 16,
    gap: 8,
  },
  loadingBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  messageRow: {
    flexDirection: 'row',
    marginVertical: 3,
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
    borderRadius: 18,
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
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 4,
    textAlign: 'right',
  },
  messageText: {
    fontSize: 14,
    fontFamily: 'Tajawal_400Regular',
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
    fontFamily: 'Tajawal_400Regular',
  },
  previewBar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: 1,
    gap: 8,
  },
  clearFileBtn: {
    padding: 4,
  },
  previewFileName: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    flex: 1,
    textAlign: 'right',
  },
  recordingBar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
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
    backgroundColor: '#EF4444',
  },
  recordingTimer: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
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
    fontFamily: 'Tajawal_500Medium',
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
    fontFamily: 'Tajawal_500Medium',
  },
  inputBar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: 1,
    gap: 8,
  },
  actionIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatInput: {
    flex: 1,
    maxHeight: 100,
    minHeight: 40,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    textAlign: 'right',
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
