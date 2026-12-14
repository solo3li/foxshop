/**
 * Below are the colors that are used in Hatly app.
 * Follows Zero-Border Fluid Architecture and Unified Ruby Pink (#D70F64) Identity.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#18181B',
    background: '#FFFFFF',
    surface: '#F7F7F8',
    surfaceSecondary: '#F2F2F4',
    card: '#FFFFFF',
    backgroundElement: '#F2F2F4',
    backgroundSelected: '#E4E4E7',
    textSecondary: '#52525B',
    textMuted: '#A1A1AA',
    primary: '#D70F64', // Hatly Ruby Pink — reserved for primary CTA & active focus
    primaryLight: '#FDF2F6', // Soft restrained blush for subtle active pills
    primaryDark: '#B80C54',
    border: 'transparent',
    borderSubtle: '#ECECEE',
    success: '#059669',
    successLight: '#ECFDF5',
    warning: '#D97706',
    warningLight: '#FFFBEB',
    error: '#DC2626',
    errorLight: '#FEF2F2',
  },
  dark: {
    text: '#FAFAFA',
    background: '#09090B',
    surface: '#121215',
    surfaceSecondary: '#1C1C21',
    card: '#141418',
    backgroundElement: '#1E1E24',
    backgroundSelected: '#27272E',
    textSecondary: '#A1A1AA',
    textMuted: '#71717A',
    primary: '#E11D6D',
    primaryLight: 'rgba(225, 29, 109, 0.14)',
    primaryDark: '#9F1239',
    border: 'transparent',
    borderSubtle: '#26262D',
    success: '#10B981',
    successLight: 'rgba(16, 185, 129, 0.14)',
    warning: '#F59E0B',
    warningLight: 'rgba(245, 158, 11, 0.14)',
    error: '#EF4444',
    errorLight: 'rgba(239, 68, 68, 0.14)',
  },
} as const;

export type ThemeColors = typeof Colors.light;
export type ThemeColor = keyof ThemeColors;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'Tajawal_500Medium',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  full: 999,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
