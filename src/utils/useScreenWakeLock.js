// src/utils/useScreenWakeLock.js
// Keeps the screen awake on Web (mobile Safari/Chrome, tablets, desktop) using the Screen Wake Lock API.
import { useEffect } from 'react';
import { Platform } from 'react-native';

export function useScreenWakeLock(active = true) {
  useEffect(() => {
    if (!active || Platform.OS !== 'web' || typeof navigator === 'undefined') {
      return undefined;
    }
    if (!('wakeLock' in navigator) || typeof navigator.wakeLock?.request !== 'function') {
      return undefined;
    }

    let sentinel = null;
    let disposed = false;

    const acquire = async () => {
      if (disposed || document.visibilityState !== 'visible') return;
      try {
        sentinel = await navigator.wakeLock.request('screen');
        sentinel.addEventListener('release', () => {
          sentinel = null;
        });
      } catch {
        // Silently ignore (e.g., low battery mode or tab not yet interacted with)
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !sentinel) {
        acquire();
      }
    };

    acquire();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (sentinel) {
        sentinel.release().catch(() => {});
        sentinel = null;
      }
    };
  }, [active]);
}
