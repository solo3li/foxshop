import React, { useState, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, Platform, Linking } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FileText, Download, X, Film, ExternalLink } from 'lucide-react-native';
import { VoiceNotePlayer } from './VoiceNotePlayer';
import { normalizeMediaUrl } from '../utils/media';
import { useThemeStore } from '../store/themeStore';
import { Fonts, Radius, Spacing } from '../constants/theme';

interface MediaAttachmentViewProps {
  attachment: string;
  type?: 'image' | 'audio' | 'video' | 'file' | null;
  isDriver?: boolean;
}

export const MediaAttachmentView = React.memo<MediaAttachmentViewProps>(
  ({ attachment, type, isDriver = false }) => {
    const colors = useThemeStore((s) => s.colors);
    const insets = useSafeAreaInsets();
    const [isViewerOpen, setIsViewerOpen] = useState(false);

    const normalizedUrl = useMemo(() => normalizeMediaUrl(attachment), [attachment]);

    const openExternalUrl = useCallback(() => {
      if (!normalizedUrl) return;
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') {
          window.open(normalizedUrl, '_blank', 'noopener,noreferrer');
        }
      } else {
        Linking.openURL(normalizedUrl).catch(() => {});
      }
    }, [normalizedUrl]);

    const lowerClean = useMemo(() => attachment.toLowerCase().split(/[?#]/)[0], [attachment]);

    // Check explicit video before audio so `.webm` videos with type==='video' are never misclassified as audio
    const isVideo =
      type === 'video' ||
      (type !== 'audio' && !lowerClean.includes('voice_') && /\.(mp4|mov|mkv)$/.test(lowerClean));

    const isAudio =
      !isVideo &&
      (type === 'audio' ||
        /\.(webm|weba|mp3|ogg|wav|m4a)$/.test(lowerClean) ||
        lowerClean.includes('voice_'));

    const isImage =
      !isAudio &&
      !isVideo &&
      (type === 'image' || /\.(png|jpg|jpeg|gif|webp|svg)$/.test(lowerClean));

    if (isAudio) {
      return (
        <View style={styles.audioWrapper}>
          <VoiceNotePlayer src={normalizedUrl} isDriver={isDriver} />
        </View>
      );
    }

    if (isVideo) {
      return (
        <View style={styles.videoWrapper}>
          {Platform.OS === 'web' ? (
            <video
              src={normalizedUrl}
              controls
              style={{
                maxHeight: 220,
                width: '100%',
                borderRadius: 12,
                backgroundColor: colors.black,
              }}
            />
          ) : (
            <TouchableOpacity
              onPress={openExternalUrl}
              activeOpacity={0.8}
              style={[
                styles.videoFallback,
                {
                  backgroundColor: isDriver ? 'rgba(255, 255, 255, 0.2)' : colors.surface,
                },
              ]}
            >
              <Film size={28} color={isDriver ? colors.white : colors.primary} />
              <Text
                style={[
                  styles.videoFallbackLabel,
                  { color: isDriver ? colors.white : colors.text, fontFamily: Fonts.bold },
                ]}
              >
                تشغيل مقطع الفيديو
              </Text>
              <View style={styles.videoHintRow}>
                <ExternalLink size={12} color={isDriver ? 'rgba(255, 255, 255, 0.85)' : colors.textSecondary} />
                <Text
                  style={[
                    styles.videoHintText,
                    {
                      color: isDriver ? 'rgba(255, 255, 255, 0.85)' : colors.textSecondary,
                      fontFamily: Fonts.regular,
                    },
                  ]}
                >
                  فتح في المشغل الخارجي
                </Text>
              </View>
            </TouchableOpacity>
          )}
        </View>
      );
    }

    if (isImage) {
      return (
        <>
          <TouchableOpacity
            onPress={() => setIsViewerOpen(true)}
            activeOpacity={0.85}
            style={styles.imageContainer}
          >
            <Image
              source={{ uri: normalizedUrl }}
              style={styles.thumbnail}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={150}
            />
          </TouchableOpacity>

          {isViewerOpen ? (
            <Modal
              visible
              transparent
              animationType="fade"
              onRequestClose={() => setIsViewerOpen(false)}
            >
              <View style={styles.fullscreenBackdrop}>
                <TouchableOpacity
                  onPress={() => setIsViewerOpen(false)}
                  style={[styles.closeModalBtn, { top: Math.max(insets.top + 12, 20) }]}
                  activeOpacity={0.8}
                >
                  <X size={26} color={colors.white} />
                </TouchableOpacity>
                <Image
                  source={{ uri: normalizedUrl }}
                  style={styles.fullscreenImage}
                  contentFit="contain"
                  cachePolicy="memory-disk"
                />
              </View>
            </Modal>
          ) : null}
        </>
      );
    }

    // Generic document or unknown file
    const fileName = lowerClean.split('/').pop() || 'مستند مرفق';
    return (
      <TouchableOpacity
        onPress={openExternalUrl}
        activeOpacity={0.8}
        style={[
          styles.fileBox,
          {
            backgroundColor: isDriver ? 'rgba(255, 255, 255, 0.2)' : colors.surface,
          },
        ]}
      >
        <FileText size={18} color={isDriver ? colors.white : colors.primary} />
        <Text
          numberOfLines={1}
          style={[
            styles.fileName,
            {
              color: isDriver ? colors.white : colors.text,
              fontFamily: Fonts.medium,
            },
          ]}
        >
          {fileName}
        </Text>
        <Download size={14} color={isDriver ? colors.white : colors.textSecondary} />
      </TouchableOpacity>
    );
  }
);

const styles = StyleSheet.create({
  audioWrapper: {
    marginTop: 4,
  },
  videoWrapper: {
    marginTop: 6,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    maxWidth: 280,
  },
  videoFallback: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: Radius.lg,
    alignItems: 'center',
    gap: 6,
    minWidth: 200,
  },
  videoFallbackLabel: {
    fontSize: 13,
  },
  videoHintRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
  },
  videoHintText: {
    fontSize: 11,
  },
  imageContainer: {
    marginTop: 6,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    maxWidth: 240,
    maxHeight: 200,
  },
  thumbnail: {
    width: 240,
    height: 160,
    borderRadius: Radius.lg,
  },
  fullscreenBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeModalBtn: {
    position: 'absolute',
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  fullscreenImage: {
    width: '90%',
    height: '80%',
  },
  fileBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    padding: Spacing.sm,
    borderRadius: Radius.md,
    marginTop: 6,
    maxWidth: 240,
  },
  fileName: {
    fontSize: 12,
    flex: 1,
    textAlign: 'right',
  },
});
