// src/utils/companionService.js
// Supabase Realtime & CRUD service for QR Companion mode (claims + actions).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { generateSecureId, sanitizeId } from './security';
import { normalizeJoinCode, isValidJoinCode } from './companionLogic';

const DEVICE_ID_KEY = '@letapegame:companion_device_id:v1';

let cachedDeviceId = null;

/**
 * Returns a persistent anonymous device identifier for bib claim ownership.
 */
export async function getOrCreateCompanionDeviceId() {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    const existing = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.length >= 8 && existing.length <= 80) {
      cachedDeviceId = existing;
      return existing;
    }
  } catch {
    // Fallback below
  }
  const fresh = generateSecureId('dev').slice(0, 64);
  cachedDeviceId = fresh;
  try {
    await AsyncStorage.setItem(DEVICE_ID_KEY, fresh);
  } catch {
    // Ignore storage restriction
  }
  return fresh;
}

export async function fetchLiveRaceByUid(raceUid) {
  if (!isSupabaseConfigured() || !supabase || !raceUid) {
    return { liveRace: null, error: 'Supabase non configuré.' };
  }
  try {
    const { data, error } = await supabase
      .from('live_races')
      .select('race_uid, join_code, stage_id, stage_title, status, global_timer, player_count, state_json, active_announcement, updated_at')
      .eq('race_uid', String(raceUid).slice(0, 80))
      .maybeSingle();
    if (error) throw error;
    return { liveRace: data || null, error: null };
  } catch (err) {
    return { liveRace: null, error: err?.message || 'Impossible de charger la course.' };
  }
}

export function subscribeLiveRaceByUid(raceUid, onUpdate) {
  if (!isSupabaseConfigured() || !supabase || !raceUid) return () => {};
  const channel = supabase
    .channel(`companion_race_${raceUid}_${Math.random().toString(36).slice(2, 6)}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'live_races',
        filter: `race_uid=eq.${raceUid}`,
      },
      (payload) => {
        if (payload?.new) {
          onUpdate?.(payload.new);
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

export async function fetchCompanionClaims(raceUid) {
  if (!isSupabaseConfigured() || !supabase || !raceUid) {
    return { claims: [], error: null };
  }
  try {
    const { data, error } = await supabase
      .from('live_companion_claims')
      .select('race_uid, player_id, device_id, claimed_at')
      .eq('race_uid', String(raceUid).slice(0, 80))
      .order('claimed_at', { ascending: true });
    if (error) throw error;
    return { claims: data || [], error: null };
  } catch (err) {
    return { claims: [], error: err?.message || 'Impossible de charger les dossards attribués.' };
  }
}

export function subscribeCompanionClaims(raceUid, onChange) {
  if (!isSupabaseConfigured() || !supabase || !raceUid) return () => {};
  const channel = supabase
    .channel(`companion_claims_${raceUid}_${Math.random().toString(36).slice(2, 6)}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'live_companion_claims',
        filter: `race_uid=eq.${raceUid}`,
      },
      () => {
        onChange?.();
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

export async function claimCompanionPlayer({ raceUid, playerId, deviceId, joinCode }) {
  if (!isSupabaseConfigured() || !supabase) {
    return { ok: false, error: 'Supabase non configuré.' };
  }
  const safeUid = sanitizeId(raceUid);
  const safePid = sanitizeId(playerId);
  const safeDid = sanitizeId(deviceId);
  const safePin = normalizeJoinCode(joinCode);
  if (!safeUid || !safePid || safeDid.length < 8 || !isValidJoinCode(safePin)) {
    return { ok: false, error: 'Paramètres de liaison invalides.' };
  }

  try {
    const { error } = await supabase.from('live_companion_claims').insert({
      race_uid: safeUid,
      player_id: safePid,
      device_id: safeDid,
      join_code: safePin,
    });
    if (error) {
      if (error.code === '23505') {
        return { ok: false, conflict: true, error: 'Ce dossard est déjà contrôlé par un autre téléphone.' };
      }
      if (error.code === '42501') {
        return { ok: false, error: 'Code PIN invalide ou course fermée.' };
      }
      throw error;
    }
    return { ok: true, conflict: false, error: null };
  } catch (err) {
    return { ok: false, conflict: false, error: err?.message || 'Impossible de revendiquer ce dossard.' };
  }
}

function sanitizeHostToken(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 128);
  return cleaned.length >= 16 && !cleaned.startsWith('sha256:') ? cleaned : '';
}

export async function releaseCompanionClaim({
  raceUid,
  playerId,
  hostToken = null,
  deviceId = null,
}) {
  if (!isSupabaseConfigured() || !supabase) {
    return { ok: false, error: 'Supabase non configuré.' };
  }
  const safeUid = sanitizeId(raceUid);
  const safePid = sanitizeId(playerId);
  const safeHostToken = sanitizeHostToken(hostToken);
  const safeDeviceId = sanitizeId(deviceId);
  if (!safeUid || !safePid) {
    return { ok: false, error: 'Paramètres invalides.' };
  }
  if (!safeHostToken && safeDeviceId.length < 8) {
    return { ok: false, error: 'Autorisation manquante pour libérer ce dossard.' };
  }
  try {
    const { error } = await supabase.rpc('release_companion_claim', {
      p_race_uid: safeUid,
      p_player_id: safePid,
      p_host_token: safeHostToken || null,
      p_device_id: safeDeviceId.length >= 8 ? safeDeviceId : null,
    });
    if (error) {
      if (error.code === '42501') {
        return { ok: false, error: 'Autorisation refusée pour libérer ce dossard.' };
      }
      throw error;
    }
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err?.message || 'Impossible de libérer ce dossard.' };
  }
}

export async function sendCompanionAction({ raceUid, joinCode, deviceId, playerId, actionType }) {
  if (!isSupabaseConfigured() || !supabase) {
    return { action: null, error: 'Supabase non configuré.' };
  }
  const safeUid = sanitizeId(raceUid);
  const safePid = sanitizeId(playerId);
  const safeDid = sanitizeId(deviceId);
  const safePin = normalizeJoinCode(joinCode);
  if (
    !safeUid ||
    !safePid ||
    safeDid.length < 8 ||
    !isValidJoinCode(safePin) ||
    !['ADVANCE', 'VOMI'].includes(actionType)
  ) {
    return { action: null, error: 'Action invalide.' };
  }

  try {
    const { data, error } = await supabase
      .from('live_companion_actions')
      .insert({
        race_uid: safeUid,
        join_code: safePin,
        device_id: safeDid,
        player_id: safePid,
        action_type: actionType,
      })
      .select('id, race_uid, device_id, player_id, action_type, status, result_note, created_at')
      .single();
    if (error) {
      if (error.code === '42501') {
        return {
          action: null,
          error: 'Action refusée : dossard libéré, PIN invalide ou course terminée.',
        };
      }
      throw error;
    }
    return { action: data, error: null };
  } catch (err) {
    return { action: null, error: err?.message || "Impossible d'envoyer l'action." };
  }
}

export async function fetchPendingCompanionActions(raceUid) {
  if (!isSupabaseConfigured() || !supabase || !raceUid) return [];
  try {
    const { data, error } = await supabase
      .from('live_companion_actions')
      .select('id, race_uid, device_id, player_id, action_type, status, created_at')
      .eq('race_uid', String(raceUid).slice(0, 80))
      .eq('status', 'pending')
      .order('id', { ascending: true })
      .limit(40);
    if (error) throw error;
    return data || [];
  } catch (err) {
    console.warn('fetchPendingCompanionActions failed:', err);
    return [];
  }
}

export function subscribeCompanionActions(raceUid, onAction) {
  if (!isSupabaseConfigured() || !supabase || !raceUid) return () => {};
  const channel = supabase
    .channel(`companion_actions_${raceUid}_${Math.random().toString(36).slice(2, 6)}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'live_companion_actions',
        filter: `race_uid=eq.${raceUid}`,
      },
      (payload) => {
        if (payload?.new && payload.new.status === 'pending') {
          onAction?.(payload.new);
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

export function subscribeCompanionActionUpdates({ raceUid, deviceId, onUpdate }) {
  if (!isSupabaseConfigured() || !supabase || !raceUid || !deviceId) return () => {};
  const channel = supabase
    .channel(`companion_action_ack_${raceUid}_${Math.random().toString(36).slice(2, 6)}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'live_companion_actions',
        filter: `race_uid=eq.${raceUid}`,
      },
      (payload) => {
        if (payload?.new && payload.new.device_id === deviceId) {
          onUpdate?.(payload.new);
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

export async function fetchCompanionActionsByIds(actionIds = []) {
  if (!isSupabaseConfigured() || !supabase || !Array.isArray(actionIds) || actionIds.length === 0) {
    return [];
  }
  const cleanIds = actionIds
    .map((id) => Number(id))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
  if (cleanIds.length === 0) return [];
  try {
    const { data, error } = await supabase
      .from('live_companion_actions')
      .select('id, race_uid, device_id, player_id, action_type, status, result_note, processed_at')
      .in('id', cleanIds);
    if (error) throw error;
    return data || [];
  } catch (err) {
    console.warn('fetchCompanionActionsByIds failed:', err);
    return [];
  }
}

export async function acknowledgeCompanionAction({
  actionId,
  raceUid,
  hostToken,
  status = 'applied',
  resultNote = '',
}) {
  if (!isSupabaseConfigured() || !supabase || !actionId) return { ok: false };
  const safeUid = sanitizeId(raceUid);
  const safeHostToken = sanitizeHostToken(hostToken);
  if (!safeUid || !safeHostToken) {
    console.warn('acknowledgeCompanionAction skipped: missing raceUid or hostToken');
    return { ok: false };
  }
  try {
    const { error } = await supabase.rpc('ack_companion_action', {
      p_action_id: Number(actionId),
      p_race_uid: safeUid,
      p_host_token: safeHostToken,
      p_status: status === 'rejected' ? 'rejected' : 'applied',
      p_result_note: resultNote ? String(resultNote).slice(0, 240) : null,
    });
    if (error) throw error;
    return { ok: true };
  } catch (err) {
    console.warn('acknowledgeCompanionAction failed:', err);
    return { ok: false, error: err?.message };
  }
}
