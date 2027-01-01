// src/screens/ScoreboardScreen.js
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Image,
  StatusBar,
  ActivityIndicator,
  Modal,
  useWindowDimensions,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { STAGES, STAGES_LIST } from '../data/StagesData';
import { formatGlobalTime } from '../utils/gameLogic';
import {
  aggregateLeaderboard,
  filterRacesByStage,
  formatRaceDate,
} from '../utils/scoreboardLogic';
import { fetchScoreboardData } from '../utils/supabaseService';
import { isProfileVerified } from '../utils/playerAuthLogic';
import { DEFAULT_GAME_SETTINGS, formatPointsScaleLegend } from '../utils/gameConfig';
import { fetchGameSettings } from '../utils/adminService';
import { useKeyboardShortcuts } from '../utils/useKeyboardShortcuts';
import { COLORS, FONTS, SHAPES, LAYOUT, getInkForColor } from '../theme/flandersTheme';
import {
  BroadcastHeader,
  SectorBadge,
  MetaPill,
  FlandersButton,
  CobbleRibbon,
} from '../components/FlandersUI';

const STAGE_FILTERS = [
  { id: 'all', label: 'TOUTES', color: COLORS.yellow },
  ...STAGES_LIST.map((st) => ({
    id: st.id,
    label: st.category,
    color: st.color,
  })),
];

export default function ScoreboardScreen({ navigation, route }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();

  const initialStage = route?.params?.stageId || 'all';
  const [stageFilter, setStageFilter] = useState(
    STAGE_FILTERS.some((f) => f.id === initialStage) ? initialStage : 'all'
  );
  const [activeTab, setActiveTab] = useState('ranking'); // 'ranking' | 'history'
  const [profiles, setProfiles] = useState([]);
  const [races, setRaces] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);
  const [expandedRaceIds, setExpandedRaceIds] = useState({});
  const [selectedRider, setSelectedRider] = useState(null);
  const [gameSettings, setGameSettings] = useState(DEFAULT_GAME_SETTINGS);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const [res, settingsRes] = await Promise.all([
      fetchScoreboardData(),
      fetchGameSettings(),
    ]);
    if (settingsRes?.settings) {
      setGameSettings(settingsRes.settings);
    }
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setProfiles(res.profiles || []);
      setRaces(res.races || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isFocused) {
      loadData();
    }
  }, [isFocused, loadData]);

  useKeyboardShortcuts(
    (e) => {
      if (e.key === 'Escape' && selectedRider) {
        setSelectedRider(null);
      }
    },
    isFocused
  );

  const activeStageMeta = useMemo(
    () => STAGE_FILTERS.find((f) => f.id === stageFilter) || STAGE_FILTERS[0],
    [stageFilter]
  );

  const filteredRaces = useMemo(
    () => filterRacesByStage(races, stageFilter),
    [races, stageFilter]
  );

  const leaderboard = useMemo(
    () => aggregateLeaderboard(races, profiles, stageFilter),
    [races, profiles, stageFilter]
  );

  const profileById = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const toggleRaceExpanded = (raceId) => {
    setExpandedRaceIds((curr) => ({ ...curr, [raceId]: !curr[raceId] }));
  };

  const isWide = width >= LAYOUT.tabletBreakpoint;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      <BroadcastHeader
        eyebrow="CLASSICS SERIES"
        title="TABLEAU DES SCORES"
        subtitle="Classement général des coureurs et résultats officiels par étape"
        accentColor={activeStageMeta.color}
        onBack={() => navigation.goBack()}
        backLabel="RETOUR"
        topInset={insets.top}
        rightAction={
          <TouchableOpacity
            onPress={loadData}
            style={styles.refreshBtn}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel="Actualiser le tableau des scores"
          >
            <Text style={styles.refreshBtnText}>{loading ? '...' : '↻ MAJ'}</Text>
          </TouchableOpacity>
        }
      >
        {/* STATS RAPIDES */}
        <View style={styles.kpiRow}>
          <View style={styles.kpiCard}>
            <Text style={[styles.kpiValue, { color: activeStageMeta.color }]}>
              {String(filteredRaces.length).padStart(2, '0')}
            </Text>
            <Text style={styles.kpiLabel}>
              {filteredRaces.length > 1 ? 'COURSES' : 'COURSE'}
            </Text>
          </View>
          <View style={styles.kpiDivider} />
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>
              {String(leaderboard.length).padStart(2, '0')}
            </Text>
            <Text style={styles.kpiLabel}>CLASSÉS</Text>
          </View>
          <View style={styles.kpiDivider} />
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>
              {String(profiles.length).padStart(2, '0')}
            </Text>
            <Text style={styles.kpiLabel}>PROFILS</Text>
          </View>
        </View>

        {/* FILTRES PAR ÉTAPE */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {STAGE_FILTERS.map((filter) => {
            const isSelected = stageFilter === filter.id;
            const ink = getInkForColor(filter.color);
            return (
              <TouchableOpacity
                key={filter.id}
                onPress={() => setStageFilter(filter.id)}
                activeOpacity={0.8}
                style={[
                  styles.filterChip,
                  isSelected
                    ? { backgroundColor: filter.color, borderColor: filter.color }
                    : { borderColor: COLORS.borderStrong },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    { color: isSelected ? ink : COLORS.textSecondary },
                  ]}
                >
                  {filter.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* ONGLETS CLASSEMENT / HISTORIQUE */}
        <View style={styles.viewTabs}>
          <TouchableOpacity
            style={[
              styles.viewTab,
              activeTab === 'ranking' && {
                backgroundColor: activeStageMeta.color,
                borderColor: activeStageMeta.color,
              },
            ]}
            onPress={() => setActiveTab('ranking')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'ranking' }}
          >
            <Text
              style={[
                styles.viewTabText,
                activeTab === 'ranking' && { color: getInkForColor(activeStageMeta.color) },
              ]}
            >
              CLASSEMENT ({leaderboard.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.viewTab,
              activeTab === 'history' && {
                backgroundColor: activeStageMeta.color,
                borderColor: activeStageMeta.color,
              },
            ]}
            onPress={() => setActiveTab('history')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'history' }}
          >
            <Text
              style={[
                styles.viewTabText,
                activeTab === 'history' && { color: getInkForColor(activeStageMeta.color) },
              ]}
            >
              HISTORIQUE ({filteredRaces.length})
            </Text>
          </TouchableOpacity>
        </View>
      </BroadcastHeader>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 24, 32) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.contentColumn}>
          {loading && races.length === 0 ? (
            <View style={styles.centerCard}>
              <ActivityIndicator size="large" color={activeStageMeta.color} />
              <Text style={styles.centerTitle}>CHARGEMENT DES SCORES...</Text>
            </View>
          ) : errorMsg ? (
            <View style={styles.centerCard}>
              <SectorBadge type="bolt" size={34} bgColor={COLORS.red} style={{ marginBottom: 12 }} />
              <Text style={styles.centerTitle}>CONNEXION IMPOSSIBLE</Text>
              <Text style={styles.centerDesc}>{errorMsg}</Text>
              <FlandersButton
                label="RÉESSAYER"
                onPress={loadData}
                bgColor={COLORS.yellow}
                style={{ marginTop: 14 }}
              />
            </View>
          ) : activeTab === 'ranking' ? (
            /* --- ONGLET 1 : CLASSEMENT GÉNÉRAL --- */
            leaderboard.length === 0 ? (
              <View style={styles.centerCard}>
                <SectorBadge
                  type="finish"
                  size={38}
                  bgColor={activeStageMeta.color}
                  style={{ marginBottom: 12 }}
                />
                <Text style={styles.centerEyebrow}>AUCUN RÉSULTAT</Text>
                <Text style={styles.centerTitle}>
                  {stageFilter === 'all'
                    ? 'Aucune course enregistrée'
                    : `Aucune course sur ${activeStageMeta.label}`}
                </Text>
                <Text style={styles.centerDesc}>
                  Termine une étape pour voir apparaître les classements, podiums et points des coureurs ici.
                </Text>
                <FlandersButton
                  label="LANCER UNE COURSE  →"
                  onPress={() => navigation.navigate('Players')}
                  bgColor={COLORS.yellow}
                  style={{ marginTop: 16 }}
                />
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {leaderboard.map((rider, index) => {
                  const rank = index + 1;
                  const rankColor =
                    rank === 1
                      ? COLORS.yellow
                      : rank === 2
                        ? COLORS.white
                        : rank === 3
                          ? COLORS.orange
                          : COLORS.surfaceElevated;
                  const rankInk = rank <= 3 ? COLORS.ink : COLORS.white;

                  return (
                    <TouchableOpacity
                      key={rider.key}
                      style={[
                        styles.riderCard,
                        rank === 1 && { borderColor: COLORS.yellow },
                      ]}
                      onPress={() => setSelectedRider(rider)}
                      activeOpacity={0.82}
                      accessibilityRole="button"
                      accessibilityLabel={`Voir la fiche de ${rider.name}`}
                    >
                      <SectorBadge
                        type="number"
                        label={String(rank).padStart(2, '0')}
                        size={32}
                        bgColor={rankColor}
                        inkColor={rankInk}
                      />

                      {rider.avatarUrl ? (
                        <Image source={{ uri: rider.avatarUrl }} style={styles.riderAvatar} />
                      ) : (
                        <View style={styles.riderAvatarPlaceholder}>
                          <Text style={styles.riderInitial}>
                            {rider.name.charAt(0).toUpperCase()}
                          </Text>
                        </View>
                      )}

                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={styles.riderNameRow}>
                          <Text style={[styles.riderName, { flexShrink: 1 }]} numberOfLines={1}>
                            {rider.name}
                          </Text>
                          {isProfileVerified(rider.profileId ? profileById.get(rider.profileId) : null) && (
                            <View style={styles.verifiedBadge}>
                              <Text style={styles.verifiedBadgeText}>✓ PROFIL VÉRIFIÉ</Text>
                            </View>
                          )}
                        </View>
                        <View style={styles.riderStatsInline}>
                          <Text style={styles.riderStatChip}>
                            🏆 {rider.wins}V
                          </Text>
                          <Text style={styles.riderStatDot}>•</Text>
                          <Text style={styles.riderStatChip}>
                            🥉 {rider.podiums} POD
                          </Text>
                          <Text style={styles.riderStatDot}>•</Text>
                          <Text style={styles.riderStatChip}>
                            {rider.racesPlayed} {rider.racesPlayed > 1 ? 'COURSES' : 'COURSE'}
                          </Text>
                          {isWide && rider.dnfCount + rider.dopeCount > 0 && (
                            <>
                              <Text style={styles.riderStatDot}>•</Text>
                              <Text style={[styles.riderStatChip, { color: COLORS.textMuted }]}>
                                {rider.dnfCount > 0 ? `${rider.dnfCount} DNF` : ''}
                                {rider.dnfCount > 0 && rider.dopeCount > 0 ? ' / ' : ''}
                                {rider.dopeCount > 0 ? `${rider.dopeCount} DOPÉ` : ''}
                              </Text>
                            </>
                          )}
                        </View>
                      </View>

                      <View style={styles.pointsBox}>
                        <Text
                          style={[
                            styles.pointsValue,
                            { color: rank === 1 ? COLORS.yellow : COLORS.white },
                          ]}
                        >
                          {rider.points}
                        </Text>
                        <Text style={styles.pointsLabel}>PTS</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}

                <View style={styles.legendBox}>
                  <Text style={styles.legendText}>
                    {formatPointsScaleLegend(gameSettings.points_by_rank)}
                  </Text>
                </View>
              </View>
            )
          ) : /* --- ONGLET 2 : HISTORIQUE DES COURSES --- */
          filteredRaces.length === 0 ? (
            <View style={styles.centerCard}>
              <SectorBadge
                type="cobble"
                size={38}
                bgColor={activeStageMeta.color}
                style={{ marginBottom: 12 }}
              />
              <Text style={styles.centerEyebrow}>HISTORIQUE VIDE</Text>
              <Text style={styles.centerTitle}>Aucune course terminée</Text>
              <Text style={styles.centerDesc}>
                Les courses terminées s'afficheront ici avec leur date, durée et classement complet.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              {filteredRaces.map((race) => {
                const stageMeta = STAGES[race.stage_id];
                const stageColor = stageMeta?.color || COLORS.yellow;
                const stageInk = getInkForColor(stageColor);
                const results = race.race_results || [];
                const finishers = results.filter((r) => r.status === 'finished');
                const topThree = finishers.slice(0, 3);
                const isExpanded = Boolean(expandedRaceIds[race.id]);

                return (
                  <View key={race.id} style={styles.raceCard}>
                    <TouchableOpacity
                      onPress={() => toggleRaceExpanded(race.id)}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                    >
                      {/* Bannière couleur de l'étape */}
                      <View style={[styles.raceBanner, { backgroundColor: stageColor }]}>
                        <View style={styles.raceBannerLeft}>
                          <SectorBadge
                            type={stageMeta?.sectorType || 'cobble'}
                            size={20}
                            bgColor={stageInk === COLORS.white ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0.14)'}
                            inkColor={stageInk}
                          />
                          <Text style={[styles.raceStageTitle, { color: stageInk }]} numberOfLines={1}>
                            {stageMeta?.category || race.stage_title}
                          </Text>
                        </View>
                        <Text style={[styles.raceDateText, { color: stageInk }]}>
                          {formatRaceDate(race.completed_at)}
                        </Text>
                      </View>

                      <View style={styles.raceBody}>
                        <View style={styles.raceMetaRow}>
                          <MetaPill
                            text={`⏱ ${formatGlobalTime(race.duration_seconds)}`}
                            color={COLORS.cyan}
                          />
                          <MetaPill
                            text={`${race.player_count} COUREURS`}
                            color={COLORS.textSecondary}
                          />
                          <Text style={styles.expandHint}>
                            {isExpanded ? 'MASQUER ▲' : 'DÉTAILS ▼'}
                          </Text>
                        </View>

                        {/* Aperçu Top 3 */}
                        {!isExpanded && (
                          <View style={styles.topThreeRow}>
                            {topThree.length > 0 ? (
                              topThree.map((r, idx) => {
                                const prof = r.profile_id ? profileById.get(r.profile_id) : null;
                                const avatar = prof?.avatar_url || r.avatar_url;
                                const displayName = prof?.name || r.player_name;
                                const badgeBg =
                                  idx === 0
                                    ? COLORS.yellow
                                    : idx === 1
                                      ? COLORS.white
                                      : COLORS.orange;
                                return (
                                  <View key={r.id || `${race.id}-${idx}`} style={styles.podiumMiniChip}>
                                    <SectorBadge
                                      type="number"
                                      label={`0${idx + 1}`}
                                      size={20}
                                      bgColor={badgeBg}
                                      inkColor={COLORS.ink}
                                    />
                                    {avatar ? (
                                      <Image source={{ uri: avatar }} style={styles.miniAvatar} />
                                    ) : null}
                                    <Text style={styles.podiumMiniName} numberOfLines={1}>
                                      {displayName}
                                    </Text>
                                  </View>
                                );
                              })
                            ) : (
                              <Text style={styles.noFinisherText}>
                                Aucun coureur classé à l'arrivée (tous éliminés)
                              </Text>
                            )}
                          </View>
                        )}
                      </View>
                    </TouchableOpacity>

                    {/* Classement complet déplié */}
                    {isExpanded && (
                      <View style={styles.raceExpandedList}>
                        {results.map((r, idx) => {
                          const prof = r.profile_id ? profileById.get(r.profile_id) : null;
                          const avatar = prof?.avatar_url || r.avatar_url;
                          const displayName = prof?.name || r.player_name;
                          const isFinished = r.status === 'finished';
                          const isDope = r.status === 'dope';
                          const rankBg =
                            isFinished && r.rank === 1
                              ? COLORS.yellow
                              : isFinished && r.rank === 2
                                ? COLORS.white
                                : isFinished && r.rank === 3
                                  ? COLORS.orange
                                  : isDope
                                    ? COLORS.purple
                                    : COLORS.surfaceElevated;
                          const rankInk =
                            isFinished && r.rank <= 3 ? COLORS.ink : COLORS.white;

                          return (
                            <View key={r.id || `${race.id}-row-${idx}`} style={styles.raceResultRow}>
                              <View style={[styles.resultRankPill, { backgroundColor: rankBg }]}>
                                <Text style={[styles.resultRankText, { color: rankInk }]}>
                                  {isFinished
                                    ? `#${String(r.rank).padStart(2, '0')}`
                                    : isDope
                                      ? 'DOPÉ'
                                      : 'DNF'}
                                </Text>
                              </View>
                              {avatar ? (
                                <Image source={{ uri: avatar }} style={styles.resultAvatar} />
                              ) : (
                                <View style={styles.resultAvatarPlaceholder}>
                                  <Text style={styles.resultAvatarInitial}>
                                    {displayName.charAt(0).toUpperCase()}
                                  </Text>
                                </View>
                              )}
                              <View style={{ flex: 1 }}>
                                <Text
                                  style={[
                                    styles.resultName,
                                    !isFinished && { color: COLORS.textSecondary },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {displayName}
                                </Text>
                                <Text style={styles.resultSub}>
                                  NIVEAU {String(r.level_reached || 1).padStart(2, '0')}
                                </Text>
                              </View>
                              <Text style={styles.resultPts}>
                                {r.points > 0 ? `+${r.points} PTS` : '0 PT'}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      {/* MODAL FICHE COUREUR */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={Boolean(selectedRider)}
        onRequestClose={() => setSelectedRider(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            {selectedRider && (
              <>
                <CobbleRibbon
                  color={COLORS.yellow}
                  bgColor={COLORS.bgDeep}
                  rows={1}
                  cellSize={11}
                  width={440}
                />
                <View style={styles.modalBody}>
                  <View style={styles.modalRiderHeader}>
                    {selectedRider.avatarUrl ? (
                      <Image
                        source={{ uri: selectedRider.avatarUrl }}
                        style={styles.modalAvatar}
                      />
                    ) : (
                      <View style={styles.modalAvatarPlaceholder}>
                        <Text style={styles.modalAvatarInitial}>
                          {selectedRider.name.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.modalEyebrow}>FICHE COUREUR</Text>
                      <View style={styles.riderNameRow}>
                        <Text style={[styles.modalTitle, { flexShrink: 1 }]} numberOfLines={1}>
                          {selectedRider.name}
                        </Text>
                        {isProfileVerified(
                          selectedRider.profileId ? profileById.get(selectedRider.profileId) : null
                        ) && (
                          <View style={styles.verifiedBadge}>
                            <Text style={styles.verifiedBadgeText}>✓ PROFIL VÉRIFIÉ</Text>
                          </View>
                        )}
                      </View>
                      <MetaPill
                        text={`${selectedRider.points} POINTS • ${selectedRider.wins} VICTOIRE${selectedRider.wins > 1 ? 'S' : ''}`}
                        color={COLORS.yellow}
                        style={{ marginTop: 6 }}
                      />
                    </View>
                  </View>

                  <View style={styles.modalKpiGrid}>
                    <View style={styles.modalKpiCell}>
                      <Text style={styles.modalKpiVal}>{selectedRider.racesPlayed}</Text>
                      <Text style={styles.modalKpiLbl}>COURSES</Text>
                    </View>
                    <View style={styles.modalKpiCell}>
                      <Text style={styles.modalKpiVal}>{selectedRider.podiums}</Text>
                      <Text style={styles.modalKpiLbl}>PODIUMS</Text>
                    </View>
                    <View style={styles.modalKpiCell}>
                      <Text style={styles.modalKpiVal}>
                        {selectedRider.bestRank ? `#${selectedRider.bestRank}` : '—'}
                      </Text>
                      <Text style={styles.modalKpiLbl}>MEILLEUR</Text>
                    </View>
                    <View style={styles.modalKpiCell}>
                      <Text style={styles.modalKpiVal}>
                        {selectedRider.dnfCount + selectedRider.dopeCount}
                      </Text>
                      <Text style={styles.modalKpiLbl}>ABANDONS</Text>
                    </View>
                  </View>

                  <Text style={styles.modalSectionLabel}>PALMARÈS PAR ÉTAPE</Text>
                  <View style={{ gap: 6, marginBottom: 18 }}>
                    {STAGES_LIST.map((st) => {
                      const stStats = selectedRider.byStage?.[st.id];
                      return (
                        <View key={st.id} style={styles.stageBreakdownRow}>
                          <View style={[styles.stageColorDot, { backgroundColor: st.color }]} />
                          <Text style={styles.stageBreakdownName} numberOfLines={1}>
                            {st.name}
                          </Text>
                          {stStats ? (
                            <Text style={styles.stageBreakdownMeta}>
                              {stStats.wins}V • {stStats.racesPlayed}C • {stStats.points} PTS
                            </Text>
                          ) : (
                            <Text style={styles.stageBreakdownEmpty}>Non disputée</Text>
                          )}
                        </View>
                      );
                    })}
                  </View>

                  <FlandersButton
                    label="FERMER"
                    onPress={() => setSelectedRider(null)}
                    bgColor={COLORS.yellow}
                  />
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },

  refreshBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    minHeight: 34,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    ...SHAPES.badge,
  },
  refreshBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.yellow,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
  },

  kpiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 9,
    marginTop: 14,
    ...SHAPES.tile,
  },
  kpiCard: { flex: 1, alignItems: 'center' },
  kpiValue: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 18,
    fontWeight: '800',
  },
  kpiLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    letterSpacing: 1.2,
    marginTop: 2,
  },
  kpiDivider: { width: 1, height: 28, backgroundColor: COLORS.border },

  filterRow: {
    gap: 8,
    paddingTop: 12,
    paddingBottom: 2,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    backgroundColor: COLORS.bgDeep,
    ...SHAPES.badge,
  },
  filterChipText: {
    fontFamily: FONTS.pixel,
    fontSize: 10,
    letterSpacing: 0.6,
  },

  viewTabs: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  viewTab: {
    flex: 1,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  viewTabText: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
  },

  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  contentColumn: {
    width: '100%',
    maxWidth: LAYOUT.maxContentWidth,
    alignSelf: 'center',
  },

  centerCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 28,
    alignItems: 'center',
    marginTop: 16,
    ...SHAPES.card,
  },
  centerEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.yellow,
    fontSize: 10,
    letterSpacing: 1.4,
    marginBottom: 6,
  },
  centerTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 18,
    fontWeight: '900',
    textAlign: 'center',
    marginTop: 4,
  },
  centerDesc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    marginTop: 6,
    maxWidth: 360,
  },

  riderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 12,
    paddingHorizontal: 12,
    ...SHAPES.tile,
  },
  riderAvatar: {
    width: 42,
    height: 42,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    ...SHAPES.badge,
  },
  riderAvatarPlaceholder: {
    width: 42,
    height: 42,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.badge,
  },
  riderInitial: {
    fontFamily: FONTS.display,
    color: COLORS.yellow,
    fontWeight: '900',
    fontSize: 17,
  },
  riderName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  riderNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  verifiedBadge: {
    backgroundColor: '#0A2416',
    borderWidth: 1,
    borderColor: COLORS.green,
    paddingHorizontal: 6,
    paddingVertical: 2,
    ...SHAPES.badge,
  },
  verifiedBadgeText: {
    fontFamily: FONTS.mono,
    color: COLORS.green,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  riderStatsInline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  riderStatChip: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '700',
  },
  riderStatDot: {
    color: COLORS.textMuted,
    fontSize: 10,
  },
  pointsBox: {
    alignItems: 'flex-end',
    paddingLeft: 8,
  },
  pointsValue: {
    fontFamily: FONTS.mono,
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 22,
  },
  pointsLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
  },
  legendBox: {
    marginTop: 6,
    padding: 10,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHAPES.badge,
  },
  legendText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    letterSpacing: 0.8,
    textAlign: 'center',
  },

  raceCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHAPES.card,
  },
  raceBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  raceBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  raceStageTitle: {
    fontFamily: FONTS.pixel,
    fontSize: 12,
    letterSpacing: 0.6,
    flexShrink: 1,
  },
  raceDateText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
  },
  raceBody: {
    padding: 12,
    gap: 10,
  },
  raceMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  expandHint: {
    fontFamily: FONTS.mono,
    color: COLORS.yellow,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginLeft: 'auto',
  },
  topThreeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  podiumMiniChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 5,
    paddingHorizontal: 8,
    ...SHAPES.badge,
  },
  miniAvatar: {
    width: 20,
    height: 20,
    borderRadius: 2,
  },
  podiumMiniName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    maxWidth: 120,
  },
  noFinisherText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 11,
  },

  raceExpandedList: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    padding: 12,
    gap: 7,
    backgroundColor: COLORS.bgDeep,
  },
  raceResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingHorizontal: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHAPES.badge,
  },
  resultRankPill: {
    minWidth: 44,
    paddingVertical: 4,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderRadius: 2,
  },
  resultRankText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
  },
  resultAvatar: {
    width: 28,
    height: 28,
    ...SHAPES.badge,
  },
  resultAvatarPlaceholder: {
    width: 28,
    height: 28,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.badge,
  },
  resultAvatarInitial: {
    fontFamily: FONTS.display,
    color: COLORS.yellow,
    fontWeight: '900',
    fontSize: 12,
  },
  resultName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  resultSub: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    letterSpacing: 0.8,
  },
  resultPts: {
    fontFamily: FONTS.mono,
    color: COLORS.yellow,
    fontSize: 11,
    fontWeight: '800',
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 430,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
    ...SHAPES.cardLg,
  },
  modalBody: {
    padding: 20,
  },
  modalRiderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 16,
  },
  modalAvatar: {
    width: 66,
    height: 66,
    borderWidth: 2,
    borderColor: COLORS.yellow,
    ...SHAPES.tile,
  },
  modalAvatarPlaceholder: {
    width: 66,
    height: 66,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 2,
    borderColor: COLORS.yellow,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.tile,
  },
  modalAvatarInitial: {
    fontFamily: FONTS.display,
    color: COLORS.yellow,
    fontSize: 26,
    fontWeight: '900',
  },
  modalEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.yellow,
    fontSize: 9,
    letterSpacing: 1.4,
  },
  modalTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 22,
    fontWeight: '900',
    textTransform: 'uppercase',
    marginTop: 2,
  },
  modalKpiGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  modalKpiCell: {
    flex: 1,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 10,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  modalKpiVal: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '800',
  },
  modalKpiLbl: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 8,
    letterSpacing: 0.9,
    marginTop: 2,
  },
  modalSectionLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginBottom: 8,
  },
  stageBreakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 9,
    paddingHorizontal: 10,
    ...SHAPES.badge,
  },
  stageColorDot: {
    width: 10,
    height: 10,
    borderRadius: 2,
  },
  stageBreakdownName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '800',
    flex: 1,
  },
  stageBreakdownMeta: {
    fontFamily: FONTS.mono,
    color: COLORS.yellow,
    fontSize: 11,
    fontWeight: '700',
  },
  stageBreakdownEmpty: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
  },
});
