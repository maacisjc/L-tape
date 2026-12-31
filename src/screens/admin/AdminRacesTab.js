// src/screens/admin/AdminRacesTab.js
import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  ScrollView,
} from 'react-native';
import { STAGES, STAGES_LIST } from '../../data/StagesData';
import { formatGlobalTime } from '../../utils/gameLogic';
import {
  aggregateLeaderboard,
  filterRacesByStage,
  formatRaceDate,
  computeResultPoints,
} from '../../utils/scoreboardLogic';
import {
  adminUpdateRace,
  adminDeleteRace,
  adminUpdateRaceResult,
  adminDeleteRaceResult,
  adminCreateManualRace,
} from '../../utils/adminService';
import { COLORS, FONTS, SHAPES, getInkForColor } from '../../theme/flandersTheme';
import { SectorBadge, MetaPill, FlandersButton } from '../../components/FlandersUI';

const STAGE_FILTERS = [
  { id: 'all', label: 'TOUTES', color: COLORS.yellow },
  ...STAGES_LIST.map((s) => ({ id: s.id, label: s.category, color: s.color })),
];

export default function AdminRacesTab({
  races = [],
  profiles = [],
  gameSettings,
  onRefresh,
  onNotify,
}) {
  const [stageFilter, setStageFilter] = useState('all');
  const [expandedRaceIds, setExpandedRaceIds] = useState({});
  const [saving, setSaving] = useState(false);

  // Edit Race Modal
  const [editingRace, setEditingRace] = useState(null);
  const [raceStageId, setRaceStageId] = useState('everest');
  const [raceTitleInput, setRaceTitleInput] = useState('');
  const [raceDurationMin, setRaceDurationMin] = useState('20');

  // Edit Result Modal
  const [editingResult, setEditingResult] = useState(null);
  const [resName, setResName] = useState('');
  const [resProfileId, setResProfileId] = useState('');
  const [resStatus, setResStatus] = useState('finished');
  const [resRank, setResRank] = useState('1');
  const [resLevel, setResLevel] = useState('20');
  const [resPoints, setResPoints] = useState('10');

  // Manual Race Creation Modal
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualStageId, setManualStageId] = useState('everest');
  const [manualDurationMin, setManualDurationMin] = useState('25');
  const [manualEntries, setManualEntries] = useState([]);
  const [manualCustomName, setManualCustomName] = useState('');

  // Confirm Delete Modal
  const [confirmDelete, setConfirmDelete] = useState(null);

  const pointsByRank = gameSettings?.points_by_rank || null;

  const filteredRaces = useMemo(
    () => filterRacesByStage(races, stageFilter),
    [races, stageFilter]
  );

  const leaderboard = useMemo(
    () => aggregateLeaderboard(races, profiles, stageFilter),
    [races, profiles, stageFilter]
  );

  const openEditRace = (race) => {
    setEditingRace(race);
    setRaceStageId(race.stage_id);
    setRaceTitleInput(race.stage_title || '');
    setRaceDurationMin(String(Math.round((race.duration_seconds || 0) / 60)));
  };

  const handleSaveRace = async () => {
    if (!editingRace) return;
    setSaving(true);
    const durSec = Math.max(0, Math.round(Number(raceDurationMin || 0) * 60));
    const res = await adminUpdateRace(editingRace.id, {
      stage_id: raceStageId,
      stage_title: raceTitleInput.trim() || STAGES[raceStageId]?.title || editingRace.stage_title,
      duration_seconds: durSec,
    });
    setSaving(false);
    if (res.error) onNotify?.(res.error, 'error');
    else {
      setEditingRace(null);
      onNotify?.('Course mise à jour.', 'success');
      onRefresh?.();
    }
  };

  const openEditResult = (result) => {
    setEditingResult(result);
    setResName(result.player_name || '');
    setResProfileId(result.profile_id ? String(result.profile_id) : '');
    setResStatus(result.status || 'finished');
    setResRank(result.rank ? String(result.rank) : '');
    setResLevel(String(result.level_reached || 1));
    setResPoints(String(result.points ?? 0));
  };

  const handleSaveResult = async () => {
    if (!editingResult) return;
    setSaving(true);
    const res = await adminUpdateRaceResult(editingResult.id, {
      player_name: resName,
      profile_id: resProfileId ? Number(resProfileId) : null,
      status: resStatus,
      rank: resStatus === 'finished' ? (resRank ? Number(resRank) : 1) : null,
      level_reached: Number(resLevel) || 1,
      points: Number(resPoints) || 0,
    });
    setSaving(false);
    if (res.error) onNotify?.(res.error, 'error');
    else {
      setEditingResult(null);
      onNotify?.('Résultat mis à jour.', 'success');
      onRefresh?.();
    }
  };

  const openManualModal = () => {
    setManualStageId('everest');
    setManualDurationMin('25');
    setManualEntries([]);
    setManualCustomName('');
    setManualModalOpen(true);
  };

  const addManualEntryFromProfile = (prof) => {
    if (manualEntries.length >= 14) return;
    if (manualEntries.some((e) => e.profile_id === prof.id)) return;
    const rank = manualEntries.filter((e) => e.status === 'finished').length + 1;
    const stageLen = Object.keys(STAGES[manualStageId]?.heights || {}).length || 20;
    setManualEntries((curr) => [
      ...curr,
      {
        key: `p_${prof.id}_${Date.now()}`,
        profile_id: prof.id,
        player_name: prof.name,
        avatar_url: prof.avatar_url || null,
        status: 'finished',
        rank,
        level_reached: stageLen,
        points: computeResultPoints({ status: 'finished', rank }, pointsByRank),
      },
    ]);
  };

  const addManualCustomRider = () => {
    const clean = manualCustomName.trim();
    if (!clean || manualEntries.length >= 14) return;
    const rank = manualEntries.filter((e) => e.status === 'finished').length + 1;
    const stageLen = Object.keys(STAGES[manualStageId]?.heights || {}).length || 20;
    setManualEntries((curr) => [
      ...curr,
      {
        key: `c_${Date.now()}`,
        profile_id: null,
        player_name: clean.slice(0, 24),
        avatar_url: null,
        status: 'finished',
        rank,
        level_reached: stageLen,
        points: computeResultPoints({ status: 'finished', rank }, pointsByRank),
      },
    ]);
    setManualCustomName('');
  };

  const cycleManualStatus = (idx) => {
    setManualEntries((curr) => {
      const next = [...curr];
      const item = next[idx];
      const nextStatus =
        item.status === 'finished' ? 'dnf' : item.status === 'dnf' ? 'dope' : 'finished';
      next[idx] = { ...item, status: nextStatus };
      // Re-index ranks & points for finished riders
      let r = 1;
      return next.map((row) => {
        if (row.status === 'finished') {
          const rank = r++;
          return { ...row, rank, points: computeResultPoints({ status: 'finished', rank }, pointsByRank) };
        }
        return { ...row, rank: null, points: 0 };
      });
    });
  };

  const moveManualEntry = (idx, dir) => {
    setManualEntries((curr) => {
      const target = idx + dir;
      if (target < 0 || target >= curr.length) return curr;
      const next = [...curr];
      [next[idx], next[target]] = [next[target], next[idx]];
      let r = 1;
      return next.map((row) => {
        if (row.status === 'finished') {
          const rank = r++;
          return { ...row, rank, points: computeResultPoints({ status: 'finished', rank }, pointsByRank) };
        }
        return { ...row, rank: null, points: 0 };
      });
    });
  };

  const handleSaveManualRace = async () => {
    if (manualEntries.length === 0) return;
    setSaving(true);
    const stageMeta = STAGES[manualStageId];
    const res = await adminCreateManualRace({
      stageId: manualStageId,
      stageTitle: stageMeta?.title || manualStageId,
      durationSeconds: Math.max(0, Math.round(Number(manualDurationMin || 0) * 60)),
      entries: manualEntries,
      pointsByRank,
    });
    setSaving(false);
    if (res.error) onNotify?.(res.error, 'error');
    else {
      setManualModalOpen(false);
      onNotify?.('Course ajoutée au tableau des scores !', 'success');
      onRefresh?.();
    }
  };

  return (
    <View style={{ gap: 14 }}>
      {/* Filtres + Bouton ajout manuel */}
      <View style={styles.topActionRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {STAGE_FILTERS.map((f) => {
            const active = stageFilter === f.id;
            return (
              <TouchableOpacity
                key={f.id}
                onPress={() => setStageFilter(f.id)}
                style={[
                  styles.filterChip,
                  active
                    ? { backgroundColor: f.color, borderColor: f.color }
                    : { borderColor: COLORS.borderStrong },
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    { color: active ? getInkForColor(f.color) : COLORS.textSecondary },
                  ]}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <FlandersButton
          label="+ AJOUTER UNE COURSE"
          onPress={openManualModal}
          bgColor={COLORS.yellow}
          style={{ paddingVertical: 10, paddingHorizontal: 14, minHeight: 38 }}
          textStyle={{ fontSize: 11, letterSpacing: 1 }}
        />
      </View>

      {/* Aperçu Classement Général */}
      {leaderboard.length > 0 && (
        <View style={styles.summaryBox}>
          <Text style={styles.sectionLabel}>
            CLASSEMENT GÉNÉRAL ACTUEL ({leaderboard.length} COUREURS)
          </Text>
          <View style={styles.leaderChipGrid}>
            {leaderboard.slice(0, 6).map((rider, i) => (
              <View key={rider.key} style={styles.leaderMiniCard}>
                <SectorBadge
                  type="number"
                  label={String(i + 1).padStart(2, '0')}
                  size={22}
                  bgColor={i === 0 ? COLORS.yellow : i === 1 ? COLORS.white : i === 2 ? COLORS.orange : COLORS.surfaceElevated}
                  inkColor={i < 3 ? COLORS.ink : COLORS.white}
                />
                <Text style={styles.leaderMiniName} numberOfLines={1}>
                  {rider.name}
                </Text>
                <Text style={styles.leaderMiniPts}>{rider.points} PTS</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Liste des courses enregistrées */}
      <Text style={styles.sectionLabel}>
        COURSES ENREGISTRÉES ({filteredRaces.length})
      </Text>

      {filteredRaces.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>AUCUNE COURSE ENREGISTRÉE</Text>
          <Text style={styles.emptyDesc}>
            Les courses terminées apparaissent ici automatiquement. Tu peux aussi saisir une course officielle manuellement via le bouton ci-dessus.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {filteredRaces.map((race) => {
            const st = STAGES[race.stage_id];
            const color = st?.color || COLORS.yellow;
            const ink = getInkForColor(color);
            const expanded = Boolean(expandedRaceIds[race.id]);
            const results = race.race_results || [];

            return (
              <View key={race.id} style={styles.raceCard}>
                <View style={[styles.raceBanner, { backgroundColor: color }]}>
                  <TouchableOpacity
                    style={{ flex: 1 }}
                    onPress={() =>
                      setExpandedRaceIds((c) => ({ ...c, [race.id]: !c[race.id] }))
                    }
                  >
                    <Text style={[styles.raceTitle, { color: ink }]} numberOfLines={1}>
                      #{race.id} • {race.stage_title}
                    </Text>
                    <Text style={[styles.raceDate, { color: ink }]}>
                      {formatRaceDate(race.completed_at)} • ⏱ {formatGlobalTime(race.duration_seconds)} •{' '}
                      {results.length} résultats
                    </Text>
                  </TouchableOpacity>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TouchableOpacity
                      style={styles.bannerBtn}
                      onPress={() => openEditRace(race)}
                    >
                      <Text style={styles.bannerBtnText}>✎</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.bannerBtn, { backgroundColor: COLORS.red }]}
                      onPress={() =>
                        setConfirmDelete({
                          title: `SUPPRIMER LA COURSE #${race.id} ?`,
                          desc: `Supprime définitivement cette course (${race.stage_title}) et ses ${results.length} résultats du classement général.`,
                          onConfirm: async () => {
                            setConfirmDelete(null);
                            const r = await adminDeleteRace(race.id, {
                              stage_id: race.stage_id,
                              stage_title: race.stage_title,
                            });
                            if (r.error) onNotify?.(r.error, 'error');
                            else {
                              onNotify?.('Course supprimée.', 'success');
                              onRefresh?.();
                            }
                          },
                        })
                      }
                    >
                      <Text style={[styles.bannerBtnText, { color: COLORS.white }]}>🗑</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.expandBar}
                  onPress={() =>
                    setExpandedRaceIds((c) => ({ ...c, [race.id]: !c[race.id] }))
                  }
                >
                  <Text style={styles.expandBarText}>
                    {expanded
                      ? 'MASQUER LES RÉSULTATS ▲'
                      : `AFFICHER / MODIFIER LES ${results.length} RÉSULTATS ▼`}
                  </Text>
                </TouchableOpacity>

                {expanded && (
                  <View style={styles.resultsList}>
                    {results.map((r) => (
                      <View key={r.id} style={styles.resultRow}>
                        <View
                          style={[
                            styles.rankBadge,
                            {
                              backgroundColor:
                                r.status === 'finished' && r.rank === 1
                                  ? COLORS.yellow
                                  : r.status === 'dope'
                                    ? COLORS.purple
                                    : COLORS.surfaceElevated,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.rankBadgeText,
                              {
                                color:
                                  r.status === 'finished' && r.rank === 1
                                    ? COLORS.ink
                                    : COLORS.white,
                              },
                            ]}
                          >
                            {r.status === 'finished'
                              ? `#${String(r.rank || '-').padStart(2, '0')}`
                              : r.status.toUpperCase()}
                          </Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.resPlayerName} numberOfLines={1}>
                            {r.player_name}
                          </Text>
                          <Text style={styles.resMeta}>
                            LVL {r.level_reached} • {r.points} PTS
                            {r.profile_id ? ` • Profil #${r.profile_id}` : ' • Non lié'}
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={styles.rowIconBtn}
                          onPress={() => openEditResult(r)}
                        >
                          <Text style={[styles.rowIconText, { color: COLORS.yellow }]}>✎</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.rowIconBtn}
                          onPress={() =>
                            setConfirmDelete({
                              title: 'SUPPRIMER CE RÉSULTAT ?',
                              desc: `Retire ${r.player_name} (${r.points} pts) de la course #${race.id}.`,
                              onConfirm: async () => {
                                setConfirmDelete(null);
                                const del = await adminDeleteRaceResult(r.id, race.id);
                                if (del.error) onNotify?.(del.error, 'error');
                                else {
                                  onNotify?.('Résultat supprimé.', 'success');
                                  onRefresh?.();
                                }
                              },
                            })
                          }
                        >
                          <Text style={[styles.rowIconText, { color: COLORS.red }]}>✕</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      {/* MODAL MODIFIER COURSE */}
      <Modal visible={Boolean(editingRace)} transparent animationType="fade" onRequestClose={() => setEditingRace(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalEyebrow}>ÉDITION COURSE #{editingRace?.id}</Text>
            <Text style={styles.modalTitle}>MODIFIER LA COURSE</Text>

            <Text style={styles.fieldLabel}>ÉTAPE</Text>
            <View style={styles.chipWrap}>
              {STAGES_LIST.map((st) => (
                <TouchableOpacity
                  key={st.id}
                  style={[
                    styles.selectChip,
                    raceStageId === st.id && { backgroundColor: st.color, borderColor: st.color },
                  ]}
                  onPress={() => {
                    setRaceStageId(st.id);
                    setRaceTitleInput(STAGES[st.id]?.title || st.name);
                  }}
                >
                  <Text
                    style={[
                      styles.selectChipText,
                      raceStageId === st.id && { color: getInkForColor(st.color) },
                    ]}
                  >
                    {st.category}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.fieldLabel}>TITRE AFFICHÉ</Text>
            <TextInput
              value={raceTitleInput}
              onChangeText={setRaceTitleInput}
              style={styles.input}
              maxLength={60}
            />

            <Text style={styles.fieldLabel}>DURÉE (MINUTES)</Text>
            <TextInput
              value={raceDurationMin}
              onChangeText={setRaceDurationMin}
              keyboardType="numeric"
              style={styles.input}
            />

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <FlandersButton label="ANNULER" variant="ghost" onPress={() => setEditingRace(null)} style={{ flex: 1 }} />
              <FlandersButton label={saving ? '...' : 'ENREGISTRER'} bgColor={COLORS.yellow} disabled={saving} onPress={handleSaveRace} style={{ flex: 1.2 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL MODIFIER RÉSULTAT */}
      <Modal visible={Boolean(editingResult)} transparent animationType="fade" onRequestClose={() => setEditingResult(null)}>
        <View style={styles.modalOverlay}>
          <ScrollView contentContainerStyle={styles.modalScrollCenter} style={{ width: '100%' }}>
            <View style={styles.modalBox}>
              <Text style={styles.modalEyebrow}>CORRECTION SCORE</Text>
              <Text style={styles.modalTitle}>MODIFIER LE RÉSULTAT</Text>

              <Text style={styles.fieldLabel}>NOM DU COUREUR</Text>
              <TextInput value={resName} onChangeText={setResName} style={styles.input} maxLength={24} />

              <Text style={styles.fieldLabel}>LIER À UN PROFIL (OPTIONNEL)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginBottom: 8 }}>
                <TouchableOpacity
                  style={[styles.selectChip, !resProfileId && { backgroundColor: COLORS.yellow, borderColor: COLORS.yellow }]}
                  onPress={() => setResProfileId('')}
                >
                  <Text style={[styles.selectChipText, !resProfileId && { color: COLORS.ink }]}>AUCUN</Text>
                </TouchableOpacity>
                {profiles.map((p) => {
                  const sel = String(p.id) === resProfileId;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={[styles.selectChip, sel && { backgroundColor: COLORS.cyan, borderColor: COLORS.cyan }]}
                      onPress={() => {
                        setResProfileId(String(p.id));
                        setResName(p.name);
                      }}
                    >
                      <Text style={[styles.selectChipText, sel && { color: COLORS.ink }]}>
                        {p.name} (#{p.id})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={styles.fieldLabel}>STATUT</Text>
              <View style={styles.chipWrap}>
                {['finished', 'dnf', 'dope'].map((st) => (
                  <TouchableOpacity
                    key={st}
                    style={[
                      styles.selectChip,
                      resStatus === st && { backgroundColor: COLORS.yellow, borderColor: COLORS.yellow },
                    ]}
                    onPress={() => {
                      setResStatus(st);
                      const autoPts = computeResultPoints(
                        { status: st, rank: st === 'finished' ? Number(resRank) || 1 : null },
                        pointsByRank
                      );
                      setResPoints(String(autoPts));
                    }}
                  >
                    <Text style={[styles.selectChipText, resStatus === st && { color: COLORS.ink }]}>
                      {st === 'finished' ? 'FINI ✓' : st.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                {resStatus === 'finished' && (
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>RANG (1-14)</Text>
                    <TextInput
                      value={resRank}
                      onChangeText={(v) => {
                        setResRank(v);
                        const num = Number(v);
                        if (Number.isInteger(num) && num >= 1) {
                          setResPoints(
                            String(computeResultPoints({ status: 'finished', rank: num }, pointsByRank))
                          );
                        }
                      }}
                      keyboardType="numeric"
                      style={styles.input}
                    />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>NIVEAU ATTEINT</Text>
                  <TextInput value={resLevel} onChangeText={setResLevel} keyboardType="numeric" style={styles.input} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>POINTS</Text>
                  <TextInput value={resPoints} onChangeText={setResPoints} keyboardType="numeric" style={styles.input} />
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                <FlandersButton label="ANNULER" variant="ghost" onPress={() => setEditingResult(null)} style={{ flex: 1 }} />
                <FlandersButton label={saving ? '...' : 'VALIDER'} bgColor={COLORS.yellow} disabled={saving} onPress={handleSaveResult} style={{ flex: 1.2 }} />
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* MODAL CRÉATION COURSE MANUELLE */}
      <Modal visible={manualModalOpen} transparent animationType="fade" onRequestClose={() => setManualModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <ScrollView contentContainerStyle={styles.modalScrollCenter} style={{ width: '100%' }}>
            <View style={[styles.modalBox, { maxWidth: 520 }]}>
              <Text style={styles.modalEyebrow}>SAISIE OFFICIELLE</Text>
              <Text style={styles.modalTitle}>AJOUTER UNE COURSE MANUELLE</Text>

              <Text style={styles.fieldLabel}>ÉTAPE</Text>
              <View style={styles.chipWrap}>
                {STAGES_LIST.map((st) => (
                  <TouchableOpacity
                    key={st.id}
                    style={[
                      styles.selectChip,
                      manualStageId === st.id && { backgroundColor: st.color, borderColor: st.color },
                    ]}
                    onPress={() => setManualStageId(st.id)}
                  >
                    <Text
                      style={[
                        styles.selectChipText,
                        manualStageId === st.id && { color: getInkForColor(st.color) },
                      ]}
                    >
                      {st.category}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.fieldLabel}>DURÉE TOTALE (MINUTES)</Text>
              <TextInput value={manualDurationMin} onChangeText={setManualDurationMin} keyboardType="numeric" style={styles.input} />

              <Text style={styles.fieldLabel}>AJOUTER DES PROFILS EXISTANTS</Text>
              <View style={styles.chipWrap}>
                {profiles.map((p) => {
                  const already = manualEntries.some((e) => e.profile_id === p.id);
                  return (
                    <TouchableOpacity
                      key={p.id}
                      disabled={already}
                      style={[styles.selectChip, already && { opacity: 0.35 }]}
                      onPress={() => addManualEntryFromProfile(p)}
                    >
                      <Text style={styles.selectChipText}>+ {p.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.fieldLabel}>OU SAISIR UN NOM LIBRE</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                <TextInput
                  value={manualCustomName}
                  onChangeText={setManualCustomName}
                  placeholder="Nom du coureur"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  maxLength={24}
                  onSubmitEditing={addManualCustomRider}
                />
                <TouchableOpacity style={styles.addInlineBtn} onPress={addManualCustomRider}>
                  <Text style={styles.addInlineBtnText}>+ AJOUTER</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.fieldLabel}>
                ORDRE D'ARRIVÉE ({manualEntries.length}/14)
              </Text>
              <View style={{ gap: 6, marginBottom: 12 }}>
                {manualEntries.map((entry, idx) => (
                  <View key={entry.key} style={styles.manualRow}>
                    <TouchableOpacity
                      style={[
                        styles.rankBadge,
                        {
                          backgroundColor:
                            entry.status === 'finished'
                              ? COLORS.yellow
                              : entry.status === 'dope'
                                ? COLORS.purple
                                : COLORS.surfaceElevated,
                        },
                      ]}
                      onPress={() => cycleManualStatus(idx)}
                    >
                      <Text
                        style={[
                          styles.rankBadgeText,
                          { color: entry.status === 'finished' ? COLORS.ink : COLORS.white },
                        ]}
                      >
                        {entry.status === 'finished' ? `#${entry.rank}` : entry.status.toUpperCase()}
                      </Text>
                    </TouchableOpacity>
                    <Text style={styles.resPlayerName} numberOfLines={1}>
                      {entry.player_name}
                    </Text>
                    <Text style={styles.manualPts}>{entry.points} PTS</Text>
                    <TouchableOpacity style={styles.rowIconBtn} onPress={() => moveManualEntry(idx, -1)}>
                      <Text style={styles.rowIconText}>↑</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.rowIconBtn} onPress={() => moveManualEntry(idx, 1)}>
                      <Text style={styles.rowIconText}>↓</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.rowIconBtn}
                      onPress={() => setManualEntries((c) => c.filter((_, i) => i !== idx))}
                    >
                      <Text style={[styles.rowIconText, { color: COLORS.red }]}>✕</Text>
                    </TouchableOpacity>
                  </View>
                ))}
                {manualEntries.length === 0 && (
                  <Text style={styles.emptyHint}>
                    Clique sur des profils ou ajoute un nom pour composer le classement (clique sur #1 pour basculer DNF/DOPÉ).
                  </Text>
                )}
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <FlandersButton label="ANNULER" variant="ghost" onPress={() => setManualModalOpen(false)} style={{ flex: 1 }} />
                <FlandersButton
                  label={saving ? '...' : 'ENREGISTRER LA COURSE'}
                  bgColor={COLORS.green}
                  disabled={saving || manualEntries.length === 0}
                  onPress={handleSaveManualRace}
                  style={{ flex: 1.4 }}
                />
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* MODAL CONFIRMATION SUPPRESSION */}
      <Modal visible={Boolean(confirmDelete)} transparent animationType="fade" onRequestClose={() => setConfirmDelete(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={[styles.modalEyebrow, { color: COLORS.red }]}>SUPPRESSION IRRÉVERSIBLE</Text>
            <Text style={styles.modalTitle}>{confirmDelete?.title}</Text>
            <Text style={styles.modalDesc}>{confirmDelete?.desc}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <FlandersButton label="ANNULER" variant="ghost" onPress={() => setConfirmDelete(null)} style={{ flex: 1 }} />
              <FlandersButton label="SUPPRIMER" bgColor={COLORS.red} onPress={confirmDelete?.onConfirm} style={{ flex: 1.2 }} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  topActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    flexWrap: 'wrap',
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    backgroundColor: COLORS.bgDeep,
    ...SHAPES.badge,
  },
  filterChipText: {
    fontFamily: FONTS.pixel,
    fontSize: 9,
  },
  summaryBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 8,
    ...SHAPES.tile,
  },
  sectionLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  leaderChipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  leaderMiniCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 9,
    paddingVertical: 6,
    minWidth: 155,
    flexGrow: 1,
    ...SHAPES.badge,
  },
  leaderMiniName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '800',
    flex: 1,
    textTransform: 'uppercase',
  },
  leaderMiniPts: {
    fontFamily: FONTS.mono,
    color: COLORS.yellow,
    fontSize: 11,
    fontWeight: '800',
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 24,
    alignItems: 'center',
    ...SHAPES.card,
  },
  emptyTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 6,
  },
  emptyDesc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  raceCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHAPES.tile,
  },
  raceBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 10,
  },
  raceTitle: {
    fontFamily: FONTS.display,
    fontSize: 14,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  raceDate: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '700',
    opacity: 0.85,
    marginTop: 2,
  },
  bannerBtn: {
    width: 32,
    height: 32,
    backgroundColor: 'rgba(0,0,0,0.22)',
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 3,
  },
  bannerBtnText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800',
  },
  expandBar: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: COLORS.bgDeep,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  expandBarText: {
    fontFamily: FONTS.mono,
    color: COLORS.cyan,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  resultsList: {
    padding: 10,
    gap: 6,
    backgroundColor: COLORS.bgDeep,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 8,
    ...SHAPES.badge,
  },
  rankBadge: {
    minWidth: 44,
    paddingHorizontal: 6,
    paddingVertical: 4,
    alignItems: 'center',
    borderRadius: 2,
  },
  rankBadgeText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
  },
  resPlayerName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase',
    flex: 1,
  },
  resMeta: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    marginTop: 1,
  },
  rowIconBtn: {
    width: 28,
    height: 28,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 2,
  },
  rowIconText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '800',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.88)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalScrollCenter: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 16,
  },
  modalBox: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: 20,
    ...SHAPES.card,
  },
  modalEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.yellow,
    fontSize: 9,
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  modalTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 19,
    fontWeight: '900',
    marginBottom: 12,
  },
  modalDesc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 16,
  },
  fieldLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 5,
    marginTop: 6,
  },
  input: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    color: COLORS.white,
    fontFamily: FONTS.display,
    fontSize: 14,
    paddingHorizontal: 11,
    paddingVertical: 9,
    marginBottom: 6,
    ...SHAPES.badge,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6,
  },
  selectChip: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    ...SHAPES.badge,
  },
  selectChipText: {
    fontFamily: FONTS.mono,
    color: COLORS.textPrimary,
    fontSize: 10,
    fontWeight: '800',
  },
  addInlineBtn: {
    backgroundColor: COLORS.yellow,
    paddingHorizontal: 12,
    justifyContent: 'center',
    ...SHAPES.badge,
  },
  addInlineBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.ink,
    fontSize: 10,
    fontWeight: '800',
  },
  manualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 7,
    ...SHAPES.badge,
  },
  manualPts: {
    fontFamily: FONTS.mono,
    color: COLORS.yellow,
    fontSize: 10,
    fontWeight: '800',
  },
  emptyHint: {
    fontFamily: FONTS.display,
    color: COLORS.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
});
