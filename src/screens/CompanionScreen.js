// src/screens/CompanionScreen.js
// Mobile companion screen (/join/:raceUid?pin=XXXX).
// Allows players to claim 1 or more bibs (shared phone support),
// auto-preselects signed-in player's verified profile if present,
// and sends real-time ADVANCE (+1 with 5s cooldown) / VOMI (inline confirm) actions to the Host.
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Image,
  StatusBar,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePlayerAuth } from '../context/PlayerAuthContext';
import { isSupabaseConfigured } from '../utils/supabaseClient';
import {
  getOrCreateCompanionDeviceId,
  fetchLiveRaceByUid,
  subscribeLiveRaceByUid,
  fetchCompanionClaims,
  subscribeCompanionClaims,
  claimCompanionPlayer,
  releaseCompanionClaim,
  sendCompanionAction,
  subscribeCompanionActionUpdates,
  fetchCompanionActionsByIds,
} from '../utils/companionService';
import {
  COMPANION_ADVANCE_COOLDOWN_MS,
  normalizeJoinCode,
  isValidJoinCode,
  findPreselectedPlayerId,
  getRemainingCooldownMs,
  resolveCompanionActionVerdict,
  findReleasedPlayerIds,
} from '../utils/companionLogic';
import { getPositions, formatTime, formatGlobalTime } from '../utils/gameLogic';
import { COLORS, FONTS, SHAPES, getInkForColor } from '../theme/flandersTheme';
import {
  CobbleRibbon,
  SectorBadge,
  MetaPill,
  FlandersButton,
} from '../components/FlandersUI';

function readUrlPin() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return '';
  try {
    const params = new URLSearchParams(window.location.search || '');
    return normalizeJoinCode(params.get('pin') || '');
  } catch {
    return '';
  }
}

export default function CompanionScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const cloudEnabled = isSupabaseConfigured();
  const { linkedProfile, user: authUser, openAccountModal } = usePlayerAuth();

  const raceUid = String(route?.params?.raceUid || '').trim();
  const initialUrlPin = normalizeJoinCode(route?.params?.pin || '') || readUrlPin();

  const [deviceId, setDeviceId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [liveRace, setLiveRace] = useState(null);
  const [claims, setClaims] = useState([]);
  const [loadError, setLoadError] = useState(null);

  // PIN verification
  const [pinInput, setPinInput] = useState(initialUrlPin);
  const [verifiedPin, setVerifiedPin] = useState('');
  const [pinError, setPinError] = useState(null);

  // Selection & mode
  const [mode, setMode] = useState('select'); // 'select' | 'control'
  const [selectedIds, setSelectedIds] = useState([]);
  const [autoSelectedDone, setAutoSelectedDone] = useState(false);
  const [claiming, setClaiming] = useState(false);

  // Controller state
  const [nowMs, setNowMs] = useState(Date.now());
  const [snapshotReceivedAtMs, setSnapshotReceivedAtMs] = useState(Date.now());
  const [lastAdvanceByPlayer, setLastAdvanceByPlayer] = useState({});
  const [confirmVomiId, setConfirmVomiId] = useState(null);
  const [sendingByPlayer, setSendingByPlayer] = useState({});
  const [pendingByPlayer, setPendingByPlayer] = useState({}); // { [playerId]: { id, actionType } }
  const [verdictByPlayer, setVerdictByPlayer] = useState({}); // { [playerId]: { tone, text } }
  const [feedback, setFeedback] = useState(null); // { tone: 'success'|'error'|'info', text }

  const feedbackTimerRef = useRef(null);
  const verdictTimersRef = useRef({});
  const pendingActionIdsRef = useRef({}); // { [actionId]: playerId }
  const handledVerdictIdsRef = useRef(new Set());
  const prevMyClaimedIdsRef = useRef(null);
  const selfReleasedIdsRef = useRef(new Set());
  const playersRef = useRef([]);

  const showFeedback = useCallback((text, tone = 'info') => {
    setFeedback({ text, tone });
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 4000);
  }, []);

  const showPlayerVerdict = useCallback((playerId, verdict) => {
    if (!playerId || !verdict) return;
    setVerdictByPlayer((curr) => ({ ...curr, [playerId]: verdict }));
    if (verdictTimersRef.current[playerId]) {
      clearTimeout(verdictTimersRef.current[playerId]);
    }
    verdictTimersRef.current[playerId] = setTimeout(() => {
      setVerdictByPlayer((curr) => {
        if (!curr[playerId]) return curr;
        const next = { ...curr };
        delete next[playerId];
        return next;
      });
      delete verdictTimersRef.current[playerId];
    }, 4000);
  }, []);

  const applyActionVerdict = useCallback(
    (updatedRow) => {
      if (!updatedRow || !updatedRow.id || updatedRow.status === 'pending') return;
      const actionKey = String(updatedRow.id);
      if (handledVerdictIdsRef.current.has(actionKey)) return;

      const playerId = updatedRow.player_id || pendingActionIdsRef.current[actionKey];
      const playerObj = playersRef.current.find((p) => p.id === playerId);
      const verdict = resolveCompanionActionVerdict(updatedRow, playerObj?.name || '');
      if (!verdict.resolved) return;

      handledVerdictIdsRef.current.add(actionKey);
      delete pendingActionIdsRef.current[actionKey];

      if (playerId) {
        setPendingByPlayer((curr) => {
          if (!curr[playerId]) return curr;
          if (curr[playerId].id && String(curr[playerId].id) !== actionKey) return curr;
          const next = { ...curr };
          delete next[playerId];
          return next;
        });

        if (verdict.releaseCooldown) {
          setLastAdvanceByPlayer((curr) => {
            if (!(playerId in curr)) return curr;
            const next = { ...curr };
            delete next[playerId];
            return next;
          });
        }

        showPlayerVerdict(playerId, { tone: verdict.tone, text: verdict.text });
      }

      showFeedback(verdict.text, verdict.tone);
    },
    [showFeedback, showPlayerVerdict]
  );

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      Object.values(verdictTimersRef.current).forEach((t) => clearTimeout(t));
    };
  }, []);

  // Load deviceId & initial race state
  const refreshAll = useCallback(async () => {
    if (!cloudEnabled || !raceUid) {
      setLoading(false);
      return;
    }
    const [did, raceRes, claimsRes] = await Promise.all([
      getOrCreateCompanionDeviceId(),
      fetchLiveRaceByUid(raceUid),
      fetchCompanionClaims(raceUid),
    ]);
    setDeviceId(did);
    if (raceRes.error) {
      setLoadError(raceRes.error);
    } else {
      setLoadError(null);
      setLiveRace(raceRes.liveRace);
      setSnapshotReceivedAtMs(Date.now());
    }
    setClaims(claimsRes.claims || []);
    setLoading(false);
  }, [cloudEnabled, raceUid]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // Auto-verify PIN from URL once race is loaded
  useEffect(() => {
    if (verifiedPin || !liveRace?.join_code) return;
    if (initialUrlPin && initialUrlPin === liveRace.join_code) {
      setVerifiedPin(initialUrlPin);
      setPinError(null);
    }
  }, [liveRace, initialUrlPin, verifiedPin]);

  // Subscribe Realtime to live_races, live_companion_claims & live_companion_actions UPDATE + 5s resync
  useEffect(() => {
    if (!cloudEnabled || !raceUid) return undefined;

    const unsubRace = subscribeLiveRaceByUid(raceUid, (nextRace) => {
      setLiveRace(nextRace);
      setSnapshotReceivedAtMs(Date.now());
    });
    const unsubClaims = subscribeCompanionClaims(raceUid, async () => {
      const { claims: updated } = await fetchCompanionClaims(raceUid);
      setClaims(updated || []);
    });
    const unsubActionUpdates = deviceId
      ? subscribeCompanionActionUpdates({
          raceUid,
          deviceId,
          onUpdate: applyActionVerdict,
        })
      : () => {};

    const resync = setInterval(async () => {
      const pendingIds = Object.keys(pendingActionIdsRef.current);
      const [raceRes, claimsRes, ackRows] = await Promise.all([
        fetchLiveRaceByUid(raceUid),
        fetchCompanionClaims(raceUid),
        pendingIds.length > 0 ? fetchCompanionActionsByIds(pendingIds) : Promise.resolve([]),
      ]);
      if (raceRes.liveRace) {
        setLiveRace(raceRes.liveRace);
        setSnapshotReceivedAtMs(Date.now());
      }
      setClaims(claimsRes.claims || []);
      for (const row of ackRows || []) {
        if (row.status !== 'pending') {
          applyActionVerdict(row);
        }
      }
    }, 5000);

    return () => {
      unsubRace();
      unsubClaims();
      unsubActionUpdates();
      clearInterval(resync);
    };
  }, [cloudEnabled, raceUid, deviceId, applyActionVerdict]);

  // 1s tick for interpolated timers & live cooldown countdown
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const stateJson = liveRace?.state_json || {};
  const players = useMemo(
    () => (Array.isArray(stateJson.ps) ? stateJson.ps : []),
    [stateJson.ps]
  );
  useEffect(() => {
    playersRef.current = players;
  }, [players]);
  const stageLength = stateJson.stageLength || 20;
  const isPaused = liveRace?.status === 'paused';
  const isEnded = liveRace?.status === 'finished' || liveRace?.status === 'abandoned';

  const claimByPlayerId = useMemo(() => {
    const map = {};
    for (const c of claims) {
      map[c.player_id] = c;
    }
    return map;
  }, [claims]);

  const myClaimedIds = useMemo(() => {
    if (!deviceId) return [];
    return claims.filter((c) => c.device_id === deviceId).map((c) => c.player_id);
  }, [claims, deviceId]);

  // If this device already owns claims on reload, jump straight to controller
  const hasAutoSwitchedToControlRef = useRef(false);
  useEffect(() => {
    if (
      verifiedPin &&
      myClaimedIds.length > 0 &&
      !hasAutoSwitchedToControlRef.current
    ) {
      hasAutoSwitchedToControlRef.current = true;
      setMode('control');
    }
  }, [verifiedPin, myClaimedIds.length]);

  // Notify when Host releases one or all bibs owned by this phone (including partial release on shared phone)
  useEffect(() => {
    if (!deviceId) return;
    if (prevMyClaimedIdsRef.current === null) {
      prevMyClaimedIdsRef.current = myClaimedIds;
      return;
    }

    const removedIds = findReleasedPlayerIds(prevMyClaimedIdsRef.current, myClaimedIds);
    prevMyClaimedIdsRef.current = myClaimedIds;

    if (removedIds.length === 0) return;

    const hostRemoved = removedIds.filter((id) => {
      if (selfReleasedIdsRef.current.has(id)) {
        selfReleasedIdsRef.current.delete(id);
        return false;
      }
      return true;
    });

    if (hostRemoved.length === 0) return;

    const names = hostRemoved
      .map((id) => playersRef.current.find((p) => p.id === id)?.name)
      .filter(Boolean)
      .join(', ');

    if (mode === 'control' && myClaimedIds.length === 0) {
      setMode('select');
      showFeedback(
        names
          ? `Ton dossard (${names}) a été libéré par l’hôte.`
          : 'Ton dossard a été libéré par l’hôte.',
        'info'
      );
    } else {
      showFeedback(
        names
          ? `Dossard libéré par l’hôte : ${names}.`
          : 'Un de tes dossards a été libéré par l’hôte.',
        'info'
      );
    }
  }, [deviceId, mode, myClaimedIds, showFeedback]);

  // Auto-preselect signed-in player's verified profile bib if present & available
  useEffect(() => {
    if (autoSelectedDone || !deviceId || !linkedProfile || players.length === 0) return;
    const preselectedId = findPreselectedPlayerId(players, linkedProfile);
    if (!preselectedId) return;
    const existingClaim = claimByPlayerId[preselectedId];
    if (!existingClaim || existingClaim.device_id === deviceId) {
      setSelectedIds((curr) => (curr.includes(preselectedId) ? curr : [...curr, preselectedId]));
      setAutoSelectedDone(true);
    }
  }, [autoSelectedDone, deviceId, linkedProfile, players, claimByPlayerId]);

  const elapsedSinceSnapSec = useMemo(() => {
    if (isPaused || isEnded) return 0;
    return Math.max(0, Math.floor((nowMs - snapshotReceivedAtMs) / 1000));
  }, [nowMs, snapshotReceivedAtMs, isPaused, isEnded]);

  const rankingIds = useMemo(() => stateJson.ranking || [], [stateJson.ranking]);
  const { map: posMap, total: posTotal } = useMemo(
    () => getPositions(players, rankingIds),
    [players, rankingIds]
  );

  const interpolatedGlobalTimer = (Number(stateJson.globalTimer ?? liveRace?.global_timer) || 0) + elapsedSinceSnapSec;
  const interpolatedSt =
    stateJson.spr && !stateJson.pifPafPendingRanking && Number(stateJson.st) > 0
      ? Math.max(0, Number(stateJson.st) - elapsedSinceSnapSec)
      : Number(stateJson.st || 0);

  const handleVerifyPin = () => {
    const clean = normalizeJoinCode(pinInput);
    if (!isValidJoinCode(clean)) {
      setPinError('Entre le code PIN à 4 chiffres affiché sur l’écran principal.');
      return;
    }
    if (!liveRace?.join_code) {
      setPinError('Cette course n’accepte pas encore les téléphones compagnons.');
      return;
    }
    if (clean !== liveRace.join_code) {
      setPinError('Code PIN incorrect. Vérifie le code sur l’écran principal.');
      return;
    }
    setPinError(null);
    setVerifiedPin(clean);
  };

  const toggleSelectPlayer = (playerId) => {
    const existingClaim = claimByPlayerId[playerId];
    if (existingClaim && existingClaim.device_id !== deviceId) return;
    setSelectedIds((curr) =>
      curr.includes(playerId) ? curr.filter((id) => id !== playerId) : [...curr, playerId]
    );
  };

  const handleConfirmClaims = async () => {
    if (!deviceId || !verifiedPin) return;
    const targets = Array.from(new Set([...myClaimedIds, ...selectedIds]));
    if (targets.length === 0) {
      showFeedback('Sélectionne au moins un dossard à contrôler.', 'error');
      return;
    }
    setClaiming(true);
    let claimedCount = myClaimedIds.length;
    for (const pid of selectedIds) {
      if (myClaimedIds.includes(pid)) continue;
      const res = await claimCompanionPlayer({
        raceUid,
        playerId: pid,
        deviceId,
        joinCode: verifiedPin,
      });
      if (!res.ok) {
        showFeedback(res.error || 'Dossard indisponible.', 'error');
      } else {
        claimedCount += 1;
      }
    }
    const { claims: refreshed } = await fetchCompanionClaims(raceUid);
    setClaims(refreshed || []);
    setClaiming(false);
    setSelectedIds([]);
    if (claimedCount > 0 || (refreshed || []).some((c) => c.device_id === deviceId)) {
      hasAutoSwitchedToControlRef.current = true;
      setMode('control');
    }
  };

  const handleReleaseMine = async (playerId) => {
    if (!deviceId) return;
    selfReleasedIdsRef.current.add(playerId);
    const res = await releaseCompanionClaim({
      raceUid,
      playerId,
      deviceId,
    });
    if (!res.ok) {
      selfReleasedIdsRef.current.delete(playerId);
      showFeedback(res.error || 'Impossible de libérer.', 'error');
      return;
    }
    const { claims: refreshed } = await fetchCompanionClaims(raceUid);
    setClaims(refreshed || []);
    showFeedback('Dossard libéré.', 'info');
  };

  const handleSendAction = async (player, actionType) => {
    if (!deviceId || !verifiedPin || !player) return;

    if (pendingByPlayer[player.id]) {
      showFeedback('Envoi en cours…', 'info');
      return;
    }

    if (actionType === 'ADVANCE') {
      const rem = getRemainingCooldownMs(
        lastAdvanceByPlayer[player.id],
        Date.now(),
        COMPANION_ADVANCE_COOLDOWN_MS
      );
      if (rem > 0) {
        showFeedback(`Cooldown actif : attends ${Math.ceil(rem / 1000)}s.`, 'info');
        return;
      }
      setLastAdvanceByPlayer((curr) => ({ ...curr, [player.id]: Date.now() }));
    } else {
      setConfirmVomiId(null);
    }

    setSendingByPlayer((curr) => ({ ...curr, [player.id]: true }));
    setPendingByPlayer((curr) => ({
      ...curr,
      [player.id]: { id: null, actionType },
    }));
    showPlayerVerdict(player.id, { tone: 'info', text: 'Envoi en cours…' });
    showFeedback('Envoi en cours…', 'info');

    const res = await sendCompanionAction({
      raceUid,
      joinCode: verifiedPin,
      deviceId,
      playerId: player.id,
      actionType,
    });
    setSendingByPlayer((curr) => ({ ...curr, [player.id]: false }));

    if (res.error || !res.action) {
      setPendingByPlayer((curr) => {
        const next = { ...curr };
        delete next[player.id];
        return next;
      });
      if (actionType === 'ADVANCE') {
        setLastAdvanceByPlayer((curr) => {
          const next = { ...curr };
          delete next[player.id];
          return next;
        });
      }
      const errMsg = res.error || "Impossible d'envoyer l'action.";
      showPlayerVerdict(player.id, { tone: 'error', text: `⚠ ${errMsg}` });
      showFeedback(errMsg, 'error');
      return;
    }

    const actionKey = String(res.action.id);
    if (res.action.status && res.action.status !== 'pending') {
      applyActionVerdict(res.action);
      return;
    }

    if (!handledVerdictIdsRef.current.has(actionKey)) {
      pendingActionIdsRef.current[actionKey] = player.id;
      setPendingByPlayer((curr) => ({
        ...curr,
        [player.id]: { id: res.action.id, actionType },
      }));
    }
  };

  const myPlayers = useMemo(
    () => players.filter((p) => myClaimedIds.includes(p.id)),
    [players, myClaimedIds]
  );

  const preselectedId = useMemo(
    () => findPreselectedPlayerId(players, linkedProfile),
    [players, linkedProfile]
  );

  const handleRetryLoad = () => {
    setLoading(true);
    setLoadError(null);
    refreshAll();
  };

  const renderAccountButton = () => {
    if (!cloudEnabled) return null;
    return (
      <TouchableOpacity
        style={[
          styles.accountMiniBtn,
          linkedProfile && styles.accountMiniBtnVerified,
          !linkedProfile && authUser && styles.accountMiniBtnConnected,
        ]}
        onPress={openAccountModal}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Ouvrir Mon Compte Coureur"
      >
        <Text
          style={[
            styles.accountMiniBtnText,
            linkedProfile && { color: COLORS.green },
            !linkedProfile && authUser && { color: COLORS.cyan },
          ]}
          numberOfLines={1}
        >
          {linkedProfile
            ? `✓ ${linkedProfile.name.toUpperCase()}`
            : authUser
              ? '👤 LIER PROFIL'
              : '👤 MON COMPTE COUREUR'}
        </Text>
      </TouchableOpacity>
    );
  };

  // =========================================================================
  // LOADING / ERROR STATES
  // =========================================================================
  if (loading) {
    return (
      <View style={[styles.container, styles.centered, { paddingTop: insets.top }]}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />
        <ActivityIndicator size="large" color={COLORS.cyan} />
        <Text style={styles.loadingText}>CONNEXION À LA COURSE...</Text>
      </View>
    );
  }

  if (!cloudEnabled || loadError || !liveRace) {
    return (
      <View style={[styles.container, styles.centered, { padding: 20, paddingTop: insets.top }]}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />
        <View style={styles.card}>
          <CobbleRibbon color={COLORS.red} bgColor={COLORS.bgDeep} rows={1} cellSize={12} width={440} />
          <View style={styles.cardBody}>
            <Text style={[styles.eyebrow, { color: COLORS.red }]}>MODE COMPAGNON</Text>
            <Text style={styles.title}>
              {!cloudEnabled ? 'SUPABASE NON CONFIGURÉ' : 'COURSE INTROUVABLE'}
            </Text>
            <Text style={styles.desc}>
              {loadError || "Cette course n'existe pas, n'est pas encore synchronisée ou n'est plus active."}
            </Text>
            {cloudEnabled && Boolean(raceUid) && (
              <FlandersButton
                label="↻  RÉESSAYER"
                onPress={handleRetryLoad}
                bgColor={COLORS.cyan}
              />
            )}
            <FlandersButton
              label="RETOUR À L'ACCUEIL"
              onPress={() => navigation.reset({ index: 0, routes: [{ name: 'Home' }] })}
              bgColor={COLORS.yellow}
              variant={cloudEnabled && Boolean(raceUid) ? 'ghost' : 'solid'}
            />
          </View>
        </View>
      </View>
    );
  }

  // =========================================================================
  // RACE ALREADY ENDED (CHECKED BEFORE PIN GATE)
  // =========================================================================
  if (isEnded) {
    return (
      <View style={[styles.container, styles.centered, { padding: 20, paddingTop: insets.top }]}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />
        <View style={styles.card}>
          <CobbleRibbon color={COLORS.yellow} bgColor={COLORS.bgDeep} rows={1} cellSize={12} width={440} />
          <View style={styles.cardBody}>
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.eyebrow, { color: COLORS.yellow, flex: 1 }]}>
                COURSE TERMINÉE • {liveRace.stage_title}
              </Text>
              {renderAccountButton()}
            </View>
            <Text style={styles.title}>
              {liveRace.status === 'abandoned' ? 'COURSE ABANDONNÉE' : 'ARRIVÉE OFFICIELLE'}
            </Text>
            <Text style={styles.desc}>
              Merci d'avoir utilisé le mode compagnon ! Consulte les résultats finaux sur l'écran principal ou dans le tableau des scores.
            </Text>
            <FlandersButton
              label="TABLEAU DES SCORES"
              onPress={() => navigation.navigate('Scoreboard')}
              bgColor={COLORS.cyan}
            />
            <FlandersButton
              label="ACCUEIL"
              onPress={() => navigation.reset({ index: 0, routes: [{ name: 'Home' }] })}
              variant="ghost"
            />
          </View>
        </View>
      </View>
    );
  }

  // =========================================================================
  // STEP 1 : PIN VERIFICATION
  // =========================================================================
  if (!verifiedPin) {
    return (
      <View style={[styles.container, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }]}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />
        <ScrollView contentContainerStyle={styles.centeredScroll} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <CobbleRibbon color={COLORS.cyan} bgColor={COLORS.bgDeep} rows={1} cellSize={12} width={440} />
            <View style={styles.cardBody}>
              <View style={styles.cardHeaderRow}>
                <Text style={[styles.eyebrow, { color: COLORS.cyan, flex: 1 }]}>
                  📱 MODE COMPAGNON • {liveRace.stage_title}
                </Text>
                {renderAccountButton()}
              </View>
              <Text style={styles.title}>CODE PIN REQUIS</Text>
              <Text style={styles.desc}>
                Entre le code à 4 chiffres affiché dans la fenêtre « REJOINDRE (QR) » sur l'écran principal.
              </Text>

              <TextInput
                style={styles.pinInput}
                placeholder="0000"
                placeholderTextColor={COLORS.textMuted}
                value={pinInput}
                onChangeText={(txt) => {
                  setPinInput(normalizeJoinCode(txt));
                  setPinError(null);
                }}
                keyboardType="number-pad"
                maxLength={4}
                autoFocus
                onSubmitEditing={handleVerifyPin}
              />

              {pinError ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>⚠ {pinError}</Text>
                </View>
              ) : null}

              <FlandersButton
                label="REJOINDRE LA COURSE  →"
                onPress={handleVerifyPin}
                disabled={pinInput.length !== 4}
                bgColor={COLORS.cyan}
              />
              <FlandersButton
                label="ANNULER"
                onPress={() => navigation.reset({ index: 0, routes: [{ name: 'Home' }] })}
                variant="ghost"
              />
            </View>
          </View>
        </ScrollView>
      </View>
    );
  }

  // =========================================================================
  // STEP 2 & 3 : HEADER + SELECTOR OR CONTROLLER
  // =========================================================================
  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      {/* Top compact header */}
      <View style={styles.topBar}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.topEyebrow} numberOfLines={1}>
            {isPaused ? '⏸ EN PAUSE' : '● EN DIRECT'} • {liveRace.stage_title}
          </Text>
          <Text style={styles.topMeta}>
            ⏱ {formatGlobalTime(interpolatedGlobalTimer)} • PIN {verifiedPin}
          </Text>
        </View>
        <View style={styles.topBarActions}>
          {renderAccountButton()}
          {mode === 'control' ? (
            <TouchableOpacity
              style={styles.topSwitchBtn}
              onPress={() => setMode('select')}
              accessibilityRole="button"
            >
              <Text style={styles.topSwitchBtnText}>DOSSARDS ({myClaimedIds.length})</Text>
            </TouchableOpacity>
          ) : myClaimedIds.length > 0 ? (
            <TouchableOpacity
              style={[styles.topSwitchBtn, { borderColor: COLORS.green }]}
              onPress={() => setMode('control')}
              accessibilityRole="button"
            >
              <Text style={[styles.topSwitchBtnText, { color: COLORS.green }]}>CONTRÔLER →</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Race announcement banner from Admin */}
      {liveRace.active_announcement ? (
        <View style={styles.announcementBar}>
          <Text style={styles.announcementText} numberOfLines={2}>
            📢 {liveRace.active_announcement}
          </Text>
        </View>
      ) : null}

      {/* Pif Paf status banner */}
      {stateJson.spr && (
        <View
          style={[
            styles.pifBanner,
            { backgroundColor: stateJson.pifPafPendingRanking || interpolatedSt <= 60 ? COLORS.red : COLORS.cyan },
          ]}
        >
          <Text
            style={[
              styles.pifBannerText,
              { color: stateJson.pifPafPendingRanking || interpolatedSt <= 60 ? COLORS.white : COLORS.ink },
            ]}
          >
            {stateJson.pifPafPendingRanking
              ? '🏁 PIF PAF TERMINÉ — CLASSEMENT EN COURS SUR L’HÔTE'
              : `⏱ PIF PAF EN COURS • ${formatTime(interpolatedSt)}`}
          </Text>
        </View>
      )}

      {/* Feedback toast */}
      {feedback ? (
        <View
          style={[
            styles.feedbackBar,
            {
              backgroundColor:
                feedback.tone === 'error'
                  ? COLORS.red
                  : feedback.tone === 'success'
                    ? COLORS.green
                    : COLORS.yellow,
            },
          ]}
        >
          <Text
            style={[
              styles.feedbackText,
              { color: feedback.tone === 'error' ? COLORS.white : COLORS.ink },
            ]}
          >
            {feedback.text}
          </Text>
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 24, 32) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {mode === 'select' ? (
          /* ================================================================
           * ÉTAPE 2 : SÉLECTION / REVENDICATION DES DOSSARDS (1 OU PLUSIEURS)
           * ================================================================ */
          <View style={{ gap: 10 }}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.eyebrow, { color: COLORS.cyan }]}>
                CHOISIS TON / TES DOSSARD(S)
              </Text>
              <Text style={styles.sectionHint}>
                Tu peux sélectionner plusieurs coureurs pour partager ce téléphone avec un ami.
              </Text>
            </View>

            {players.map((p) => {
              const claim = claimByPlayerId[p.id];
              const isMine = Boolean(claim && claim.device_id === deviceId);
              const isTakenByOther = Boolean(claim && claim.device_id !== deviceId);
              const isSelected = selectedIds.includes(p.id);
              const isVerifiedMatch = preselectedId === p.id;
              const dossard = String(p.n).padStart(2, '0');

              return (
                <TouchableOpacity
                  key={p.id}
                  style={[
                    styles.selectRow,
                    isMine && { borderColor: COLORS.green, backgroundColor: '#0A1E13' },
                    !isMine && isSelected && { borderColor: COLORS.cyan, backgroundColor: '#0C1E24' },
                    isTakenByOther && { opacity: 0.45 },
                  ]}
                  onPress={() => (isMine ? null : toggleSelectPlayer(p.id))}
                  disabled={isTakenByOther}
                  activeOpacity={0.82}
                  accessibilityRole="button"
                >
                  <SectorBadge
                    type="number"
                    label={dossard}
                    size={32}
                    bgColor={isMine ? COLORS.green : isSelected ? COLORS.cyan : COLORS.yellow}
                    inkColor={COLORS.ink}
                  />
                  {p.photo ? (
                    <Image source={{ uri: p.photo }} style={styles.selectAvatar} />
                  ) : (
                    <View style={styles.selectAvatarPlaceholder}>
                      <Text style={styles.selectInitial}>
                        {String(p.name || '?').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <Text style={styles.selectName} numberOfLines={1}>
                        {p.name}
                      </Text>
                      {isVerifiedMatch && (
                        <MetaPill text="✓ PROFIL VÉRIFIÉ" color={COLORS.green} />
                      )}
                    </View>
                    <Text style={styles.selectMeta}>
                      LVL {String(p.lvl).padStart(2, '0')} / {stageLength}
                      {p.dnf ? ' • DNF' : p.dope ? ' • DOPÉ' : p.f ? ' • FINI' : ''}
                    </Text>
                  </View>

                  {isMine ? (
                    <TouchableOpacity
                      style={styles.releaseMiniBtn}
                      onPress={() => handleReleaseMine(p.id)}
                    >
                      <Text style={styles.releaseMiniText}>LIBÉRER</Text>
                    </TouchableOpacity>
                  ) : isTakenByOther ? (
                    <View style={styles.takenPill}>
                      <Text style={styles.takenPillText}>PRIS</Text>
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.pickPill,
                        isSelected && { backgroundColor: COLORS.cyan, borderColor: COLORS.cyan },
                      ]}
                    >
                      <Text style={[styles.pickPillText, isSelected && { color: COLORS.ink }]}>
                        {isSelected ? '✓ CHOISI' : '+ CHOISIR'}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}

            <FlandersButton
              label={
                claiming
                  ? 'LIAISON...'
                  : `CONTRÔLER MES DOSSARDS (${new Set([...myClaimedIds, ...selectedIds]).size})  →`
              }
              onPress={handleConfirmClaims}
              disabled={claiming || new Set([...myClaimedIds, ...selectedIds]).size === 0}
              bgColor={COLORS.yellow}
              style={{ marginTop: 8 }}
            />
          </View>
        ) : (
          /* ================================================================
           * ÉTAPE 3 : CONTRÔLEUR MOBILE POUR LES DOSSARDS REVENDIQUÉS
           * ================================================================ */
          <View style={{ gap: 14 }}>
            {myPlayers.map((p) => {
              const isWaitingPifPaf =
                p.lvl === stageLength && !p.f && stateJson.spr && (interpolatedSt > 0 || stateJson.pifPafPendingRanking);
              const isValidatedFinish = p.f && Number(p.t) <= 0;
              const isFrozen = isPaused || isEnded || p.dnf || p.dope || isValidatedFinish || isWaitingPifPaf;
              const displayTimer = isFrozen
                ? Math.max(0, Number(p.t) || 0)
                : Math.max(0, (Number(p.t) || 0) - elapsedSinceSnapSec);
              const pos = posMap[p.id] || '-';
              const remCooldownMs = getRemainingCooldownMs(
                lastAdvanceByPlayer[p.id],
                nowMs,
                COMPANION_ADVANCE_COOLDOWN_MS
              );
              const remCooldownSec = Math.ceil(remCooldownMs / 1000);
              const sending = Boolean(sendingByPlayer[p.id]);
              const pendingAction = pendingByPlayer[p.id] || null;
              const isAwaitingVerdict = sending || Boolean(pendingAction);
              const playerVerdict = verdictByPlayer[p.id] || null;
              const canAdvance =
                !isPaused &&
                !isEnded &&
                !p.dnf &&
                !p.dope &&
                !p.f &&
                !isWaitingPifPaf &&
                !isAwaitingVerdict &&
                remCooldownMs === 0;
              const canVomi =
                !isPaused &&
                !isEnded &&
                !p.dnf &&
                !p.dope &&
                !isValidatedFinish &&
                (p.f || p.lvl > 1) &&
                !isAwaitingVerdict;

              const accent = p.dnf
                ? '#666666'
                : p.dope
                  ? COLORS.purpleBright
                  : p.f
                    ? isValidatedFinish
                      ? COLORS.green
                      : COLORS.purpleBright
                    : isWaitingPifPaf
                      ? COLORS.cyan
                      : p.isPunctured
                        ? COLORS.orange
                        : displayTimer <= 30
                          ? COLORS.red
                          : displayTimer <= 90
                            ? COLORS.yellow
                            : COLORS.green;

              return (
                <View key={p.id} style={[styles.riderControlCard, { borderColor: accent }]}>
                  {/* Top identity row */}
                  <View style={styles.controlHeader}>
                    <SectorBadge
                      type="number"
                      label={String(p.n).padStart(2, '0')}
                      size={36}
                      bgColor={accent}
                      inkColor={getInkForColor(accent)}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.controlName} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text style={styles.controlSub}>
                        {p.dnf || p.dope ? 'HORS COURSE' : `POSITION ${pos} / ${posTotal || '-'}`}
                      </Text>
                    </View>
                    <View style={styles.controlLevelBox}>
                      <Text style={[styles.controlLevelVal, { color: accent }]}>
                        {p.lvl}/{stageLength}
                      </Text>
                      <Text style={styles.controlLevelLbl}>NIVEAU</Text>
                    </View>
                  </View>

                  {/* Badges status */}
                  <View style={styles.badgesRow}>
                    {p.isPunctured && <MetaPill text="🔧 CREVAISON X2" color={COLORS.orange} />}
                    {isWaitingPifPaf && <MetaPill text="ATTENTE PIF PAF" color={COLORS.cyan} />}
                    {p.dnf && <MetaPill text="DNF • ÉLIMINÉ" color={COLORS.red} />}
                    {p.dope && <MetaPill text="DOPÉ • DISQ" color={COLORS.purpleBright} />}
                    {p.f && (
                      <MetaPill
                        text={isValidatedFinish ? 'ARRIVÉE VALIDÉE ✓' : 'ARRIVÉ • SURSIS'}
                        color={isValidatedFinish ? COLORS.green : COLORS.purpleBright}
                      />
                    )}
                    {isPaused && <MetaPill text="⏸ PAUSE" color={COLORS.yellow} />}
                  </View>

                  {/* Big personal timer */}
                  <View style={styles.timerBox}>
                    <Text
                      style={[
                        styles.bigTimer,
                        { color: displayTimer <= 90 && !p.f && !p.dnf && !p.dope ? accent : COLORS.white },
                      ]}
                    >
                      {p.dope
                        ? 'DISQ'
                        : isValidatedFinish
                          ? '✓ OK'
                          : isWaitingPifPaf
                            ? 'PIF PAF'
                            : formatTime(displayTimer)}
                    </Text>
                  </View>

                  {/* Per-player live verdict badge */}
                  {playerVerdict ? (
                    <View
                      style={[
                        styles.verdictBanner,
                        playerVerdict.tone === 'success'
                          ? styles.verdictSuccess
                          : playerVerdict.tone === 'error'
                            ? styles.verdictError
                            : styles.verdictPending,
                      ]}
                    >
                      <Text style={styles.verdictText} numberOfLines={2}>
                        {playerVerdict.text}
                      </Text>
                    </View>
                  ) : null}

                  {/* 2 BIG ACTION BUTTONS */}
                  <View style={{ gap: 10 }}>
                    <FlandersButton
                      label={
                        isAwaitingVerdict
                          ? 'ENVOI EN COURS…'
                          : remCooldownSec > 0
                            ? `ATTENDS ${remCooldownSec}s...`
                            : 'NIVEAU SUIVANT (+1)  →'
                      }
                      onPress={() => handleSendAction(p, 'ADVANCE')}
                      disabled={!canAdvance}
                      bgColor={COLORS.yellow}
                      style={styles.bigAdvanceBtn}
                      textStyle={styles.bigAdvanceText}
                    />

                    {confirmVomiId === p.id ? (
                      <View style={styles.vomiConfirmBox}>
                        <Text style={styles.vomiConfirmLabel}>
                          {p.f
                            ? 'CONFIRMER ? (DISQUALIFIÉ DOPÉ)'
                            : 'CONFIRMER VOMI (-1 LVL) ?'}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <FlandersButton
                            label="NON"
                            onPress={() => setConfirmVomiId(null)}
                            variant="ghost"
                            style={{ flex: 1, paddingVertical: 12 }}
                          />
                          <FlandersButton
                            label="OUI 🤮"
                            onPress={() => handleSendAction(p, 'VOMI')}
                            disabled={!canVomi}
                            bgColor={COLORS.red}
                            style={{ flex: 1, paddingVertical: 12 }}
                          />
                        </View>
                      </View>
                    ) : (
                      <FlandersButton
                        label="VOMI (🤮)"
                        onPress={() => setConfirmVomiId(p.id)}
                        disabled={!canVomi}
                        variant="outline"
                        bgColor={COLORS.red}
                        style={styles.bigVomiBtn}
                      />
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  centered: { justifyContent: 'center', alignItems: 'center' },
  centeredScroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 18 },
  loadingText: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 11,
    marginTop: 14,
    letterSpacing: 1.2,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
    ...SHAPES.cardLg,
  },
  cardBody: { padding: 22, gap: 12 },
  eyebrow: { fontFamily: FONTS.pixel, fontSize: 10, letterSpacing: 1.1 },
  title: { fontFamily: FONTS.display, color: COLORS.white, fontSize: 22, fontWeight: '900' },
  desc: { fontFamily: FONTS.display, color: COLORS.textSecondary, fontSize: 13, lineHeight: 19 },
  pinInput: {
    fontFamily: FONTS.mono,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 2,
    borderColor: COLORS.cyan,
    color: COLORS.white,
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: 12,
    textAlign: 'center',
    paddingVertical: 14,
    ...SHAPES.tile,
  },
  errorBox: {
    backgroundColor: '#2A080A',
    borderWidth: 1,
    borderColor: COLORS.red,
    padding: 10,
    ...SHAPES.badge,
  },
  errorText: { fontFamily: FONTS.display, color: COLORS.white, fontSize: 12, fontWeight: '700' },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: COLORS.bgDeep,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  topEyebrow: { fontFamily: FONTS.pixel, color: COLORS.cyan, fontSize: 9, letterSpacing: 0.8 },
  topMeta: { fontFamily: FONTS.mono, color: COLORS.textSecondary, fontSize: 11, marginTop: 2 },
  topSwitchBtn: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...SHAPES.badge,
  },
  topSwitchBtnText: { fontFamily: FONTS.mono, color: COLORS.yellow, fontSize: 10, fontWeight: '800' },
  topBarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  accountMiniBtn: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 8,
    paddingVertical: 7,
    maxWidth: 155,
    ...SHAPES.badge,
  },
  accountMiniBtnVerified: {
    borderColor: COLORS.green,
    backgroundColor: '#0A1E13',
  },
  accountMiniBtnConnected: {
    borderColor: COLORS.cyan,
    backgroundColor: '#0C1E24',
  },
  accountMiniBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  verdictBanner: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...SHAPES.badge,
  },
  verdictSuccess: {
    backgroundColor: '#0A2416',
    borderColor: COLORS.green,
  },
  verdictError: {
    backgroundColor: '#2A080A',
    borderColor: COLORS.red,
  },
  verdictPending: {
    backgroundColor: '#0C1E24',
    borderColor: COLORS.cyan,
  },
  verdictText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '800',
    textAlign: 'center',
  },

  announcementBar: {
    backgroundColor: COLORS.yellow,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  announcementText: {
    fontFamily: FONTS.display,
    color: COLORS.ink,
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  pifBanner: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
  },
  pifBannerText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  feedbackBar: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
  },
  feedbackText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '800',
  },

  scrollContent: {
    padding: 14,
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
  },
  sectionHeader: { gap: 4, marginBottom: 4 },
  sectionHint: { fontFamily: FONTS.display, color: COLORS.textSecondary, fontSize: 12, lineHeight: 17 },

  selectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 11,
    ...SHAPES.tile,
  },
  selectAvatar: { width: 36, height: 36, borderRadius: 4 },
  selectAvatarPlaceholder: {
    width: 36,
    height: 36,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 4,
  },
  selectInitial: { fontFamily: FONTS.display, color: COLORS.yellow, fontSize: 15, fontWeight: '900' },
  selectName: { fontFamily: FONTS.display, color: COLORS.white, fontSize: 15, fontWeight: '900', textTransform: 'uppercase' },
  selectMeta: { fontFamily: FONTS.mono, color: COLORS.textSecondary, fontSize: 10, marginTop: 2 },
  pickPill: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.bgDeep,
    paddingHorizontal: 9,
    paddingVertical: 6,
    ...SHAPES.badge,
  },
  pickPillText: { fontFamily: FONTS.mono, color: COLORS.white, fontSize: 9, fontWeight: '800' },
  takenPill: {
    backgroundColor: COLORS.surfaceElevated,
    paddingHorizontal: 9,
    paddingVertical: 6,
    ...SHAPES.badge,
  },
  takenPillText: { fontFamily: FONTS.mono, color: COLORS.textMuted, fontSize: 9, fontWeight: '800' },
  releaseMiniBtn: {
    backgroundColor: COLORS.red,
    paddingHorizontal: 9,
    paddingVertical: 6,
    ...SHAPES.badge,
  },
  releaseMiniText: { fontFamily: FONTS.mono, color: COLORS.white, fontSize: 9, fontWeight: '900' },

  riderControlCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    padding: 16,
    gap: 12,
    ...SHAPES.cardLg,
  },
  controlHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  controlName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 20,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  controlSub: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  controlLevelBox: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  controlLevelVal: {
    fontFamily: FONTS.mono,
    fontSize: 17,
    fontWeight: '900',
  },
  controlLevelLbl: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 8,
    letterSpacing: 1,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  timerBox: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 14,
    alignItems: 'center',
    ...SHAPES.tile,
  },
  bigTimer: {
    fontFamily: FONTS.mono,
    fontSize: 44,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  bigAdvanceBtn: {
    paddingVertical: 18,
  },
  bigAdvanceText: {
    fontSize: 15,
    letterSpacing: 1.2,
  },
  bigVomiBtn: {
    paddingVertical: 14,
  },
  vomiConfirmBox: {
    backgroundColor: '#2A080A',
    borderWidth: 1.5,
    borderColor: COLORS.red,
    padding: 12,
    gap: 8,
    ...SHAPES.tile,
  },
  vomiConfirmLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '900',
    textAlign: 'center',
    letterSpacing: 0.7,
  },
});
