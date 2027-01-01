// src/utils/playerAuthLogic.js
// Pure ESM helpers for optional player authentication, profile verification,
// safe OAuth metadata handling, and URL cleanup.
// IMPORTANT: Zero React Native, Expo, AsyncStorage, or Supabase imports.
import { sanitizePlayerName, sanitizePhotoUri } from './security.js';
import { normalizeProfileName } from './scoreboardLogic.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const OAUTH_QUERY_PARAMS = ['code', 'state', 'error', 'error_code', 'error_description'];

/**
 * Checks whether a value is a valid RFC-4122 UUID string.
 */
export function isValidUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

/**
 * Returns true if the given profile is bound to a verified Supabase Auth user.
 */
export function isProfileVerified(profile) {
  return Boolean(profile && typeof profile === 'object' && isValidUuid(profile.user_id));
}

/**
 * Determines whether the current actor may edit (rename / change avatar of) a profile.
 * - Admin may edit any profile.
 * - Guest profiles (user_id IS NULL) remain editable by guests or signed-in users.
 * - Verified profiles may only be edited by their owner (or an admin).
 */
export function canUserEditProfile(profile, currentUserId = null, isAdmin = false) {
  if (isAdmin) return true;
  if (!isProfileVerified(profile)) return true;
  if (!currentUserId || typeof currentUserId !== 'string') return false;
  return profile.user_id.trim().toLowerCase() === currentUserId.trim().toLowerCase();
}

/**
 * Extracts a safe suggested rider name from Supabase Auth user metadata / email.
 * NEVER reads avatar_url or picture (external OAuth URLs are blocked by CSP & DB CHECK).
 */
export function extractOAuthSuggestedName(user) {
  if (!user || typeof user !== 'object') return '';
  const meta = user.user_metadata && typeof user.user_metadata === 'object'
    ? user.user_metadata
    : {};

  const candidates = [
    meta.full_name,
    meta.name,
    meta.preferred_username,
    meta.user_name,
  ];

  for (const raw of candidates) {
    if (typeof raw === 'string') {
      const cleaned = sanitizePlayerName(raw);
      if (cleaned) return cleaned;
    }
  }

  if (typeof user.email === 'string' && user.email.includes('@')) {
    const localPart = user.email.split('@')[0].replace(/[._+-]+/g, ' ');
    return sanitizePlayerName(localPart);
  }

  return '';
}

/**
 * Sanitizes any candidate avatar URI from auth flows.
 * Rejects external URLs such as https://lh3.googleusercontent.com/...
 * Only accepts safe local raster URIs or Supabase Storage bucket `avatars` URLs.
 */
export function sanitizeOAuthAvatar(candidateUrl) {
  if (!candidateUrl || typeof candidateUrl !== 'string') return null;
  return sanitizePhotoUri(candidateUrl);
}

/**
 * Finds the profile currently linked to the given Supabase Auth user ID.
 */
export function resolveLinkedProfile(profiles = [], userId = null) {
  if (!isValidUuid(userId) || !Array.isArray(profiles)) return null;
  const target = userId.trim().toLowerCase();
  return (
    profiles.find(
      (p) => isValidUuid(p?.user_id) && p.user_id.trim().toLowerCase() === target
    ) || null
  );
}

/**
 * Returns unclaimed (guest) profiles matching an optional search query,
 * promoting an exact match on suggestedName to the top.
 */
export function getClaimableProfiles(profiles = [], query = '', suggestedName = '') {
  if (!Array.isArray(profiles)) return [];
  const normQuery = normalizeProfileName(query);
  const normSuggested = normalizeProfileName(suggestedName);

  const filtered = profiles.filter((p) => {
    if (!p || typeof p !== 'object' || isProfileVerified(p)) return false;
    if (!normQuery) return true;
    const normName = normalizeProfileName(p.normalized_name || p.name || '');
    return normName.includes(normQuery);
  });

  return [...filtered].sort((a, b) => {
    const normA = normalizeProfileName(a.normalized_name || a.name || '');
    const normB = normalizeProfileName(b.normalized_name || b.name || '');
    const exactA = Boolean(normSuggested && normA === normSuggested);
    const exactB = Boolean(normSuggested && normB === normSuggested);
    if (exactA && !exactB) return -1;
    if (!exactA && exactB) return 1;
    return String(a.name || '').localeCompare(String(b.name || ''), 'fr', {
      sensitivity: 'base',
    });
  });
}

/**
 * Resolves account-linking state from the loaded profiles list and active Auth user.
 * Always keeps suggestedAvatar === null so external OAuth images are never copied.
 */
export function resolveProfileForAccount({ profiles = [], user = null } = {}) {
  const safeProfiles = Array.isArray(profiles) ? profiles : [];
  const userId = user?.id || null;
  const linkedProfile = resolveLinkedProfile(safeProfiles, userId);
  const suggestedName = extractOAuthSuggestedName(user);
  const claimableProfiles = getClaimableProfiles(safeProfiles, '', suggestedName);
  const normSuggested = normalizeProfileName(suggestedName);
  const matchingUnclaimedProfile = normSuggested
    ? claimableProfiles.find(
        (p) => normalizeProfileName(p.normalized_name || p.name || '') === normSuggested
      ) || null
    : null;

  return {
    linkedProfile,
    suggestedName,
    suggestedAvatar: null,
    matchingUnclaimedProfile,
    claimableProfiles,
  };
}

/**
 * Keeps only digits (max 6) for email OTP input.
 */
export function normalizeOtpCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\D/g, '').slice(0, 6);
}

/**
 * Returns true if the OTP code is exactly 6 digits.
 */
export function isValidOtpCode(code) {
  return typeof code === 'string' && /^\d{6}$/.test(code);
}

/**
 * Basic email validation before calling signInWithOtp.
 */
export function isValidEmail(raw) {
  if (typeof raw !== 'string') return false;
  const clean = raw.trim().toLowerCase();
  return clean.length >= 5 && clean.length <= 160 && EMAIL_RE.test(clean);
}

/**
 * Strips Supabase OAuth PKCE callback query parameters from a URL string
 * while preserving pathname, unrelated query parameters, and hash.
 */
export function stripOAuthParamsFromUrl(href) {
  if (typeof href !== 'string' || !href) return '';
  try {
    const url = new URL(href);
    let changed = false;
    for (const param of OAUTH_QUERY_PARAMS) {
      if (url.searchParams.has(param)) {
        url.searchParams.delete(param);
        changed = true;
      }
    }
    return changed ? url.toString() : href;
  } catch {
    return href;
  }
}

/**
 * Builds an OAuth PKCE redirectTo URL that preserves origin, pathname, and
 * non-OAuth query parameters (such as /join/:raceUid?pin=XXXX), while stripping
 * any stale OAuth callback params (code, state, error, ...).
 */
export function buildOAuthRedirectUrl(href) {
  if (typeof href !== 'string' || !href) return '';
  try {
    const cleaned = stripOAuthParamsFromUrl(href);
    const url = new URL(cleaned);
    return `${url.origin}${url.pathname}${url.search}`;
  } catch {
    return '';
  }
}
