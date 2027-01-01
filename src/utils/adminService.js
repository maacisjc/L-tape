// src/utils/adminService.js
// Complete Supabase service for Admin Auth, Live Race telemetry & remote control,
// Scoreboard/Races/Profiles full CRUD, Global Game Settings, and Audit Logs.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  supabase,
  supabaseAdmin,
  AVATARS_BUCKET,
  AVATARS_PUBLIC_PREFIX,
  isSupabaseConfigured,
} from './supabaseClient';
import {
  sanitizePlayerName,
  sanitizePhotoUri,
  sanitizeProfileId,
  generateSecureId,
  safeJsonParse,
} from './security';
import {
  computeResultPoints,
  normalizeProfileName,
} from './scoreboardLogic';
import {
  DEFAULT_GAME_SETTINGS,
  normalizeGameSettings,
} from './gameConfig';
import { uploadAvatarFromUri } from './supabaseService';

const CACHED_SETTINGS_KEY = '@letapegame:game_settings:v1';

// ============================================================================
// 1. ADMIN AUTHENTICATION & AUTHORIZATION
// ============================================================================

async function verifyIsAdminUser(user) {
  if (!user || !supabaseAdmin) return false;
  if (user.app_metadata?.role === 'admin') return true;
  try {
    const { data, error } = await supabaseAdmin
      .from('admin_users')
      .select('user_id, label')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) return false;
    return Boolean(data?.user_id);
  } catch {
    return false;
  }
}

export async function getAdminSession() {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { session: null, user: null, isAdmin: false, error: 'Supabase non configuré.' };
  }
  try {
    const { data, error } = await supabaseAdmin.auth.getSession();
    if (error) throw error;
    const session = data?.session || null;
    if (!session?.user) {
      return { session: null, user: null, isAdmin: false, error: null };
    }
    const isAdmin = await verifyIsAdminUser(session.user);
    return {
      session,
      user: session.user,
      isAdmin,
      error: isAdmin ? null : 'Ce compte ne dispose pas des droits administrateur.',
    };
  } catch (err) {
    return { session: null, user: null, isAdmin: false, error: err?.message || 'Erreur session.' };
  }
}

export async function signInAdmin(email, password) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { user: null, isAdmin: false, error: 'Supabase non configuré.' };
  }
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { user: null, isAdmin: false, error: 'Email et mot de passe requis.' };
  }

  try {
    const { data, error } = await supabaseAdmin.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    if (error) throw error;

    const user = data?.user;
    const isAdmin = await verifyIsAdminUser(user);
    if (!isAdmin) {
      await supabaseAdmin.auth.signOut();
      return {
        user: null,
        isAdmin: false,
        error: "Accès refusé : ce compte n'est pas autorisé dans la base admin.",
      };
    }

    await logAdminAction('admin_login', 'system', user.id, { email: user.email });
    return { user, isAdmin: true, error: null };
  } catch (err) {
    const msg = err?.message || 'Identifiants invalides.';
    return {
      user: null,
      isAdmin: false,
      error: msg.includes('Invalid login credentials')
        ? 'Email ou mot de passe incorrect.'
        : msg,
    };
  }
}

export async function signOutAdmin() {
  if (!supabaseAdmin) return;
  try {
    await supabaseAdmin.auth.signOut();
  } catch (err) {
    console.warn('signOutAdmin failed:', err);
  }
}

// ============================================================================
// 2. AUDIT LOGGING
// ============================================================================

export async function logAdminAction(action, targetType, targetId = null, details = {}) {
  if (!isSupabaseConfigured() || !supabaseAdmin) return;
  try {
    const { data } = await supabaseAdmin.auth.getUser();
    const user = data?.user || null;
    if (!user) return;
    await supabaseAdmin.from('admin_audit_logs').insert({
      actor_id: user.id,
      actor_email: (user.email || '').slice(0, 120) || null,
      action: String(action || 'action').slice(0, 80),
      target_type: targetType,
      target_id: targetId !== null && targetId !== undefined ? String(targetId).slice(0, 80) : null,
      details: details && typeof details === 'object' ? details : {},
    });
  } catch (err) {
    console.warn('logAdminAction failed:', err);
  }
}

export async function fetchAdminAuditLogs(limit = 80) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { logs: [], error: 'Supabase non configuré.' };
  }
  try {
    const { data, error } = await supabaseAdmin
      .from('admin_audit_logs')
      .select('id, actor_email, action, target_type, target_id, details, created_at')
      .order('created_at', { ascending: false })
      .limit(Math.min(200, Math.max(10, limit)));
    if (error) throw error;
    return { logs: data || [], error: null };
  } catch (err) {
    return { logs: [], error: err?.message || 'Impossible de charger le journal.' };
  }
}

// ============================================================================
// 3. GLOBAL GAME SETTINGS (PUBLIC READ + REALTIME + ADMIN WRITE)
// ============================================================================

export async function loadCachedGameSettings() {
  try {
    const raw = await AsyncStorage.getItem(CACHED_SETTINGS_KEY);
    if (!raw) return normalizeGameSettings(DEFAULT_GAME_SETTINGS);
    const parsed = safeJsonParse(raw);
    return normalizeGameSettings(parsed);
  } catch {
    return normalizeGameSettings(DEFAULT_GAME_SETTINGS);
  }
}

export async function fetchGameSettings() {
  if (!isSupabaseConfigured() || !supabase) {
    const cached = await loadCachedGameSettings();
    return { settings: cached, error: null };
  }
  try {
    const { data, error } = await supabase
      .from('game_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();
    if (error) throw error;
    const clean = normalizeGameSettings(data || DEFAULT_GAME_SETTINGS);
    try {
      await AsyncStorage.setItem(CACHED_SETTINGS_KEY, JSON.stringify(clean));
    } catch {
      // ignore storage errors
    }
    return { settings: clean, error: null };
  } catch (err) {
    const cached = await loadCachedGameSettings();
    return { settings: cached, error: err?.message || 'Impossible de charger les paramètres.' };
  }
}

export function subscribeGameSettings(onUpdate) {
  if (!isSupabaseConfigured() || !supabase) return () => {};
  const channel = supabase
    .channel(`game_settings_live_${Math.random().toString(36).slice(2, 8)}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'game_settings', filter: 'id=eq.1' },
      (payload) => {
        if (payload?.new) {
          const clean = normalizeGameSettings(payload.new);
          onUpdate?.(clean);
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

export async function adminUpdateGameSettings(nextSettings) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { settings: null, error: 'Supabase non configuré.' };
  }
  try {
    const clean = normalizeGameSettings(nextSettings);
    const stageOverridesPayload = {
      ...clean.stage_overrides,
      _flags: { ravito_enabled: clean.ravito_enabled },
    };
    const { data: userData } = await supabaseAdmin.auth.getUser();
    const { data, error } = await supabaseAdmin
      .from('game_settings')
      .update({
        points_by_rank: clean.points_by_rank,
        pif_paf_duration: clean.pif_paf_duration,
        global_banner_text: clean.global_banner_text || null,
        global_banner_color: clean.global_banner_color,
        global_banner_active: clean.global_banner_active,
        maintenance_mode: clean.maintenance_mode,
        maintenance_message: clean.maintenance_message || null,
        stage_overrides: stageOverridesPayload,
        updated_by: userData?.user?.id || null,
      })
      .eq('id', 1)
      .select('*')
      .single();

    if (error) throw error;
    const updated = normalizeGameSettings(data);
    try {
      await AsyncStorage.setItem(CACHED_SETTINGS_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
    await logAdminAction('update_settings', 'settings', '1', {
      pif_paf_duration: updated.pif_paf_duration,
      ravito_enabled: updated.ravito_enabled,
      banner_active: updated.global_banner_active,
      maintenance_mode: updated.maintenance_mode,
    });
    return { settings: updated, error: null };
  } catch (err) {
    return { settings: null, error: err?.message || 'Erreur lors de la sauvegarde.' };
  }
}

export async function adminRecalculateAllPoints(pointsByRank) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { updatedCount: 0, error: 'Supabase non configuré.' };
  }
  try {
    const { data: results, error } = await supabaseAdmin
      .from('race_results')
      .select('id, status, rank, points');
    if (error) throw error;

    let updatedCount = 0;
    for (const row of results || []) {
      const nextPts = computeResultPoints({ status: row.status, rank: row.rank }, pointsByRank);
      if (nextPts !== row.points) {
        const { error: upErr } = await supabaseAdmin
          .from('race_results')
          .update({ points: nextPts })
          .eq('id', row.id);
        if (upErr) throw upErr;
        updatedCount += 1;
      }
    }

    await logAdminAction('recalculate_points', 'settings', '1', {
      pointsByRank,
      updatedCount,
    });
    return { updatedCount, error: null };
  } catch (err) {
    return { updatedCount: 0, error: err?.message || 'Échec du recalcul des points.' };
  }
}

// ============================================================================
// 4. LIVE RACE TELEMETRY & REMOTE CONTROL COMMANDS
// ============================================================================

function serializeCompactLiveState(raceState) {
  if (!raceState) return {};
  const stripLocalPhoto = (uri) =>
    typeof uri === 'string' && AVATARS_PUBLIC_PREFIX && uri.startsWith(AVATARS_PUBLIC_PREFIX)
      ? uri
      : null;

  return {
    raceUid: raceState.raceUid,
    stageKey: raceState.stageKey,
    stageLength: raceState.stageLength,
    pifPafDuration: raceState.pifPafDuration || 600,
    ravitoEnabled: Boolean(raceState.ravitoEnabled),
    globalTimer: raceState.globalTimer || 0,
    spr: Boolean(raceState.spr),
    st: raceState.st ?? 600,
    sprintActivatorId: raceState.sprintActivatorId || null,
    isPifPafCompleted: Boolean(raceState.isPifPafCompleted),
    pifPafPendingRanking: Boolean(raceState.pifPafPendingRanking),
    ravitoTriggered: raceState.ravitoTriggered || {},
    ranking: (raceState.ranking || []).map((r) => ({
      id: r.id,
      name: r.name,
      n: r.n,
      lvl: r.lvl,
      profileId: r.profileId || null,
    })),
    ps: (raceState.ps || []).map((p) => ({
      id: p.id,
      profileId: p.profileId || null,
      name: p.name,
      photo: stripLocalPhoto(p.photo),
      n: p.n,
      lvl: p.lvl,
      t: p.t,
      f: Boolean(p.f),
      dnf: Boolean(p.dnf),
      dope: Boolean(p.dope),
      isPunctured: Boolean(p.isPunctured),
      puncturedOnce: Boolean(p.puncturedOnce),
      revivesUsed: Number(p.revivesUsed || 0),
    })),
  };
}

export async function publishLiveRaceState({
  raceState,
  stageTitle,
  paused = false,
  status = null,
  activeAnnouncement = null,
}) {
  if (!isSupabaseConfigured() || !supabase || !raceState?.raceUid || !raceState?.stageKey) {
    return { ok: false };
  }
  const effectiveStatus = status || (paused ? 'paused' : 'running');
  const safeJoinCode = /^\d{4}$/.test(String(raceState.joinCode || ''))
    ? String(raceState.joinCode)
    : null;
  const rawHostToken = typeof raceState.hostToken === 'string' ? raceState.hostToken.trim() : '';
  const safeHostToken =
    rawHostToken.length >= 16 && rawHostToken.length <= 128 && !rawHostToken.startsWith('sha256:')
      ? rawHostToken
      : null;
  try {
    const payload = {
      race_uid: String(raceState.raceUid).slice(0, 80),
      join_code: safeJoinCode,
      stage_id: raceState.stageKey,
      stage_title: (stageTitle || raceState.stageKey || "L'ÉTAPE").slice(0, 60),
      status: effectiveStatus,
      global_timer: Math.max(0, Math.min(604800, Math.floor(Number(raceState.globalTimer) || 0))),
      player_count: Math.max(1, Math.min(14, (raceState.ps || []).length || 1)),
      state_json: serializeCompactLiveState(raceState),
      active_announcement: activeAnnouncement ? String(activeAnnouncement).slice(0, 240) : null,
      ...(safeHostToken ? { host_token: safeHostToken } : {}),
    };
    const { error } = await supabase.from('live_races').upsert(payload, {
      onConflict: 'race_uid',
    });
    if (error) {
      console.warn('publishLiveRaceState error:', error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    console.warn('publishLiveRaceState exception:', err);
    return { ok: false };
  }
}

export async function markLiveRaceStatus(raceUid, status) {
  if (!isSupabaseConfigured() || !supabase || !raceUid) return;
  try {
    await supabase
      .from('live_races')
      .update({ status })
      .eq('race_uid', String(raceUid).slice(0, 80));
  } catch (err) {
    console.warn('markLiveRaceStatus failed:', err);
  }
}

export async function fetchPendingRaceCommands(raceUid) {
  if (!isSupabaseConfigured() || !supabase || !raceUid) return [];
  try {
    const { data, error } = await supabase
      .from('live_race_commands')
      .select('id, race_uid, command_type, payload, status, created_at')
      .eq('race_uid', raceUid)
      .eq('status', 'pending')
      .order('id', { ascending: true })
      .limit(30);
    if (error) throw error;
    return data || [];
  } catch (err) {
    console.warn('fetchPendingRaceCommands failed:', err);
    return [];
  }
}

export async function acknowledgeRaceCommand(commandId, status = 'applied', resultNote = '') {
  if (!isSupabaseConfigured() || !supabase || !commandId) return;
  try {
    await supabase
      .from('live_race_commands')
      .update({
        status,
        result_note: resultNote ? String(resultNote).slice(0, 240) : null,
      })
      .eq('id', commandId)
      .eq('status', 'pending');
  } catch (err) {
    console.warn('acknowledgeRaceCommand failed:', err);
  }
}

export function subscribeToRaceCommands(raceUid, onCommand) {
  if (!isSupabaseConfigured() || !supabase || !raceUid) return () => {};
  const channel = supabase
    .channel(`race_cmds_${raceUid}_${Math.random().toString(36).slice(2, 6)}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'live_race_commands',
        filter: `race_uid=eq.${raceUid}`,
      },
      (payload) => {
        if (payload?.new && payload.new.status === 'pending') {
          onCommand?.(payload.new);
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

export async function fetchLiveRaces() {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { liveRaces: [], commandsByRace: {}, error: 'Supabase non configuré.' };
  }
  try {
    const [racesRes, cmdsRes] = await Promise.all([
      supabaseAdmin
        .from('live_races')
        .select(
          'race_uid, join_code, stage_id, stage_title, status, global_timer, player_count, state_json, active_announcement, started_at, updated_at'
        )
        .order('updated_at', { ascending: false })
        .limit(40),
      supabaseAdmin
        .from('live_race_commands')
        .select('id, race_uid, command_type, payload, status, result_note, created_at, applied_at')
        .order('id', { ascending: false })
        .limit(120),
    ]);
    if (racesRes.error) throw racesRes.error;
    if (cmdsRes.error) throw cmdsRes.error;

    const commandsByRace = {};
    for (const cmd of cmdsRes.data || []) {
      if (!commandsByRace[cmd.race_uid]) commandsByRace[cmd.race_uid] = [];
      commandsByRace[cmd.race_uid].push(cmd);
    }

    return {
      liveRaces: racesRes.data || [],
      commandsByRace,
      error: null,
    };
  } catch (err) {
    return {
      liveRaces: [],
      commandsByRace: {},
      error: err?.message || 'Impossible de charger les courses en direct.',
    };
  }
}

export function subscribeLiveRaces(onRefresh) {
  if (!isSupabaseConfigured() || !supabaseAdmin) return () => {};
  const channel = supabaseAdmin
    .channel(`admin_live_monitor_${Math.random().toString(36).slice(2, 7)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'live_races' }, () => {
      onRefresh?.();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'live_race_commands' }, () => {
      onRefresh?.();
    })
    .subscribe();

  return () => {
    supabaseAdmin.removeChannel(channel);
  };
}

export async function sendLiveRaceCommand(raceUid, commandType, payload = {}) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { command: null, error: 'Supabase non configuré.' };
  }
  try {
    const { data: userData } = await supabaseAdmin.auth.getUser();
    const { data, error } = await supabaseAdmin
      .from('live_race_commands')
      .insert({
        race_uid: raceUid,
        command_type: commandType,
        payload: payload || {},
        created_by: userData?.user?.id || null,
      })
      .select('*')
      .single();
    if (error) throw error;

    await logAdminAction(`live_cmd:${commandType}`, 'live_race', raceUid, payload || {});
    return { command: data, error: null };
  } catch (err) {
    return { command: null, error: err?.message || "Impossible d'envoyer la commande." };
  }
}

export async function adminDeleteLiveRace(raceUid) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { ok: false, error: 'Supabase non configuré.' };
  }
  try {
    const { error } = await supabaseAdmin.from('live_races').delete().eq('race_uid', raceUid);
    if (error) throw error;
    await logAdminAction('delete_live_race', 'live_race', raceUid, {});
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err?.message || 'Impossible de supprimer cette session live.' };
  }
}

// ============================================================================
// 5. RACES & SCOREBOARD ADMIN CRUD
// ============================================================================

export async function adminUpdateRace(raceId, { stage_id, stage_title, duration_seconds, completed_at }) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { ok: false, error: 'Supabase non configuré.' };
  }
  try {
    const patch = {};
    if (stage_id) patch.stage_id = stage_id;
    if (stage_title) patch.stage_title = String(stage_title).trim().slice(0, 60);
    if (duration_seconds !== undefined && duration_seconds !== null) {
      patch.duration_seconds = Math.max(0, Math.min(604800, Math.floor(Number(duration_seconds) || 0)));
    }
    if (completed_at) patch.completed_at = completed_at;

    const { error } = await supabaseAdmin.from('races').update(patch).eq('id', raceId);
    if (error) throw error;

    await logAdminAction('update_race', 'race', String(raceId), patch);
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err?.message || 'Impossible de modifier la course.' };
  }
}

export async function adminDeleteRace(raceId, meta = {}) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { ok: false, error: 'Supabase non configuré.' };
  }
  try {
    const { error } = await supabaseAdmin.from('races').delete().eq('id', raceId);
    if (error) throw error;
    await logAdminAction('delete_race', 'race', String(raceId), meta);
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err?.message || 'Impossible de supprimer la course.' };
  }
}

export async function adminUpdateRaceResult(resultId, patch) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { ok: false, error: 'Supabase non configuré.' };
  }
  try {
    const cleanPatch = {};
    if (patch.player_name !== undefined) {
      const cleaned = sanitizePlayerName(patch.player_name);
      if (!cleaned) return { ok: false, error: 'Nom de coureur invalide.' };
      cleanPatch.player_name = cleaned;
    }
    if (patch.profile_id !== undefined) {
      cleanPatch.profile_id = sanitizeProfileId(patch.profile_id);
    }
    if (patch.status !== undefined) {
      cleanPatch.status = patch.status;
    }
    if (patch.rank !== undefined) {
      cleanPatch.rank =
        cleanPatch.status && cleanPatch.status !== 'finished'
          ? null
          : patch.rank === null || patch.rank === ''
            ? null
            : Math.max(1, Math.min(14, Math.floor(Number(patch.rank))));
    }
    if (patch.level_reached !== undefined) {
      cleanPatch.level_reached = Math.max(1, Math.min(30, Math.floor(Number(patch.level_reached) || 1)));
    }
    if (patch.points !== undefined) {
      cleanPatch.points = Math.max(0, Math.min(100, Math.floor(Number(patch.points) || 0)));
    }

    const { error } = await supabaseAdmin.from('race_results').update(cleanPatch).eq('id', resultId);
    if (error) throw error;

    await logAdminAction('update_race_result', 'race_result', String(resultId), cleanPatch);
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err?.message || 'Impossible de modifier le résultat.' };
  }
}

export async function adminDeleteRaceResult(resultId, raceId) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { ok: false, error: 'Supabase non configuré.' };
  }
  try {
    const { error } = await supabaseAdmin.from('race_results').delete().eq('id', resultId);
    if (error) throw error;

    // Update parent race player_count if rows remain
    if (raceId) {
      const { count } = await supabaseAdmin
        .from('race_results')
        .select('id', { count: 'exact', head: true })
        .eq('race_id', raceId);
      if (count && count >= 1) {
        await supabaseAdmin.from('races').update({ player_count: Math.min(14, count) }).eq('id', raceId);
      }
    }

    await logAdminAction('delete_race_result', 'race_result', String(resultId), { raceId });
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err?.message || 'Impossible de supprimer cette ligne.' };
  }
}

export async function adminCreateManualRace({
  stageId,
  stageTitle,
  durationSeconds = 1200,
  completedAt = null,
  entries = [],
  pointsByRank = null,
}) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { raceId: null, error: 'Supabase non configuré.' };
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    return { raceId: null, error: 'Ajoute au moins un coureur.' };
  }

  try {
    const raceUid = generateSecureId('adminrace').slice(0, 80);
    const { data: raceRow, error: raceErr } = await supabaseAdmin
      .from('races')
      .insert({
        client_race_uid: raceUid,
        stage_id: stageId,
        stage_title: (stageTitle || stageId).slice(0, 60),
        duration_seconds: Math.max(0, Math.min(604800, Math.floor(Number(durationSeconds) || 0))),
        player_count: Math.max(1, Math.min(14, entries.length)),
        ...(completedAt ? { completed_at: completedAt } : {}),
      })
      .select('id')
      .single();

    if (raceErr) throw raceErr;

    const usedProfileIds = new Set();
    let autoRank = 1;
    const rows = entries.slice(0, 14).map((e) => {
      const status = ['finished', 'dnf', 'dope'].includes(e.status) ? e.status : 'finished';
      const rank =
        status === 'finished'
          ? e.rank && Number(e.rank) >= 1
            ? Math.min(14, Math.floor(Number(e.rank)))
            : autoRank++
          : null;
      let profileId = sanitizeProfileId(e.profile_id);
      if (profileId !== null && usedProfileIds.has(profileId)) {
        profileId = null;
      }
      if (profileId !== null) usedProfileIds.add(profileId);

      const pts =
        e.points !== undefined && e.points !== '' && e.points !== null
          ? Math.max(0, Math.min(100, Math.floor(Number(e.points) || 0)))
          : computeResultPoints({ status, rank }, pointsByRank);

      return {
        race_id: raceRow.id,
        profile_id: profileId,
        player_name: sanitizePlayerName(e.player_name) || 'Coureur',
        avatar_url: sanitizePhotoUri(e.avatar_url),
        rank,
        status,
        level_reached: Math.max(1, Math.min(30, Math.floor(Number(e.level_reached) || 1))),
        points: pts,
      };
    });

    const { error: resErr } = await supabaseAdmin.from('race_results').insert(rows);
    if (resErr) throw resErr;

    await logAdminAction('create_manual_race', 'race', String(raceRow.id), {
      stageId,
      playerCount: rows.length,
    });
    return { raceId: raceRow.id, error: null };
  } catch (err) {
    return { raceId: null, error: err?.message || 'Impossible de créer la course.' };
  }
}

// ============================================================================
// 6. PROFILES ADMIN CRUD & DUPLICATE MERGE
// ============================================================================

function extractAvatarStoragePath(avatarUrl) {
  if (!avatarUrl || !AVATARS_PUBLIC_PREFIX || !avatarUrl.startsWith(AVATARS_PUBLIC_PREFIX)) {
    return null;
  }
  return avatarUrl.slice(AVATARS_PUBLIC_PREFIX.length).split('?')[0] || null;
}

export async function adminCreateProfile({ name, photoUri = null }) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { profile: null, error: 'Supabase non configuré.' };
  }
  const cleaned = sanitizePlayerName(name);
  if (!cleaned) return { profile: null, error: 'Nom invalide.' };

  try {
    const avatarUrl = photoUri ? await uploadAvatarFromUri(photoUri, cleaned) : null;
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .insert({ name: cleaned, avatar_url: avatarUrl })
      .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
      .single();
    if (error) {
      if (error.code === '23505') return { profile: null, error: 'Ce nom de coureur existe déjà.' };
      throw error;
    }
    await logAdminAction('create_profile', 'profile', String(data.id), { name: cleaned });
    return { profile: data, error: null };
  } catch (err) {
    return { profile: null, error: err?.message || 'Impossible de créer le profil.' };
  }
}

export async function adminUpdateProfile({ profileId, name, photoUri, clearAvatar = false, previousAvatarUrl = null }) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { profile: null, error: 'Supabase non configuré.' };
  }
  const safeId = sanitizeProfileId(profileId);
  const cleaned = sanitizePlayerName(name);
  if (!safeId || !cleaned) return { profile: null, error: 'Paramètres invalides.' };

  try {
    let avatarUrl = previousAvatarUrl;
    if (clearAvatar) {
      avatarUrl = null;
    } else if (photoUri && photoUri !== previousAvatarUrl) {
      avatarUrl =
        AVATARS_PUBLIC_PREFIX && photoUri.startsWith(AVATARS_PUBLIC_PREFIX)
          ? photoUri.trim()
          : await uploadAvatarFromUri(photoUri, cleaned);
    }

    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update({ name: cleaned, avatar_url: avatarUrl })
      .eq('id', safeId)
      .select('id, name, normalized_name, avatar_url, user_id, created_at, updated_at')
      .single();
    if (error) {
      if (error.code === '23505') return { profile: null, error: 'Un autre coureur utilise déjà ce nom.' };
      throw error;
    }

    // Keep denormalized player_name/avatar_url on race_results synced if desired
    await supabaseAdmin
      .from('race_results')
      .update({ player_name: cleaned, avatar_url: avatarUrl })
      .eq('profile_id', safeId);

    if (clearAvatar && previousAvatarUrl) {
      const oldPath = extractAvatarStoragePath(previousAvatarUrl);
      if (oldPath) {
        await supabaseAdmin.storage.from(AVATARS_BUCKET).remove([oldPath]);
      }
    }

    await logAdminAction('update_profile', 'profile', String(safeId), { name: cleaned, clearAvatar });
    return { profile: data, error: null };
  } catch (err) {
    return { profile: null, error: err?.message || 'Impossible de mettre à jour le profil.' };
  }
}

export async function adminDeleteProfile(profileId, avatarUrl = null) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { ok: false, error: 'Supabase non configuré.' };
  }
  const safeId = sanitizeProfileId(profileId);
  if (!safeId) return { ok: false, error: 'ID profil invalide.' };

  try {
    const { error } = await supabaseAdmin.from('profiles').delete().eq('id', safeId);
    if (error) throw error;

    const oldPath = extractAvatarStoragePath(avatarUrl);
    if (oldPath) {
      await supabaseAdmin.storage.from(AVATARS_BUCKET).remove([oldPath]);
    }

    await logAdminAction('delete_profile', 'profile', String(safeId), {});
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err?.message || 'Impossible de supprimer le profil.' };
  }
}

export async function adminMergeProfiles(sourceProfileId, targetProfileId) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    return { ok: false, movedCount: 0, error: 'Supabase non configuré.' };
  }
  const srcId = sanitizeProfileId(sourceProfileId);
  const dstId = sanitizeProfileId(targetProfileId);
  if (!srcId || !dstId || srcId === dstId) {
    return { ok: false, movedCount: 0, error: 'Sélectionne deux profils distincts.' };
  }

  try {
    const [srcRes, dstRes, srcRowsRes, dstRowsRes] = await Promise.all([
      supabaseAdmin.from('profiles').select('id, name, avatar_url').eq('id', srcId).single(),
      supabaseAdmin.from('profiles').select('id, name, avatar_url').eq('id', dstId).single(),
      supabaseAdmin.from('race_results').select('id, race_id').eq('profile_id', srcId),
      supabaseAdmin.from('race_results').select('race_id').eq('profile_id', dstId),
    ]);

    if (srcRes.error) throw srcRes.error;
    if (dstRes.error) throw dstRes.error;
    if (srcRowsRes.error) throw srcRowsRes.error;
    if (dstRowsRes.error) throw dstRowsRes.error;

    const dstRaceIds = new Set((dstRowsRes.data || []).map((r) => r.race_id));
    let movedCount = 0;

    for (const row of srcRowsRes.data || []) {
      if (dstRaceIds.has(row.race_id)) {
        // Both profiles existed in the same race -> unlink source row so unique index doesn't collide
        await supabaseAdmin
          .from('race_results')
          .update({ profile_id: null })
          .eq('id', row.id);
      } else {
        const { error: mvErr } = await supabaseAdmin
          .from('race_results')
          .update({
            profile_id: dstId,
            player_name: dstRes.data.name,
            avatar_url: dstRes.data.avatar_url,
          })
          .eq('id', row.id);
        if (mvErr) throw mvErr;
        movedCount += 1;
      }
    }

    // Inherit avatar if target had none
    if (!dstRes.data.avatar_url && srcRes.data.avatar_url) {
      await supabaseAdmin
        .from('profiles')
        .update({ avatar_url: srcRes.data.avatar_url })
        .eq('id', dstId);
    }

    const { error: delErr } = await supabaseAdmin.from('profiles').delete().eq('id', srcId);
    if (delErr) throw delErr;

    await logAdminAction('merge_profiles', 'profile', String(dstId), {
      sourceId: srcId,
      sourceName: srcRes.data.name,
      targetName: dstRes.data.name,
      movedCount,
    });

    return { ok: true, movedCount, error: null };
  } catch (err) {
    return { ok: false, movedCount: 0, error: err?.message || 'Échec de la fusion des profils.' };
  }
}

export function findDuplicateProfileHints(profiles = []) {
  const hints = [];
  for (let i = 0; i < profiles.length; i++) {
    for (let j = i + 1; j < profiles.length; j++) {
      const a = normalizeProfileName(profiles[i].name).replace(/[^a-z0-9]/g, '');
      const b = normalizeProfileName(profiles[j].name).replace(/[^a-z0-9]/g, '');
      if (!a || !b) continue;
      if (a === b || (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a)))) {
        hints.push([profiles[i], profiles[j]]);
      }
    }
  }
  return hints;
}
