// src/screens/GameScreen.js
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  StatusBar,
  Modal,
  Image,
  Animated,
  ScrollView,
  AppState,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeepAwake } from 'expo-keep-awake';
import Svg, { Polyline, Defs, LinearGradient, Stop, Path, Line, Rect } from 'react-native-svg';
import { STAGES } from '../data/StagesData';
import {
  PIF_PAF_DURATION,
  MAX_REVIVES_PER_PLAYER,
  createInitialRaceState,
  tickRaceState,
  pressPlayer,
  vomiPlayer,
  penalizePlayerLevel,
  revivePlayer,
  completePifPafRanking,
  canUndo,
  getLastUndoLabel,
  undoLastAction,
  areAllSurvivorsAtFinalLevel,
  triggerEarlyPifPafRanking,
  getPositions,
  getPlayersAtPifPaf,
  isRaceOver,
  areAllEliminated,
  formatTime,
  formatGlobalTime,
  generateJoinCode,
  generateHostToken,
} from '../utils/gameLogic';
import {
  buildCompanionJoinUrl,
  processCompanionAction,
  appendCompanionLog,
} from '../utils/companionLogic';
import {
  fetchCompanionClaims,
  subscribeCompanionClaims,
  releaseCompanionClaim,
  fetchPendingCompanionActions,
  subscribeCompanionActions,
  acknowledgeCompanionAction,
} from '../utils/companionService';
import { isSupabaseConfigured } from '../utils/supabaseClient';
import QrCodeSvg from '../components/QrCodeSvg';
import { saveActiveRace, clearActiveRace } from '../utils/storage';
import {
  DEFAULT_GAME_SETTINGS,
  resolveStageConfig,
} from '../utils/gameConfig';
import { applyAdminRaceCommand } from '../utils/adminRaceCommands';
import {
  fetchGameSettings,
  publishLiveRaceState,
  markLiveRaceStatus,
  fetchPendingRaceCommands,
  acknowledgeRaceCommand,
  subscribeToRaceCommands,
} from '../utils/adminService';
import { useScreenWakeLock } from '../utils/useScreenWakeLock';
import { useKeyboardShortcuts } from '../utils/useKeyboardShortcuts';
import { COLORS, FONTS, SHAPES, LAYOUT, getInkForColor } from '../theme/flandersTheme';
import {
  SectorBadge,
  CobbleRibbon,
  FlandersButton,
} from '../components/FlandersUI';

const CHART_PAD_X = 18;
const MAX_RACE_WIDTH = LAYOUT.maxRaceWidth;

export default function GameScreen({ route, navigation }) {
  useKeepAwake();

  const { width: SW, height: SH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const useNativeDriver = Platform.OS !== 'web';
  const CH = SH < 520 ? 114 : SH < 680 ? 148 : 185;

  const {
    players: initP = [],
    stageKey,
    restoredRace = null,
    gameSettings: initialGameSettings = null,
  } = route.params || {};

  const [gameSettings, setGameSettings] = useState(
    () => initialGameSettings || DEFAULT_GAME_SETTINGS
  );
  const currentStage = useMemo(
    () => resolveStageConfig(stageKey, STAGES[stageKey] || null, gameSettings),
    [stageKey, gameSettings]
  );
  const pifPafDuration = gameSettings?.pif_paf_duration || PIF_PAF_DURATION;

  // --- ÉTAT PRINCIPAL DE LA COURSE ---
  const [raceState, setRaceState] = useState(() => {
    const initialStage = resolveStageConfig(
      stageKey,
      STAGES[stageKey] || null,
      initialGameSettings || DEFAULT_GAME_SETTINGS
    );
    const initialPifPaf = initialGameSettings?.pif_paf_duration || PIF_PAF_DURATION;
    if (restoredRace && restoredRace.stageKey === stageKey && Array.isArray(restoredRace.ps)) {
      const existingHostToken =
        typeof restoredRace.hostToken === 'string' && restoredRace.hostToken.trim().length >= 16
          ? restoredRace.hostToken.trim()
          : generateHostToken();
      return {
        ...restoredRace,
        joinCode: /^\d{4}$/.test(String(restoredRace.joinCode || ''))
          ? String(restoredRace.joinCode)
          : generateJoinCode(),
        hostToken: existingHostToken,
      };
    }
    return createInitialRaceState(initP, stageKey, initialStage, undefined, initialPifPaf, {
      ravitoEnabled: Boolean((initialGameSettings || DEFAULT_GAME_SETTINGS)?.ravito_enabled),
    });
  });

  const raceRef = useRef(raceState);
  const commitState = useCallback((nextState) => {
    raceRef.current = nextState;
    setRaceState(nextState);
  }, []);

  // --- ÉTATS UI & MODALS ---
  const [paused, setPaused] = useState(false);
  const [ravitoLevel, setRavitoLevel] = useState(null);
  const [sprintAlertPlayer, setSprintAlertPlayer] = useState(null);
  const [punctureNotice, setPunctureNotice] = useState(null); // { id, name }
  const [showPifPafRanking, setShowPifPafRanking] = useState(false);
  const [pifPafRanking, setPifPafRanking] = useState([]);
  const [showQuitConfirm, setShowQuitConfirm] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [urlCopied, setUrlCopied] = useState(false);
  const [companionClaims, setCompanionClaims] = useState([]);
  const [companionLogs, setCompanionLogs] = useState([]);
  const [companionLogExpanded, setCompanionLogExpanded] = useState(false);
  const [penaltyToast, setPenaltyToast] = useState(null); // { name, level }
  const [adminAnnouncement, setAdminAnnouncement] = useState(null); // { message, tone }
  const punctureTimeoutRef = useRef(null);
  const penaltyTimeoutRef = useRef(null);
  const copyTimeoutRef = useRef(null);
  const companionClaimsRef = useRef({});
  const lastCompanionAdvanceRef = useRef({});
  const processedCompanionActionIdsRef = useRef(new Set());

  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  const announcementRef = useRef(adminAnnouncement);
  useEffect(() => {
    announcementRef.current = adminAnnouncement;
  }, [adminAnnouncement]);
  const currentStageRef = useRef(currentStage);
  useEffect(() => {
    currentStageRef.current = currentStage;
  }, [currentStage]);
  const pifPafDurationRef = useRef(pifPafDuration);
  useEffect(() => {
    pifPafDurationRef.current = pifPafDuration;
  }, [pifPafDuration]);
  const lastLivePushAtRef = useRef(0);
  const processedCommandIdsRef = useRef(new Set());

  // Charger les derniers paramètres globaux si non passés
  useEffect(() => {
    let mounted = true;
    fetchGameSettings().then(({ settings }) => {
      if (mounted && settings) {
        setGameSettings(settings);
        const nextRavito = Boolean(settings.ravito_enabled);
        if (raceRef.current && raceRef.current.ravitoEnabled !== nextRavito) {
          commitState({ ...raceRef.current, ravitoEnabled: nextRavito });
        }
      }
    });
    return () => {
      mounted = false;
    };
  }, [commitState]);

  const allowExitRef = useRef(false);
  const isFocusedRef = useRef(isFocused);
  useEffect(() => {
    isFocusedRef.current = isFocused;
  }, [isFocused]);
  const navTimeoutRef = useRef(null);
  const lastTickAtRef = useRef(Date.now());
  const lastSavedAtRef = useRef(0);

  const stageData = currentStage?.data || {};
  const stageHeights = currentStage?.heights || {};
  const STAGE_LENGTH = raceState.stageLength || 20;

  const raceFinished = isRaceOver(raceState);
  const allEliminated = areAllEliminated(raceState);
  const canUndoRace = canUndo(raceState);
  const lastUndoLabel = getLastUndoLabel(raceState);
  const allSurvivorsAtFinalLevel = areAllSurvivorsAtFinalLevel(raceState);

  // Auto-pause dès qu'une modal est ouverte, l'écran n'est pas focus, ou la course est terminée
  const isEffectivelyPaused =
    !currentStage ||
    paused ||
    !isFocused ||
    ravitoLevel !== null ||
    sprintAlertPlayer !== null ||
    showPifPafRanking ||
    showQuitConfirm ||
    raceFinished;

  // Undo autorisé même quand raceFinished === true (avant confirmation vers Podium)
  const isUndoAllowed =
    Boolean(currentStage) &&
    !paused &&
    isFocused &&
    ravitoLevel === null &&
    sprintAlertPlayer === null &&
    !showPifPafRanking &&
    !showQuitConfirm;

  // Maintien l'écran allumé sur Web (Safari/Chrome mobile, tablette, PC)
  useScreenWakeLock(!isEffectivelyPaused);

  const effectivePausedRef = useRef(isEffectivelyPaused);
  const undoAllowedRef = useRef(isUndoAllowed);
  useEffect(() => {
    undoAllowedRef.current = isUndoAllowed;
  }, [isUndoAllowed]);
  useEffect(() => {
    const wasPaused = effectivePausedRef.current;
    effectivePausedRef.current = isEffectivelyPaused;
    if (wasPaused && !isEffectivelyPaused) {
      lastTickAtRef.current = Date.now();
    }
  }, [isEffectivelyPaused]);

  useEffect(() => {
    return () => {
      if (navTimeoutRef.current) clearTimeout(navTimeoutRef.current);
      if (punctureTimeoutRef.current) clearTimeout(punctureTimeoutRef.current);
      if (penaltyTimeoutRef.current) clearTimeout(penaltyTimeoutRef.current);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  const pushLiveSnapshot = useCallback(
    (stateSnapshot, opts = {}) => {
      if (!currentStageRef.current || !stateSnapshot?.raceUid) return;
      lastLivePushAtRef.current = Date.now();
      publishLiveRaceState({
        raceState: stateSnapshot,
        stageTitle: currentStageRef.current.title,
        paused: opts.paused ?? effectivePausedRef.current,
        status: opts.status ?? null,
        activeAnnouncement:
          opts.activeAnnouncement !== undefined
            ? opts.activeAnnouncement
            : announcementRef.current?.message || null,
      });
    },
    []
  );

  useEffect(() => {
    if (!currentStage) return;
    if (raceFinished) {
      // Conserve la sauvegarde locale & passe la session en pause tant que le Host n'a pas confirmé vers Podium
      // (permet un ↶ ANNULER propre sur un DOPÉ ou un clic accidentel avant écriture DB).
      saveActiveRace(raceState);
      pushLiveSnapshot(raceState, { paused: true });
      return;
    }
    const now = Date.now();
    if (now - lastSavedAtRef.current >= 4000) {
      lastSavedAtRef.current = now;
      saveActiveRace(raceState);
    }
    if (now - lastLivePushAtRef.current >= 3000) {
      pushLiveSnapshot(raceState);
    }
  }, [raceState, raceFinished, currentStage, pushLiveSnapshot]);

  // Publication immédiate au montage et à chaque bascule pause effective / reprise (incluant modals)
  useEffect(() => {
    if (!currentStage || isRaceOver(raceRef.current)) return;
    pushLiveSnapshot(raceRef.current, { paused: isEffectivelyPaused });
  }, [isEffectivelyPaused, currentStage, pushLiveSnapshot]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'background' || nextAppState === 'inactive') {
        if (!isRaceOver(raceRef.current)) {
          saveActiveRace(raceRef.current);
        }
      }
    });
    return () => sub.remove();
  }, []);

  // Sauvegarde immédiate et protection contre la fermeture accidentelle d'onglet sur Web
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;

    const handlePageHide = () => {
      if (!isRaceOver(raceRef.current)) {
        saveActiveRace(raceRef.current);
      }
    };

    const handleBeforeUnload = (e) => {
      if (allowExitRef.current || isRaceOver(raceRef.current)) return;
      saveActiveRace(raceRef.current);
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      if (!isFocusedRef.current || allowExitRef.current || isRaceOver(raceRef.current)) {
        return;
      }
      e.preventDefault();
      setShowQuitConfirm(true);
    });
    return unsubscribe;
  }, [navigation]);

  const navigateToPodium = useCallback(
    (stateSnapshot, delayMs = 0) => {
      const go = () => {
        const over = isRaceOver(stateSnapshot);
        if (over) {
          clearActiveRace();
        } else {
          saveActiveRace(stateSnapshot);
        }
        navigation.navigate('Podium', {
          ranking: stateSnapshot.ranking,
          eliminated: stateSnapshot.ps.filter((p) => p.dnf || p.dope),
          allPlayers: stateSnapshot.ps,
          isGameOver: over,
          stageKey,
          stageTitle: currentStage?.title || '',
          globalTimer: stateSnapshot.globalTimer,
          raceUid: stateSnapshot.raceUid,
        });
      };
      if (navTimeoutRef.current) clearTimeout(navTimeoutRef.current);
      if (delayMs > 0) {
        navTimeoutRef.current = setTimeout(go, delayMs);
      } else {
        go();
      }
    },
    [navigation, currentStage]
  );

  const handleEvents = useCallback(
    (events, nextState) => {
      for (const ev of events) {
        switch (ev.type) {
          case 'SPRINT_ALERT':
            setSprintAlertPlayer(ev.player);
            break;
          case 'PUNCTURE':
            if (punctureTimeoutRef.current) clearTimeout(punctureTimeoutRef.current);
            setPunctureNotice({ id: ev.player.id, name: ev.player.name });
            punctureTimeoutRef.current = setTimeout(() => {
              setPunctureNotice(null);
              punctureTimeoutRef.current = null;
            }, 5000);
            break;
          case 'RAVITO':
            setRavitoLevel(ev.level);
            break;
          case 'OPEN_PIF_PAF':
            setPifPafRanking([]);
            setShowPifPafRanking(true);
            break;
          case 'PLAYER_FINISHED':
            saveActiveRace(nextState);
            if (!ev.isGameOver) {
              navigateToPodium(nextState, 400);
            }
            break;
          case 'RACE_OVER':
            // Aucune redirection automatique : l'overlay "🏁 COURSE TERMINÉE" permet de confirmer ou d'annuler
            saveActiveRace(nextState);
            pushLiveSnapshot(nextState, { paused: true });
            break;
          case 'ADMIN_ANNOUNCEMENT':
            if (ev.message) {
              setAdminAnnouncement({ message: ev.message, tone: ev.tone || 'yellow' });
            } else {
              setAdminAnnouncement(null);
            }
            break;
          case 'ADMIN_NOTICE':
            if (ev.message) {
              setAdminAnnouncement({ message: ev.message, tone: 'cyan' });
            }
            break;
          default:
            break;
        }
      }
    },
    [navigateToPodium, pushLiveSnapshot]
  );

  // --- RÉCEPTION DES COMMANDES ADMIN EN DIRECT (REALTIME + FALLBACK POLL) ---
  const processRemoteCommand = useCallback(
    async (cmd) => {
      if (!cmd || !cmd.id || processedCommandIdsRef.current.has(cmd.id)) return;
      processedCommandIdsRef.current.add(cmd.id);

      const stage = currentStageRef.current;
      if (!stage) {
        await acknowledgeRaceCommand(cmd.id, 'failed', 'Étape indisponible');
        return;
      }

      const result = applyAdminRaceCommand(raceRef.current, cmd, stage, {
        paused: pausedRef.current,
        pifPafDuration: pifPafDurationRef.current,
      });

      if (result.state !== raceRef.current) {
        commitState(result.state);
        lastSavedAtRef.current = Date.now();
        if (!isRaceOver(result.state)) {
          saveActiveRace(result.state);
        }
      }
      if (result.paused !== pausedRef.current) {
        pausedRef.current = result.paused;
        setPaused(result.paused);
      }

      if (result.events && result.events.length > 0) {
        handleEvents(result.events, result.state);
      }

      await acknowledgeRaceCommand(cmd.id, 'applied', result.note || 'OK');

      if (result.forceAction === 'FORCE_FINISH') {
        await clearActiveRace();
        pushLiveSnapshot(result.state, { status: 'finished', paused: false });
        allowExitRef.current = true;
        navigation.navigate('Podium', {
          ranking: result.state.ranking,
          eliminated: result.state.ps.filter((p) => p.dnf || p.dope),
          allPlayers: result.state.ps,
          isGameOver: true,
          stageKey,
          stageTitle: stage.title || '',
          globalTimer: result.state.globalTimer,
          raceUid: result.state.raceUid,
        });
        return;
      }

      if (result.forceAction === 'FORCE_ABORT') {
        await clearActiveRace();
        await markLiveRaceStatus(raceRef.current.raceUid, 'abandoned');
        allowExitRef.current = true;
        navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
        return;
      }

      const nextAnnouncementText =
        cmd.command_type === 'ANNOUNCEMENT'
          ? (cmd.payload?.message || '').trim() || null
          : undefined;
      pushLiveSnapshot(result.state, {
        paused: result.paused,
        activeAnnouncement: nextAnnouncementText,
      });
    },
    [commitState, handleEvents, navigation, pushLiveSnapshot, stageKey]
  );

  useEffect(() => {
    const uid = raceRef.current?.raceUid;
    if (!uid || !currentStage) return undefined;

    let active = true;
    const drainPending = async () => {
      const pending = await fetchPendingRaceCommands(uid);
      for (const cmd of pending) {
        if (!active) break;
        await processRemoteCommand(cmd);
      }
    };

    drainPending();
    const unsub = subscribeToRaceCommands(uid, (cmd) => {
      if (active) processRemoteCommand(cmd);
    });
    const poll = setInterval(() => {
      if (active && !isRaceOver(raceRef.current)) {
        drainPending();
      }
    }, 5000);

    return () => {
      active = false;
      unsub();
      clearInterval(poll);
    };
  }, [currentStage, processRemoteCommand]);

  // --- RÉCEPTION DES CLAIMS & ACTIONS COMPAGNON (QR CODE) ---
  const refreshCompanionClaims = useCallback(async () => {
    const uid = raceRef.current?.raceUid;
    if (!uid || !isSupabaseConfigured()) return;
    const { claims } = await fetchCompanionClaims(uid);
    const list = claims || [];
    setCompanionClaims(list);
    const map = {};
    for (const c of list) {
      map[c.player_id] = c.device_id;
    }
    companionClaimsRef.current = map;
  }, []);

  const processIncomingCompanionAction = useCallback(
    async (action) => {
      if (!action || !action.id || processedCompanionActionIdsRef.current.has(action.id)) return;
      processedCompanionActionIdsRef.current.add(action.id);

      const raceUid = raceRef.current?.raceUid;
      const hostToken = raceRef.current?.hostToken;
      const stage = currentStageRef.current;
      if (!stage) {
        await acknowledgeCompanionAction({
          actionId: action.id,
          raceUid,
          hostToken,
          status: 'rejected',
          resultNote: 'Étape indisponible',
        });
        return;
      }

      // Évite les faux rejets si le joueur a revendiqué son dossard juste avant de cliquer
      const currentOwner = companionClaimsRef.current[action.player_id];
      if (!currentOwner || (action.device_id && currentOwner !== action.device_id)) {
        await refreshCompanionClaims();
      }

      const result = processCompanionAction(raceRef.current, action, stage, {
        paused: effectivePausedRef.current,
        nowMs: Date.now(),
        lastAdvanceByPlayer: lastCompanionAdvanceRef.current,
        claimedByDevice: companionClaimsRef.current,
      });

      lastCompanionAdvanceRef.current = result.lastAdvanceByPlayer;

      if (result.logEntry) {
        setCompanionLogs((curr) => appendCompanionLog(curr, result.logEntry, 5));
      }

      if (result.accepted && result.state !== raceRef.current) {
        commitState(result.state);
        lastSavedAtRef.current = Date.now();
        saveActiveRace(result.state);
        pushLiveSnapshot(result.state, {
          paused: isRaceOver(result.state) ? true : effectivePausedRef.current,
        });
      }

      if (result.events && result.events.length > 0) {
        handleEvents(result.events, result.state);
      }

      await acknowledgeCompanionAction({
        actionId: action.id,
        raceUid,
        hostToken,
        status: result.status,
        resultNote: result.reason || '',
      });
    },
    [commitState, handleEvents, pushLiveSnapshot, refreshCompanionClaims]
  );

  useEffect(() => {
    const uid = raceRef.current?.raceUid;
    if (!uid || !currentStage || !isSupabaseConfigured()) return undefined;

    let active = true;
    const drainActions = async () => {
      const pending = await fetchPendingCompanionActions(uid);
      for (const act of pending) {
        if (!active) break;
        await processIncomingCompanionAction(act);
      }
    };

    refreshCompanionClaims();
    drainActions();

    const unsubClaims = subscribeCompanionClaims(uid, () => {
      if (active) refreshCompanionClaims();
    });
    const unsubActions = subscribeCompanionActions(uid, (act) => {
      if (active) processIncomingCompanionAction(act);
    });
    const poll = setInterval(() => {
      if (active && !isRaceOver(raceRef.current)) {
        drainActions();
      }
    }, 3000);

    return () => {
      active = false;
      unsubClaims();
      unsubActions();
      clearInterval(poll);
    };
  }, [currentStage, refreshCompanionClaims, processIncomingCompanionAction]);

  const handleReleaseClaim = useCallback(
    async (playerId) => {
      const uid = raceRef.current?.raceUid;
      const hostToken = raceRef.current?.hostToken;
      if (!uid || !playerId || !hostToken) return;
      const res = await releaseCompanionClaim({ raceUid: uid, playerId, hostToken });
      if (res.ok) {
        await refreshCompanionClaims();
      }
    },
    [refreshCompanionClaims]
  );

  const handlePenalize = useCallback(
    (id) => {
      if (!currentStage || isRaceOver(raceRef.current)) return;
      const target = raceRef.current.ps.find((p) => p.id === id);
      if (!target || target.dnf || target.dope || target.f || target.lvl <= 1) return;
      const next = penalizePlayerLevel(raceRef.current, stageData, id);
      if (next !== raceRef.current) {
        commitState(next);
        lastSavedAtRef.current = Date.now();
        saveActiveRace(next);
        pushLiveSnapshot(next);
        const updated = next.ps.find((p) => p.id === id);
        if (penaltyTimeoutRef.current) clearTimeout(penaltyTimeoutRef.current);
        setPenaltyToast({ name: target.name, level: updated?.lvl ?? target.lvl });
        penaltyTimeoutRef.current = setTimeout(() => {
          setPenaltyToast(null);
          penaltyTimeoutRef.current = null;
        }, 4500);
      }
    },
    [currentStage, stageData, commitState, pushLiveSnapshot]
  );

  const handleCopyJoinUrl = useCallback(async (url) => {
    if (!url || Platform.OS !== 'web' || typeof navigator === 'undefined') return;
    try {
      await navigator.clipboard?.writeText(url);
      setUrlCopied(true);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = setTimeout(() => {
        setUrlCopied(false);
        copyTimeoutRef.current = null;
      }, 2500);
    } catch {
      // Ignore clipboard permission errors
    }
  }, []);

  // --- TIMER BASÉ SUR L'HORODATAGE RÉEL ---
  useEffect(() => {
    if (!currentStage) return undefined;
    lastTickAtRef.current = Date.now();

    const clock = setInterval(() => {
      if (effectivePausedRef.current) {
        lastTickAtRef.current = Date.now();
        return;
      }
      const now = Date.now();
      const deltaSec = Math.floor((now - lastTickAtRef.current) / 1000);
      if (deltaSec >= 1) {
        lastTickAtRef.current += deltaSec * 1000;
        const { state: next, events } = tickRaceState(raceRef.current, deltaSec, currentStage);
        commitState(next);
        if (events.length > 0) {
          handleEvents(events, next);
        }
      }
    }, 500);

    return () => clearInterval(clock);
  }, [currentStage, commitState, handleEvents]);

  // --- ACTIONS JOUEURS ---
  const handlePress = useCallback(
    (id) => {
      if (effectivePausedRef.current || !currentStage) return;
      const { state: next, events } = pressPlayer(raceRef.current, id, currentStage);
      if (next !== raceRef.current) {
        commitState(next);
        lastSavedAtRef.current = Date.now();
        saveActiveRace(next);
        pushLiveSnapshot(next, { paused: isRaceOver(next) ? true : effectivePausedRef.current });
      }
      if (events.length > 0) {
        handleEvents(events, next);
      }
    },
    [currentStage, commitState, handleEvents, pushLiveSnapshot]
  );

  const handleVomi = useCallback(
    (id) => {
      if (effectivePausedRef.current || !currentStage) return;
      const { state: next, events } = vomiPlayer(raceRef.current, id, currentStage);
      if (next !== raceRef.current) {
        commitState(next);
        lastSavedAtRef.current = Date.now();
        saveActiveRace(next);
        pushLiveSnapshot(next, { paused: isRaceOver(next) ? true : effectivePausedRef.current });
      }
      if (events.length > 0) {
        handleEvents(events, next);
      }
    },
    [currentStage, commitState, handleEvents, pushLiveSnapshot]
  );

  const handleRevive = useCallback(
    (id) => {
      if (effectivePausedRef.current || !currentStage) return;
      const next = revivePlayer(raceRef.current, id, currentStage);
      if (next !== raceRef.current) {
        commitState(next);
        lastSavedAtRef.current = Date.now();
        saveActiveRace(next);
        pushLiveSnapshot(next);
      }
    },
    [currentStage, commitState, pushLiveSnapshot]
  );

  const handleUndo = useCallback(() => {
    if (!undoAllowedRef.current || !canUndo(raceRef.current)) return;
    if (navTimeoutRef.current) {
      clearTimeout(navTimeoutRef.current);
      navTimeoutRef.current = null;
    }
    if (penaltyTimeoutRef.current) {
      clearTimeout(penaltyTimeoutRef.current);
      penaltyTimeoutRef.current = null;
    }
    setPenaltyToast(null);
    const prev = undoLastAction(raceRef.current);
    if (prev !== raceRef.current) {
      commitState(prev);
      if (!prev.pifPafPendingRanking) {
        setShowPifPafRanking(false);
        setPifPafRanking([]);
      }
      setPunctureNotice((curr) => {
        if (!curr) return null;
        const stillPunctured = prev.ps.some((p) => p.id === curr.id && p.isPunctured);
        return stillPunctured ? curr : null;
      });
      lastSavedAtRef.current = Date.now();
      saveActiveRace(prev);
      pushLiveSnapshot(prev, { paused: isRaceOver(prev) ? true : pausedRef.current });
    }
  }, [commitState, pushLiveSnapshot]);

  const handleConfirmFinishAndPodium = useCallback(() => {
    const snapshot = raceRef.current;
    if (!snapshot) return;
    clearActiveRace();
    pushLiveSnapshot(snapshot, { status: 'finished', paused: false });
    navigateToPodium(snapshot, 0);
  }, [navigateToPodium, pushLiveSnapshot]);

  const handleOpenQrModal = useCallback(() => {
    if (raceRef.current?.globalTimer === 0 && !isRaceOver(raceRef.current)) {
      setPaused(true);
    }
    refreshCompanionClaims();
    setShowQrModal(true);
  }, [refreshCompanionClaims]);

  const handleOpenPifPafModal = useCallback(() => {
    setPifPafRanking([]);
    setShowPifPafRanking(true);
  }, []);

  const handleEarlyPifPaf = useCallback(() => {
    const next = triggerEarlyPifPafRanking(raceRef.current);
    if (next !== raceRef.current) {
      commitState(next);
      lastSavedAtRef.current = Date.now();
      saveActiveRace(next);
      pushLiveSnapshot(next);
      setPifPafRanking([]);
      setShowPifPafRanking(true);
    }
  }, [commitState, pushLiveSnapshot]);

  const handleValidatePifPaf = useCallback(() => {
    if (!currentStage) return;
    const { state: next, isGameOver: over } = completePifPafRanking(
      raceRef.current,
      pifPafRanking,
      currentStage
    );
    commitState(next);
    setShowPifPafRanking(false);
    setPifPafRanking([]);
    saveActiveRace(next);
    pushLiveSnapshot(next, { paused: over ? true : pausedRef.current });
  }, [currentStage, pifPafRanking, commitState, pushLiveSnapshot]);

  const handleSaveAndQuit = async () => {
    await saveActiveRace(raceRef.current);
    pushLiveSnapshot(raceRef.current, { status: 'paused', paused: true });
    allowExitRef.current = true;
    setShowQuitConfirm(false);
    navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
  };

  const handleAbandonRace = async () => {
    await clearActiveRace();
    await markLiveRaceStatus(raceRef.current.raceUid, 'abandoned');
    allowExitRef.current = true;
    setShowQuitConfirm(false);
    navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
  };

  // Raccourcis clavier natifs sur ordinateur (Espace/P = Pause, Z = Annuler, Échap = Fermer/Quitter, 1-9/0 = Coureur 1-10)
  useKeyboardShortcuts(
    (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (ravitoLevel !== null) setRavitoLevel(null);
        else if (sprintAlertPlayer !== null) setSprintAlertPlayer(null);
        else if (showPifPafRanking) {
          setShowPifPafRanking(false);
          setPifPafRanking([]);
        } else if (showQrModal) setShowQrModal(false);
        else if (showQuitConfirm) setShowQuitConfirm(false);
        else if (paused) setPaused(false);
        else setShowQuitConfirm(true);
        return;
      }

      const anyModalOpen =
        ravitoLevel !== null ||
        sprintAlertPlayer !== null ||
        showPifPafRanking ||
        showQrModal ||
        showQuitConfirm;

      if (anyModalOpen) return;

      if (e.key === ' ' || e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPaused((curr) => !curr);
        return;
      }

      if (e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }

      if (!effectivePausedRef.current && /^[0-9]$/.test(e.key)) {
        const idx = e.key === '0' ? 9 : parseInt(e.key, 10) - 1;
        const target = raceRef.current.ps?.[idx];
        if (target) {
          e.preventDefault();
          handlePress(target.id);
        }
      }
    },
    isFocused
  );

  // --- GÉOMÉTRIE DU GRAPHE SVG ---
  const shellWidth = Math.min(SW, MAX_RACE_WIDTH);
  const chartWidth = Math.max(260, shellWidth - 20);
  const innerChartWidth = chartWidth - CHART_PAD_X * 2;
  const allHeights = Object.values(stageHeights);
  const maxHeight = Math.max(...allHeights, 100);
  const PADDING_TOP = CH < 140 ? 28 : 42;
  const PADDING_BOTTOM = 16;
  const DRAWING_HEIGHT = CH - PADDING_TOP - PADDING_BOTTOM;
  const scaleFactor = DRAWING_HEIGHT / maxHeight;
  const step = STAGE_LENGTH > 1 ? innerChartWidth / (STAGE_LENGTH - 1) : 0;

  const getY = useCallback(
    (h) => CH - PADDING_BOTTOM - (h || 0) * scaleFactor,
    [CH, scaleFactor]
  );

  const { linePoints, fillPoints, ravitoCoords, finishCoord } = useMemo(() => {
    const coords = [...Array(STAGE_LENGTH)].map((_, i) => {
      const lvl = i + 1;
      const h = stageHeights[lvl] || 0;
      return {
        lvl,
        x: CHART_PAD_X + i * step,
        y: getY(h),
        isRavito: Boolean(stageData[lvl]?.r),
      };
    });
    const line = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const lastX = (CHART_PAD_X + (STAGE_LENGTH - 1) * step).toFixed(1);
    const fill = `${line} ${lastX},${CH} ${CHART_PAD_X},${CH}`;
    return {
      linePoints: line,
      fillPoints: fill,
      ravitoCoords: coords.filter((c) => c.isRavito),
      finishCoord: coords[coords.length - 1] || null,
    };
  }, [STAGE_LENGTH, stageHeights, stageData, step, getY, CH]);

  // --- CLASSEMENT & POSITIONS EMPILÉES ---
  const { ps, spr, st, pifPafPendingRanking, ranking, globalTimer } = raceState;
  const { map: posMap, total: posTotal } = useMemo(
    () => getPositions(ps, ranking),
    [ps, ranking]
  );

  const activeChartPlayers = useMemo(
    () => ps.filter((p) => !p.dnf && !p.dope && p.lvl !== STAGE_LENGTH),
    [ps, STAGE_LENGTH]
  );

  const pifPafWaitingPlayers = useMemo(
    () => getPlayersAtPifPaf(raceState),
    [raceState]
  );

  const playerPositions = useMemo(() => {
    const positions = {};
    const playersByLevel = {};
    activeChartPlayers.forEach((p) => {
      if (!playersByLevel[p.lvl]) playersByLevel[p.lvl] = [];
      playersByLevel[p.lvl].push(p);
    });
    Object.keys(playersByLevel).forEach((lvlStr) => {
      const lvl = parseInt(lvlStr, 10);
      const playersAtLevel = playersByLevel[lvlStr];
      const lineY = getY(stageHeights[lvl]);
      const baseY = lineY - 14;
      const offsetStep = 28;
      const sortedPlayers = [...playersAtLevel].sort(
        (a, b) => (posMap[a.id] || 999) - (posMap[b.id] || 999)
      );
      sortedPlayers.forEach((player, index) => {
        let finalY = baseY - index * offsetStep;
        if (index > 0 || sortedPlayers.length > 1) finalY = Math.max(finalY, 4);
        positions[player.id] = {
          left: CHART_PAD_X + (player.lvl - 1) * step,
          top: finalY,
        };
      });
    });
    return positions;
  }, [activeChartPlayers, stageHeights, posMap, step, getY]);

  // --- ANIMATIONS JETONS ---
  const animatedPositionsRef = useRef({});
  const lastTargetRef = useRef({});

  const getOrInitAnimPos = (playerId, targetPos) => {
    if (!animatedPositionsRef.current[playerId]) {
      animatedPositionsRef.current[playerId] = {
        left: new Animated.Value(targetPos.left),
        top: new Animated.Value(targetPos.top),
      };
      lastTargetRef.current[playerId] = { left: targetPos.left, top: targetPos.top };
    }
    return animatedPositionsRef.current[playerId];
  };

  useEffect(() => {
    activeChartPlayers.forEach((p) => {
      const targetPos = playerPositions[p.id];
      if (!targetPos) return;
      const anim = getOrInitAnimPos(p.id, targetPos);
      const prev = lastTargetRef.current[p.id];
      const hasChanged =
        !prev ||
        Math.abs(prev.left - targetPos.left) > 0.5 ||
        Math.abs(prev.top - targetPos.top) > 0.5;
      if (hasChanged) {
        lastTargetRef.current[p.id] = { left: targetPos.left, top: targetPos.top };
        Animated.parallel([
          Animated.spring(anim.left, {
            toValue: targetPos.left,
            useNativeDriver: false,
            tension: 60,
            friction: 8,
          }),
          Animated.spring(anim.top, {
            toValue: targetPos.top,
            useNativeDriver: false,
            tension: 60,
            friction: 8,
          }),
        ]).start();
      }
    });

    const activeIds = new Set(activeChartPlayers.map((p) => p.id));
    Object.keys(animatedPositionsRef.current).forEach((id) => {
      if (!activeIds.has(id)) {
        delete animatedPositionsRef.current[id];
        delete lastTargetRef.current[id];
      }
    });
  }, [playerPositions, activeChartPlayers]);

  // --- ANIMATION PULSE TIMER (< 60s) ---
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const pulseRef = useRef(null);
  const hasUrgent = ps.some((p) => !p.dnf && !p.dope && !p.f && p.t > 0 && p.t <= 60);

  useEffect(() => {
    if (hasUrgent && !isEffectivelyPaused) {
      if (!pulseRef.current) {
        pulseRef.current = Animated.loop(
          Animated.sequence([
            Animated.timing(pulseAnim, { toValue: 1.06, duration: 400, useNativeDriver }),
            Animated.timing(pulseAnim, { toValue: 1, duration: 400, useNativeDriver }),
          ])
        );
        pulseRef.current.start();
      }
    } else if (pulseRef.current) {
      pulseRef.current.stop();
      pulseRef.current = null;
      pulseAnim.setValue(1);
    }
    return () => {
      if (pulseRef.current) {
        pulseRef.current.stop();
        pulseRef.current = null;
      }
    };
  }, [hasUrgent, isEffectivelyPaused, pulseAnim, useNativeDriver]);

  const joinOrigin =
    Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://l-tape.vercel.app';
  const joinUrl = buildCompanionJoinUrl(joinOrigin, raceState.raceUid, raceState.joinCode);
  const compactHeader = SW < 640;

  // --- CALCUL RESPONSIVE DES CARTES (Mobile portrait/paysage, Tablette, Ordinateur) ---
  const showDesktopHints = Platform.OS === 'web' && SW >= 900 && SH >= 580;
  const maxCols =
    shellWidth >= 1060 ? 5 : shellWidth >= 720 ? 4 : ps.length <= 4 ? 2 : 3;
  const numColumns = Math.max(1, Math.min(ps.length || 1, maxCols));
  const headerAreaHeight =
    CH + 74 + Math.max(insets.top, 20) + (ranking.length > 0 ? 36 : 0) + (showDesktopHints ? 26 : 0);
  const bannerHeight =
    ((spr && st > 0) || pifPafPendingRanking || allEliminated ? 44 : 0) +
    (allSurvivorsAtFinalLevel ? 44 : 0) +
    (punctureNotice ? 40 : 0) +
    (adminAnnouncement?.message ? 42 : 0) +
    (penaltyToast ? 42 : 0) +
    (companionLogs.length > 0 ? (companionLogExpanded ? 132 : 34) : 0);
  const availableGridHeight = Math.max(180, SH - headerAreaHeight - bannerHeight - insets.bottom);
  const rows = Math.max(1, Math.ceil(ps.length / numColumns));
  const idealCardHeight = Math.floor(availableGridHeight / rows) - 10;
  const MIN_READABLE_CARD_H = 94;
  const dynamicCardHeight = Math.min(148, Math.max(MIN_READABLE_CARD_H, idealCardHeight));
  const needsScroll = rows * (dynamicCardHeight + 10) > availableGridHeight;
  const gridPadding = 10;
  const cardMargin = 4;
  const cardWidth = Math.floor((shellWidth - gridPadding * 2) / numColumns) - cardMargin * 2;

  if (!currentStage) {
    return (
      <View style={[s.container, { justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
        <Text style={{ color: COLORS.white, fontSize: 18, fontWeight: '900', marginBottom: 16 }}>
          ERREUR : ÉTAPE INTROUVABLE
        </Text>
        <FlandersButton
          label="RETOUR À L'ACCUEIL"
          onPress={() => navigation.reset({ index: 0, routes: [{ name: 'Home' }] })}
        />
      </View>
    );
  }

  // Palette de statuts alignée sur Flanders Classics (contrastes nets sur surface sombre)
  const cardColor = (item) => {
    if (item.dnf) return '#111111';
    if (item.dope) return '#220E20';
    if (item.f) return item.t <= 0 ? '#0E1F15' : '#1F1020';
    if (item.lvl === STAGE_LENGTH && spr && (st > 0 || pifPafPendingRanking)) return '#0D1F24';
    if (item.isPunctured) return '#271408';
    if (item.t <= 30) return '#2A080A';
    if (item.t <= 90) return '#211E06';
    return COLORS.surface;
  };

  const accentColor = (item) => {
    if (item.dnf) return '#555555';
    if (item.dope) return COLORS.purpleBright;
    if (item.f) return item.t <= 0 ? COLORS.green : COLORS.purpleBright;
    if (item.lvl === STAGE_LENGTH && spr && (st > 0 || pifPafPendingRanking)) return COLORS.cyan;
    if (item.isPunctured) return COLORS.orange;
    if (item.t <= 30) return COLORS.red;
    if (item.t <= 90) return COLORS.yellow;
    return COLORS.green;
  };

  const renderCard = ({ item }) => {
    const pos = posMap[item.id] || '-';
    const beersFinished = Math.max(0, item.lvl - 1);
    const accent = accentColor(item);
    const bg = cardColor(item);
    const badgeInk = getInkForColor(accent);

    const maxT = stageData[item.lvl]?.t ?? 300;
    const progress =
      item.dnf || item.dope || maxT <= 0
        ? 0
        : Math.max(0, Math.min(1, 1 - item.t / maxT));

    const isWaitingPifPaf =
      item.lvl === STAGE_LENGTH && !item.f && spr && (st > 0 || pifPafPendingRanking);
    const isUrgent = !item.dnf && !item.dope && !item.f && !isWaitingPifPaf && item.t > 0 && item.t <= 60;
    const scaleStyle = isUrgent ? { transform: [{ scale: pulseAnim }] } : {};
    const isValidatedFinish = item.f && item.t <= 0;
    const compact = dynamicCardHeight < 108;
    const dossard = String(item.n).padStart(2, '0');

    return (
      <View
        style={[
          s.card,
          {
            width: cardWidth,
            height: dynamicCardHeight,
            margin: cardMargin,
            backgroundColor: bg,
            borderColor: item.dnf ? COLORS.border : accent,
          },
        ]}
      >
        {/* Barre de progression supérieure */}
        <View style={s.progressBarBg}>
          <View style={[s.progressBarFill, { width: `${progress * 100}%`, backgroundColor: accent }]} />
        </View>

        <TouchableOpacity
          style={s.cardAction}
          onPress={() => handlePress(item.id)}
          disabled={isEffectivelyPaused || item.dnf || item.f || item.dope}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel={`Valider le niveau de ${item.name}`}
        >
          {/* Ligne du haut : dossard/photo + nom + position */}
          <View style={s.topRow}>
            {item.photo ? (
              <Image
                source={{ uri: item.photo }}
                style={[
                  s.cardPhoto,
                  {
                    width: compact ? 22 : 26,
                    height: compact ? 22 : 26,
                    borderColor: accent,
                  },
                ]}
              />
            ) : (
              <View
                style={[
                  s.cardAvatar,
                  {
                    width: compact ? 20 : 24,
                    height: compact ? 20 : 24,
                    backgroundColor: accent,
                  },
                ]}
              >
                <Text style={[s.cardAvatarText, { fontSize: compact ? 9 : 10, color: badgeInk }]}>
                  {dossard}
                </Text>
              </View>
            )}
            <Text style={[s.pseudo, { fontSize: compact ? 11 : 13 }]} numberOfLines={1}>
              {item.name}
            </Text>
            <Text style={[s.posText, { fontSize: compact ? 10 : 11, color: accent }]}>
              {item.dnf || item.dope ? '—' : `${pos}/${posTotal || '-'}`}
            </Text>
          </View>

          {/* Bloc central : chrono ou bouton Revivre */}
          <View style={s.centerBlock}>
            {item.dnf ? (
              (item.revivesUsed || 0) < MAX_REVIVES_PER_PLAYER ? (
                <TouchableOpacity
                  style={s.reviveBtn}
                  onPress={() => handleRevive(item.id)}
                  disabled={isEffectivelyPaused}
                >
                  <Text style={s.reviveText}>
                    {compact ? 'REVIVRE -1' : 'REVIVRE (-1 LVL)'}
                  </Text>
                </TouchableOpacity>
              ) : (
                <Text style={s.eliminatedText}>ÉLIMINÉ</Text>
              )
            ) : (
              <Animated.Text
                style={[
                  s.timerBig,
                  scaleStyle,
                  { fontSize: compact ? 20 : 25, color: item.t <= 90 && !item.f ? accent : COLORS.white },
                ]}
              >
                {item.dope
                  ? 'DISQ'
                  : isValidatedFinish
                    ? '✓ OK'
                    : isWaitingPifPaf
                      ? 'PIF PAF'
                      : formatTime(item.t)}
              </Animated.Text>
            )}
          </View>

          {/* Ligne du bas : vomi + badge niveau + bières */}
          <View style={s.bottomRow}>
            <TouchableOpacity
              style={[s.vomiMini, (item.dnf || item.dope || isValidatedFinish) && { opacity: 0.25 }]}
              onPress={() => handleVomi(item.id)}
              disabled={isEffectivelyPaused || item.dnf || item.dope || isValidatedFinish}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={`Pénalité vomi sur ${item.name}`}
            >
              <Text style={{ fontSize: compact ? 14 : 16 }}>🤮</Text>
            </TouchableOpacity>
            <View style={s.bottomInfo}>
              <Text style={[s.lvlBadge, { backgroundColor: accent, color: badgeInk }]}>
                {item.dnf
                  ? 'DNF'
                  : item.dope
                    ? 'DOPÉ'
                    : isValidatedFinish
                      ? 'VALIDÉ'
                      : item.f
                        ? 'FINI ✓'
                        : item.isPunctured
                          ? '🔧 X2'
                          : isWaitingPifPaf
                            ? 'ATTENTE'
                            : `LVL ${String(item.lvl).padStart(2, '0')}`}
              </Text>
              {beersFinished > 0 && !item.dnf && !item.dope && (
                <Text style={s.beerCount}>
                  {'🍺'.repeat(Math.min(beersFinished, 4))}
                  {beersFinished > 4 ? `+${beersFinished - 4}` : ''}
                </Text>
              )}
            </View>
          </View>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      <View style={[s.raceShell, { width: shellWidth }]}>
        {/* ZONE TELEMETRIE & GRAPHIQUE (Style Eurosport Tour of Flanders Image 1) */}
        <View style={[s.gArea, { paddingTop: Math.max(insets.top + 8, 16) }]}>
          <View style={[s.headerChart, { width: chartWidth }]}>
            <View style={s.headerLeft}>
              <TouchableOpacity
                style={s.iconSquareBtn}
                onPress={() => setShowQuitConfirm(true)}
                accessibilityRole="button"
                accessibilityLabel="Quitter la course"
              >
                <Text style={s.exitIcon}>←</Text>
              </TouchableOpacity>
              <View style={[s.headerRule, { backgroundColor: currentStage.color }]} />
              <SectorBadge
                type={currentStage.sectorType || 'cobble'}
                size={24}
                bgColor={currentStage.color}
              />
              <View style={{ flex: 1 }}>
                <Text style={[s.stageCategoryTiny, { color: currentStage.color }]} numberOfLines={1}>
                  {currentStage.category || 'COURSE'} • LIVE
                </Text>
                <Text style={s.title} numberOfLines={1}>
                  {currentStage.title}
                </Text>
              </View>
            </View>

            <View style={s.headerRight}>
              <TouchableOpacity
                style={[
                  s.qrHeaderBtn,
                  companionClaims.length > 0 && { borderColor: COLORS.cyan },
                ]}
                onPress={handleOpenQrModal}
                accessibilityRole="button"
                accessibilityLabel="Ouvrir le panneau Compagnons et Arbitre"
              >
                <Text style={s.qrHeaderBtnText}>
                  {isSupabaseConfigured()
                    ? compactHeader
                      ? `📱 QR${companionClaims.length > 0 ? ` (${companionClaims.length})` : ''}`
                      : `📱 QR / ARBITRE${companionClaims.length > 0 ? ` • ${companionClaims.length}` : ''}`
                    : compactHeader
                      ? '⚖️'
                      : '⚖️ ARBITRE'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  s.undoBtn,
                  (!canUndoRace || !isUndoAllowed) && s.undoBtnDisabled,
                ]}
                onPress={handleUndo}
                disabled={!canUndoRace || !isUndoAllowed}
                accessibilityRole="button"
                accessibilityLabel={
                  lastUndoLabel
                    ? `Annuler la dernière action : ${lastUndoLabel}`
                    : 'Annuler la dernière action'
                }
              >
                <Text style={s.undoBtnText} numberOfLines={1}>
                  {compactHeader
                    ? '↶'
                    : lastUndoLabel
                      ? `↶ ANNULER (${lastUndoLabel})`
                      : '↶ ANNULER'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.iconSquareBtn, paused && { borderColor: COLORS.yellow, backgroundColor: COLORS.yellow }]}
                onPress={() => setPaused((p) => !p)}
                accessibilityRole="button"
                accessibilityLabel={paused ? 'Reprendre' : 'Mettre en pause'}
              >
                <Text style={[s.pauseIcon, paused && { color: COLORS.ink }]}>
                  {paused ? '▶' : '⏸'}
                </Text>
              </TouchableOpacity>
              <View style={[s.globalTimerBox, { borderColor: currentStage.color }]}>
                <Text style={s.globalTimerText}>{formatGlobalTime(globalTimer)}</Text>
              </View>
            </View>
          </View>

          {/* Bouton Podium */}
          {ranking.length > 0 && (
            <TouchableOpacity
              style={s.podiumButton}
              onPress={() => navigateToPodium(raceRef.current, 0)}
              activeOpacity={0.85}
            >
              <Text style={s.podiumButtonText}>🏆 PODIUM ({ranking.length})  →</Text>
            </TouchableOpacity>
          )}

          {/* CADRE PROFIL ALTIMÉTRIQUE */}
          <View style={[s.chartFrame, { width: chartWidth, height: CH }]}>
            <Svg height={CH} width={chartWidth}>
              <Defs>
                <LinearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={currentStage.color} stopOpacity="0.45" />
                  <Stop offset="1" stopColor={currentStage.color} stopOpacity="0.02" />
                </LinearGradient>
              </Defs>
              {/* Grille télémétrie discrète */}
              <Line x1={CHART_PAD_X} y1={PADDING_TOP} x2={chartWidth - CHART_PAD_X} y2={PADDING_TOP} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
              <Line x1={CHART_PAD_X} y1={CH / 2} x2={chartWidth - CHART_PAD_X} y2={CH / 2} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
              <Line x1={CHART_PAD_X} y1={CH - PADDING_BOTTOM} x2={chartWidth - CHART_PAD_X} y2={CH - PADDING_BOTTOM} stroke="rgba(255,255,255,0.16)" strokeWidth="1" />

              <Path d={`M ${fillPoints} Z`} fill="url(#grad)" />
              {/* Courbe blanche nette inspirée du profil Eurosport Tour des Flandres */}
              <Polyline
                points={linePoints}
                fill="none"
                stroke={COLORS.white}
                strokeWidth="2.5"
                strokeLinejoin="round"
              />

              {/* Repères Ravito (masqués quand ravito_enabled === false) */}
              {raceState.ravitoEnabled &&
                ravitoCoords.map((c) => (
                  <Rect
                    key={c.lvl}
                    x={c.x - 3}
                    y={c.y - 3}
                    width={6}
                    height={6}
                    rx={1}
                    fill={currentStage.color}
                    stroke={COLORS.bgDeep}
                    strokeWidth="1.2"
                  />
                ))}

              {/* Repère arrivée Pif Paf */}
              {finishCoord && (
                <Rect
                  x={finishCoord.x - 4.5}
                  y={finishCoord.y - 4.5}
                  width={9}
                  height={9}
                  rx={1}
                  fill={COLORS.red}
                  stroke={COLORS.white}
                  strokeWidth="1.2"
                />
              )}
            </Svg>

            {/* Jetons joueurs actifs */}
            {activeChartPlayers.map((p) => {
              const targetPos = playerPositions[p.id];
              if (!targetPos) return null;
              const animPos = getOrInitAnimPos(p.id, targetPos);
              const pColor = accentColor(p);
              return (
                <Animated.View
                  key={p.id}
                  style={[
                    s.ball,
                    {
                      left: animPos.left,
                      top: animPos.top,
                      backgroundColor: pColor,
                      borderColor: COLORS.white,
                    },
                  ]}
                >
                  {p.photo ? (
                    <Image source={{ uri: p.photo }} style={s.ballImg} />
                  ) : (
                    <Text style={[s.bt, { color: getInkForColor(pColor) }]}>{p.n}</Text>
                  )}
                </Animated.View>
              );
            })}

            {/* Zone d'attente Pif Paf */}
            {spr && pifPafWaitingPlayers.length > 0 && (
              <View style={s.pifPafZone}>
                <Text style={s.pifPafZoneTitle}>PIF PAF</Text>
                <View style={s.pifPafZoneContent}>
                  {pifPafWaitingPlayers.map((p) => {
                    const pColor = accentColor(p);
                    return (
                      <View key={p.id} style={[s.ballMini, { backgroundColor: pColor }]}>
                        {p.photo ? (
                          <Image source={{ uri: p.photo }} style={s.ballImg} />
                        ) : (
                          <Text style={[s.btMini, { color: getInkForColor(pColor) }]}>{p.n}</Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              </View>
            )}
          </View>
        </View>

        {/* ANNONCE EN DIRECT DE LA DIRECTION DE COURSE */}
        {adminAnnouncement?.message ? (
          <View
            style={[
              s.adminBroadcastBar,
              {
                backgroundColor:
                  adminAnnouncement.tone === 'red'
                    ? COLORS.red
                    : adminAnnouncement.tone === 'cyan'
                      ? COLORS.cyan
                      : adminAnnouncement.tone === 'green'
                        ? COLORS.green
                        : COLORS.yellow,
              },
            ]}
          >
            <Text
              style={[
                s.adminBroadcastText,
                {
                  color:
                    adminAnnouncement.tone === 'red' ? COLORS.white : COLORS.ink,
                },
              ]}
              numberOfLines={2}
            >
              📢 DIRECTION DE COURSE : {adminAnnouncement.message}
            </Text>
            <TouchableOpacity
              onPress={() => {
                setAdminAnnouncement(null);
                pushLiveSnapshot(raceRef.current, { activeAnnouncement: null });
              }}
              style={s.adminBroadcastDismiss}
              accessibilityRole="button"
              accessibilityLabel="Fermer l'annonce"
            >
              <Text
                style={{
                  color: adminAnnouncement.tone === 'red' ? COLORS.white : COLORS.ink,
                  fontWeight: '900',
                  fontSize: 13,
                }}
              >
                ✕
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* BANDEAU TEMPORAIRE NON-BLOQUANT DE CREVAISON */}
        {punctureNotice ? (
          <View style={s.punctureBanner}>
            <Text style={s.punctureBannerText} numberOfLines={2}>
              🔧  CREVAISON • {punctureNotice.name} — BOIRE X2 SUR CE NIVEAU !
            </Text>
            <TouchableOpacity
              onPress={() => {
                if (punctureTimeoutRef.current) {
                  clearTimeout(punctureTimeoutRef.current);
                  punctureTimeoutRef.current = null;
                }
                setPunctureNotice(null);
              }}
              style={s.punctureBannerDismiss}
              accessibilityRole="button"
              accessibilityLabel="Fermer l'alerte crevaison"
            >
              <Text style={{ color: COLORS.ink, fontWeight: '900', fontSize: 13 }}>✕</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* BARRE PIF PAF OU BOUTON DE RÉOUVERTURE */}
        {spr && st > 0 && (
          <View
            style={[
              s.stBar,
              { backgroundColor: st <= 60 ? COLORS.red : st <= 180 ? COLORS.orange : COLORS.cyan },
            ]}
          >
            <Text style={[s.stT, { color: st <= 60 ? COLORS.white : COLORS.ink }]}>
              ⏱  PIF PAF EN COURS  •  {formatTime(st)}
            </Text>
          </View>
        )}

        {allSurvivorsAtFinalLevel && (
          <TouchableOpacity
            style={s.earlyPifPafBtn}
            onPress={handleEarlyPifPaf}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Tout le monde est là, lancer la photo-finish"
          >
            <Text style={s.earlyPifPafBtnText}>
              🏁  TOUT LE MONDE EST LÀ • LANCER PHOTO-FINISH
            </Text>
          </TouchableOpacity>
        )}

        {pifPafPendingRanking && !showPifPafRanking && (
          <TouchableOpacity
            style={[s.stBar, { backgroundColor: COLORS.red }]}
            onPress={handleOpenPifPafModal}
            activeOpacity={0.85}
          >
            <Text style={[s.stT, { color: COLORS.white }]}>
              🏁  CLASSER LE PIF PAF ({pifPafWaitingPlayers.length} COUREUR{pifPafWaitingPlayers.length > 1 ? 'S' : ''})  →
            </Text>
          </TouchableOpacity>
        )}

        {/* BANDEAU SI TOUT LE MONDE EST ÉLIMINÉ */}
        {allEliminated && (
          <View style={[s.stBar, { backgroundColor: '#2A080A', borderTopWidth: 1, borderBottomWidth: 1, borderColor: COLORS.red, justifyContent: 'space-between' }]}>
            <Text style={[s.stT, { color: COLORS.white, fontSize: 12 }]}>
              TOUS ÉLIMINÉS (REVIVE OU FIN)
            </Text>
            <TouchableOpacity
              style={s.endElimBtn}
              onPress={() => {
                clearActiveRace();
                pushLiveSnapshot(raceRef.current, { status: 'finished', paused: false });
                navigation.navigate('Podium', {
                  ranking: [],
                  eliminated: ps,
                  allPlayers: ps,
                  isGameOver: true,
                  stageKey,
                  stageTitle: currentStage.title,
                  globalTimer,
                  raceUid: raceRef.current.raceUid,
                });
              }}
            >
              <Text style={s.endElimBtnText}>TERMINER</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* TOAST PUBLIC PÉNALITÉ ARBITRE (-1 LVL) */}
        {penaltyToast ? (
          <View style={s.penaltyToastBar}>
            <Text style={s.penaltyToastText} numberOfLines={2}>
              ⚖️  PÉNALITÉ ARBITRE : -1 LVL sur {penaltyToast.name} (LVL {String(penaltyToast.level).padStart(2, '0')})
            </Text>
            <TouchableOpacity
              onPress={() => {
                if (penaltyTimeoutRef.current) {
                  clearTimeout(penaltyTimeoutRef.current);
                  penaltyTimeoutRef.current = null;
                }
                setPenaltyToast(null);
              }}
              style={s.punctureBannerDismiss}
              accessibilityRole="button"
              accessibilityLabel="Fermer la pénalité"
            >
              <Text style={{ color: COLORS.white, fontWeight: '900', fontSize: 13 }}>✕</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* BANDEAU / TIROIR COMPACT DES 5 DERNIÈRES ACTIONS COMPAGNON */}
        {companionLogs.length > 0 && (
          <View style={s.companionLogBar}>
            <TouchableOpacity
              style={s.companionLogHeader}
              onPress={() => setCompanionLogExpanded((v) => !v)}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <Text style={s.companionLogLatest} numberOfLines={1}>
                📱 {companionLogs[0].time} • {companionLogs[0].playerName} •{' '}
                <Text
                  style={{
                    color: companionLogs[0].accepted ? COLORS.cyan : COLORS.red,
                  }}
                >
                  {companionLogs[0].label}
                </Text>
              </Text>
              <Text style={s.companionLogToggle}>
                {companionLogExpanded ? 'MASQUER ▲' : `LOG (${companionLogs.length}) ▼`}
              </Text>
            </TouchableOpacity>
            {companionLogExpanded && (
              <View style={s.companionLogList}>
                {companionLogs.slice(0, 5).map((entry) => (
                  <View key={String(entry.id)} style={s.companionLogItem}>
                    <Text style={s.companionLogTime}>{entry.time}</Text>
                    <Text style={s.companionLogName} numberOfLines={1}>
                      {entry.playerName}
                    </Text>
                    <Text
                      style={[
                        s.companionLogAction,
                        { color: entry.accepted ? COLORS.green : COLORS.red },
                      ]}
                      numberOfLines={1}
                    >
                      {entry.label}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* BARRE DE RACCOURCIS CLAVIER (DESKTOP WEB) */}
        {showDesktopHints && (
          <View style={s.desktopHintBar}>
            <Text style={s.desktopHintText}>
              RACCOURCIS : [ESPACE / P] PAUSE  •  [Z] ANNULER  •  [1–9 / 0] VALIDER COUREUR  •  [ÉCHAP] QUITTER
            </Text>
          </View>
        )}

        {/* GRILLE DES COUREURS */}
        <FlatList
          key={`grid-${numColumns}`}
          data={ps}
          numColumns={numColumns}
          keyExtractor={(it) => it.id}
          renderItem={renderCard}
          scrollEnabled={needsScroll}
          contentContainerStyle={{
            paddingHorizontal: gridPadding,
            paddingTop: 6,
            paddingBottom: Math.max(insets.bottom + 12, 16),
          }}
          style={s.list}
        />
      </View>

      {/* OVERLAY FIN DE COURSE CONTRÔLÉE (PERMET ↶ ANNULER AVANT ENREGISTREMENT DB) */}
      {raceFinished && !showQuitConfirm && (
        <View style={s.pauseOverlay}>
          <View style={[s.modalShell, { borderColor: COLORS.yellow }]}>
            <View style={[s.modalBanner, { backgroundColor: COLORS.yellow }]}>
              <Text style={[s.modalBannerText, { color: COLORS.ink }]}>🏁 COURSE TERMINÉE</Text>
              <SectorBadge type="finish" size={22} bgColor={COLORS.ink} inkColor={COLORS.yellow} />
            </View>
            <CobbleRibbon color={COLORS.yellow} bgColor={COLORS.bgDeep} rows={1} cellSize={11} width={400} />
            <View style={s.modalInner}>
              <Text style={s.mT}>🏁 COURSE TERMINÉE</Text>
              <Text style={s.mSub}>
                {ranking[0]
                  ? `Vainqueur : ${ranking[0].name.toUpperCase()} • ${ranking.length} classé${ranking.length > 1 ? 's' : ''}. Vérifie qu'il n'y a pas d'erreur avant d'enregistrer les scores.`
                  : "Tous les coureurs ont terminé ou abandonné. Confirme pour afficher le podium et enregistrer les résultats."}
              </Text>
              <FlandersButton
                label="VOIR LE PODIUM & ENREGISTRER  →"
                onPress={handleConfirmFinishAndPodium}
                bgColor={COLORS.yellow}
                style={{ width: '100%', marginBottom: 10 }}
              />
              {canUndoRace && (
                <FlandersButton
                  label={
                    lastUndoLabel
                      ? `↶ ANNULER LA DERNIÈRE ACTION (${lastUndoLabel})`
                      : '↶ ANNULER LA DERNIÈRE ACTION'
                  }
                  onPress={handleUndo}
                  variant="outline"
                  bgColor={COLORS.cyan}
                  style={{ width: '100%' }}
                />
              )}
            </View>
          </View>
        </View>
      )}

      {/* OVERLAY PAUSE PLEIN ÉCRAN */}
      {paused && !raceFinished && (
        <View style={s.pauseOverlay}>
          <View style={s.modalShell}>
            <View style={[s.modalBanner, { backgroundColor: COLORS.yellow }]}>
              <Text style={[s.modalBannerText, { color: COLORS.ink }]}>COURSE EN PAUSE</Text>
              <SectorBadge type="cobble" size={22} bgColor={COLORS.ink} inkColor={COLORS.yellow} />
            </View>
            <CobbleRibbon color={COLORS.yellow} bgColor={COLORS.bgDeep} rows={1} cellSize={11} width={400} />
            <View style={s.modalInner}>
              <Text style={s.mT}>CHRONOS SUSPENDUS</Text>
              <Text style={s.mSub}>Tous les compteurs individuels et le chrono global sont arrêtés.</Text>
              <FlandersButton
                label="▶  REPRENDRE LA COURSE"
                onPress={() => setPaused(false)}
                bgColor={COLORS.yellow}
                style={{ width: '100%', marginBottom: 10 }}
              />
              <FlandersButton
                label="QUITTER / SAUVEGARDER"
                onPress={() => {
                  setPaused(false);
                  setShowQuitConfirm(true);
                }}
                variant="ghost"
                style={{ width: '100%' }}
              />
            </View>
          </View>
        </View>
      )}

      {/* MODAL RAVITO */}
      <Modal
        visible={ravitoLevel !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setRavitoLevel(null)}
      >
        <View style={s.mBg}>
          <View style={s.modalShell}>
            <View style={[s.modalBanner, { backgroundColor: currentStage.color }]}>
              <Text style={[s.modalBannerText, { color: getInkForColor(currentStage.color) }]}>
                ZONE RAVITO • LVL {String(ravitoLevel || 0).padStart(2, '0')}
              </Text>
              <SectorBadge type="cobble" size={22} bgColor={COLORS.bgDeep} inkColor={currentStage.color} />
            </View>
            <CobbleRibbon color={currentStage.color} bgColor={COLORS.bgDeep} rows={1} cellSize={11} width={400} />
            <View style={s.modalInner}>
              <Text style={s.mT}>RAVITAILLEMENT</Text>
              <Text style={s.mSub}>Les chronos sont en pause. Choisissez un mini-jeu :</Text>
              <View style={{ width: '100%', gap: 8 }}>
                {['DING DING 🔔', 'VIKING 🪖', 'GRENOUILLE 🐸', 'AUTRE 🎲'].map((g) => (
                  <FlandersButton
                    key={g}
                    label={g}
                    onPress={() => setRavitoLevel(null)}
                    bgColor={COLORS.yellow}
                    style={{ width: '100%', paddingVertical: 13 }}
                  />
                ))}
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL SPRINT / PIF PAF */}
      <Modal
        visible={sprintAlertPlayer !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSprintAlertPlayer(null)}
      >
        <View style={s.mBg}>
          <View style={[s.modalShell, { borderColor: COLORS.red }]}>
            <View style={[s.modalBanner, { backgroundColor: COLORS.red }]}>
              <Text style={[s.modalBannerText, { color: COLORS.white }]}>SPRINT FINAL</Text>
              <SectorBadge type="finish" size={22} bgColor={COLORS.white} inkColor={COLORS.red} />
            </View>
            <CobbleRibbon color={COLORS.red} bgColor={COLORS.bgDeep} rows={1} cellSize={11} width={400} />
            <View style={s.modalInner}>
              <Text style={[s.mT, { color: COLORS.red }]}>PIF PAF GÉNÉRAL !</Text>
              <Text style={s.mHighlight}>{sprintAlertPlayer?.name}</Text>
              <Text style={s.mSub}>
                Atteint le dernier niveau ! Le chrono final de {Math.round(pifPafDuration / 60)} min est lancé.
              </Text>
              <FlandersButton
                label="C'EST PARTI  →"
                onPress={() => setSprintAlertPlayer(null)}
                bgColor={COLORS.red}
                style={{ width: '100%' }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL CLASSEMENT PIF PAF */}
      <Modal
        visible={showPifPafRanking}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setShowPifPafRanking(false);
          setPifPafRanking([]);
        }}
      >
        <View style={s.mBg}>
          <View style={[s.modalShell, { maxHeight: '88%', maxWidth: 450, borderColor: COLORS.red }]}>
            <View style={[s.modalBanner, { backgroundColor: COLORS.red }]}>
              <Text style={[s.modalBannerText, { color: COLORS.white }]}>PHOTO-FINISH</Text>
              <SectorBadge type="finish" size={22} bgColor={COLORS.white} inkColor={COLORS.red} />
            </View>
            <View style={s.modalInner}>
              <Text style={s.mT}>CLASSEMENT PIF PAF</Text>
              <Text style={[s.mSub, { marginBottom: 12 }]}>
                Tape les coureurs dans leur ordre d'arrivée
              </Text>

              <ScrollView style={{ maxHeight: 360, width: '100%' }} showsVerticalScrollIndicator={false}>
                {pifPafRanking.length > 0 && (
                  <View style={{ marginBottom: 14 }}>
                    <Text style={s.pifSectionLabel}>CLASSEMENT VALIDÉ (TAPE POUR RETIRER)</Text>
                    {pifPafRanking.map((player, index) => (
                      <TouchableOpacity
                        key={player.id}
                        style={s.pifPafRankedCard}
                        onPress={() => {
                          const newR = [...pifPafRanking];
                          newR.splice(index, 1);
                          setPifPafRanking(newR);
                        }}
                      >
                        <SectorBadge
                          type="number"
                          label={String(index + 1).padStart(2, '0')}
                          size={30}
                          bgColor={COLORS.yellow}
                          inkColor={COLORS.ink}
                        />
                        <View style={s.pifPafPlayerInfo}>
                          {player.photo ? (
                            <Image source={{ uri: player.photo }} style={s.pifPafPlayerPhoto} />
                          ) : (
                            <View style={s.pifPafPlayerAvatar}>
                              <Text style={s.pifPafPlayerAvatarText}>{player.n}</Text>
                            </View>
                          )}
                          <Text style={s.pifPafPlayerName} numberOfLines={1}>
                            {player.name}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <TouchableOpacity
                            style={s.reorderBtn}
                            onPress={() => {
                              if (index > 0) {
                                const newR = [...pifPafRanking];
                                [newR[index - 1], newR[index]] = [newR[index], newR[index - 1]];
                                setPifPafRanking(newR);
                              }
                            }}
                          >
                            <Text style={s.reorderBtnText}>↑</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={s.reorderBtn}
                            onPress={() => {
                              if (index < pifPafRanking.length - 1) {
                                const newR = [...pifPafRanking];
                                [newR[index], newR[index + 1]] = [newR[index + 1], newR[index]];
                                setPifPafRanking(newR);
                              }
                            }}
                          >
                            <Text style={s.reorderBtnText}>↓</Text>
                          </TouchableOpacity>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                <Text style={s.pifSectionLabel}>EN ATTENTE DE CLASSEMENT</Text>
                {pifPafWaitingPlayers
                  .filter((p) => !pifPafRanking.some((r) => r.id === p.id))
                  .map((player) => (
                    <TouchableOpacity
                      key={player.id}
                      style={s.pifPafPlayerCard}
                      onPress={() => setPifPafRanking((curr) => [...curr, player])}
                    >
                      <View style={s.pifPafPlayerInfo}>
                        {player.photo ? (
                          <Image source={{ uri: player.photo }} style={s.pifPafPlayerPhoto} />
                        ) : (
                          <View style={s.pifPafPlayerAvatar}>
                            <Text style={s.pifPafPlayerAvatarText}>{player.n}</Text>
                          </View>
                        )}
                        <Text style={s.pifPafPlayerName} numberOfLines={1}>
                          {player.name}
                        </Text>
                      </View>
                      <Text style={s.pifPlus}>+</Text>
                    </TouchableOpacity>
                  ))}

                {pifPafWaitingPlayers.length === 0 && (
                  <Text style={s.mSub}>Aucun coureur en attente au Pif Paf.</Text>
                )}
              </ScrollView>

              <View style={{ flexDirection: 'row', marginTop: 14, gap: 10, width: '100%' }}>
                <FlandersButton
                  label="PLUS TARD"
                  variant="ghost"
                  onPress={() => {
                    setShowPifPafRanking(false);
                    setPifPafRanking([]);
                  }}
                  style={{ flex: 0.9 }}
                />
                <FlandersButton
                  label={`VALIDER (${pifPafRanking.length}/${pifPafWaitingPlayers.length})`}
                  bgColor={COLORS.green}
                  disabled={pifPafRanking.length !== pifPafWaitingPlayers.length}
                  onPress={handleValidatePifPaf}
                  style={{ flex: 1.2 }}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL COMPAGNONS (QR CODE) & ARBITRE (-1 LVL) */}
      <Modal
        visible={showQrModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowQrModal(false)}
      >
        <View style={s.mBg}>
          <View style={[s.modalShell, { maxWidth: 460, borderColor: COLORS.cyan }]}>
            <View style={[s.modalBanner, { backgroundColor: COLORS.cyan }]}>
              <Text style={[s.modalBannerText, { color: COLORS.ink }]}>
                📱 COMPAGNONS & ARBITRE
              </Text>
              <SectorBadge type="sprint" size={22} bgColor={COLORS.ink} inkColor={COLORS.cyan} />
            </View>
            <CobbleRibbon color={COLORS.cyan} bgColor={COLORS.bgDeep} rows={1} cellSize={11} width={460} />
            <ScrollView
              contentContainerStyle={[s.modalInner, { gap: 12 }]}
              style={{ maxHeight: Math.max(320, SH - 140) }}
              showsVerticalScrollIndicator={false}
            >
              {isSupabaseConfigured() && (
                <>
                  <Text style={[s.mSub, { marginBottom: 0 }]}>
                    Scanne ce QR code avec un téléphone pour contrôler 1 ou plusieurs dossards en temps réel.
                    {paused && globalTimer === 0 ? ' Course mise en pause automatiquement avant le départ.' : ''}
                  </Text>

                  <View style={s.qrBox}>
                    <QrCodeSvg value={joinUrl} size={196} />
                  </View>

                  <View style={s.pinCard}>
                    <Text style={s.pinLabel}>CODE PIN D'ACCÈS</Text>
                    <Text style={s.pinValue}>{raceState.joinCode || '----'}</Text>
                  </View>

                  <View style={s.joinUrlBox}>
                    <Text style={s.joinUrlText} numberOfLines={2}>
                      {joinUrl}
                    </Text>
                    {Platform.OS === 'web' && (
                      <TouchableOpacity
                        style={s.copyUrlBtn}
                        onPress={() => handleCopyJoinUrl(joinUrl)}
                        accessibilityRole="button"
                      >
                        <Text style={s.copyUrlBtnText}>{urlCopied ? '✓ COPIÉ' : 'COPIER'}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </>
              )}

              {/* LISTE COMPLÈTE DES COUREURS : STATUT COMPAGNON + LIBÉRER + ARBITRE (-1 LVL) */}
              <View style={{ width: '100%', gap: 6 }}>
                <Text style={s.pifSectionLabel}>
                  COUREURS • COMPAGNONS ({companionClaims.length}/{ps.length}) & ARBITRE
                </Text>
                {ps.map((rider) => {
                  const claim = companionClaims.find((c) => c.player_id === rider.id) || null;
                  const canPenalizeRider =
                    !raceFinished && !rider.dnf && !rider.dope && !rider.f && rider.lvl > 1;
                  const statusLabel = rider.dnf
                    ? 'DNF'
                    : rider.dope
                      ? 'DOPÉ'
                      : rider.f
                        ? 'FINI'
                        : `LVL ${String(rider.lvl).padStart(2, '0')}`;
                  return (
                    <View
                      key={rider.id}
                      style={[
                        s.claimItemRow,
                        !claim && { borderColor: COLORS.border },
                      ]}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.claimItemName} numberOfLines={1}>
                          #{String(rider.n).padStart(2, '0')} {rider.name}
                        </Text>
                        <Text style={s.claimItemMeta} numberOfLines={1}>
                          {statusLabel}
                          {claim
                            ? ` • 📱 Appareil ${String(claim.device_id || '').slice(-6)}`
                            : ' • Dossard libre'}
                        </Text>
                      </View>
                      <View style={s.refereeRowActions}>
                        <TouchableOpacity
                          style={[
                            s.refereePenaltyBtn,
                            !canPenalizeRider && { opacity: 0.3 },
                          ]}
                          onPress={() => handlePenalize(rider.id)}
                          disabled={!canPenalizeRider}
                          accessibilityRole="button"
                          accessibilityLabel={`Pénalité arbitre moins 1 niveau sur ${rider.name}`}
                        >
                          <Text style={s.refereePenaltyBtnText}>-1 LVL</Text>
                        </TouchableOpacity>
                        {claim && (
                          <TouchableOpacity
                            style={s.releaseClaimBtn}
                            onPress={() => handleReleaseClaim(rider.id)}
                            accessibilityRole="button"
                          >
                            <Text style={s.releaseClaimBtnText}>LIBÉRER</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>

              <FlandersButton
                label="FERMER"
                onPress={() => setShowQrModal(false)}
                bgColor={COLORS.yellow}
                style={{ width: '100%', marginTop: 4 }}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL CONFIRMATION QUITTER */}
      <Modal
        visible={showQuitConfirm}
        transparent
        animationType="fade"
        onRequestClose={() => setShowQuitConfirm(false)}
      >
        <View style={s.mBg}>
          <View style={s.modalShell}>
            <View style={[s.modalBanner, { backgroundColor: COLORS.surfaceElevated }]}>
              <Text style={[s.modalBannerText, { color: COLORS.yellow }]}>DIRECTION DE COURSE</Text>
            </View>
            <View style={s.modalInner}>
              <Text style={s.mT}>QUITTER LA COURSE ?</Text>
              <Text style={s.mSub}>
                Sauvegarde la course pour la reprendre depuis l'accueil, ou abandonne définitivement.
              </Text>
              <View style={{ width: '100%', gap: 8 }}>
                <FlandersButton
                  label="▶  CONTINUER LA COURSE"
                  onPress={() => setShowQuitConfirm(false)}
                  bgColor={COLORS.yellow}
                />
                <FlandersButton
                  label="SAUVEGARDER & MENU"
                  onPress={handleSaveAndQuit}
                  variant="outline"
                  bgColor={COLORS.cyan}
                />
                <FlandersButton
                  label="✖  ABANDONNER LA PARTIE"
                  onPress={handleAbandonRace}
                  bgColor={COLORS.red}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg, alignItems: 'center' },
  raceShell: { flex: 1, alignItems: 'center' },

  gArea: {
    width: '100%',
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    paddingBottom: 6,
  },
  headerChart: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  headerRule: {
    width: 3,
    height: 28,
  },
  iconSquareBtn: {
    width: 34,
    height: 34,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.badge,
  },
  exitIcon: { color: COLORS.white, fontSize: 16, fontWeight: '700' },
  stageCategoryTiny: {
    fontFamily: FONTS.pixel,
    fontSize: 8,
    letterSpacing: 1,
  },
  title: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontWeight: '900',
    fontSize: 16,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pauseIcon: { color: COLORS.yellow, fontSize: 13, fontWeight: '800' },
  undoBtn: {
    height: 34,
    paddingHorizontal: 9,
    maxWidth: 196,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.badge,
  },
  undoBtnDisabled: {
    opacity: 0.35,
  },
  undoBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },

  globalTimerBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 2,
  },
  globalTimerText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontWeight: '800',
    fontSize: 16,
    letterSpacing: 0.8,
  },

  chartFrame: {
    position: 'relative',
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHAPES.tile,
  },
  desktopHintBar: {
    width: '100%',
    paddingHorizontal: 14,
    paddingVertical: 4,
    alignItems: 'center',
  },
  desktopHintText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
    letterSpacing: 1,
  },

  ball: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    zIndex: 10,
    marginLeft: -14,
    overflow: 'hidden',
  },
  ballImg: { width: '100%', height: '100%', borderRadius: 999 },
  bt: { fontFamily: FONTS.mono, fontSize: 10, fontWeight: '800' },

  pifPafZone: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(10, 10, 10, 0.9)',
    padding: 6,
    borderWidth: 1,
    borderColor: COLORS.yellow,
    maxWidth: 160,
    ...SHAPES.badge,
  },
  pifPafZoneTitle: {
    fontFamily: FONTS.pixel,
    color: COLORS.yellow,
    fontSize: 8,
    marginBottom: 4,
    textAlign: 'center',
  },
  pifPafZoneContent: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 3 },
  ballMini: {
    width: 20,
    height: 20,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.white,
    overflow: 'hidden',
  },
  btMini: { fontFamily: FONTS.mono, fontSize: 8, fontWeight: '800' },

  podiumButton: {
    backgroundColor: COLORS.yellow,
    paddingVertical: 6,
    paddingHorizontal: 14,
    marginBottom: 6,
    alignSelf: 'center',
    ...SHAPES.badge,
  },
  podiumButtonText: {
    fontFamily: FONTS.mono,
    color: COLORS.ink,
    fontWeight: '800',
    fontSize: 11,
    letterSpacing: 1,
  },

  stBar: {
    width: '100%',
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  stT: {
    fontFamily: FONTS.mono,
    fontWeight: '800',
    fontSize: 12,
    letterSpacing: 1,
  },
  endElimBtn: {
    backgroundColor: COLORS.red,
    paddingHorizontal: 12,
    paddingVertical: 5,
    ...SHAPES.badge,
  },
  endElimBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontWeight: '800',
    fontSize: 10,
    letterSpacing: 1,
  },

  list: { flex: 1, width: '100%' },

  // Carte coureur FLCS
  card: {
    overflow: 'hidden',
    borderWidth: 1.5,
    ...SHAPES.tile,
  },
  progressBarBg: {
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.08)',
    width: '100%',
  },
  progressBarFill: {
    height: 4,
  },
  cardAction: { flex: 1, padding: 7, justifyContent: 'space-between' },

  topRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cardPhoto: { borderWidth: 1, borderRadius: 3 },
  cardAvatar: { justifyContent: 'center', alignItems: 'center', borderRadius: 2 },
  cardAvatarText: { fontFamily: FONTS.mono, fontWeight: '800' },
  pseudo: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontWeight: '800',
    textTransform: 'uppercase',
    flex: 1,
  },
  posText: { fontFamily: FONTS.mono, fontWeight: '800' },

  centerBlock: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  timerBig: {
    fontFamily: FONTS.mono,
    fontWeight: '800',
    letterSpacing: 0.5,
  },

  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    minHeight: 28,
  },
  vomiMini: { paddingHorizontal: 2, paddingVertical: 1 },
  bottomInfo: { alignItems: 'flex-end', gap: 2 },
  lvlBadge: {
    fontFamily: FONTS.mono,
    fontWeight: '800',
    fontSize: 9,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 2,
    overflow: 'hidden',
    letterSpacing: 0.5,
  },
  beerCount: { color: 'rgba(255,255,255,0.75)', fontSize: 9 },

  reviveBtn: {
    backgroundColor: COLORS.yellow,
    paddingHorizontal: 10,
    paddingVertical: 6,
    ...SHAPES.badge,
  },
  reviveText: {
    fontFamily: FONTS.mono,
    color: COLORS.ink,
    fontWeight: '800',
    fontSize: 10,
    letterSpacing: 0.8,
  },
  eliminatedText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontWeight: '800',
    fontSize: 11,
    letterSpacing: 1.2,
  },
  punctureBanner: {
    width: '100%',
    backgroundColor: COLORS.orange,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 14,
    gap: 10,
  },
  punctureBannerText: {
    flex: 1,
    fontFamily: FONTS.display,
    color: COLORS.ink,
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  punctureBannerDismiss: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  earlyPifPafBtn: {
    width: '100%',
    backgroundColor: COLORS.yellow,
    paddingVertical: 9,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.ink,
  },
  earlyPifPafBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.ink,
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 0.8,
  },

  // Modals & Pause Overlay unifiés FLCS
  pauseOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 100,
    padding: 20,
  },
  mBg: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalShell: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
    ...SHAPES.cardLg,
  },
  modalBanner: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalBannerText: {
    fontFamily: FONTS.pixel,
    fontSize: 11,
    letterSpacing: 1,
  },
  modalInner: {
    padding: 20,
    alignItems: 'center',
  },
  mT: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 22,
    fontWeight: '900',
    textAlign: 'center',
    letterSpacing: -0.2,
    marginBottom: 8,
  },
  mHighlight: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 20,
    fontWeight: '900',
    textTransform: 'uppercase',
    textAlign: 'center',
    marginBottom: 6,
  },
  mSub: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginBottom: 18,
    fontSize: 13,
    lineHeight: 19,
  },

  pifSectionLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontWeight: '800',
    marginBottom: 8,
    fontSize: 10,
    letterSpacing: 1.2,
  },
  pifPafPlayerCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.bgDeep,
    padding: 10,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHAPES.badge,
  },
  pifPafPlayerInfo: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 },
  pifPafPlayerPhoto: { width: 32, height: 32, borderRadius: 3 },
  pifPafPlayerAvatar: {
    width: 32,
    height: 32,
    backgroundColor: COLORS.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 2,
  },
  pifPafPlayerAvatarText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontWeight: '800',
    fontSize: 12,
  },
  pifPafPlayerName: {
    fontFamily: FONTS.display,
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.white,
    textTransform: 'uppercase',
    flex: 1,
  },
  pifPlus: {
    fontFamily: FONTS.mono,
    color: COLORS.yellow,
    fontSize: 20,
    fontWeight: '800',
    paddingHorizontal: 6,
  },
  pifPafRankedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgDeep,
    padding: 9,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: COLORS.yellow,
    gap: 8,
    ...SHAPES.badge,
  },
  reorderBtn: {
    width: 28,
    height: 28,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 2,
  },
  reorderBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800',
  },
  adminBroadcastBar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 14,
    gap: 10,
  },
  adminBroadcastText: {
    flex: 1,
    fontFamily: FONTS.display,
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  adminBroadcastDismiss: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  qrHeaderBtn: {
    height: 34,
    paddingHorizontal: 9,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.badge,
  },
  qrHeaderBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.cyan,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  bottomLeftActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  penaltyBtn: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 2,
  },
  penaltyBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.orange,
    fontSize: 9,
    fontWeight: '900',
  },
  penaltyToastBar: {
    width: '100%',
    backgroundColor: COLORS.red,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 14,
    gap: 10,
  },
  penaltyToastText: {
    flex: 1,
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  companionLogBar: {
    width: '100%',
    backgroundColor: COLORS.bgDeep,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  companionLogHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  companionLogLatest: {
    flex: 1,
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '700',
  },
  companionLogToggle: {
    fontFamily: FONTS.mono,
    color: COLORS.cyan,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  companionLogList: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 3,
  },
  companionLogItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  companionLogTime: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
  },
  companionLogName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    flex: 1,
  },
  companionLogAction: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
  },
  qrBox: {
    backgroundColor: COLORS.white,
    padding: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinCard: {
    width: '100%',
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1.5,
    borderColor: COLORS.yellow,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    ...SHAPES.tile,
  },
  pinLabel: {
    fontFamily: FONTS.pixel,
    color: COLORS.yellow,
    fontSize: 9,
    letterSpacing: 1.1,
  },
  pinValue: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: 10,
    marginTop: 2,
  },
  joinUrlBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    ...SHAPES.badge,
  },
  joinUrlText: {
    flex: 1,
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
  },
  copyUrlBtn: {
    backgroundColor: COLORS.cyan,
    paddingHorizontal: 9,
    paddingVertical: 5,
    ...SHAPES.badge,
  },
  copyUrlBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.ink,
    fontSize: 9,
    fontWeight: '900',
  },
  emptyClaimsBox: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  emptyClaimsText: {
    fontFamily: FONTS.display,
    color: COLORS.textMuted,
    fontSize: 12,
  },
  claimItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    paddingHorizontal: 10,
    paddingVertical: 8,
    ...SHAPES.badge,
  },
  claimItemName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  claimItemMeta: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    marginTop: 1,
  },
  refereeRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  refereePenaltyBtn: {
    backgroundColor: '#271408',
    borderWidth: 1,
    borderColor: COLORS.orange,
    paddingHorizontal: 8,
    paddingVertical: 5,
    ...SHAPES.badge,
  },
  refereePenaltyBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.orange,
    fontSize: 9,
    fontWeight: '900',
  },
  releaseClaimBtn: {
    backgroundColor: COLORS.red,
    paddingHorizontal: 9,
    paddingVertical: 5,
    ...SHAPES.badge,
  },
  releaseClaimBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 9,
    fontWeight: '900',
  },
});
