// src/utils/playerAuthService.js
// Optional passwordless player authentication (Google OAuth PKCE + 6-digit Email OTP)
// and verified rider profile linking/claiming/unlinking.
import { Platform } from 'react-native';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { sanitizePlayerName, sanitizePhotoUri, sanitizeProfileId } from './security';
import { normalizeProfileName } from './scoreboardLogic';
import {
  isValidEmail,
  isValidOtpCode,
  normalizeOtpCode,
  sanitizeOAuthAvatar,
  buildOAuthRedirectUrl,
} from './playerAuthLogic';
import { uploadAvatarFromUri } from './supabaseService';

function normalizeProfileRow(row) {
  if (!row) return null;
  return {
    ...row,
    name: sanitizePlayerName(row.name) || 'Coureur',
    normalized_name: row.normalized_name || normalizeProfileName(row.name),
    avatar_url: sanitizePhotoUri(row.avatar_url),
    user_id: row.user_id || null,
  };
}

/**
 * Checks whether an authenticated user has Admin rights.
 */
export async function checkUserIsAdmin(user) {
  if (!user || !supabase) return false;
  if (user.app_metadata?.role === 'admin') return true;
  try {
    const { data, error } = await supabase
      .from('admin_users')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) return false;
    return Boolean(data?.user_id);
  } catch {
    return false;
  }
}

/**
 * Starts Google OAuth PKCE full-page redirect on Web (no external scripts / CSP safe).
 */
export async function signInWithGoogleOAuth() {
  if (!isSupabaseConfigured() || !supabase) {
    return { ok: false, error: 'Supabase non configuré.' };
  }
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.location?.origin) {
    return {
      ok: false,
      error:
        'La connexion Google directe est disponible sur Web. Utilise le code par email (6 chiffres) sur cet appareil.',
    };
  }

  try {
    const currentHref = `${window.location.origin}${window.location.pathname || '/'}${window.location.search || ''}`;
    const redirectTo = buildOAuthRedirectUrl(currentHref) || window.location.origin;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
      },
    });
    if (error) throw error;
    return { ok: true, error: null };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Impossible de lancer la connexion Google.',
    };
  }
}

/**
 * Sends a 6-digit passwordless OTP code to the player's email.
 */
export async function sendEmailOtp(email) {
  if (!isSupabaseConfigured() || !supabase) {
    return { ok: false, error: 'Supabase non configuré.' };
  }
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!isValidEmail(cleanEmail)) {
    return { ok: false, error: 'Adresse email invalide.' };
  }

  try {
    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: true,
      },
    });
    if (error) throw error;
    return { ok: true, email: cleanEmail, error: null };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || "Impossible d'envoyer le code email.",
    };
  }
}

/**
 * Verifies a 6-digit email OTP code and establishes a Supabase Auth session.
 */
export async function verifyEmailOtp(email, code) {
  if (!isSupabaseConfigured() || !supabase) {
    return { session: null, user: null, error: 'Supabase non configuré.' };
  }
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanCode = normalizeOtpCode(code);
  if (!isValidEmail(cleanEmail)) {
    return { session: null, user: null, error: 'Adresse email invalide.' };
  }
  if (!isValidOtpCode(cleanCode)) {
    return { session: null, user: null, error: 'Entre les 6 chiffres du code reçu par email.' };
  }

  try {
    const { data, error } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanCode,
      type: 'email',
    });
    if (error) throw error;
    return {
      session: data?.session || null,
      user: data?.user || data?.session?.user || null,
      error: null,
    };
  } catch (err) {
    const msg = err?.message || 'Code invalide ou expiré.';
    return {
      session: null,
      user: null,
      error: /expired|invalid/i.test(msg) ? 'Code invalide ou expiré. Demande un nouveau code.' : msg,
    };
  }
}

/**
 * Signs out the current player session.
 */
export async function signOutPlayer() {
  if (!supabase) return { ok: true };
  try {
    await supabase.auth.signOut();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Erreur lors de la déconnexion.' };
  }
}

/**
 * Fetches the profile linked to the given Supabase Auth user ID, if any.
 */
export async function fetchMyLinkedProfile(userId) {
  if (!isSupabaseConfigured() || !supabase || !userId) {
    return { profile: null, error: null };
  }
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    return { profile: normalizeProfileRow(data), error: null };
  } catch (err) {
    return { profile: null, error: err?.message || 'Impossible de charger ton profil vérifié.' };
  }
}

/**
 * Claims an existing unclaimed (guest) profile for the authenticated user.
 */
export async function claimExistingProfile({ profileId, userId }) {
  if (!isSupabaseConfigured() || !supabase) {
    return { profile: null, error: 'Supabase non configuré.' };
  }
  const safeId = sanitizeProfileId(profileId);
  if (!safeId || !userId) {
    return { profile: null, error: 'Paramètres de liaison invalides.' };
  }

  try {
    const { data, error } = await supabase
      .from('profiles')
      .update({ user_id: userId })
      .eq('id', safeId)
      .is('user_id', null)
      .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
      .maybeSingle();

    if (error) {
      if (error.code === '23505') {
        return {
          profile: null,
          error: 'Ton compte est déjà lié à un autre profil coureur. Dissocie-le d\'abord.',
        };
      }
      if (error.code === '42501') {
        return {
          profile: null,
          error: 'Action refusée : vérifie que tu es bien connecté.',
        };
      }
      throw error;
    }

    if (!data) {
      return {
        profile: null,
        error: 'Ce profil est déjà revendiqué par un autre compte.',
      };
    }

    return { profile: normalizeProfileRow(data), error: null };
  } catch (err) {
    return {
      profile: null,
      error: err?.message || 'Impossible de revendiquer ce profil.',
    };
  }
}

/**
 * Creates a brand-new verified rider profile owned by the authenticated user.
 * External OAuth avatar URLs are strictly rejected (only local upload to bucket `avatars`).
 */
export async function createVerifiedProfile({ name, photoUri = null, userId }) {
  if (!isSupabaseConfigured() || !supabase) {
    return { profile: null, error: 'Supabase non configuré.' };
  }
  const cleanedName = sanitizePlayerName(name);
  if (!cleanedName || !userId) {
    return { profile: null, error: 'Nom de coureur invalide.' };
  }

  try {
    const norm = normalizeProfileName(cleanedName);
    const { data: existing, error: lookupError } = await supabase
      .from('profiles')
      .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
      .eq('normalized_name', norm)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (existing) {
      return {
        profile: null,
        conflict: true,
        existingProfile: normalizeProfileRow(existing),
        error: existing.user_id
          ? 'Ce pseudo est déjà réservé par un profil vérifié.'
          : `« ${existing.name} » existe déjà. Tu peux le revendiquer ci-dessous.`,
      };
    }

    const safeLocalPhoto = sanitizeOAuthAvatar(photoUri);
    const uploadedAvatarUrl = safeLocalPhoto
      ? await uploadAvatarFromUri(safeLocalPhoto, cleanedName)
      : null;

    const { data, error } = await supabase
      .from('profiles')
      .insert({
        name: cleanedName,
        avatar_url: uploadedAvatarUrl,
        user_id: userId,
      })
      .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
      .single();

    if (error) {
      if (error.code === '23505') {
        const { data: collided } = await supabase
          .from('profiles')
          .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
          .eq('normalized_name', norm)
          .maybeSingle();
        return {
          profile: null,
          conflict: true,
          existingProfile: normalizeProfileRow(collided),
          error: collided?.user_id
            ? 'Ce pseudo est déjà réservé ou ton compte a déjà un profil lié.'
            : 'Ce pseudo existe déjà. Tu peux le revendiquer.',
        };
      }
      throw error;
    }

    return { profile: normalizeProfileRow(data), conflict: false, error: null };
  } catch (err) {
    return {
      profile: null,
      conflict: false,
      error: err?.message || 'Impossible de créer le profil vérifié.',
    };
  }
}

/**
 * Unlinks the authenticated user from their own verified profile (user_id -> NULL).
 */
export async function unlinkOwnProfile({ profileId, userId }) {
  if (!isSupabaseConfigured() || !supabase) {
    return { ok: false, error: 'Supabase non configuré.' };
  }
  const safeId = sanitizeProfileId(profileId);
  if (!safeId || !userId) {
    return { ok: false, error: 'Paramètres invalides.' };
  }

  try {
    const { data, error } = await supabase
      .from('profiles')
      .update({ user_id: null })
      .eq('id', safeId)
      .eq('user_id', userId)
      .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return { ok: false, error: 'Profil introuvable ou non rattaché à ce compte.' };
    }
    return { ok: true, profile: normalizeProfileRow(data), error: null };
  } catch (err) {
    return { ok: false, error: err?.message || 'Impossible de dissocier ce profil.' };
  }
}
