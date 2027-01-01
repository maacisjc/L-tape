// src/utils/supabaseService.js
import {
  supabase,
  AVATARS_BUCKET,
  AVATARS_PUBLIC_PREFIX,
  isSupabaseConfigured,
} from './supabaseClient';
import {
  sanitizePlayerName,
  sanitizePhotoUri,
  sanitizeProfileId,
  generateSecureId,
} from './security';
import {
  buildRaceResultRows,
  normalizeProfileName,
  persistRaceIdempotently,
} from './scoreboardLogic';
import { canUserEditProfile } from './playerAuthLogic';
import { saveCachedProfiles, loadCachedProfiles } from './storage';

const DATA_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

/**
 * Pure base64 -> Uint8Array decoder (works under strict CSP without fetch('data:...')).
 */
function base64ToUint8Array(base64) {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < alphabet.length; i++) {
    lookup[alphabet.charCodeAt(i)] = i;
  }
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;
  const outLen = Math.floor((clean.length * 3) / 4) - padding;
  const bytes = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = lookup[clean.charCodeAt(i)];
    const b = lookup[clean.charCodeAt(i + 1)];
    const c = lookup[clean.charCodeAt(i + 2)];
    const d = lookup[clean.charCodeAt(i + 3)];
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (p < outLen) bytes[p++] = (triple >> 16) & 0xff;
    if (p < outLen) bytes[p++] = (triple >> 8) & 0xff;
    if (p < outLen) bytes[p++] = triple & 0xff;
  }
  return bytes;
}

function extFromMime(mime) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

function isSupabaseAvatarUrl(uri) {
  return Boolean(
    typeof uri === 'string' &&
      AVATARS_PUBLIC_PREFIX &&
      uri.startsWith(AVATARS_PUBLIC_PREFIX)
  );
}

/**
 * Uploads a local avatar URI (data: or native file://) to Supabase Storage `avatars` bucket.
 * Returns the public URL, or the original Supabase URL if already hosted, or null on failure.
 */
export async function uploadAvatarFromUri(uri, nameHint = 'rider') {
  if (!uri || !isSupabaseConfigured() || !supabase) return null;

  const trimmed = uri.trim();
  if (isSupabaseAvatarUrl(trimmed)) {
    return trimmed;
  }

  try {
    let bytes = null;
    let contentType = 'image/jpeg';

    const dataMatch = trimmed.match(DATA_IMAGE_RE);
    if (dataMatch) {
      const subtype = dataMatch[1] === 'jpg' ? 'jpeg' : dataMatch[1];
      contentType = `image/${subtype}`;
      bytes = base64ToUint8Array(dataMatch[2]);
    } else if (/^(file|content|ph|assets-library):\/\//i.test(trimmed)) {
      const response = await fetch(trimmed);
      const blob = await response.blob();
      if (blob.type && /^image\/(jpeg|png|webp)$/i.test(blob.type)) {
        contentType = blob.type.toLowerCase();
      }
      const buffer = await blob.arrayBuffer();
      bytes = new Uint8Array(buffer);
    } else {
      return null;
    }

    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > 524288) {
      return null;
    }

    const safeSlug = (sanitizePlayerName(nameHint) || 'rider')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 18) || 'rider';
    const ext = extFromMime(contentType);
    const filePath = `${safeSlug}-${generateSecureId('av')}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from(AVATARS_BUCKET)
      .upload(filePath, bytes, {
        contentType,
        cacheControl: '3600',
        upsert: true,
      });

    if (uploadError) {
      console.warn('uploadAvatarFromUri failed:', uploadError.message);
      return null;
    }

    const { data } = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(filePath);
    return sanitizePhotoUri(data?.publicUrl || null);
  } catch (err) {
    console.warn('uploadAvatarFromUri exception:', err);
    return null;
  }
}

/**
 * Fetches all registered player profiles from Supabase (with local cache fallback).
 */
export async function fetchProfiles() {
  if (!isSupabaseConfigured() || !supabase) {
    const cached = await loadCachedProfiles();
    return { profiles: cached, fromCache: true, error: null };
  }

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
      .order('updated_at', { ascending: false })
      .order('name', { ascending: true });

    if (error) throw error;

    const clean = (data || []).map((p) => ({
      id: p.id,
      name: sanitizePlayerName(p.name) || 'Coureur',
      normalized_name: p.normalized_name || normalizeProfileName(p.name),
      avatar_url: sanitizePhotoUri(p.avatar_url),
      user_id: p.user_id || null,
      created_at: p.created_at,
      updated_at: p.updated_at,
    }));

    await saveCachedProfiles(clean);
    return { profiles: clean, fromCache: false, error: null };
  } catch (err) {
    console.warn('fetchProfiles failed:', err);
    const cached = await loadCachedProfiles();
    return {
      profiles: cached,
      fromCache: true,
      error: err?.message || 'Impossible de charger les profils.',
    };
  }
}

/**
 * Creates a new reusable profile in Supabase.
 * Detects name conflicts (case-insensitive) and returns the existing profile so UI can offer reuse.
 */
export async function createProfile({ name, photoUri }) {
  const cleaned = sanitizePlayerName(name);
  if (!cleaned) return { profile: null, error: 'Nom invalide.' };

  if (!isSupabaseConfigured() || !supabase) {
    return { profile: null, offline: true, error: null };
  }

  try {
    const normalized = normalizeProfileName(cleaned);
    const { data: existing, error: lookupError } = await supabase
      .from('profiles')
      .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
      .eq('normalized_name', normalized)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (existing) {
      return {
        profile: null,
        conflict: true,
        existingProfile: {
          ...existing,
          avatar_url: sanitizePhotoUri(existing.avatar_url),
          user_id: existing.user_id || null,
        },
        error: null,
      };
    }

    const avatarUrl = photoUri ? await uploadAvatarFromUri(photoUri, cleaned) : null;

    const { data, error } = await supabase
      .from('profiles')
      .insert({
        name: cleaned,
        avatar_url: avatarUrl,
      })
      .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
      .single();

    if (error) {
      if (error.code === '23505') {
        const { data: collided } = await supabase
          .from('profiles')
          .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
          .eq('normalized_name', normalized)
          .maybeSingle();
        return {
          profile: null,
          conflict: true,
          existingProfile: collided
            ? {
                ...collided,
                avatar_url: sanitizePhotoUri(collided.avatar_url),
                user_id: collided.user_id || null,
              }
            : null,
          error: null,
        };
      }
      throw error;
    }

    return {
      profile: {
        ...data,
        avatar_url: sanitizePhotoUri(data.avatar_url),
        user_id: data.user_id || null,
      },
      conflict: false,
      error: null,
    };
  } catch (err) {
    console.warn('createProfile failed:', err);
    return { profile: null, error: err?.message || 'Erreur lors de la création du profil.' };
  }
}

/**
 * Updates an existing profile (name and/or avatar) in Supabase.
 */
export async function updateProfile({ profileId, name, photoUri }) {
  const safeId = sanitizeProfileId(profileId);
  const cleaned = sanitizePlayerName(name);
  if (!safeId || !cleaned) return { profile: null, error: 'Paramètres invalides.' };

  if (!isSupabaseConfigured() || !supabase) {
    return { profile: null, offline: true, error: null };
  }

  try {
    let avatarUrl = null;
    if (photoUri) {
      avatarUrl = isSupabaseAvatarUrl(photoUri)
        ? photoUri.trim()
        : await uploadAvatarFromUri(photoUri, cleaned);
    }

    const { data, error } = await supabase
      .from('profiles')
      .update({
        name: cleaned,
        avatar_url: avatarUrl,
      })
      .eq('id', safeId)
      .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
      .maybeSingle();

    if (error) {
      if (error.code === '23505') {
        return {
          profile: null,
          conflict: true,
          error: 'Un autre coureur utilise déjà ce nom.',
        };
      }
      if (error.code === '42501') {
        return {
          profile: null,
          forbidden: true,
          error: 'Ce profil est vérifié et protégé par son propriétaire.',
        };
      }
      throw error;
    }

    if (!data) {
      return {
        profile: null,
        forbidden: true,
        error: 'Ce profil est vérifié et protégé par son propriétaire.',
      };
    }

    return {
      profile: {
        ...data,
        avatar_url: sanitizePhotoUri(data.avatar_url),
        user_id: data.user_id || null,
      },
      conflict: false,
      forbidden: false,
      error: null,
    };
  } catch (err) {
    console.warn('updateProfile failed:', err);
    return { profile: null, error: err?.message || 'Impossible de mettre à jour le profil.' };
  }
}

/**
 * Ensures each rider in a completed race is linked to a Supabase profile,
 * then saves the race and its results idempotently using client_race_uid.
 */
export async function saveCompletedRace({
  raceUid,
  stageId,
  stageTitle,
  durationSeconds = 0,
  ranking = [],
  eliminated = [],
  allPlayers = [],
  pointsByRank = null,
}) {
  if (!isSupabaseConfigured() || !supabase) {
    return { saved: false, offline: true, error: 'Supabase non configuré.' };
  }

  let effectivePoints = pointsByRank;
  if (!effectivePoints) {
    try {
      const { data: settingsRow } = await supabase
        .from('game_settings')
        .select('points_by_rank')
        .eq('id', 1)
        .maybeSingle();
      if (settingsRow?.points_by_rank) {
        effectivePoints = settingsRow.points_by_rank;
      }
    } catch {
      // Fallback to default POINTS_BY_RANK
    }
  }

  const rows = buildRaceResultRows({
    ranking,
    eliminated,
    allPlayers,
    pointsByRank: effectivePoints,
  });
  if (rows.length === 0) {
    return { saved: false, error: 'Aucun coureur à enregistrer.' };
  }

  const safeRaceUid = (raceUid || generateSecureId('race')).slice(0, 80);

  try {
    const findExistingRace = async () => {
      const { data, error } = await supabase
        .from('races')
        .select('id')
        .eq('client_race_uid', safeRaceUid)
        .maybeSingle();
      if (error) throw error;
      return data || null;
    };

    const countRaceResults = async (raceId) => {
      const { count, error } = await supabase
        .from('race_results')
        .select('id', { count: 'exact', head: true })
        .eq('race_id', raceId);
      if (error) throw error;
      return count || 0;
    };

    const resolveResultRows = async () => {
      // Determine active Auth session (optional) to respect verified-profile ownership
      let currentUserId = null;
      let isAdmin = false;
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const activeUser = sessionData?.session?.user || null;
        currentUserId = activeUser?.id || null;
        if (activeUser) {
          isAdmin = activeUser.app_metadata?.role === 'admin';
          if (!isAdmin) {
            const { data: adminRow } = await supabase
              .from('admin_users')
              .select('user_id')
              .eq('user_id', activeUser.id)
              .maybeSingle();
            isAdmin = Boolean(adminRow?.user_id);
          }
        }
      } catch {
        // Guest fallback
      }

      // Load existing profiles to link/match any rider without a profileId
      const { data: existingProfiles, error: profError } = await supabase
        .from('profiles')
        .select('id, name, normalized_name, avatar_url, user_id');

      if (profError) throw profError;

      const byId = new Map((existingProfiles || []).map((p) => [p.id, p]));
      const byNormName = new Map(
        (existingProfiles || []).map((p) => [
          p.normalized_name || normalizeProfileName(p.name),
          p,
        ])
      );

      const resolvedRows = [];
      const usedProfileIds = new Set();

      for (const row of rows) {
        let matched = row.profileId ? byId.get(row.profileId) : null;
        const norm = normalizeProfileName(row.playerName);

        if (!matched && norm) {
          matched = byNormName.get(norm) || null;
        }

        if (!matched) {
          const uploadedUrl = row.photo ? await uploadAvatarFromUri(row.photo, row.playerName) : null;
          const { data: created, error: createErr } = await supabase
            .from('profiles')
            .insert({
              name: row.playerName,
              avatar_url: uploadedUrl,
            })
            .select('id, name, normalized_name, avatar_url, user_id')
            .single();

          if (!createErr && created) {
            matched = created;
            byId.set(created.id, created);
            byNormName.set(created.normalized_name || norm, created);
          } else if (createErr?.code === '23505') {
            const { data: refetched } = await supabase
              .from('profiles')
              .select('id, name, normalized_name, avatar_url, user_id')
              .eq('normalized_name', norm)
              .maybeSingle();
            if (refetched) {
              matched = refetched;
              byId.set(refetched.id, refetched);
              byNormName.set(refetched.normalized_name || norm, refetched);
            }
          }
        } else if (
          !matched.avatar_url &&
          row.photo &&
          canUserEditProfile(matched, currentUserId, isAdmin)
        ) {
          const uploadedUrl = await uploadAvatarFromUri(row.photo, row.playerName);
          if (uploadedUrl) {
            const { data: updated } = await supabase
              .from('profiles')
              .update({ avatar_url: uploadedUrl })
              .eq('id', matched.id)
              .select('id, name, normalized_name, avatar_url, user_id')
              .maybeSingle();
            if (updated) matched = updated;
          }
        }

        // Avoid unique (race_id, profile_id) collision if two players somehow resolved to the same profile
        let finalProfileId = matched?.id ?? null;
        if (finalProfileId !== null && usedProfileIds.has(finalProfileId)) {
          finalProfileId = null;
        }
        if (finalProfileId !== null) {
          usedProfileIds.add(finalProfileId);
        }

        const safeAvatar =
          sanitizePhotoUri(matched?.avatar_url) ||
          (isSupabaseAvatarUrl(row.photo) ? row.photo : null);

        resolvedRows.push({
          profile_id: finalProfileId,
          player_name: row.playerName,
          avatar_url: safeAvatar,
          rank: row.rank,
          status: row.status,
          level_reached: row.levelReached,
          points: row.points,
        });
      }

      return resolvedRows;
    };

    const insertRace = async (resolvedRows) => {
      const { data: raceRow, error: raceError } = await supabase
        .from('races')
        .insert({
          client_race_uid: safeRaceUid,
          stage_id: stageId,
          stage_title: (stageTitle || stageId || "L'ÉTAPE").slice(0, 60),
          duration_seconds: Math.max(0, Math.min(604800, Math.floor(Number(durationSeconds) || 0))),
          player_count: Math.max(1, Math.min(14, resolvedRows.length)),
        })
        .select('id')
        .single();

      if (raceError) {
        if (raceError.code === '23505') {
          return { duplicate: true, raceId: null };
        }
        throw raceError;
      }

      return { duplicate: false, raceId: raceRow.id };
    };

    const insertRaceResults = async (raceId, resolvedRows) => {
      const resultsToInsert = resolvedRows.map((r) => ({
        ...r,
        race_id: raceId,
      }));
      const { error: resultsError } = await supabase
        .from('race_results')
        .insert(resultsToInsert);
      if (resultsError) throw resultsError;
    };

    return await persistRaceIdempotently({
      findExistingRace,
      countRaceResults,
      resolveResultRows,
      insertRace,
      insertRaceResults,
    });
  } catch (err) {
    console.warn('saveCompletedRace failed:', err);
    return {
      saved: false,
      alreadySaved: false,
      raceId: null,
      error: err?.message || "Impossible d'enregistrer les résultats.",
    };
  }
}

/**
 * Fetches profiles + completed races with nested race_results for the ScoreboardScreen.
 */
export async function fetchScoreboardData() {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      profiles: [],
      races: [],
      error: 'Base de données Supabase non configurée.',
    };
  }

  try {
    const [profilesRes, racesRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
        .order('name', { ascending: true }),
      supabase
        .from('races')
        .select(
          'id, stage_id, stage_title, duration_seconds, player_count, completed_at, race_results(id, profile_id, player_name, avatar_url, rank, status, level_reached, points)'
        )
        .order('completed_at', { ascending: false })
        .limit(200),
    ]);

    if (profilesRes.error) throw profilesRes.error;
    if (racesRes.error) throw racesRes.error;

    const cleanProfiles = (profilesRes.data || []).map((p) => ({
      ...p,
      name: sanitizePlayerName(p.name) || 'Coureur',
      avatar_url: sanitizePhotoUri(p.avatar_url),
      user_id: p.user_id || null,
    }));

    const cleanRaces = (racesRes.data || []).map((race) => ({
      ...race,
      race_results: (race.race_results || [])
        .map((r) => ({
          ...r,
          player_name: sanitizePlayerName(r.player_name) || 'Coureur',
          avatar_url: sanitizePhotoUri(r.avatar_url),
        }))
        .sort((a, b) => {
          const rankA = a.status === 'finished' ? a.rank ?? 99 : a.status === 'dnf' ? 100 : 101;
          const rankB = b.status === 'finished' ? b.rank ?? 99 : b.status === 'dnf' ? 100 : 101;
          if (rankA !== rankB) return rankA - rankB;
          return a.player_name.localeCompare(b.player_name, 'fr');
        }),
    }));

    await saveCachedProfiles(cleanProfiles);

    return {
      profiles: cleanProfiles,
      races: cleanRaces,
      error: null,
    };
  } catch (err) {
    console.warn('fetchScoreboardData failed:', err);
    return {
      profiles: [],
      races: [],
      error: err?.message || 'Impossible de charger le tableau des scores.',
    };
  }
}
