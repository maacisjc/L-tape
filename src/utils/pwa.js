// src/utils/pwa.js
// Manages PWA Service Worker registration, standalone detection, and install prompt on Web.
import { useEffect, useState, useCallback } from 'react';
import { Platform } from 'react-native';

let swRegistered = false;

export function registerPwaServiceWorker() {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || swRegistered) return;
  if (!('serviceWorker' in navigator)) return;

  // Register only on HTTPS or localhost (secure contexts)
  const isSecureContext =
    window.isSecureContext ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';
  if (!isSecureContext) return;

  swRegistered = true;
  const doRegister = () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch(() => {
        // Non-blocking: dev server or restricted browsers may not serve /sw.js
      });
  };

  if (document.readyState === 'complete') {
    doRegister();
  } else {
    window.addEventListener('load', doRegister, { once: true });
  }
}

export function isRunningStandalone() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return true;
  const mq = window.matchMedia?.('(display-mode: standalone)')?.matches;
  const iosStandalone = Boolean(window.navigator?.standalone);
  return Boolean(mq || iosStandalone);
}

export function isIosSafariBrowser() {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isWebkit = /WebKit/i.test(ua);
  const isCriOS = /CriOS|FxiOS|EdgiOS/i.test(ua);
  return isIos && isWebkit && !isCriOS;
}

/**
 * Hook for native-like PWA installation on Desktop (Chrome/Edge), Android, and iOS Safari.
 */
export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [installed, setInstalled] = useState(() => isRunningStandalone());
  const [isIosSafari] = useState(() => isIosSafariBrowser());

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;

    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    const handleAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return false;
    try {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      if (choice?.outcome === 'accepted') {
        setInstalled(true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [deferredPrompt]);

  return {
    canInstallNative: Boolean(deferredPrompt) && !installed,
    showIosInstallHint: isIosSafari && !installed,
    isInstalled: installed,
    promptInstall,
  };
}
