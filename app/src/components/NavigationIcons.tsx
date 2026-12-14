import React from 'react';
import Svg, { Path, Circle, Rect } from 'react-native-svg';
import { ArrowRight } from 'lucide-react-native';

export interface NavIconProps {
  size?: number;
  color?: any;
  focused?: boolean;
}

/**
 * Clean unified Home icon (Outline inactive / Solid filled active) — fits all 8 Hatly sectors.
 */
export const HomeFoodSvg: React.FC<NavIconProps> = ({
  size = 23,
  color = '#71717A',
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {focused ? (
      <>
        <Path
          d="M3.5 10.6L11.2 4.1C11.66 3.71 12.34 3.71 12.8 4.1L20.5 10.6C20.82 10.87 21 11.26 21 11.68V19.25C21 20.22 20.22 21 19.25 21H15V15.25C15 14.56 14.44 14 13.75 14H10.25C9.56 14 9 14.56 9 15.25V21H4.75C3.78 21 3 20.22 3 19.25V11.68C3 11.26 3.18 10.87 3.5 10.6Z"
          fill={color}
        />
      </>
    ) : (
      <>
        <Path
          d="M3.5 10.6L11.35 4.05C11.73 3.74 12.27 3.74 12.65 4.05L20.5 10.6C20.82 10.86 21 11.25 21 11.67V19.25C21 20.22 20.22 21 19.25 21H4.75C3.78 21 3 20.22 3 19.25V11.67C3 11.25 3.18 10.86 3.5 10.6Z"
          stroke={color}
          strokeWidth={1.85}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d="M9.5 21V14.75C9.5 14.34 9.84 14 10.25 14H13.75C14.16 14 14.5 14.34 14.5 14.75V21"
          stroke={color}
          strokeWidth={1.85}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    )}
  </Svg>
);

/**
 * Clean unified Orders / Receipt icon (Outline inactive / Solid filled active).
 */
export const OrdersHistorySvg: React.FC<NavIconProps> = ({
  size = 23,
  color = '#71717A',
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {focused ? (
      <>
        <Rect x="4" y="3" width="16" height="18" rx="3" fill={color} />
        <Path
          d="M8.5 8.5H15.5M8.5 12.25H15.5M8.5 16H12.5"
          stroke="#FFFFFF"
          strokeWidth={1.9}
          strokeLinecap="round"
        />
      </>
    ) : (
      <>
        <Rect
          x="4.5"
          y="3.5"
          width="15"
          height="17"
          rx="2.75"
          stroke={color}
          strokeWidth={1.85}
        />
        <Path
          d="M8.5 8.5H15.5M8.5 12.25H15.5M8.5 16H12.5"
          stroke={color}
          strokeWidth={1.85}
          strokeLinecap="round"
        />
      </>
    )}
  </Svg>
);

/**
 * Clean unified Shopping Bag icon (Outline inactive / Solid filled active).
 */
export const CartShoppingSvg: React.FC<NavIconProps> = ({
  size = 23,
  color = '#71717A',
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {focused ? (
      <>
        <Path
          d="M8.5 8V6.75C8.5 4.82 10.07 3.25 12 3.25C13.93 3.25 15.5 4.82 15.5 6.75V8"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
        />
        <Path
          d="M5.6 8H18.4C19.2 8 19.86 8.62 19.92 9.42L20.62 18.88C20.69 19.77 19.98 20.53 19.09 20.53H4.91C4.02 20.53 3.31 19.77 3.38 18.88L4.08 9.42C4.14 8.62 4.8 8 5.6 8Z"
          fill={color}
        />
      </>
    ) : (
      <>
        <Path
          d="M8.5 8V6.75C8.5 4.82 10.07 3.25 12 3.25C13.93 3.25 15.5 4.82 15.5 6.75V8"
          stroke={color}
          strokeWidth={1.85}
          strokeLinecap="round"
        />
        <Path
          d="M5.6 8H18.4C19.16 8 19.79 8.59 19.85 9.35L20.52 18.62C20.58 19.47 19.91 20.2 19.05 20.2H4.95C4.09 20.2 3.42 19.47 3.48 18.62L4.15 9.35C4.21 8.59 4.84 8 5.6 8Z"
          stroke={color}
          strokeWidth={1.85}
          strokeLinejoin="round"
        />
      </>
    )}
  </Svg>
);

/**
 * Clean unified User Profile icon (Outline inactive / Solid filled active).
 */
export const AccountUserSvg: React.FC<NavIconProps> = ({
  size = 23,
  color = '#71717A',
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {focused ? (
      <>
        <Circle cx="12" cy="8" r="4" fill={color} />
        <Path
          d="M4.5 19.5C4.5 15.9 7.86 13.75 12 13.75C16.14 13.75 19.5 15.9 19.5 19.5C19.5 20.19 18.94 20.75 18.25 20.75H5.75C5.06 20.75 4.5 20.19 4.5 19.5Z"
          fill={color}
        />
      </>
    ) : (
      <>
        <Circle cx="12" cy="8" r="3.8" stroke={color} strokeWidth={1.85} />
        <Path
          d="M5 19.75C5 16.4 8.13 14.25 12 14.25C15.87 14.25 19 16.4 19 19.75"
          stroke={color}
          strokeWidth={1.85}
          strokeLinecap="round"
        />
      </>
    )}
  </Svg>
);

/**
 * Unified RTL Back Arrow delegating to Lucide ArrowRight.
 */
export const SearchBackSvg: React.FC<{ size?: number; color?: string }> = ({
  size = 20,
  color = '#18181B',
}) => <ArrowRight size={size} color={color} strokeWidth={1.9} />;
