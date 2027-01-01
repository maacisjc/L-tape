// src/screens/StageSelectionScreen.js
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  Modal,
  StatusBar,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Polyline, Defs, LinearGradient, Stop, Path, Line, Rect } from 'react-native-svg';
import { STAGES, STAGES_LIST } from '../data/StagesData';
import { clearActiveRace } from '../utils/storage';
import {
  DEFAULT_GAME_SETTINGS,
  resolveStageConfig,
  resolveStagesList,
} from '../utils/gameConfig';
import { fetchGameSettings } from '../utils/adminService';
import { useKeyboardShortcuts } from '../utils/useKeyboardShortcuts';
import { COLORS, FONTS, SHAPES, LAYOUT, getInkForColor } from '../theme/flandersTheme';
import {
  BroadcastHeader,
  SectorBadge,
  MetaPill,
  ElevationSparkline,
  FlandersButton,
  CobbleRibbon,
} from '../components/FlandersUI';

const getEstimatedDuration = (stageObj) => {
  if (!stageObj) return '?';
  const totalSec = Object.values(stageObj.data || {}).reduce((sum, d) => sum + (d.t || 0), 0);
  const totalMin = Math.round(totalSec / 60);
  if (totalMin >= 60) {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m > 0 ? `${h}h${m.toString().padStart(2, '0')}` : `${h}h`;
  }
  return `~${totalMin}m`;
};

const getLevelCount = (stageObj) => {
  return stageObj ? Object.keys(stageObj.heights || {}).length : '?';
};

const getRavitoCount = (stageObj) => {
  if (!stageObj) return 0;
  return Object.values(stageObj.data || {}).filter((d) => d.r).length;
};

const DifficultyBars = ({ difficulty, color }) => {
  const levels = { Facile: 1, Moyen: 2, Difficile: 3, Extrême: 4 };
  const count = levels[difficulty] || 2;
  return (
    <View style={{ flexDirection: 'row', gap: 3, alignItems: 'flex-end' }}>
      {[1, 2, 3, 4].map((i) => (
        <View
          key={i}
          style={{
            width: 8,
            height: 6 + i * 3,
            backgroundColor: i <= count ? color : COLORS.surfaceMuted,
          }}
        />
      ))}
    </View>
  );
};

// Profil détaillé avec repères optionnels de ravitos pour la modal
const StageDetailChart = ({ stage, width, height, showRavitos = false }) => {
  const heights = stage?.heights || {};
  const data = stage?.data || {};
  const len = Object.keys(heights).length;
  if (len === 0) return null;

  const values = [...Array(len)].map((_, i) => heights[i + 1] || 0);
  const maxH = Math.max(...values, 1);
  const padX = 10;
  const padTop = 14;
  const padBottom = 14;
  const innerW = width - padX * 2;
  const drawH = height - padTop - padBottom;

  const coords = values.map((h, i) => ({
    lvl: i + 1,
    x: padX + (len === 1 ? innerW / 2 : (i * innerW) / (len - 1)),
    y: height - padBottom - (h / maxH) * drawH,
    isRavito: Boolean(data[i + 1]?.r),
  }));

  const line = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const first = coords[0];
  const last = coords[coords.length - 1];
  const fill = `M ${line} L ${last.x.toFixed(1)},${height} L ${first.x.toFixed(1)},${height} Z`;

  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id="modalStageGrad" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={stage.color} stopOpacity="0.45" />
          <Stop offset="1" stopColor={stage.color} stopOpacity="0.03" />
        </LinearGradient>
      </Defs>
      <Line x1={padX} y1={padTop} x2={width - padX} y2={padTop} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
      <Line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
      <Line x1={padX} y1={height - padBottom} x2={width - padX} y2={height - padBottom} stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
      <Path d={fill} fill="url(#modalStageGrad)" />
      <Polyline points={line} fill="none" stroke={COLORS.white} strokeWidth="2.5" strokeLinejoin="round" />
      {showRavitos &&
        coords
          .filter((c) => c.isRavito)
          .map((c) => (
            <Rect
              key={c.lvl}
              x={c.x - 3.5}
              y={c.y - 3.5}
              width={7}
              height={7}
              rx={1}
              fill={stage.color}
              stroke={COLORS.bgDeep}
              strokeWidth="1.5"
            />
          ))}
      <Rect
        x={last.x - 4.5}
        y={last.y - 4.5}
        width={9}
        height={9}
        rx={1}
        fill={COLORS.red}
        stroke={COLORS.white}
        strokeWidth="1.2"
      />
    </Svg>
  );
};

export default function StageSelectionScreen({ navigation, route }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const { players = [] } = route.params || {};

  const [selectedStage, setSelectedStage] = useState(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [infoStage, setInfoStage] = useState(null);
  const [gameSettings, setGameSettings] = useState(DEFAULT_GAME_SETTINGS);

  useEffect(() => {
    let mounted = true;
    if (isFocused) {
      fetchGameSettings().then(({ settings }) => {
        if (mounted && settings) setGameSettings(settings);
      });
    }
    return () => {
      mounted = false;
    };
  }, [isFocused]);

  const activeStagesList = useMemo(
    () => resolveStagesList(STAGES_LIST, gameSettings, { hideDisabled: true }),
    [gameSettings]
  );
  const ravitoEnabled = Boolean(gameSettings?.ravito_enabled);

  const openInfo = (stage) => {
    setInfoStage(stage);
    setModalVisible(true);
  };

  const handleStartRace = useCallback(async () => {
    if (!selectedStage || players.length < 2) return;
    await clearActiveRace();
    navigation.navigate('Race', { stageKey: selectedStage.id, players, gameSettings });
  }, [selectedStage, players, navigation, gameSettings]);

  useKeyboardShortcuts(
    (e) => {
      if (e.key === 'Escape') {
        if (modalVisible) setModalVisible(false);
        return;
      }
      if (modalVisible) return;
      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= activeStagesList.length) {
        e.preventDefault();
        setSelectedStage(activeStagesList[num - 1]);
      } else if (e.key === 'Enter' && selectedStage && players.length >= 2) {
        e.preventDefault();
        handleStartRace();
      }
    },
    isFocused
  );

  const isWide = width >= 700;
  const numColumns = isWide ? 2 : 1;
  const containerW = Math.min(width, LAYOUT.maxContentWidth);
  const cardInnerW = isWide ? Math.floor((containerW - 54) / 2) - 28 : containerW - 68;
  const previewWidth = Math.min(width - 88, 360);
  const previewHeight = 110;
  const canStart = Boolean(selectedStage) && players.length >= 2;
  const infoStageFull = infoStage
    ? resolveStageConfig(infoStage.id, STAGES[infoStage.id], gameSettings)
    : null;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      <BroadcastHeader
        eyebrow="CATÉGORIES & PARCOURS"
        title="VOTRE ÉTAPE"
        subtitle="Sélectionne un parcours classique puis lance le départ"
        accentColor={selectedStage ? selectedStage.color : COLORS.yellow}
        onBack={() => navigation.goBack()}
        backLabel="COUREURS"
        topInset={insets.top}
      >
        <View style={styles.headerMetaRow}>
          <MetaPill
            text={`${String(players.length).padStart(2, '0')} COUREURS ENGAGÉS`}
            color={COLORS.yellow}
          />
          <Text style={styles.headerCountHint}>
            {String(activeStagesList.length).padStart(2, '0')} ÉTAPES DISPONIBLES
          </Text>
        </View>
      </BroadcastHeader>

      {/* GRILLE DES ÉTAPES (Style cartes catégories FLCS Image 3 + Profil Image 1) */}
      <View style={styles.listWrapper}>
        <FlatList
          key={`stages-${numColumns}`}
          data={activeStagesList}
          numColumns={numColumns}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          columnWrapperStyle={isWide ? { gap: 14 } : undefined}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const isSelected = selectedStage?.id === item.id;
            const stageObj = resolveStageConfig(item.id, STAGES[item.id], gameSettings);
            const duration = getEstimatedDuration(stageObj);
            const levels = getLevelCount(stageObj);
            const ravitos = getRavitoCount(stageObj);
            const ink = getInkForColor(item.color);

            return (
              <TouchableOpacity
                style={[
                  styles.card,
                  isWide && { flex: 1 },
                  isSelected && { borderColor: item.color, borderWidth: 2 },
                ]}
                onPress={() => setSelectedStage(item)}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
              >
                {/* BANNER HAUT COULEUR FLANDERS CLASSICS (Image 3) */}
                <View style={[styles.cardCategoryBanner, { backgroundColor: item.color }]}>
                  <View style={styles.bannerLeft}>
                    <Text style={[styles.categoryPixel, { color: ink }]} numberOfLines={1}>
                      {item.category}
                    </Text>
                  </View>
                  <View style={styles.bannerRight}>
                    {isSelected ? (
                      <View style={[styles.selectedPill, { backgroundColor: ink }]}>
                        <Text style={[styles.selectedPillText, { color: item.color }]}>✓ PRÊT</Text>
                      </View>
                    ) : (
                      <SectorBadge
                        type="number"
                        label={item.code}
                        size={26}
                        bgColor={ink === COLORS.white ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0.14)'}
                        inkColor={ink}
                      />
                    )}
                  </View>
                </View>

                {/* CORPS BROADCAST SOMBRE (Image 1) */}
                <View style={styles.cardBody}>
                  <View style={styles.cardTitleRow}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <View style={styles.nameWithIcon}>
                        <SectorBadge
                          type={item.sectorType || 'cobble'}
                          size={22}
                          bgColor={item.color}
                        />
                        <Text style={styles.cardTitle} numberOfLines={1}>
                          {item.profile}
                        </Text>
                      </View>
                      <Text style={styles.cardProfile}>SECTEUR #{item.code}</Text>
                    </View>

                    <View style={styles.diffBox}>
                      <Text style={[styles.diffLabel, { color: item.color }]}>{item.difficulty}</Text>
                      <DifficultyBars difficulty={item.difficulty} color={item.color} />
                    </View>
                  </View>

                  {/* Mini profil altimétrique directement sur la carte */}
                  <View style={styles.sparkContainer}>
                    <ElevationSparkline
                      heights={stageObj?.heights}
                      width={Math.max(160, cardInnerW - 16)}
                      height={42}
                      strokeColor={COLORS.white}
                      fillColor={item.color}
                      dotColor={item.color}
                      showGrid
                    />
                  </View>

                  {/* Stats de l'étape */}
                  <View style={styles.statsRow}>
                    <View style={styles.statItem}>
                      <Text style={styles.statValue}>{String(levels).padStart(2, '0')}</Text>
                      <Text style={styles.statLabel}>NIVEAUX</Text>
                    </View>
                    <View style={styles.statDivider} />
                    <View style={styles.statItem}>
                      <Text style={styles.statValue}>{duration}</Text>
                      <Text style={styles.statLabel}>ESTIMÉ</Text>
                    </View>
                    {ravitoEnabled && (
                      <>
                        <View style={styles.statDivider} />
                        <View style={styles.statItem}>
                          <Text style={styles.statValue}>{String(ravitos).padStart(2, '0')}</Text>
                          <Text style={styles.statLabel}>RAVITOS</Text>
                        </View>
                      </>
                    )}
                  </View>

                  <TouchableOpacity
                    style={styles.infoButton}
                    onPress={() => openInfo(item)}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.infoButtonText, { color: item.color }]}>
                      PROFIL & DÉTAILS  →
                    </Text>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      </View>

      {/* FOOTER */}
      <View style={[styles.footerOuter, { paddingBottom: Math.max(insets.bottom + 12, 16) }]}>
        <View style={styles.footerInner}>
          <FlandersButton
            label={
              selectedStage
                ? `LANCER ${selectedStage.name.toUpperCase()}  →`
                : 'SÉLECTIONNEZ UNE ÉTAPE'
            }
            disabled={!canStart}
            onPress={handleStartRace}
            bgColor={selectedStage ? selectedStage.color : COLORS.yellow}
            style={styles.startButton}
            textStyle={{ fontSize: 15, letterSpacing: 1.5 }}
          />
        </View>
      </View>

      {/* MODAL INFOS & PROFIL */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <ScrollView
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', width: '100%' }}
            style={{ width: '100%' }}
            showsVerticalScrollIndicator={false}
          >
          <View style={styles.modalContent}>
            {infoStage && infoStageFull && (
              <>
                <View style={[styles.modalTopBanner, { backgroundColor: infoStage.color }]}>
                  <Text style={[styles.modalBannerPixel, { color: getInkForColor(infoStage.color) }]}>
                    {infoStage.category} • #{infoStage.code}
                  </Text>
                  <SectorBadge
                    type={infoStage.sectorType || 'cobble'}
                    size={24}
                    bgColor={COLORS.bgDeep}
                    inkColor={infoStage.color}
                  />
                </View>
                <CobbleRibbon
                  color={infoStage.color}
                  bgColor={COLORS.bgDeep}
                  rows={1}
                  cellSize={11}
                  width={440}
                />

                <View style={styles.modalBody}>
                  <View style={styles.modalTitleBlock}>
                    <View style={[styles.modalRule, { backgroundColor: infoStage.color }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.modalTitle}>{infoStage.name}</Text>
                      <Text style={styles.modalProfileSub}>
                        {infoStage.profile} • {infoStage.difficulty}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.sectionTitle}>
                    {ravitoEnabled ? 'PROFIL ALTIMÉTRIQUE & RAVITOS' : 'PROFIL ALTIMÉTRIQUE'}
                  </Text>
                  <View style={styles.previewChartContainer}>
                    <StageDetailChart
                      stage={infoStageFull}
                      width={previewWidth}
                      height={previewHeight}
                      showRavitos={ravitoEnabled}
                    />
                    <View style={styles.chartLegend}>
                      {ravitoEnabled && (
                        <View style={styles.legendItem}>
                          <View style={[styles.legendDot, { backgroundColor: infoStage.color }]} />
                          <Text style={styles.legendText}>RAVITO</Text>
                        </View>
                      )}
                      <View style={styles.legendItem}>
                        <View style={[styles.legendDot, { backgroundColor: COLORS.red, borderWidth: 1, borderColor: COLORS.white }]} />
                        <Text style={styles.legendText}>PIF PAF FINAL</Text>
                      </View>
                    </View>
                  </View>

                  <View style={[styles.statsRow, { marginBottom: 16 }]}>
                    <View style={styles.statItem}>
                      <Text style={[styles.statValue, { color: infoStage.color }]}>
                        {String(getLevelCount(infoStageFull)).padStart(2, '0')}
                      </Text>
                      <Text style={styles.statLabel}>NIVEAUX</Text>
                    </View>
                    <View style={styles.statDivider} />
                    <View style={styles.statItem}>
                      <Text style={[styles.statValue, { color: infoStage.color }]}>
                        {getEstimatedDuration(infoStageFull)}
                      </Text>
                      <Text style={styles.statLabel}>ESTIMÉ</Text>
                    </View>
                    {ravitoEnabled && (
                      <>
                        <View style={styles.statDivider} />
                        <View style={styles.statItem}>
                          <Text style={[styles.statValue, { color: infoStage.color }]}>
                            {String(getRavitoCount(infoStageFull)).padStart(2, '0')}
                          </Text>
                          <Text style={styles.statLabel}>RAVITOS</Text>
                        </View>
                      </>
                    )}
                  </View>

                  <Text style={styles.sectionTitle}>BRIEFING DE L'ÉTAPE</Text>
                  <Text style={styles.modalDesc}>{infoStage.desc}</Text>

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <FlandersButton
                      label="FERMER"
                      variant="ghost"
                      onPress={() => setModalVisible(false)}
                      style={{ flex: 1 }}
                    />
                    <FlandersButton
                      label="CHOISIR  →"
                      bgColor={infoStage.color}
                      onPress={() => {
                        setSelectedStage(infoStage);
                        setModalVisible(false);
                      }}
                      style={{ flex: 1.2 }}
                    />
                  </View>
                </View>
              </>
            )}
          </View>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },

  headerMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
  },
  headerCountHint: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
  },

  listWrapper: {
    flex: 1,
    width: '100%',
    maxWidth: LAYOUT.maxContentWidth,
    alignSelf: 'center',
  },
  listContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 14,
  },

  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHAPES.card,
  },
  cardCategoryBanner: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  bannerLeft: { flex: 1 },
  bannerRight: { marginLeft: 10 },
  categoryPixel: {
    fontFamily: FONTS.pixel,
    fontSize: 17,
    letterSpacing: 0.8,
  },
  selectedPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    ...SHAPES.badge,
  },
  selectedPillText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
  },

  cardBody: {
    padding: 14,
    gap: 12,
  },
  cardTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  nameWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 18,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  cardProfile: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 11,
    marginTop: 4,
  },
  diffBox: {
    alignItems: 'flex-end',
    gap: 5,
  },
  diffLabel: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },

  sparkContainer: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 8,
    paddingVertical: 6,
    alignItems: 'center',
    ...SHAPES.badge,
  },

  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 8,
    paddingHorizontal: 6,
    ...SHAPES.badge,
  },
  statItem: { flex: 1, alignItems: 'center' },
  statValue: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800',
  },
  statLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    marginTop: 2,
    letterSpacing: 1,
  },
  statDivider: { width: 1, height: 26, backgroundColor: COLORS.border },

  infoButton: {
    alignSelf: 'flex-start',
    paddingVertical: 2,
  },
  infoButtonText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },

  footerOuter: {
    backgroundColor: COLORS.bg,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 14,
    paddingHorizontal: 20,
  },
  footerInner: {
    width: '100%',
    maxWidth: LAYOUT.maxContentWidth,
    alignSelf: 'center',
  },
  startButton: {
    paddingVertical: 16,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: COLORS.surface,
    width: '100%',
    maxWidth: 440,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
    ...SHAPES.cardLg,
  },
  modalTopBanner: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalBannerPixel: {
    fontFamily: FONTS.pixel,
    fontSize: 15,
    letterSpacing: 1.2,
  },
  modalBody: {
    padding: 20,
  },
  modalTitleBlock: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
    marginBottom: 18,
  },
  modalRule: { width: 3 },
  modalTitle: {
    fontFamily: FONTS.display,
    fontSize: 24,
    fontWeight: '900',
    color: COLORS.white,
    textTransform: 'uppercase',
    lineHeight: 26,
  },
  modalProfileSub: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 3,
    textTransform: 'uppercase',
  },
  sectionTitle: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.textMuted,
    fontWeight: '800',
    marginBottom: 8,
    letterSpacing: 1.6,
  },
  previewChartContainer: {
    backgroundColor: COLORS.bgDeep,
    padding: 12,
    alignItems: 'center',
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHAPES.tile,
  },
  chartLegend: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 8,
    alignSelf: 'flex-start',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 1,
  },
  legendText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
  },
  modalDesc: {
    fontFamily: FONTS.display,
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 21,
    marginBottom: 20,
  },
});
