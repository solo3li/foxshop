import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Star, Zap, Bike, Clock, Bell, Pencil, Info, KeyRound } from 'lucide-react-native';

export interface SvgIconProps {
  size?: number;
  color?: string;
  hasUnread?: boolean;
}

export const RatingFilterSvg: React.FC<SvgIconProps> = ({ size = 16, color = '#F59E0B' }) => (
  <Star size={size} color={color} fill={color} strokeWidth={1.8} />
);

export const FastDeliverySvg: React.FC<SvgIconProps> = ({ size = 16, color = '#52525B' }) => (
  <Zap size={size} color={color} strokeWidth={1.8} />
);

export const FreeDeliverySvg: React.FC<SvgIconProps> = ({ size = 16, color = '#059669' }) => (
  <Bike size={size} color={color} strokeWidth={1.8} />
);

export const OpenNowSvg: React.FC<SvgIconProps> = ({ size = 16, color = '#059669' }) => (
  <Clock size={size} color={color} strokeWidth={1.8} />
);

export const NotificationBellSvg: React.FC<SvgIconProps> = ({
  size = 20,
  color = '#18181B',
  hasUnread = false,
}) => (
  <View style={styles.bellWrap}>
    <Bell size={size} color={color} strokeWidth={1.85} />
    {hasUnread && <View style={styles.unreadDot} />}
  </View>
);

export const EditProfileSvg: React.FC<SvgIconProps> = ({ size = 17, color = '#18181B' }) => (
  <Pencil size={size} color={color} strokeWidth={1.8} />
);

export const InfoCircleSvg: React.FC<SvgIconProps> = ({ size = 20, color = '#18181B' }) => (
  <Info size={size} color={color} strokeWidth={1.85} />
);

export const PasswordKeySvg: React.FC<SvgIconProps> = ({ size = 18, color = '#18181B' }) => (
  <KeyRound size={size} color={color} strokeWidth={1.8} />
);

const styles = StyleSheet.create({
  bellWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: -1,
    right: -1,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#D70F64',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
});
