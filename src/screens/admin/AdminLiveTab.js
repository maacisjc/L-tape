// src/screens/admin/AdminLiveTab.js
import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  Image,
} from 'react-native';
import { STAGES } from '../../data/StagesData';
import { formatTime, formatGlobalTime, getPositions } from '../../utils/gameLogic';
import { sendLiveRaceCommand, adminDeleteLiveRace } from '../../utils/adminService';
import { COLORS, FONTS, SHAPES, getInkForColor } from '../../theme/flandersTheme';
import {
  SectorBadge,
  MetaPill,
  ElevationSparkline,
  FlandersButton,
} from '../../components/FlandersUI';

function formatAgo(iso) {
  if (!iso) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 10) return "à l'instant";
  if (diffSec < 60) return `il y a ${diffSec}s`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  return `il y a ${h}h`;
}

const TONE_OPTIONS = [
  { id: 'yellow', label: 'INFO', color: COLORS.yellow },
  { id: 'cyan', label: 'COURSE', color: COLORS.cyan },
  { id: 'red', label: 'ALERTE', color: COLORS.red },
  { id: 'green', label: 'VALIDÉ', color: COLORS.green },
];

export default function AdminLiveTab({
  liveRaces = [],
  commandsByRace = {},
  onRefresh,
  onNotify,
}) {
  const [selectedUid, setSelectedUid] = useState(null);
  const [announcementText, setAnnouncementText] = useState('');
  const [announcementTone, setAnnouncementTone] = useState('yellow');
  const [busyKey, setBusyKey] = useState(null);
  const [confirmModal, setConfirmModal] = useState(null); // { title, desc, color, confirmLabel, onConfirm }

  const activeRaces = useMemo(
    () => liveRaces.filter((r) => r.status === 'running' || r.status === 'paused'),
    [liveRaces]
  );
  const recentEndedRaces = useMemo(
    () => liveRaces.filter((r) => r.status !== 'running' && r.status !== 'paused'),
    [liveRaces]
  );

  const selectedRace = useMemo(() => {
    if (selectedUid) {
      const found = liveRaces.find((r) => r.race_uid === selectedUid);
      if (found) return found;
    }
    return activeRaces[0] || liveRaces[0] || null;
  }, [liveRaces, activeRaces, selectedUid]);

  const dispatchCmd = async (raceUid, commandType, payload = {}, key = '') => {
    setBusyKey(key || `${raceUid}:${commandType}`);
    const res = await sendLiveRaceCommand(raceUid, commandType, payload);
    setBusyKey(null);
    if (res.error) {
      onNotify?.(res.error, 'error');
    } else {
      onNotify?.(`Commande envoyée : ${commandType}`, 'success');
      onRefresh?.();
    }
  };

  const handleDeleteLive = (race) => {
    setConfirmModal({
      title: 'SUPPRIMER LA SESSION LIVE ?',
      desc: `Efface l'enregistrement temps réel de ${race.stage_title} (${race.race_uid}). Les scores déjà enregistrés dans l'historique ne sont pas touchés.`,
      color: COLORS.red,
      confirmLabel: 'SUPPRIMER',
      onConfirm: async () => {
        setConfirmModal(null);
        const res = await adminDeleteLiveRace(race.race_uid);
        if (res.error) onNotify?.(res.error, 'error');
        else {
          onNotify?.('Session live supprimée.', 'success');
          if (selectedUid === race.race_uid) setSelectedUid(null);
          onRefresh?.();
        }
      },
    });
  };

  const renderRaceDetail = (race) => {
    const stageMeta = STAGES[race.stage_id];
    const stageColor = stageMeta?.color || COLORS.yellow;
    const state = race.state_json || {};
    const ps = Array.isArray(state.ps) ? state.ps : [];
    const ranking = Array.isArray(state.ranking) ? state.ranking : [];
    const stageLength = state.stageLength || Object.keys(stageMeta?.heights || {}).length || 20;
    const { map: posMap } = getPositions(ps, ranking);
    const sortedPlayers = [...ps].sort((a, b) => {
      const pa = posMap[a.id] || 999;
      const pb = posMap[b.id] || 999;
      if (pa !== pb) return pa - pb;
      return (a.n || 0) - (b.n || 0);
    });
    const isPaused = race.status === 'paused';
    const isActive = race.status === 'running' || race.status === 'paused';
    const cmds = (commandsByRace[race.race_uid] || []).slice(0, 12);
    const leaderLevel = sortedPlayers.find((p) => !p.dnf && !p.dope)?.lvl || 1;

    return (
      <View style={styles.consoleCard}>
        {/* Header console */}
        <View style={[styles.consoleBanner, { backgroundColor: stageColor }]}>
          <View style={styles.consoleBannerLeft}>
            <SectorBadge
              type={stageMeta?.sectorType || 'cobble'}
              size={24}
              bgColor={COLORS.bgDeep}
              inkColor={stageColor}
            />
            <View style={{ flex: 1 }}>
              <Text style={[styles.consoleEyebrow, { color: getInkForColor(stageColor) }]}>
                {race.status === 'running'
                  ? '● EN DIRECT'
                  : race.status === 'paused'
                    ? '⏸ EN PAUSE'
                    : race.status === 'finished'
                      ? '✓ TERMINÉE'
                      : '✖ ABANDONNÉE'}{' '}
                • MAJ {formatAgo(race.updated_at).toUpperCase()}
              </Text>
              <Text style={[styles.consoleTitle, { color: getInkForColor(stageColor) }]} numberOfLines={1}>
                {race.stage_title}
              </Text>
            </View>
          </View>
          <View style={styles.consoleTimerPill}>
            <Text style={styles.consoleTimerText}>{formatGlobalTime(race.global_timer)}</Text>
          </View>
        </View>

        <View style={styles.consoleBody}>
          {/* Télémétrie & Profil */}
          <View style={styles.telemetryRow}>
            <View style={{ flex: 1, gap: 6 }}>
              <View style={styles.pillWrap}>
                <MetaPill text={`${ps.length} COUREURS`} color={COLORS.cyan} />
                <MetaPill text={`${ranking.length} ARRIVÉS`} color={COLORS.green} />
                {state.spr ? (
                  <MetaPill text={`PIF PAF ${formatTime(state.st)}`} color={COLORS.red} />
                ) : null}
              </View>
              <Text style={styles.uidText} numberOfLines={1}>
                ID: {race.race_uid}
              </Text>
              {race.active_announcement ? (
                <Text style={styles.activeAnnounceHint} numberOfLines={2}>
                  📢 Annonce active : {race.active_announcement}
                </Text>
              ) : null}
            </View>
            {stageMeta?.heights ? (
              <ElevationSparkline
                heights={stageMeta.heights}
                width={140}
                height={42}
                strokeColor={COLORS.white}
                fillColor={stageColor}
                dotColor={stageColor}
              />
            ) : null}
          </View>

          {/* Commandes globales de course */}
          {isActive && (
            <>
              <Text style={styles.sectionLabel}>DIRECTION DE COURSE • ACTIONS GLOBALES</Text>
              <View style={styles.actionGrid}>
                <TouchableOpacity
                  style={[
                    styles.ctrlBtn,
                    { borderColor: isPaused ? COLORS.green : COLORS.yellow, backgroundColor: isPaused ? '#0E2417' : '#242006' },
                  ]}
                  disabled={Boolean(busyKey)}
                  onPress={() => dispatchCmd(race.race_uid, isPaused ? 'RESUME' : 'PAUSE')}
                >
                  <Text style={[styles.ctrlBtnText, { color: isPaused ? COLORS.green : COLORS.yellow }]}>
                    {isPaused ? '▶ REPRENDRE' : '⏸ PAUSE'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.ctrlBtn, { borderColor: COLORS.cyan }]}
                  disabled={Boolean(busyKey)}
                  onPress={() => dispatchCmd(race.race_uid, 'TRIGGER_RAVITO', { level: leaderLevel })}
                >
                  <Text style={[styles.ctrlBtnText, { color: COLORS.cyan }]}>
                    🥤 RAVITO (LVL {leaderLevel})
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.ctrlBtn, { borderColor: COLORS.orange }]}
                  disabled={Boolean(busyKey)}
                  onPress={() =>
                    dispatchCmd(race.race_uid, 'ADJUST_PIF_PAF', {
                      action: state.spr ? 'end_now' : 'start',
                    })
                  }
                >
                  <Text style={[styles.ctrlBtnText, { color: COLORS.orange }]}>
                    {state.spr ? '🏁 OUVRIR CLASSEMENT PIF PAF' : '🏁 LANCER PIF PAF'}
                  </Text>
                </TouchableOpacity>

                {state.spr && (
                  <>
                    <TouchableOpacity
                      style={[styles.ctrlBtn, { borderColor: COLORS.cyan }]}
                      disabled={Boolean(busyKey)}
                      onPress={() =>
                        dispatchCmd(race.race_uid, 'ADJUST_PIF_PAF', { action: 'add_time', seconds: 60 })
                      }
                    >
                      <Text style={[styles.ctrlBtnText, { color: COLORS.cyan }]}>+60s PIF PAF</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.ctrlBtn, { borderColor: COLORS.borderStrong }]}
                      disabled={Boolean(busyKey)}
                      onPress={() =>
                        dispatchCmd(race.race_uid, 'ADJUST_PIF_PAF', { action: 'reset' })
                      }
                    >
                      <Text style={[styles.ctrlBtnText, { color: COLORS.textSecondary }]}>
                        RESET PIF PAF
                      </Text>
                    </TouchableOpacity>
                  </>
                )}

                <TouchableOpacity
                  style={[styles.ctrlBtn, { borderColor: COLORS.green }]}
                  disabled={Boolean(busyKey)}
                  onPress={() =>
                    setConfirmModal({
                      title: 'FORCER LA FIN DE COURSE ?',
                      desc: 'Classe automatiquement les coureurs encore en piste selon leur position actuelle, termine la course et enregistre les scores.',
                      color: COLORS.green,
                      confirmLabel: 'TERMINER & ENREGISTRER',
                      onConfirm: () => {
                        setConfirmModal(null);
                        dispatchCmd(race.race_uid, 'FORCE_FINISH', { rankRemaining: true });
                      },
                    })
                  }
                >
                  <Text style={[styles.ctrlBtnText, { color: COLORS.green }]}>
                    ✓ TERMINER & CLASSER
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.ctrlBtn, { borderColor: COLORS.red }]}
                  disabled={Boolean(busyKey)}
                  onPress={() =>
                    setConfirmModal({
                      title: 'INTERROMPRE LA COURSE ?',
                      desc: "Renvoie immédiatement l'écran de course vers l'accueil sans enregistrer les scores.",
                      color: COLORS.red,
                      confirmLabel: 'INTERROMPRE',
                      onConfirm: () => {
                        setConfirmModal(null);
                        dispatchCmd(race.race_uid, 'FORCE_ABORT', {});
                      },
                    })
                  }
                >
                  <Text style={[styles.ctrlBtnText, { color: COLORS.red }]}>✖ ARRÊTER</Text>
                </TouchableOpacity>
              </View>

              {/* Diffusion d'annonce en direct */}
              <Text style={styles.sectionLabel}>DIFFUSER UN MESSAGE SUR L'ÉCRAN DE COURSE</Text>
              <View style={styles.announceBox}>
                <TextInput
                  value={announcementText}
                  onChangeText={setAnnouncementText}
                  placeholder="Ex: Pause photos 2 min • Dernier tour !"
                  placeholderTextColor={COLORS.textMuted}
                  maxLength={200}
                  style={styles.textInput}
                />
                <View style={styles.announceFooter}>
                  <View style={styles.toneRow}>
                    {TONE_OPTIONS.map((t) => {
                      const active = announcementTone === t.id;
                      return (
                        <TouchableOpacity
                          key={t.id}
                          style={[
                            styles.toneChip,
                            active
                              ? { backgroundColor: t.color, borderColor: t.color }
                              : { borderColor: COLORS.borderStrong },
                          ]}
                          onPress={() => setAnnouncementTone(t.id)}
                        >
                          <Text
                            style={[
                              styles.toneChipText,
                              { color: active ? getInkForColor(t.color) : COLORS.textSecondary },
                            ]}
                          >
                            {t.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {race.active_announcement ? (
                      <TouchableOpacity
                        style={[styles.smallActionBtn, { borderColor: COLORS.borderStrong }]}
                        onPress={() => {
                          setAnnouncementText('');
                          dispatchCmd(race.race_uid, 'ANNOUNCEMENT', { message: '', tone: 'yellow' });
                        }}
                      >
                        <Text style={[styles.smallActionText, { color: COLORS.textSecondary }]}>EFFACER</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                      style={[
                        styles.smallActionBtn,
                        { backgroundColor: COLORS.yellow, borderColor: COLORS.yellow },
                      ]}
                      disabled={!announcementText.trim() || Boolean(busyKey)}
                      onPress={() => {
                        const msg = announcementText.trim();
                        if (!msg) return;
                        dispatchCmd(race.race_uid, 'ANNOUNCEMENT', {
                          message: msg,
                          tone: announcementTone,
                        });
                        setAnnouncementText('');
                      }}
                    >
                      <Text style={[styles.smallActionText, { color: COLORS.ink }]}>📢 DIFFUSER</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </>
          )}

          {/* Peloton en direct */}
          <Text style={styles.sectionLabel}>PELOTON ({ps.length} COUREURS)</Text>
          <View style={{ gap: 8 }}>
            {sortedPlayers.map((p) => {
              const pos = posMap[p.id];
              const statusLabel = p.dnf
                ? 'DNF'
                : p.dope
                  ? 'DOPÉ'
                  : p.f
                    ? 'FINI ✓'
                    : p.isPunctured
                      ? 'CREVÉ 🔧'
                      : 'EN COURSE';
              const statusColor = p.dnf
                ? COLORS.textMuted
                : p.dope
                  ? COLORS.purpleBright
                  : p.f
                    ? COLORS.green
                    : p.isPunctured
                      ? COLORS.orange
                      : COLORS.cyan;

              return (
                <View key={p.id} style={styles.riderRow}>
                  <View style={styles.riderTop}>
                    <SectorBadge
                      type="number"
                      label={pos ? String(pos).padStart(2, '0') : '--'}
                      size={26}
                      bgColor={pos === 1 ? COLORS.yellow : COLORS.surfaceElevated}
                      inkColor={pos === 1 ? COLORS.ink : COLORS.white}
                    />
                    {p.photo ? (
                      <Image source={{ uri: p.photo }} style={styles.riderPhoto} />
                    ) : null}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.riderName} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text style={styles.riderSub}>
                        LVL {String(p.lvl).padStart(2, '0')}/{String(stageLength).padStart(2, '0')} •{' '}
                        {formatTime(p.t)}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { borderColor: statusColor }]}>
                      <Text style={[styles.statusBadgeText, { color: statusColor }]}>
                        {statusLabel}
                      </Text>
                    </View>
                  </View>

                  {isActive && (
                    <View style={styles.riderControls}>
                      <TouchableOpacity
                        style={styles.miniBtn}
                        onPress={() =>
                          dispatchCmd(race.race_uid, 'ADVANCE_PLAYER', { playerId: p.id }, `${p.id}:adv`)
                        }
                      >
                        <Text style={[styles.miniBtnText, { color: COLORS.green }]}>+1 LVL</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.miniBtn}
                        onPress={() =>
                          dispatchCmd(race.race_uid, 'REWIND_PLAYER', { playerId: p.id }, `${p.id}:rew`)
                        }
                      >
                        <Text style={[styles.miniBtnText, { color: COLORS.orange }]}>-1 LVL</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.miniBtn}
                        onPress={() =>
                          dispatchCmd(
                            race.race_uid,
                            'ADJUST_PLAYER_TIMER',
                            { playerId: p.id, deltaSeconds: 60 },
                            `${p.id}:t60`
                          )
                        }
                      >
                        <Text style={[styles.miniBtnText, { color: COLORS.cyan }]}>+60s</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.miniBtn}
                        onPress={() =>
                          dispatchCmd(
                            race.race_uid,
                            'ADJUST_PLAYER_TIMER',
                            { playerId: p.id, deltaSeconds: -30 },
                            `${p.id}:tm30`
                          )
                        }
                      >
                        <Text style={[styles.miniBtnText, { color: COLORS.yellow }]}>-30s</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.miniBtn}
                        onPress={() =>
                          dispatchCmd(
                            race.race_uid,
                            p.isPunctured ? 'CLEAR_PUNCTURE' : 'TRIGGER_PUNCTURE',
                            { playerId: p.id },
                            `${p.id}:punc`
                          )
                        }
                      >
                        <Text style={[styles.miniBtnText, { color: COLORS.orange }]}>
                          {p.isPunctured ? '✓ RÉPARER' : '🔧 CREVAISON'}
                        </Text>
                      </TouchableOpacity>
                      {p.dnf || p.dope ? (
                        <TouchableOpacity
                          style={[styles.miniBtn, { borderColor: COLORS.green }]}
                          onPress={() =>
                            dispatchCmd(
                              race.race_uid,
                              'SET_PLAYER_STATUS',
                              { playerId: p.id, status: 'active' },
                              `${p.id}:act`
                            )
                          }
                        >
                          <Text style={[styles.miniBtnText, { color: COLORS.green }]}>↺ REVIVRE</Text>
                        </TouchableOpacity>
                      ) : (
                        <>
                          <TouchableOpacity
                            style={styles.miniBtn}
                            onPress={() =>
                              dispatchCmd(
                                race.race_uid,
                                'SET_PLAYER_STATUS',
                                { playerId: p.id, status: 'dnf' },
                                `${p.id}:dnf`
                              )
                            }
                          >
                            <Text style={[styles.miniBtnText, { color: COLORS.textSecondary }]}>DNF</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.miniBtn}
                            onPress={() =>
                              dispatchCmd(
                                race.race_uid,
                                'SET_PLAYER_STATUS',
                                { playerId: p.id, status: 'dope' },
                                `${p.id}:dope`
                              )
                            }
                          >
                            <Text style={[styles.miniBtnText, { color: COLORS.purpleBright }]}>DOPÉ</Text>
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </View>

          {/* Historique des commandes envoyées sur cette course */}
          {cmds.length > 0 && (
            <View style={{ marginTop: 14 }}>
              <Text style={styles.sectionLabel}>DERNIÈRES COMMANDES ENVOYÉES</Text>
              <View style={styles.cmdLogBox}>
                {cmds.map((c) => (
                  <View key={c.id} style={styles.cmdLogRow}>
                    <Text
                      style={[
                        styles.cmdStatusDot,
                        {
                          color:
                            c.status === 'applied'
                              ? COLORS.green
                              : c.status === 'failed'
                                ? COLORS.red
                                : COLORS.yellow,
                        },
                      ]}
                    >
                      {c.status === 'applied' ? '✓' : c.status === 'failed' ? '✖' : '⏳'}
                    </Text>
                    <Text style={styles.cmdTypeText} numberOfLines={1}>
                      {c.command_type}
                    </Text>
                    <Text style={styles.cmdNoteText} numberOfLines={1}>
                      {c.result_note || (c.status === 'pending' ? 'En attente du jeu...' : '')}
                    </Text>
                    <Text style={styles.cmdAgeText}>{formatAgo(c.created_at)}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Bouton nettoyer session live */}
          <View style={{ marginTop: 14, alignItems: 'flex-end' }}>
            <TouchableOpacity
              style={styles.deleteSessionBtn}
              onPress={() => handleDeleteLive(race)}
            >
              <Text style={styles.deleteSessionText}>🗑 SUPPRIMER CETTE SESSION LIVE</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={{ gap: 14 }}>
      {/* Liste des courses actives */}
      <View style={styles.sectionHeader}>
        <Text style={styles.blockTitle}>
          COURSES EN COURS ({activeRaces.length})
        </Text>
        <Text style={styles.blockHint}>SYNCHRO REALTIME AUTOMATIQUE</Text>
      </View>

      {liveRaces.length === 0 ? (
        <View style={styles.emptyCard}>
          <SectorBadge type="bolt" size={34} bgColor={COLORS.yellow} style={{ marginBottom: 10 }} />
          <Text style={styles.emptyTitle}>AUCUNE COURSE EN DIRECT</Text>
          <Text style={styles.emptyDesc}>
            Dès qu'une course démarre sur n'importe quel appareil, elle apparaît ici en temps réel avec tous les contrôles de la Direction de Course.
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.sessionChipList}>
            {liveRaces.map((r) => {
              const isSelected = selectedRace?.race_uid === r.race_uid;
              const isLive = r.status === 'running' || r.status === 'paused';
              const stColor = STAGES[r.stage_id]?.color || COLORS.yellow;
              return (
                <TouchableOpacity
                  key={r.race_uid}
                  style={[
                    styles.sessionChip,
                    isSelected && { borderColor: stColor, backgroundColor: COLORS.surfaceElevated },
                  ]}
                  onPress={() => setSelectedUid(r.race_uid)}
                >
                  <View
                    style={[
                      styles.liveDot,
                      {
                        backgroundColor:
                          r.status === 'running'
                            ? COLORS.green
                            : r.status === 'paused'
                              ? COLORS.yellow
                              : COLORS.textMuted,
                      },
                    ]}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sessionChipTitle} numberOfLines={1}>
                      {r.stage_title}
                    </Text>
                    <Text style={styles.sessionChipSub}>
                      {r.player_count} coureurs • {formatGlobalTime(r.global_timer)} •{' '}
                      {isLive ? formatAgo(r.updated_at) : r.status.toUpperCase()}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          {selectedRace ? renderRaceDetail(selectedRace) : null}

          {recentEndedRaces.length > 0 && activeRaces.length === 0 && (
            <Text style={styles.endedNote}>
              Aucune course active en ce moment — affichage de la dernière session enregistrée.
            </Text>
          )}
        </>
      )}

      {/* Modal de confirmation */}
      <Modal
        visible={Boolean(confirmModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmModal(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={[styles.modalEyebrow, { color: confirmModal?.color || COLORS.yellow }]}>
              DIRECTION DE COURSE
            </Text>
            <Text style={styles.modalTitle}>{confirmModal?.title}</Text>
            <Text style={styles.modalDesc}>{confirmModal?.desc}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <FlandersButton
                label="ANNULER"
                variant="ghost"
                onPress={() => setConfirmModal(null)}
                style={{ flex: 1 }}
              />
              <FlandersButton
                label={confirmModal?.confirmLabel || 'CONFIRMER'}
                bgColor={confirmModal?.color || COLORS.red}
                onPress={confirmModal?.onConfirm}
                style={{ flex: 1.2 }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  blockTitle: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  blockHint: {
    fontFamily: FONTS.mono,
    color: COLORS.green,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 28,
    alignItems: 'center',
    ...SHAPES.card,
  },
  emptyTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 17,
    fontWeight: '900',
    marginBottom: 6,
  },
  emptyDesc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 460,
  },
  sessionChipList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sessionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
    minWidth: 210,
    flexGrow: 1,
    maxWidth: 340,
    ...SHAPES.tile,
  },
  liveDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  sessionChipTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  sessionChipSub: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    marginTop: 2,
  },
  consoleCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
    ...SHAPES.card,
  },
  consoleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 10,
  },
  consoleBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  consoleEyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 9,
    letterSpacing: 0.8,
  },
  consoleTitle: {
    fontFamily: FONTS.display,
    fontSize: 18,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  consoleTimerPill: {
    backgroundColor: COLORS.bgDeep,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 2,
  },
  consoleTimerText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800',
  },
  consoleBody: {
    padding: 14,
    gap: 12,
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 12,
    flexWrap: 'wrap',
    ...SHAPES.tile,
  },
  pillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  uidText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
  },
  activeAnnounceHint: {
    fontFamily: FONTS.display,
    color: COLORS.yellow,
    fontSize: 12,
    fontWeight: '700',
  },
  sectionLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginTop: 4,
  },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  ctrlBtn: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    ...SHAPES.badge,
  },
  ctrlBtnText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  announceBox: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    gap: 8,
    ...SHAPES.tile,
  },
  textInput: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    color: COLORS.white,
    fontFamily: FONTS.display,
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 9,
    ...SHAPES.badge,
  },
  announceFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  toneRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  toneChip: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderWidth: 1,
    ...SHAPES.badge,
  },
  toneChipText: {
    fontFamily: FONTS.mono,
    fontSize: 9,
    fontWeight: '800',
  },
  smallActionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    ...SHAPES.badge,
  },
  smallActionText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  riderRow: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    gap: 8,
    ...SHAPES.tile,
  },
  riderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  riderPhoto: {
    width: 28,
    height: 28,
    borderRadius: 3,
  },
  riderName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  riderSub: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    marginTop: 1,
  },
  statusBadge: {
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 2,
  },
  statusBadgeText: {
    fontFamily: FONTS.mono,
    fontSize: 9,
    fontWeight: '800',
  },
  riderControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  miniBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 2,
  },
  miniBtnText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
  },
  cmdLogBox: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 8,
    gap: 5,
    ...SHAPES.tile,
  },
  cmdLogRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cmdStatusDot: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '800',
    width: 16,
  },
  cmdTypeText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '700',
    width: 140,
  },
  cmdNoteText: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 11,
    flex: 1,
  },
  cmdAgeText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
  },
  deleteSessionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    ...SHAPES.badge,
  },
  deleteSessionText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '700',
  },
  endedNote: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.88)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalBox: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: 20,
    ...SHAPES.card,
  },
  modalEyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 9,
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  modalTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 19,
    fontWeight: '900',
    marginBottom: 8,
  },
  modalDesc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 18,
  },
});
