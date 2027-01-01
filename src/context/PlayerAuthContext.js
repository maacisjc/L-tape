// src/context/PlayerAuthContext.js
// Global optional player authentication context (Google OAuth PKCE + Email OTP + Guest).
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import { Platform } from 'react-native';
import { supabase, isSupabaseConfigured } from '../utils/supabaseClient';
import {
  fetchMyLinkedProfile,
  checkUserIsAdmin,
} from '../utils/playerAuthService';
import { stripOAuthParamsFromUrl } from '../utils/playerAuthLogic';

const PlayerAuthContext = createContext(null);

function isAdminPath() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  return (window.location?.pathname || '').toLowerCase().startsWith('/admin');
}

export function PlayerAuthProvider({ children }) {
  const cloudEnabled = isSupabaseConfigured();

  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [linkedProfile, setLinkedProfile] = useState(null);
  const [authLoading, setAuthLoading] = useState(cloudEnabled);
  const [modalVisible, setModalVisible] = useState(false);
  const [oauthError, setOauthError] = useState(null);
  const [profilesVersion, setProfilesVersion] = useState(0);

  const hadOAuthCallbackRef = useRef(false);
  const urlCleanedRef = useRef(false);
  const autoOpenedRef = useRef(false);

  const cleanOAuthUrlIfNeeded = useCallback(() => {
    if (urlCleanedRef.current) return;
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.history?.replaceState) {
      return;
    }
    const href = window.location.href;
    const cleaned = stripOAuthParamsFromUrl(href);
    if (cleaned && cleaned !== href) {
      try {
        window.history.replaceState({}, document.title || "L'Étape", cleaned);
      } catch {
        // Ignore history API restrictions
      }
    }
    urlCleanedRef.current = true;
  }, []);

  const refreshLinkedProfile = useCallback(async (userIdOverride = undefined) => {
    const targetId = userIdOverride !== undefined ? userIdOverride : user?.id;
    if (!targetId || !cloudEnabled) {
      setLinkedProfile(null);
      return null;
    }
    const { profile } = await fetchMyLinkedProfile(targetId);
    setLinkedProfile(profile || null);
    return profile || null;
  }, [user?.id, cloudEnabled]);

  const notifyProfilesChanged = useCallback(() => {
    setProfilesVersion((v) => v + 1);
  }, []);

  const openAccountModal = useCallback(() => {
    setModalVisible(true);
  }, []);

  const closeAccountModal = useCallback(() => {
    setModalVisible(false);
    setOauthError(null);
  }, []);

  const hydrateUserState = useCallback(async (nextSession, { isFromCallback = false } = {}) => {
    const nextUser = nextSession?.user || null;
    setSession(nextSession || null);
    setUser(nextUser);

    if (!nextUser) {
      setIsAdmin(false);
      setLinkedProfile(null);
      setAuthLoading(false);
      return;
    }

    const [adminFlag, linkedRes] = await Promise.all([
      checkUserIsAdmin(nextUser),
      fetchMyLinkedProfile(nextUser.id),
    ]);

    const profile = linkedRes?.profile || null;
    setIsAdmin(adminFlag);
    setLinkedProfile(profile);
    setAuthLoading(false);

    // Auto-open the linking modal ONLY after a real OAuth return when no profile is linked yet
    if (
      (isFromCallback || hadOAuthCallbackRef.current) &&
      !autoOpenedRef.current &&
      !profile &&
      !isAdminPath()
    ) {
      autoOpenedRef.current = true;
      hadOAuthCallbackRef.current = false;
      setModalVisible(true);
    }
  }, []);

  useEffect(() => {
    if (!cloudEnabled || !supabase) {
      setAuthLoading(false);
      return undefined;
    }

    let mounted = true;
    let initialError = null;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search || '');
        const hasCode = params.has('code');
        const errDesc = params.get('error_description') || params.get('error');
        if (hasCode) {
          hadOAuthCallbackRef.current = true;
        }
        if (errDesc) {
          hadOAuthCallbackRef.current = true;
          initialError = decodeURIComponent(errDesc.replace(/\+/g, ' '));
          setOauthError(initialError);
        }
      } catch {
        // Ignore malformed URLs
      }
    }

    supabase.auth
      .getSession()
      .then(async ({ data, error }) => {
        if (!mounted) return;
        if (error && !initialError) {
          setOauthError(error.message || 'Erreur lors de la connexion.');
        }
        await hydrateUserState(data?.session || null, {
          isFromCallback: hadOAuthCallbackRef.current,
        });
        if (initialError && !isAdminPath() && !autoOpenedRef.current) {
          autoOpenedRef.current = true;
          setModalVisible(true);
        }
        if (hadOAuthCallbackRef.current || initialError) {
          cleanOAuthUrlIfNeeded();
        }
      })
      .catch(() => {
        if (mounted) setAuthLoading(false);
      });

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        if (!mounted) return;
        if (event === 'SIGNED_IN') {
          cleanOAuthUrlIfNeeded();
          hydrateUserState(nextSession, {
            isFromCallback: hadOAuthCallbackRef.current,
          });
        } else if (event === 'SIGNED_OUT') {
          setSession(null);
          setUser(null);
          setIsAdmin(false);
          setLinkedProfile(null);
          setAuthLoading(false);
        } else if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
          setSession(nextSession || null);
          setUser(nextSession?.user || null);
        }
      }
    );

    return () => {
      mounted = false;
      authListener?.subscription?.unsubscribe?.();
    };
  }, [cloudEnabled, hydrateUserState, cleanOAuthUrlIfNeeded]);

  const value = {
    cloudEnabled,
    session,
    user,
    isAdmin,
    linkedProfile,
    setLinkedProfile,
    authLoading,
    modalVisible,
    oauthError,
    setOauthError,
    profilesVersion,
    openAccountModal,
    closeAccountModal,
    refreshLinkedProfile,
    notifyProfilesChanged,
  };

  return (
    <PlayerAuthContext.Provider value={value}>
      {children}
    </PlayerAuthContext.Provider>
  );
}

export function usePlayerAuth() {
  const ctx = useContext(PlayerAuthContext);
  if (!ctx) {
    return {
      cloudEnabled: false,
      session: null,
      user: null,
      isAdmin: false,
      linkedProfile: null,
      setLinkedProfile: () => {},
      authLoading: false,
      modalVisible: false,
      oauthError: null,
      setOauthError: () => {},
      profilesVersion: 0,
      openAccountModal: () => {},
      closeAccountModal: () => {},
      refreshLinkedProfile: async () => null,
      notifyProfilesChanged: () => {},
    };
  }
  return ctx;
}
