// src/screens/PodiumScreen.js
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  ScrollView,
  Image,
  Animated,
  Modal,
  Platform,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { clearActiveRace } from '../utils/storage';
import { formatGlobalTime } from '../utils/gameLogic';
import { isSupabaseConfigured } from '../utils/supabaseClient';
import { saveCompletedRace } from '../utils/supabaseService';
import { useKeyboardShortcuts } from '../utils/useKeyboardShortcuts';
import { COLORS, FONTS, SHAPES, LAYOUT } from '../theme/flandersTheme';
import {
  FlandersMonogram,
  CobbleRibbon,
  SectorBadge,
  MetaPill,
  FlandersButton,
} from '../components/FlandersUI';

// Confettis aux 5 couleurs exactes Flanders Classics
const CONFETTI_COLORS = [
  COLORS.yellow,
  COLORS.red,
  COLORS.cyan,
  COLORS.orange,
  COLORS.purpleBright,
  COLORS.white,
];
const CONFETTI_COUNT = 34;

const ConfettiPiece = ({ index, screenWidth, screenHeight }) => {
  const config = useMemo(
    () => ({
      left: Math.random() * screenWidth,
      startY: -30 - Math.random() * 180,
      color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
      size: 6 + Math.random() * 6,
      duration: 2400 + Math.random() * 1800,
      delay: Math.random() * 1400,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [index]
  );

  const y = useRef(new Animated.Value(config.startY)).current;
  const rotate = useRef(new Animated.Value(0)).current;
  const useNativeDriver = Platform.OS !== 'web';

  useEffect(() => {
    const loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.delay(config.delay),
          Animated.timing(y, {
            toValue: screenHeight + 40,
            duration: config.duration,
            useNativeDriver,
          }),
        ]),
        Animated.sequence([
          Animated.delay(config.delay),
          Animated.timing(rotate, {
            toValue: 1,
            duration: config.duration,
            useNativeDriver,
          }),
        ]),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [config.delay, config.duration, rotate, screenHeight, y, useNativeDriver]);

  const spin = rotate.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '720deg'] });

  return (
    <Animated.View
      style={{
        position: 'absolute',
        width: config.size,
        height: config.size,
        backgroundColor: config.color,
        opacity: 0.85,
        left: config.left,
        transform: [{ translateY: y }, { rotate: spin }],
        borderRadius: 2,
      }}
    />
  );
};

const AnimatedConfetti = ({ width, height }) => (
  <View style={StyleSheet.absoluteFill} pointerEvents="none">
    {Array.from({ length: CONFETTI_COUNT }, (_, i) => (
      <ConfettiPiece key={i} index={i} screenWidth={width} screenHeight={height} />
    ))}
  </View>
);

const PodiumPlace = ({ player, rank, delay, compact = false }) => {
  const slideAnim = useRef(new Animated.Value(70)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const useNativeDriver = Platform.OS !== 'web';

  useEffect(() => {
    const anim = Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 480,
        delay,
        useNativeDriver,
      }),
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 480,
        delay,
        useNativeDriver,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [delay, fadeAnim, slideAnim, useNativeDriver]);

  const heights = compact ? { 1: 185, 2: 152, 3: 132 } : { 1: 230, 2: 185, 3: 155 };
  const accentColors = { 1: COLORS.yellow, 2: COLORS.white, 3: COLORS.orange };
  const labels = { 1: '1ER', 2: '2ÈME', 3: '3ÈME' };
  const rankCode = `0${rank}`;

  if (!player) return <View style={{ flex: 1 }} />;

  const isFirst = rank === 1;
  const accent = accentColors[rank];

  return (
    <Animated.View
      style={[
        styles.podiumPlace,
        {
          height: heights[rank],
          backgroundColor: isFirst ? COLORS.yellow : COLORS.surface,
          borderColor: accent,
          transform: [{ translateY: slideAnim }],
          opacity: fadeAnim,
        },
      ]}
    >
      <View style={styles.podiumRankCorner}>
        <SectorBadge
          type="number"
          label={rankCode}
          size={24}
          bgColor={isFirst ? COLORS.ink : accent}
          inkColor={isFirst ? COLORS.yellow : COLORS.ink}
        />
      </View>

      <View
        style={[
          styles.podiumAvatar,
          {
            borderColor: isFirst ? COLORS.ink : accent,
            backgroundColor: isFirst ? COLORS.ink : COLORS.bgDeep,
          },
        ]}
      >
        {player.photo ? (
          <Image source={{ uri: player.photo }} style={styles.avatarImage} />
        ) : (
          <Text style={[styles.avatarNumber, { color: isFirst ? COLORS.yellow : accent }]}>
            {player.name.charAt(0).toUpperCase()}
          </Text>
        )}
      </View>

      <Text
        style={[styles.podiumName, { color: isFirst ? COLORS.ink : COLORS.white }]}
        numberOfLines={1}
      >
        {player.name}
      </Text>
      <Text
        style={[
          styles.podiumPlaceText,
          { color: isFirst ? COLORS.ink : accent },
        ]}
      >
        {labels[rank]}
      </Text>
    </Animated.View>
  );
};

export default function PodiumScreen({ route, navigation }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const useNativeDriver = Platform.OS !== 'web';

  const {
    ranking = [],
    eliminated = [],
    allPlayers = [],
    isGameOver = false,
    stageKey = '',
    stageTitle = '',
    globalTimer = 0,
    raceUid = '',
  } = route.params || {};

  const [confirmQuitVisible, setConfirmQuitVisible] = useState(false);
  const [syncStatus, setSyncStatus] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
  const [syncError, setSyncError] = useState(null);
  const hasAttemptedSaveRef = useRef(false);

  const persistRaceResult = useCallback(async () => {
    if (!isGameOver || !stageKey || !isSupabaseConfigured()) return;
    if (ranking.length === 0 && eliminated.length === 0 && allPlayers.length === 0) return;
    setSyncStatus('saving');
    setSyncError(null);
    const res = await saveCompletedRace({
      raceUid,
      stageId: stageKey,
      stageTitle,
      durationSeconds: globalTimer,
      ranking,
      eliminated,
      allPlayers,
    });
    if (res.saved) {
      setSyncStatus('saved');
    } else {
      setSyncStatus('error');
      setSyncError(res.error || 'Échec de synchronisation.');
    }
  }, [isGameOver, stageKey, stageTitle, globalTimer, raceUid, ranking, eliminated, allPlayers]);

  useEffect(() => {
    if (isGameOver && !hasAttemptedSaveRef.current) {
      hasAttemptedSaveRef.current = true;
      persistRaceResult();
    }
  }, [isGameOver, persistRaceResult]);

  const titleAnim = useRef(new Animated.Value(0)).current;
  const titleScale = useRef(new Animated.Value(0.88)).current;

  useEffect(() => {
    const anim = Animated.parallel([
      Animated.timing(titleAnim, { toValue: 1, duration: 500, useNativeDriver }),
      Animated.spring(titleScale, { toValue: 1, tension: 80, friction: 7, useNativeDriver }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [titleAnim, titleScale, useNativeDriver]);

  useKeyboardShortcuts(
    (e) => {
      if (e.key === 'Escape' && confirmQuitVisible) {
        setConfirmQuitVisible(false);
      }
    },
    isFocused
  );

  const goHome = async (clearSaved) => {
    if (clearSaved) {
      await clearActiveRace();
    }
    setConfirmQuitVisible(false);
    navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
  };

  const handleQuitPress = () => {
    if (isGameOver) {
      goHome(true);
    } else {
      setConfirmQuitVisible(true);
    }
  };

  const topThree = ranking.slice(0, 3);
  const others = ranking.slice(3);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />
      {isGameOver && <AnimatedConfetti width={width} height={height} />}

      {/* Bandeau haut FLCS + ruban pavés */}
      <View style={{ paddingTop: insets.top, backgroundColor: COLORS.bgDeep }}>
        <CobbleRibbon
          color={isGameOver ? COLORS.yellow : COLORS.cyan}
          bgColor={COLORS.bgDeep}
          rows={2}
          cellSize={12}
          width={Math.max(width, 600)}
        />
        <View style={styles.cornerMonogram}>
          <FlandersMonogram size={22} color={COLORS.yellow} />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.contentColumn}>
          {/* TITRE BROADCAST */}
          <Animated.View
            style={[
              styles.titleHeader,
              { opacity: titleAnim, transform: [{ scale: titleScale }] },
            ]}
          >
            <View
              style={[
                styles.verticalRule,
                { backgroundColor: isGameOver ? COLORS.yellow : COLORS.cyan },
              ]}
            />
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.eyebrow,
                  { color: isGameOver ? COLORS.yellow : COLORS.cyan },
                ]}
              >
                {isGameOver ? 'CLASSIFICATION OFFICIELLE' : 'CLASSEMENT PROVISOIRE'}
              </Text>
              <Text style={styles.podiumTitle}>
                {isGameOver ? 'RÉSULTATS FINAUX' : 'CLASSEMENT EN COURS'}
              </Text>
              {(stageTitle || globalTimer > 0 || syncStatus !== 'idle') && (
                <View style={styles.metaRow}>
                  {stageTitle ? <MetaPill text={stageTitle} color={COLORS.yellow} /> : null}
                  {globalTimer > 0 ? (
                    <MetaPill text={`⏱ ${formatGlobalTime(globalTimer)}`} color={COLORS.cyan} />
                  ) : null}
                  {syncStatus === 'saving' ? (
                    <MetaPill text="SAUVEGARDE SCORES..." color={COLORS.textSecondary} />
                  ) : syncStatus === 'saved' ? (
                    <MetaPill text="✓ SCORES ENREGISTRÉS" color={COLORS.green} />
                  ) : syncStatus === 'error' ? (
                    <TouchableOpacity onPress={persistRaceResult} accessibilityRole="button">
                      <MetaPill text="⚠ ERREUR SYNC • RÉESSAYER" color={COLORS.red} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}
              {syncStatus === 'error' && syncError ? (
                <Text style={styles.syncErrorText}>{syncError}</Text>
              ) : null}
            </View>
          </Animated.View>

          {/* PODIUM */}
          {topThree.length > 0 && (
            <View style={styles.podiumStage}>
              <PodiumPlace player={topThree[1]} rank={2} delay={180} compact={height < 560} />
              <PodiumPlace player={topThree[0]} rank={1} delay={0} compact={height < 560} />
              <PodiumPlace player={topThree[2]} rank={3} delay={340} compact={height < 560} />
            </View>
          )}

          {/* RESTE DU PELOTON */}
          {others.length > 0 && (
            <View style={styles.othersContainer}>
              <View style={styles.sectionHeaderRow}>
                <SectorBadge type="cobble" size={18} bgColor={COLORS.yellow} />
                <Text style={styles.othersTitle}>RESTE DU PELOTON</Text>
              </View>
              {others.map((player, idx) => (
                <View key={player.id} style={styles.otherCard}>
                  <SectorBadge
                    type="number"
                    label={String(idx + 4).padStart(2, '0')}
                    size={28}
                    bgColor={COLORS.surfaceElevated}
                    inkColor={COLORS.white}
                  />
                  {player.photo ? (
                    <Image source={{ uri: player.photo }} style={styles.otherAvatar} />
                  ) : (
                    <View style={styles.otherAvatarPlaceholder}>
                      <Text style={styles.otherAvatarText}>
                        {player.name.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <Text style={styles.otherName} numberOfLines={1}>
                    {player.name}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {/* ABANDONS / DISQUALIFIÉS */}
          {eliminated.length > 0 && (
            <View style={[styles.othersContainer, { marginTop: 22 }]}>
              <View style={styles.sectionHeaderRow}>
                <SectorBadge type="bolt" size={18} bgColor={COLORS.purple} />
                <Text style={styles.othersTitle}>ABANDONS & DISQUALIFIÉS</Text>
              </View>
              {eliminated.map((player) => (
                <View
                  key={player.id}
                  style={[
                    styles.otherCard,
                    { borderColor: player.dope ? COLORS.purple : COLORS.border },
                  ]}
                >
                  <View
                    style={[
                      styles.elimPill,
                      { backgroundColor: player.dope ? COLORS.purple : COLORS.surfaceElevated },
                    ]}
                  >
                    <Text style={styles.elimTag}>{player.dope ? 'DOPÉ' : 'DNF'}</Text>
                  </View>
                  {player.photo ? (
                    <Image source={{ uri: player.photo }} style={styles.otherAvatar} />
                  ) : (
                    <View style={styles.otherAvatarPlaceholder}>
                      <Text style={[styles.otherAvatarText, { color: COLORS.textMuted }]}>
                        {player.name.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <Text style={[styles.otherName, { color: COLORS.textSecondary }]} numberOfLines={1}>
                    {player.name}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {ranking.length === 0 && eliminated.length === 0 && (
            <View style={styles.emptyCard}>
              <SectorBadge type="finish" size={32} bgColor={COLORS.yellow} style={{ marginBottom: 10 }} />
              <Text style={styles.emptyText}>Aucun coureur classé pour l'instant</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* BOUTONS */}
      <View style={[styles.footerOuter, { paddingBottom: Math.max(insets.bottom + 12, 18) }]}>
        <View style={styles.footerInner}>
          {!isGameOver && (
            <FlandersButton
              label="←  RETOURNER À LA COURSE"
              onPress={() => navigation.goBack()}
              bgColor={COLORS.yellow}
            />
          )}
          {isGameOver && (
            <FlandersButton
              label="TABLEAU DES SCORES  →"
              onPress={() => navigation.navigate('Scoreboard', { stageId: stageKey || 'all' })}
              bgColor={COLORS.cyan}
              variant="outline"
            />
          )}
          <FlandersButton
            label={isGameOver ? 'MENU PRINCIPAL  →' : '✖  QUITTER LA PARTIE'}
            onPress={handleQuitPress}
            bgColor={isGameOver ? COLORS.yellow : COLORS.surface}
            variant={isGameOver ? 'solid' : 'ghost'}
          />
        </View>
      </View>

      {/* MODAL CONFIRMATION QUITTER */}
      <Modal
        visible={confirmQuitVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmQuitVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalEyebrow}>DIRECTION DE COURSE</Text>
            <Text style={styles.modalTitle}>QUITTER LA PARTIE ?</Text>
            <Text style={styles.modalDesc}>
              La course n'est pas terminée. Veux-tu sauvegarder pour la reprendre plus tard ou l'abandonner ?
            </Text>
            <View style={{ gap: 8 }}>
              <FlandersButton
                label="ANNULER"
                bgColor={COLORS.yellow}
                onPress={() => setConfirmQuitVisible(false)}
              />
              <FlandersButton
                label="SAUVEGARDER & MENU"
                variant="outline"
                bgColor={COLORS.cyan}
                onPress={() => goHome(false)}
              />
              <FlandersButton
                label="✖  ABANDONNER"
                bgColor={COLORS.red}
                onPress={() => goHome(true)}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  cornerMonogram: {
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: COLORS.bgDeep,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...SHAPES.cornerBadge,
    zIndex: 5,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 32,
  },
  contentColumn: {
    width: '100%',
    maxWidth: LAYOUT.maxContentWidth,
    alignSelf: 'center',
  },
  titleHeader: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 14,
    marginBottom: 28,
  },
  verticalRule: { width: 3 },
  eyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 10,
    letterSpacing: 1.4,
    marginBottom: 4,
  },
  podiumTitle: {
    fontFamily: FONTS.display,
    fontSize: 30,
    fontWeight: '900',
    color: COLORS.white,
    letterSpacing: -0.4,
    lineHeight: 33,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  syncErrorText: {
    fontFamily: FONTS.mono,
    color: COLORS.red,
    fontSize: 10,
    marginTop: 6,
  },

  podiumStage: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-end',
    marginBottom: 32,
    gap: 10,
  },
  podiumPlace: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    padding: 12,
    borderWidth: 1.5,
    position: 'relative',
    ...SHAPES.card,
  },
  podiumRankCorner: {
    position: 'absolute',
    top: 10,
    left: 10,
  },
  podiumAvatar: {
    width: 58,
    height: 58,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
    overflow: 'hidden',
    borderWidth: 2,
    ...SHAPES.tile,
  },
  avatarImage: { width: '100%', height: '100%' },
  avatarNumber: { fontFamily: FONTS.display, fontSize: 22, fontWeight: '900' },
  podiumName: {
    fontFamily: FONTS.display,
    fontWeight: '900',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  podiumPlaceText: {
    fontFamily: FONTS.pixel,
    fontSize: 11,
    letterSpacing: 1,
  },

  othersContainer: { marginTop: 8 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  othersTitle: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.8,
  },
  otherCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    padding: 11,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 12,
    ...SHAPES.tile,
  },
  elimPill: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 2,
    minWidth: 48,
    alignItems: 'center',
  },
  elimTag: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  otherAvatar: { width: 34, height: 34, ...SHAPES.badge },
  otherAvatarPlaceholder: {
    width: 34,
    height: 34,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.badge,
  },
  otherAvatarText: {
    fontFamily: FONTS.display,
    color: COLORS.yellow,
    fontWeight: '900',
    fontSize: 14,
  },
  otherName: {
    fontFamily: FONTS.display,
    flex: 1,
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800',
    textTransform: 'uppercase',
  },

  emptyCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 28,
    alignItems: 'center',
    marginTop: 20,
    ...SHAPES.card,
  },
  emptyText: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    textAlign: 'center',
    fontSize: 14,
  },

  footerOuter: {
    paddingTop: 14,
    paddingHorizontal: 20,
    backgroundColor: COLORS.bg,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  footerInner: {
    width: '100%',
    maxWidth: LAYOUT.maxContentWidth,
    alignSelf: 'center',
    gap: 10,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalBox: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: COLORS.surface,
    padding: 22,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    ...SHAPES.cardLg,
  },
  modalEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.yellow,
    fontSize: 10,
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  modalTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 20,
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
