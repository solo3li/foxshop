import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, ViewStyle } from 'react-native';

interface ToggleSwitchProps {
  value: boolean;
  onValueChange?: (next: boolean) => void;
  disabled?: boolean;
  activeColor?: string;
  inactiveColor?: string;
  style?: ViewStyle;
  accessibilityLabel?: string;
}

const TRACK_WIDTH = 51;
const TRACK_HEIGHT = 31;
const THUMB_SIZE = 27;
const THUMB_STRETCH = 5;
const PADDING = 2;
const TRAVEL = TRACK_WIDTH - THUMB_SIZE - PADDING * 2;
const HALF_TRAVEL = TRAVEL / 2;
const HALF_STRETCH = THUMB_STRETCH / 2;

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  value,
  onValueChange,
  disabled = false,
  activeColor = '#D70F64',
  inactiveColor = '#E9E9EA',
  style,
  accessibilityLabel,
}) => {
  const anim = useRef(new Animated.Value(value ? 1 : 0)).current;
  const pressAnim = useRef(new Animated.Value(0)).current;
  const [isPressed, setIsPressed] = useState(false);

  useEffect(() => {
    Animated.spring(anim, {
      toValue: value ? 1 : 0,
      stiffness: 350,
      damping: 26,
      mass: 0.9,
      useNativeDriver: false,
    }).start();
  }, [value, anim]);

  useEffect(() => {
    Animated.timing(pressAnim, {
      toValue: isPressed ? 1 : 0,
      duration: 110,
      useNativeDriver: false,
    }).start();
  }, [isPressed, pressAnim]);

  const thumbWidth = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [THUMB_SIZE, THUMB_SIZE + THUMB_STRETCH],
  });

  // Symmetrical center-based physical translateX (immune to RTL left/right style swapping on Web & Native):
  // OFF = left edge (+2px), ON = right edge (-2px); while pressed, thumb stretches inward from its anchored edge.
  const translateX = Animated.add(
    anim.interpolate({
      inputRange: [0, 1],
      outputRange: [-HALF_TRAVEL, HALF_TRAVEL],
    }),
    Animated.multiply(
      anim.interpolate({
        inputRange: [0, 1],
        outputRange: [HALF_STRETCH, -HALF_STRETCH],
      }),
      pressAnim
    )
  );

  const backgroundColor = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [inactiveColor, activeColor],
  });

  return (
    <Pressable
      onPress={() => {
        if (!disabled && onValueChange) {
          onValueChange(!value);
        }
      }}
      onPressIn={() => {
        if (!disabled) setIsPressed(true);
      }}
      onPressOut={() => setIsPressed(false)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={accessibilityLabel}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      style={[styles.wrapper, disabled && styles.disabled, style]}
    >
      <Animated.View style={[styles.track, { backgroundColor }]}>
        <Animated.View
          style={[
            styles.thumb,
            {
              width: thumbWidth,
              transform: [{ translateX }],
            },
          ]}
        />
      </Animated.View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    flexShrink: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  disabled: {
    opacity: 0.48,
  },
  track: {
    position: 'relative',
    width: TRACK_WIDTH,
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'visible',
  },
  thumb: {
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: '#FFFFFF',
    ...(Platform.OS === 'web'
      ? ({
          boxShadow: '0 3px 8px rgba(0,0,0,0.15), 0 1px 1px rgba(0,0,0,0.16), 0 0 0 0.5px rgba(0,0,0,0.04)',
        } as any)
      : {
          shadowColor: '#000000',
          shadowOffset: { width: 0, height: 3 },
          shadowOpacity: 0.16,
          shadowRadius: 4,
          elevation: 3,
        }),
  },
});
