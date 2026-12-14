import React from 'react';
import { TouchableOpacity, StyleSheet, ViewStyle } from 'react-native';
import { ArrowRight } from 'lucide-react-native';
import { useTheme } from '../hooks/use-theme';

interface BackButtonProps {
  onPress: () => void;
  variant?: 'surface' | 'floating' | 'ghost';
  style?: ViewStyle;
  accessibilityLabel?: string;
}

/**
 * Unified RTL Back Button across the Hatly customer app.
 * Uses a single consistent right-pointing Lucide ArrowRight (strokeWidth 1.9).
 */
export const BackButton: React.FC<BackButtonProps> = ({
  onPress,
  variant = 'surface',
  style,
  accessibilityLabel = 'العودة',
}) => {
  const theme = useTheme();

  const bgColor =
    variant === 'floating'
      ? theme.card
      : variant === 'ghost'
      ? 'transparent'
      : theme.surfaceSecondary;

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.75}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.btn,
        { backgroundColor: bgColor },
        variant === 'floating' && styles.floatingShadow,
        style,
      ]}
    >
      <ArrowRight size={20} color={theme.text} strokeWidth={1.9} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  btn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingShadow: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
});
