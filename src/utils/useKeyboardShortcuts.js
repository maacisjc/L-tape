// src/utils/useKeyboardShortcuts.js
// Native desktop keyboard navigation & shortcuts on Web (ignored while typing in text inputs).
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

function isEditableTarget(target) {
  if (!target) return false;
  const tag = (target.tagName || '').toUpperCase();
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    Boolean(target.isContentEditable)
  );
}

export function useKeyboardShortcuts(handler, enabled = true, { allowModifiers = false } = {}) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled || Platform.OS !== 'web' || typeof window === 'undefined') {
      return undefined;
    }

    const onKeyDown = (event) => {
      if (!allowModifiers && (event.metaKey || event.ctrlKey || event.altKey)) return;
      if (isEditableTarget(event.target)) return;
      handlerRef.current?.(event);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, allowModifiers]);
}
