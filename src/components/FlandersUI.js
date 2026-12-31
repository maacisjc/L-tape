// src/components/FlandersUI.js
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Rect, Polygon, Polyline, Path, Line, Defs, LinearGradient, Stop } from 'react-native-svg';
import { COLORS, FONTS, SHAPES, LAYOUT, getInkForColor } from '../theme/flandersTheme';

/**
 * Pixel-cobble modular monogram inspired by the FLCS emblem (Images 1 & 2)
 */
export function FlandersMonogram({ size = 34, color = COLORS.white }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 36 36" fill="none">
      {/* Top row: L'E modular cobble glyph */}
      <Rect x="2" y="2" width="5" height="13" rx="1.5" fill={color} />
      <Rect x="2" y="10" width="12" height="5" rx="1.5" fill={color} />
      <Rect x="16" y="2" width="4" height="5" rx="1.5" fill={color} />
      <Rect x="22" y="2" width="12" height="4.5" rx="1.5" fill={color} />
      <Rect x="22" y="8" width="9" height="4" rx="1.5" fill={color} />
      <Rect x="22" y="13" width="12" height="4" rx="1.5" fill={color} />
      {/* Bottom row: TP modular cobble glyph */}
      <Rect x="2" y="20" width="14" height="4.5" rx="1.5" fill={color} />
      <Rect x="6.5" y="20" width="5" height="14" rx="1.5" fill={color} />
      <Rect x="20" y="20" width="14" height="4.5" rx="1.5" fill={color} />
      <Rect x="20" y="20" width="5" height="14" rx="1.5" fill={color} />
      <Rect x="29" y="24" width="5" height="5" rx="1.5" fill={color} />
      <Rect x="20" y="27" width="11" height="4" rx="1.5" fill={color} />
    </Svg>
  );
}

/**
 * Signature rounded-square checkerboard ribbon from Dwars door Vlaanderen (Image 2)
 */
export function CobbleRibbon({
  color = COLORS.yellow,
  bgColor = 'transparent',
  rows = 3,
  cellSize = 14,
  width = 600,
  style,
}) {
  const cols = Math.ceil(width / cellSize) + 1;
  const height = rows * cellSize;
  const radius = Math.max(2, Math.round(cellSize * 0.28));
  const rects = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if ((r + c) % 2 === 0) {
        rects.push(
          <Rect
            key={`${r}-${c}`}
            x={c * cellSize}
            y={r * cellSize}
            width={cellSize}
            height={cellSize}
            rx={radius}
            ry={radius}
            fill={color}
          />
        );
      }
    }
  }

  return (
    <View style={[{ width: '100%', height, overflow: 'hidden', backgroundColor: bgColor }, style]} pointerEvents="none">
      <Svg width="100%" height={height} viewBox={`0 0 ${cols * cellSize} ${height}`} preserveAspectRatio="xMidYMid slice">
        {rects}
      </Svg>
    </View>
  );
}

/**
 * Square yellow (or custom) broadcast icon badge from Tour of Flanders (Image 1)
 * types: 'cobble' | 'climb' | 'finish' | 'sprint' | 'bolt' | 'number'
 */
export function SectorBadge({
  type = 'cobble',
  label,
  size = 24,
  bgColor = COLORS.yellow,
  inkColor,
  style,
}) {
  const ink = inkColor || getInkForColor(bgColor);

  if (type === 'number') {
    return (
      <View
        style={[
          ui.sectorSquare,
          { width: size, height: size, backgroundColor: bgColor },
          style,
        ]}
      >
        <Text
          style={[
            ui.sectorNumText,
            { color: ink, fontSize: Math.max(10, Math.round(size * 0.46)) },
          ]}
        >
          {label}
        </Text>
      </View>
    );
  }

  return (
    <View
      style={[
        ui.sectorSquare,
        { width: size, height: size, backgroundColor: bgColor },
        style,
      ]}
    >
      <Svg width={size * 0.68} height={size * 0.68} viewBox="0 0 18 18" fill="none">
        {type === 'cobble' && (
          <>
            <Rect x="1" y="1" width="5" height="5" rx="1" fill={ink} />
            <Rect x="12" y="1" width="5" height="5" rx="1" fill={ink} />
            <Rect x="6.5" y="6.5" width="5" height="5" rx="1" fill={ink} />
            <Rect x="1" y="12" width="5" height="5" rx="1" fill={ink} />
            <Rect x="12" y="12" width="5" height="5" rx="1" fill={ink} />
          </>
        )}
        {type === 'climb' && <Polygon points="9,2 17,15.5 1,15.5" fill={ink} />}
        {type === 'finish' && (
          <>
            <Rect x="1" y="1" width="4" height="4" fill={ink} />
            <Rect x="9" y="1" width="4" height="4" fill={ink} />
            <Rect x="5" y="5" width="4" height="4" fill={ink} />
            <Rect x="13" y="5" width="4" height="4" fill={ink} />
            <Rect x="1" y="9" width="4" height="4" fill={ink} />
            <Rect x="9" y="9" width="4" height="4" fill={ink} />
            <Rect x="5" y="13" width="4" height="4" fill={ink} />
            <Rect x="13" y="13" width="4" height="4" fill={ink} />
          </>
        )}
        {type === 'bolt' && (
          <Polygon points="10.5,1 3,10 8.5,10 7.5,17 15,8 9.5,8" fill={ink} />
        )}
        {type === 'sprint' && (
          <>
            <Polygon points="2,4 9,9 2,14" fill={ink} />
            <Polygon points="9,4 16,9 9,14" fill={ink} />
          </>
        )}
      </Svg>
    </View>
  );
}

/**
 * Thin-bordered rectangular metadata/date pill (like "01.04.2026" in Image 2)
 */
export function MetaPill({ text, color = COLORS.yellow, style }) {
  return (
    <View style={[ui.metaPill, { borderColor: color }, style]}>
      <Text style={[ui.metaPillText, { color }]}>{text}</Text>
    </View>
  );
}

/**
 * Compact broadcast elevation profile line (bottom-right of Image 1)
 */
export function ElevationSparkline({
  heights,
  width = 220,
  height = 46,
  strokeColor = COLORS.white,
  fillColor,
  showEndDot = true,
  dotColor = COLORS.yellow,
  showGrid = false,
}) {
  const keys = Object.keys(heights || {});
  const len = keys.length;
  if (len === 0) return null;

  const values = [...Array(len)].map((_, i) => heights[i + 1] || 0);
  const maxH = Math.max(...values, 1);
  const padX = 4;
  const padTop = 6;
  const padBottom = 6;
  const innerW = Math.max(10, width - padX * 2);
  const drawH = Math.max(10, height - padTop - padBottom);

  const coords = values.map((h, i) => {
    const x = padX + (len === 1 ? innerW / 2 : (i * innerW) / (len - 1));
    const y = height - padBottom - (h / maxH) * drawH;
    return { x, y };
  });

  const lineStr = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const last = coords[coords.length - 1];
  const first = coords[0];
  const fillPath = `M ${lineStr} L ${last.x.toFixed(1)},${height} L ${first.x.toFixed(1)},${height} Z`;
  const gradId = `sparkGrad_${strokeColor.replace('#', '')}_${width}_${height}`;

  return (
    <Svg width={width} height={height}>
      {fillColor && (
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={fillColor} stopOpacity="0.32" />
            <Stop offset="1" stopColor={fillColor} stopOpacity="0.02" />
          </LinearGradient>
        </Defs>
      )}
      {showGrid && (
        <>
          <Line x1={padX} y1={padTop} x2={width - padX} y2={padTop} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
          <Line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
          <Line x1={padX} y1={height - padBottom} x2={width - padX} y2={height - padBottom} stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
        </>
      )}
      {fillColor && <Path d={fillPath} fill={`url(#${gradId})`} />}
      <Polyline
        points={lineStr}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {showEndDot && last && (
        <Rect
          x={last.x - 3}
          y={last.y - 3}
          width={6}
          height={6}
          rx={1}
          fill={dotColor}
        />
      )}
    </Svg>
  );
}

/**
 * Unified Flanders Classics Broadcast Screen Header
 * Matches Image 1's left vertical hairline + bold grotesk title + Image 2's corner monogram
 */
export function BroadcastHeader({
  eyebrow,
  title,
  subtitle,
  accentColor = COLORS.yellow,
  onBack,
  backLabel = 'RETOUR',
  rightAction,
  topInset = 16,
  children,
}) {
  return (
    <View style={[ui.headerWrap, { paddingTop: Math.max(topInset + 8, 20) }]}>
      {/* Top-right FLCS-style corner monogram badge */}
      <View style={ui.cornerMonogram}>
        <FlandersMonogram size={22} color={COLORS.yellow} />
      </View>

      <View style={ui.headerInner}>
        {/* Top nav row */}
        <View style={ui.headerTopRow}>
          {onBack ? (
            <TouchableOpacity
              onPress={onBack}
              style={ui.backBtn}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={backLabel}
            >
              <Text style={ui.backArrow}>←</Text>
              <Text style={ui.backLabel}>{backLabel}</Text>
            </TouchableOpacity>
          ) : (
            <View />
          )}
          {rightAction ? <View style={{ marginRight: 52 }}>{rightAction}</View> : null}
        </View>

        {/* Image 1 signature vertical hairline + title block */}
        <View style={ui.titleBlock}>
          <View style={[ui.verticalRule, { backgroundColor: accentColor }]} />
          <View style={ui.titleContent}>
            {eyebrow ? (
              <Text style={[ui.eyebrow, { color: accentColor }]}>{eyebrow}</Text>
            ) : null}
            <Text style={ui.mainTitle}>{title}</Text>
            {subtitle ? <Text style={ui.subTitle}>{subtitle}</Text> : null}
          </View>
        </View>

        {children}
      </View>
    </View>
  );
}

/**
 * Unified asymmetric CTA Button (0 / 12 / 0 / 12)
 */
export function FlandersButton({
  label,
  onPress,
  disabled = false,
  bgColor = COLORS.yellow,
  textColor,
  variant = 'solid', // 'solid' | 'outline' | 'ghost'
  style,
  textStyle,
}) {
  const isOutline = variant === 'outline';
  const isGhost = variant === 'ghost';
  const resolvedText =
    textColor ||
    (isOutline ? bgColor : isGhost ? COLORS.textSecondary : getInkForColor(bgColor));

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={[
        ui.btnBase,
        isOutline && { backgroundColor: COLORS.surface, borderWidth: 1.5, borderColor: disabled ? COLORS.border : bgColor },
        isGhost && { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
        variant === 'solid' && { backgroundColor: disabled ? COLORS.surfaceElevated : bgColor },
        disabled && variant === 'solid' && { borderWidth: 1, borderColor: COLORS.border },
        style,
      ]}
    >
      <Text
        style={[
          ui.btnText,
          { color: disabled ? COLORS.textMuted : resolvedText },
          textStyle,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const ui = StyleSheet.create({
  sectorSquare: {
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 2,
  },
  sectorNumText: {
    fontFamily: FONTS.mono,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  metaPill: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 2,
  },
  metaPillText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  headerWrap: {
    backgroundColor: COLORS.bg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingBottom: 16,
    position: 'relative',
  },
  cornerMonogram: {
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: COLORS.surfaceElevated,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...SHAPES.cornerBadge,
    zIndex: 5,
  },
  headerInner: {
    width: '100%',
    maxWidth: LAYOUT.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 20,
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingRight: 10,
  },
  backArrow: {
    color: COLORS.yellow,
    fontSize: 16,
    fontWeight: '700',
  },
  backLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.6,
  },
  titleBlock: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 14,
  },
  verticalRule: {
    width: 3,
  },
  titleContent: {
    flex: 1,
  },
  eyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 11,
    letterSpacing: 1.5,
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  mainTitle: {
    fontFamily: FONTS.display,
    fontSize: 32,
    fontWeight: '900',
    color: COLORS.white,
    letterSpacing: -0.5,
    lineHeight: 35,
    textTransform: 'uppercase',
  },
  subTitle: {
    fontFamily: FONTS.display,
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 5,
    letterSpacing: 0.3,
  },
  btnBase: {
    ...SHAPES.button,
    minHeight: 44,
    paddingVertical: 14,
    paddingHorizontal: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: {
    fontFamily: FONTS.display,
    fontWeight: '900',
    fontSize: 14,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
});
