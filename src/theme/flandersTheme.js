// src/theme/flandersTheme.js
import { Platform } from 'react-native';

export const COLORS = {
  // Base broadcast dark canvas (Tour of Flanders map & Dwars poster)
  bg: '#0A0A0A',
  bgDeep: '#050505',
  surface: '#131313',
  surfaceElevated: '#1A1A1A',
  surfaceMuted: '#202020',

  // Crisp structural borders & hairlines
  border: '#262626',
  borderStrong: '#3A3A3A',
  hairline: 'rgba(255, 255, 255, 0.28)',
  hairlineSoft: 'rgba(255, 255, 255, 0.12)',

  // Text hierarchy
  white: '#FFFFFF',
  ink: '#0A0A0A',
  textPrimary: '#F5F5F5',
  textSecondary: '#A0A0A0',
  textMuted: '#686868',

  // Signature Flanders Classics flat palette
  yellow: '#F7E300', // Flanders Yellow (ROAD / De Ronde)
  red: '#E30613',    // CX Red
  purple: '#8B2D7A', // Gravel Purple
  purpleBright: '#A63A92',
  orange: '#EE6C1E', // Business Orange
  cyan: '#62D4E3',   // Dwars door Vlaanderen Cyan
  green: '#2ED573',  // Safe / Validated status
};

export const FONTS = {
  display: Platform.select({
    web: "'Archivo', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif",
    default: undefined,
  }),
  pixel: Platform.select({
    web: "'Silkscreen', 'Courier New', monospace",
    default: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  }),
  mono: Platform.select({
    web: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    default: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  }),
};

// Signature Flanders Classics asymmetric silhouette:
// Sharp top-left & bottom-right (0px), rounded top-right & bottom-left!
export const SHAPES = {
  cardLg: {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 20,
    borderBottomRightRadius: 0,
    borderBottomLeftRadius: 20,
  },
  card: {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 16,
    borderBottomRightRadius: 0,
    borderBottomLeftRadius: 16,
  },
  button: {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 12,
    borderBottomRightRadius: 0,
    borderBottomLeftRadius: 12,
  },
  tile: {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 10,
    borderBottomRightRadius: 0,
    borderBottomLeftRadius: 10,
  },
  badge: {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 6,
    borderBottomRightRadius: 0,
    borderBottomLeftRadius: 6,
  },
  cornerBadge: {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
    borderBottomLeftRadius: 14,
  },
};

export const LAYOUT = {
  maxContentWidth: 1080,
  maxRaceWidth: 1280,
  maxNarrowWidth: 560,
  tabletBreakpoint: 720,
  desktopBreakpoint: 1024,
};

export function getInkForColor(hex) {
  if (!hex) return COLORS.ink;
  const normalized = hex.toUpperCase();
  if (
    normalized === COLORS.red ||
    normalized === COLORS.purple ||
    normalized === COLORS.purpleBright ||
    normalized === '#FF3B30' ||
    normalized === '#8B2D7A'
  ) {
    return COLORS.white;
  }
  return COLORS.ink;
}

export function injectWebFlandersStyles() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;

  if (!document.getElementById('flcs-google-fonts')) {
    const link = document.createElement('link');
    link.id = 'flcs-google-fonts';
    link.rel = 'stylesheet';
    link.href =
      'https://fonts.googleapis.com/css2?family=Archivo:ital,wght@0,400;0,600;0,700;0,800;0,900;1,700;1,900&family=JetBrains+Mono:wght@600;700;800&family=Silkscreen:wght@400;700&display=swap';
    document.head.appendChild(link);
  }

  if (!document.getElementById('flcs-base-css')) {
    const style = document.createElement('style');
    style.id = 'flcs-base-css';
    style.textContent = `
      html, body, #root {
        background-color: #0A0A0A !important;
        color: #F5F5F5;
        font-family: 'Archivo', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif;
        -webkit-font-smoothing: antialiased;
        -moz-osx-font-smoothing: grayscale;
        margin: 0;
        padding: 0;
        height: 100%;
        height: 100dvh;
        overscroll-behavior: none;
        touch-action: manipulation;
      }
      body {
        padding-left: env(safe-area-inset-left);
        padding-right: env(safe-area-inset-right);
      }
      * {
        box-sizing: border-box;
        -webkit-tap-highlight-color: transparent;
      }
      [role="button"], button, a {
        cursor: pointer;
        user-select: none;
        -webkit-user-select: none;
        touch-action: manipulation;
      }
      [aria-disabled="true"], button:disabled {
        cursor: not-allowed;
      }
      input, textarea {
        user-select: text;
        -webkit-user-select: text;
      }
      input:focus {
        outline: none;
        border-color: #F7E300 !important;
      }
      [role="button"]:focus-visible, button:focus-visible, a:focus-visible {
        outline: 2px solid #F7E300;
        outline-offset: 2px;
      }
      @media (hover: hover) and (pointer: fine) {
        [role="button"]:not([aria-disabled="true"]):hover {
          filter: brightness(1.06);
        }
      }
      ::-webkit-scrollbar {
        width: 7px;
        height: 7px;
      }
      ::-webkit-scrollbar-track {
        background: #0A0A0A;
      }
      ::-webkit-scrollbar-thumb {
        background: #2A2A2A;
      }
      ::-webkit-scrollbar-thumb:hover {
        background: #F7E300;
      }
    `;
    document.head.appendChild(style);
  }
}
