import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Play, Pause } from 'lucide-react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useThemeStore } from '../store/themeStore';
import { ColorPalette, Fonts, Radius } from '../constants/theme';
import { normalizeMediaUrl } from '../utils/media';

interface VoiceNotePlayerProps {
  src: string;
  isDriver?: boolean;
}

const WAVEFORM_BARS = [
  35, 60, 90, 50, 75, 100, 80, 60, 40, 70, 95, 85, 55, 45,
  65, 90, 100, 80, 50, 35, 60, 85, 95, 70, 55, 40, 65, 45,
];

// Module-level active audio focus registry so only one voice note plays at a time
let activePauseCallback: (() => void) | null = null;

function claimAudioFocus(pauseSelf: () => void) {
  if (activePauseCallback && activePauseCallback !== pauseSelf) {
    try {
      activePauseCallback();
    } catch {}
  }
  activePauseCallback = pauseSelf;
}

function releaseAudioFocus(pauseSelf: () => void) {
  if (activePauseCallback === pauseSelf) {
    activePauseCallback = null;
  }
}

function formatTime(secs: number): string {
  if (isNaN(secs) || !isFinite(secs) || secs < 0) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

interface PlayerUIProps {
  colors: ColorPalette;
  isDriver: boolean;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  playbackRate: 1 | 1.5 | 2;
  onTogglePlay: () => void;
  onCycleSpeed: () => void;
}

const VoiceNoteUI = React.memo<PlayerUIProps>(
  ({
    colors,
    isDriver,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    playbackRate,
    onTogglePlay,
    onCycleSpeed,
  }) => {
    const progress = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: isDriver ? 'rgba(255, 255, 255, 0.18)' : colors.surface,
          },
        ]}
      >
        {/* Play/Pause button */}
        <TouchableOpacity
          onPress={onTogglePlay}
          activeOpacity={0.8}
          style={[
            styles.playBtn,
            {
              backgroundColor: isDriver ? colors.white : colors.primary,
            },
          ]}
        >
          {isBuffering ? (
            <ActivityIndicator size="small" color={isDriver ? colors.primary : colors.white} />
          ) : isPlaying ? (
            <Pause size={15} color={isDriver ? colors.primary : colors.white} />
          ) : (
            <Play size={15} color={isDriver ? colors.primary : colors.white} style={styles.playIconOffset} />
          )}
        </TouchableOpacity>

        {/* Waveform Visualization */}
        <View style={styles.waveformContainer}>
          {WAVEFORM_BARS.map((h, i) => {
            const barProgress = i / WAVEFORM_BARS.length;
            const isPassed = barProgress <= progress && progress > 0;
            return (
              <View
                key={i}
                style={[
                  styles.waveformBar,
                  {
                    height: (h / 100) * 22 + 4,
                    backgroundColor: isDriver
                      ? isPassed
                        ? colors.white
                        : 'rgba(255, 255, 255, 0.4)'
                      : isPassed
                      ? colors.primary
                      : colors.border,
                  },
                ]}
              />
            );
          })}
        </View>

        {/* Speed & Timer info */}
        <View style={styles.metaRow}>
          <TouchableOpacity
            onPress={onCycleSpeed}
            activeOpacity={0.7}
            style={[
              styles.speedBadge,
              {
                backgroundColor: isDriver ? 'rgba(255, 255, 255, 0.25)' : colors.border,
              },
            ]}
          >
            <Text
              style={[
                styles.speedText,
                {
                  color: isDriver ? colors.white : colors.text,
                  fontFamily: Fonts.bold,
                },
              ]}
            >
              {playbackRate}x
            </Text>
          </TouchableOpacity>

          <Text
            style={[
              styles.timeText,
              {
                color: isDriver ? 'rgba(255, 255, 255, 0.9)' : colors.textSecondary,
                fontFamily: Fonts.medium,
              },
            ]}
          >
            {isPlaying || currentTime > 0 ? formatTime(currentTime) : formatTime(duration)}
          </Text>
        </View>
      </View>
    );
  }
);

interface ActiveAudioEngineProps {
  normalizedUrl: string;
  isDriver: boolean;
  colors: ColorPalette;
  playbackRate: 1 | 1.5 | 2;
  onChangeRate: (nextRate: 1 | 1.5 | 2) => void;
}

const ActiveAudioEngine: React.FC<ActiveAudioEngineProps> = ({
  normalizedUrl,
  isDriver,
  colors,
  playbackRate,
  onChangeRate,
}) => {
  const player = useAudioPlayer(normalizedUrl || null);
  const status = useAudioPlayerStatus(player);
  const hasAutoPlayedRef = useRef(false);
  const [wantsPlay, setWantsPlay] = useState(true);

  const pauseSelf = useCallback(() => {
    setWantsPlay(false);
    try {
      player.pause();
    } catch {}
    releaseAudioFocus(pauseSelf);
  }, [player]);

  // Trigger initial playback once the engine mounts (user tapped Play on the lazy shell)
  useEffect(() => {
    if (!normalizedUrl || hasAutoPlayedRef.current) return;
    hasAutoPlayedRef.current = true;
    claimAudioFocus(pauseSelf);
    try {
      if (playbackRate !== 1) {
        player.setPlaybackRate(playbackRate);
      }
      player.play();
    } catch {}
  }, [normalizedUrl, player, pauseSelf, playbackRate]);

  // Release focus once finished
  useEffect(() => {
    if (status.didJustFinish) {
      setWantsPlay(false);
      releaseAudioFocus(pauseSelf);
    }
  }, [status.didJustFinish, pauseSelf]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      try {
        player.pause();
      } catch {}
      releaseAudioFocus(pauseSelf);
    };
  }, [player, pauseSelf]);

  const togglePlay = useCallback(() => {
    try {
      if (status.playing) {
        pauseSelf();
      } else {
        setWantsPlay(true);
        claimAudioFocus(pauseSelf);
        if (status.didJustFinish) {
          player.seekTo(0);
        }
        player.play();
      }
    } catch {}
  }, [status.playing, status.didJustFinish, player, pauseSelf]);

  const cycleSpeed = useCallback(() => {
    const nextRate: 1 | 1.5 | 2 = playbackRate === 1 ? 1.5 : playbackRate === 1.5 ? 2 : 1;
    try {
      player.setPlaybackRate(nextRate);
    } catch {}
    onChangeRate(nextRate);
  }, [playbackRate, player, onChangeRate]);

  const isPlaying = Boolean(status.playing);
  const isBuffering = Boolean(status.isBuffering || (wantsPlay && !status.isLoaded && !isPlaying));
  const currentTime = typeof status.currentTime === 'number' && isFinite(status.currentTime) ? status.currentTime : 0;
  const duration = typeof status.duration === 'number' && isFinite(status.duration) && status.duration > 0 ? status.duration : 0;

  return (
    <VoiceNoteUI
      colors={colors}
      isDriver={isDriver}
      isPlaying={isPlaying}
      isBuffering={isBuffering}
      currentTime={currentTime}
      duration={duration}
      playbackRate={playbackRate}
      onTogglePlay={togglePlay}
      onCycleSpeed={cycleSpeed}
    />
  );
};

export const VoiceNotePlayer = React.memo<VoiceNotePlayerProps>(({ src, isDriver = false }) => {
  const colors = useThemeStore((s) => s.colors);
  const [activated, setActivated] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);

  const normalizedUrl = useMemo(() => normalizeMediaUrl(src), [src]);

  // Reset engine activation if the source URL changes (e.g., recycled FlashList item)
  useEffect(() => {
    setActivated(false);
    setPlaybackRate(1);
  }, [normalizedUrl]);

  const handleActivatePlay = useCallback(() => {
    if (!normalizedUrl) return;
    setActivated(true);
  }, [normalizedUrl]);

  const handleIdleCycleSpeed = useCallback(() => {
    setPlaybackRate((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1));
  }, []);

  if (activated && normalizedUrl) {
    return (
      <ActiveAudioEngine
        normalizedUrl={normalizedUrl}
        isDriver={isDriver}
        colors={colors}
        playbackRate={playbackRate}
        onChangeRate={setPlaybackRate}
      />
    );
  }

  return (
    <VoiceNoteUI
      colors={colors}
      isDriver={isDriver}
      isPlaying={false}
      isBuffering={false}
      currentTime={0}
      duration={0}
      playbackRate={playbackRate}
      onTogglePlay={handleActivatePlay}
      onCycleSpeed={handleIdleCycleSpeed}
    />
  );
});

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: Radius.xl,
    gap: 8,
    minWidth: 220,
    maxWidth: 290,
  },
  playBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playIconOffset: {
    marginLeft: 2,
  },
  waveformContainer: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    height: 28,
    gap: 2,
    overflow: 'hidden',
  },
  waveformBar: {
    width: 2.5,
    borderRadius: 1.5,
  },
  metaRow: {
    alignItems: 'center',
    gap: 4,
  },
  speedBadge: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  speedText: {
    fontSize: 10,
  },
  timeText: {
    fontSize: 10,
  },
});
