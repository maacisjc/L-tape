// src/components/QrCodeSvg.js
// Pure local SVG QR Code renderer (zero external requests, strict CSP compliant).
import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Rect, Path } from 'react-native-svg';
import { generateQrMatrix } from '../utils/qrCode';
import { COLORS, FONTS } from '../theme/flandersTheme';

export default function QrCodeSvg({
  value,
  size = 210,
  fgColor = '#0A0A0A',
  bgColor = '#FFFFFF',
  quietZone = 4,
}) {
  const qr = useMemo(() => {
    if (!value) return { ok: false, error: 'URL manquante' };
    try {
      const { size: matrixSize, modules } = generateQrMatrix(value);
      const total = matrixSize + quietZone * 2;
      const parts = [];
      for (let r = 0; r < matrixSize; r++) {
        const row = modules[r];
        for (let c = 0; c < matrixSize; c++) {
          if (row[c]) {
            const x = c + quietZone;
            const y = r + quietZone;
            parts.push(`M${x},${y}h1v1h-1z`);
          }
        }
      }
      return { ok: true, total, d: parts.join('') };
    } catch (err) {
      return { ok: false, error: err?.message || 'Erreur QR' };
    }
  }, [value, quietZone]);

  if (!qr.ok) {
    return (
      <View style={[styles.fallback, { width: size, height: size, backgroundColor: bgColor }]}>
        <Text style={styles.fallbackText}>{qr.error}</Text>
      </View>
    );
  }

  return (
    <View style={[styles.wrap, { width: size, height: size, backgroundColor: bgColor }]}>
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${qr.total} ${qr.total}`}
        shapeRendering="crispEdges"
      >
        <Rect x={0} y={0} width={qr.total} height={qr.total} fill={bgColor} />
        <Path d={qr.d} fill={fgColor} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fallback: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
    borderRadius: 4,
  },
  fallbackText: {
    fontFamily: FONTS.mono,
    color: COLORS.ink,
    fontSize: 10,
    textAlign: 'center',
  },
});
