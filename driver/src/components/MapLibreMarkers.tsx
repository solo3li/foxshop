import React, { useId } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Stop,
  Path,
  Polygon,
  Ellipse,
  Rect,
  Circle,
  Line,
} from 'react-native-svg';
import { Fonts } from '../constants/theme';

export interface RouteArrowItem {
  id: string;
  lat: number;
  lng: number;
  deg: number;
}

export function computeRouteArrows(remPts: [number, number][]): RouteArrowItem[] {
  if (!remPts || remPts.length < 2) return [];
  const cnt =
    remPts.length === 2
      ? 1
      : Math.min(8, Math.max(2, Math.floor((remPts.length - 1) / 3)));
  const arrows: RouteArrowItem[] = [];
  for (let k = 1; k <= cnt; k++) {
    const idx = Math.min(
      remPts.length - 2,
      Math.max(0, Math.floor((k * (remPts.length - 1)) / (cnt + 1)))
    );
    const p1 = remPts[idx];
    const p2 = remPts[idx + 1];
    const dLat = p2[0] - p1[0];
    const dLng = (p2[1] - p1[1]) * Math.cos(((p1[0] + p2[0]) / 2) * (Math.PI / 180));
    if (dLat === 0 && dLng === 0) continue;
    const deg = Math.round((Math.atan2(dLng, dLat) * 180) / Math.PI);
    arrows.push({
      id: `arrow-${k}-${idx}`,
      lat: (p1[0] + p2[0]) / 2,
      lng: (p1[1] + p2[1]) / 2,
      deg,
    });
  }
  return arrows;
}

export function computeLeadAndTailLines(
  drv: { latitude: number; longitude: number } | null | undefined,
  remPts: [number, number][],
  targetPt: [number, number] | null
): { leadCoords: [number, number][]; tailCoords: [number, number][] } {
  let leadCoords: [number, number][] = [];
  let tailCoords: [number, number][] = [];

  if (remPts && remPts.length > 1) {
    if (drv?.latitude && drv?.longitude) {
      const dLatDiff = Math.abs(drv.latitude - remPts[0][0]) + Math.abs(drv.longitude - remPts[0][1]);
      if (dLatDiff > 0.00015) {
        leadCoords = [[drv.latitude, drv.longitude], remPts[0]];
      }
    }
    if (targetPt) {
      const rEnd = remPts[remPts.length - 1];
      const tDiff = Math.abs(rEnd[0] - targetPt[0]) + Math.abs(rEnd[1] - targetPt[1]);
      if (tDiff > 0.00015) {
        tailCoords = [rEnd, targetPt];
      }
    }
  } else if (drv?.latitude && drv?.longitude && targetPt) {
    const wDiff = Math.abs(drv.latitude - targetPt[0]) + Math.abs(drv.longitude - targetPt[1]);
    if (wDiff > 0.00008) {
      tailCoords = [[drv.latitude, drv.longitude], targetPt];
    }
  }
  return { leadCoords, tailCoords };
}

export interface ScooterPinSvgProps {
  headingDeg: number;
  isMoving: boolean;
  variant?: 'primary' | 'assistant' | 'leader';
  size?: number;
  idPrefix?: string;
}

export const ScooterPinSvg: React.FC<ScooterPinSvgProps> = React.memo(({
  headingDeg,
  isMoving,
  variant = 'primary',
  size = 34,
  idPrefix,
}) => {
  const reactId = useId();
  const safeUid = (idPrefix ? `${idPrefix}_${reactId}` : reactId).replace(/[^a-zA-Z0-9_-]/g, '');

  const palette =
    variant === 'assistant'
      ? { top: '#60A5FA', mid: '#2563EB', bot: '#1E3A8A', accent: '#2563EB', gid: 'asst' }
      : variant === 'leader'
      ? { top: '#FBBF24', mid: '#D97706', bot: '#92400E', accent: '#D97706', gid: 'lead' }
      : { top: '#FB7185', mid: '#D70F64', bot: '#881337', accent: '#D70F64', gid: 'prim' };

  const uid = `${palette.gid}_${safeUid}`;

  return (
    <View style={[styles.scooterWrap, styles.noPointer]}>
      <View style={{ transform: [{ rotate: `${Math.round(headingDeg || 0)}deg` }] }}>
        <Svg width={size} height={size} viewBox="0 0 40 40">
          <Defs>
            <LinearGradient id={`beamG_${uid}`} x1="0" y1="1" x2="0" y2="0">
              <Stop offset="0%" stopColor="#FEF08A" stopOpacity={0.45} />
              <Stop offset="100%" stopColor="#FEF08A" stopOpacity={0} />
            </LinearGradient>
            <LinearGradient id={`bodyG_${uid}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0%" stopColor="#334155" />
              <Stop offset="55%" stopColor="#0F172A" />
              <Stop offset="100%" stopColor="#020617" />
            </LinearGradient>
            <LinearGradient id={`boxG_${uid}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0%" stopColor={palette.top} />
              <Stop offset="50%" stopColor={palette.mid} />
              <Stop offset="100%" stopColor={palette.bot} />
            </LinearGradient>
            <RadialGradient id={`helmG_${uid}`} cx="38%" cy="32%" r="65%">
              <Stop offset="0%" stopColor="#FFFFFF" />
              <Stop offset="60%" stopColor="#CBD5E1" />
              <Stop offset="100%" stopColor="#64748B" />
            </RadialGradient>
          </Defs>
          {isMoving ? (
            <>
              <Path
                d="M14.5 5.8 L20 0.6 L25.5 5.8"
                fill="none"
                stroke={palette.accent}
                strokeWidth={2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <Path
                d="M16.2 7.2 L20 3.4 L23.8 7.2"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth={1.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          ) : null}
          <Polygon points="20,9 13,1 27,1" fill={`url(#beamG_${uid})`} />
          <Ellipse cx={20} cy={22} rx={7.5} ry={13.5} fill="rgba(2,6,23,0.22)" />
          <Rect x={18} y={6} width={4} height={7} rx={2} fill="#0F172A" stroke="#475569" strokeWidth={0.6} />
          <Rect x={17.8} y={29} width={4.4} height={7} rx={2} fill="#0F172A" stroke="#475569" strokeWidth={0.6} />
          <Path d="M12.5 12.5 Q20 10 27.5 12.5" fill="none" stroke="#CBD5E1" strokeWidth={2} strokeLinecap="round" />
          <Circle cx={12.5} cy={12.5} r={1.4} fill="#0F172A" />
          <Circle cx={27.5} cy={12.5} r={1.4} fill="#0F172A" />
          <Rect x={15.2} y={10} width={9.6} height={19} rx={4.8} fill={`url(#bodyG_${uid})`} stroke="#475569" strokeWidth={0.7} />
          <Rect x={14.5} y={23.5} width={11} height={8.5} rx={2.4} fill={`url(#boxG_${uid})`} stroke="#FFFFFF" strokeWidth={0.9} />
          <Line x1={16} y1={25} x2={24} y2={25} stroke="rgba(255,255,255,0.45)" strokeWidth={1} strokeLinecap="round" />
          <Path
            d="M14 18.5 C14 14.8 26 14.8 26 18.5 L24.5 22.5 C22 23.5 18 23.5 15.5 22.5 Z"
            fill="#1E293B"
            stroke="#64748B"
            strokeWidth={0.6}
          />
          <Path d="M14.5 16.5 L14 12.8 M25.5 16.5 L26 12.8" stroke="#334155" strokeWidth={2} strokeLinecap="round" />
          <Circle cx={20} cy={17.5} r={4.6} fill={`url(#helmG_${uid})`} stroke="#0F172A" strokeWidth={0.7} />
          <Path d="M16.5 15.2 Q20 12.6 23.5 15.2" fill="none" stroke="#0F172A" strokeWidth={1.8} strokeLinecap="round" />
          <Path d="M17.8 15.8 Q20 14.4 22.2 15.8" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth={0.8} strokeLinecap="round" />
        </Svg>
      </View>
      {!isMoving && variant === 'primary' ? (
        <View style={styles.pauseBadge}>
          <Svg width={8} height={8} viewBox="0 0 10 10">
            <Rect x={1.5} y={1} width={2.5} height={8} rx={1} fill="#FFFFFF" />
            <Rect x={6} y={1} width={2.5} height={8} rx={1} fill="#FFFFFF" />
          </Svg>
        </View>
      ) : null}
    </View>
  );
});
ScooterPinSvg.displayName = 'ScooterPinSvg';

export interface TeamScooterPinProps {
  name: string;
  role: 'LEADER' | 'ASSISTANT';
  headingDeg?: number;
  isMoving?: boolean;
  idPrefix?: string;
}

export const TeamScooterPin: React.FC<TeamScooterPinProps> = React.memo(({
  name,
  role,
  headingDeg = 0,
  isMoving = true,
  idPrefix,
}) => {
  const isLeader = role === 'LEADER';
  const dotColor = isLeader ? '#D97706' : '#2563EB';
  return (
    <View style={[styles.teamPinContainer, styles.noPointer]}>
      <ScooterPinSvg
        headingDeg={headingDeg}
        isMoving={isMoving}
        variant={isLeader ? 'leader' : 'assistant'}
        size={isLeader ? 34 : 30}
        idPrefix={idPrefix}
      />
      <View style={styles.teamNamePill}>
        <View style={[styles.teamStatusDot, { backgroundColor: dotColor }]} />
        <Text style={styles.teamNameText} numberOfLines={1}>
          {name}
        </Text>
      </View>
    </View>
  );
});
TeamScooterPin.displayName = 'TeamScooterPin';

export interface SlimPinProps {
  color: string;
  label: string;
  kind: 'restaurant' | 'customer';
  isDark?: boolean;
}

export const SlimPin: React.FC<SlimPinProps> = React.memo(({ color, label, kind, isDark = false }) => (
  <View style={[styles.slimWrap, styles.noPointer]}>
    <View
      style={[
        styles.slimLabelBox,
        {
          borderColor: color,
          backgroundColor: isDark ? 'rgba(15,23,42,0.94)' : 'rgba(255,255,255,0.95)',
        },
      ]}
    >
      <Text
        style={[
          styles.slimLabelText,
          { color: isDark ? '#F8FAFC' : '#0F172A' },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
    <View style={[styles.slimCircle, { backgroundColor: color }]}>
      <Svg width={10} height={10} viewBox="0 0 24 24" fill="none">
        {kind === 'restaurant' ? (
          <>
            <Path d="M3 9l2-5h14l2 5" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M5 12v8h14v-8" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : (
          <>
            <Path d="M3 10.5L12 3l9 7.5" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M5 9.5V20h14V9.5" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
      </Svg>
    </View>
    <View style={[styles.slimStem, { backgroundColor: color }]} />
  </View>
));
SlimPin.displayName = 'SlimPin';

export interface RouteArrowPinProps {
  deg: number;
  isDark?: boolean;
}

export const RouteArrowPin: React.FC<RouteArrowPinProps> = React.memo(({ deg, isDark = false }) => (
  <View style={[styles.arrowWrap, styles.noPointer, { transform: [{ rotate: `${deg}deg` }] }]}>
    <Svg width={16} height={16} viewBox="0 0 18 18">
      <Circle
        cx={9}
        cy={9}
        r={7.5}
        fill={isDark ? '#0F172A' : '#FFFFFF'}
        stroke="#D70F64"
        strokeWidth={1.6}
      />
      <Path
        d="M5.8 10.6 L9 6.6 L12.2 10.6"
        fill="none"
        stroke="#D70F64"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  </View>
));
RouteArrowPin.displayName = 'RouteArrowPin';

const styles = StyleSheet.create({
  noPointer: {
    pointerEvents: 'none',
  },
  scooterWrap: {
    width: 36,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseBadge: {
    marginTop: -4,
    backgroundColor: '#0F172A',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slimWrap: {
    minWidth: 110,
    height: 44,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  slimLabelBox: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 2,
  },
  slimLabelText: {
    fontSize: 10,
    lineHeight: 14,
    fontFamily: Fonts.bold,
  },
  slimCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slimStem: {
    width: 1.5,
    height: 9,
    borderRadius: 1,
  },
  arrowWrap: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  teamPinContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  teamNamePill: {
    marginTop: -2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  teamStatusDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  teamNameText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontFamily: Fonts.bold,
    maxWidth: 82,
  },
});
