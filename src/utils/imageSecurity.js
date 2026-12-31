// src/utils/imageSecurity.js
// Safe portrait processing: validates image types, resizes to a square 256x256 avatar,
// strips EXIF metadata (GPS/camera info) via canvas re-encoding on Web, and enforces URI allowlists.
import { Platform } from 'react-native';
import { isSafeImageUri, sanitizePhotoUri } from './security';

const ALLOWED_WEB_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_WEB_FILE_BYTES = 10 * 1024 * 1024; // 10 MB input limit
const AVATAR_SIZE = 256;
const JPEG_QUALITY = 0.78;

function drawCenterSquareToDataUrl(imgSource, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const side = Math.min(width, height);
  const sx = Math.max(0, (width - side) / 2);
  const sy = Math.max(0, (height - side) / 2);

  ctx.fillStyle = '#0A0A0A';
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  ctx.drawImage(imgSource, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

  // Re-encoding via canvas strips EXIF (GPS, timestamps, camera model) & any polyglot payload
  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  return isSafeImageUri(dataUrl) ? dataUrl : null;
}

/**
 * Re-encodes any browser image URI (blob: or data:) into a compact, EXIF-free JPEG data URI.
 */
export async function sanitizePickedImageUri(uri) {
  if (!uri || typeof uri !== 'string') return null;

  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    return sanitizePhotoUri(uri);
  }

  // Only allow safe local URIs before loading into an offscreen Image
  if (!isSafeImageUri(uri)) {
    return null;
  }

  return new Promise((resolve) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        resolve(drawCenterSquareToDataUrl(img, w, h));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = uri;
  });
}

/**
 * Opens a secure native browser file picker (supports mobile camera capture & desktop file dialog).
 * Returns a clean EXIF-stripped JPEG data URL or null if cancelled/invalid.
 */
export function pickWebPortraitFile({ capture = false } = {}) {
  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    return Promise.resolve({ uri: null, error: null });
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp';
    if (capture) {
      input.setAttribute('capture', 'user');
    }
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (input.parentNode) input.parentNode.removeChild(input);
      resolve(result);
    };

    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        finish({ uri: null, error: null });
        return;
      }

      if (file.type && !ALLOWED_WEB_MIME_TYPES.has(file.type.toLowerCase())) {
        finish({ uri: null, error: 'Format non supporté (JPG, PNG ou WebP uniquement).' });
        return;
      }

      if (file.size > MAX_WEB_FILE_BYTES) {
        finish({ uri: null, error: 'Image trop volumineuse (max 10 Mo).' });
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      try {
        const sanitized = await sanitizePickedImageUri(objectUrl);
        if (!sanitized) {
          finish({ uri: null, error: "Impossible de traiter cette image." });
        } else {
          finish({ uri: sanitized, error: null });
        }
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };

    input.oncancel = () => finish({ uri: null, error: null });

    document.body.appendChild(input);
    input.click();
  });
}
