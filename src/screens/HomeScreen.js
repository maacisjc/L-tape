// src/screens/HomeScreen.js
import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  Image,
  Animated,
  Easing,
  ScrollView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Circle, G } from 'react-native-svg';
import logoImg from '../../assets/logo-etape.jpeg';
import { STAGES, STAGES_LIST } from '../data/StagesData';
import { loadActiveRace, clearActiveRace } from '../utils/storage';
import { formatGlobalTime } from '../utils/gameLogic';
import { COLORS, FONTS, SHAPES, getInkForColor } from '../theme/flandersTheme';
import {
  FlandersMonogram,
  CobbleRibbon,
  SectorBadge,
  MetaPill,
  ElevationSparkline,
  FlandersButton,
} from '../components/FlandersUI';

// Vélo SVG en Jaune Flandres pour l'animation de départ
const GhostBike = ({ opacity }) => (
  <Animated.View style={[styles.ghostBike, { opacity }]}>
    <Svg width="104" height="62" viewBox="0 0 100 60">
      <G stroke={COLORS.yellow} strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <Path d="M25 45 L45 22 H78 L65 45 Z" />
        <Path d="M45 22 L41 12 H49" />
        <Path d="M78 22 L83 10 Q93 10 93 20" />
        <Circle cx="22" cy="45" r="14" />
        <Circle cx="78" cy="45" r="14" />
      </G>
    </Svg>
  </Animated.View>
);

export default function HomeScreen({ navigation }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();

  const [isPlaying, setIsPlaying] = useState(false);
  const [savedRace, setSavedRace] = useState(null);

  const useNativeDriver = Platform.OS !== 'web';
  const logoOpacity = useRef(new Animated.Value(1)).current;
  const ghostBikeOpacity = useRef(new Animated.Value(0)).current;
  const bikeMoveX = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const resetTimerRef = useRef(null);

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.025, duration: 750, useNativeDriver }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 750, useNativeDriver }),
      ])
    );
    pulseLoop.start();

    return () => {
      pulseLoop.stop();
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, [pulseAnim, useNativeDriver]);

  useEffect(() => {
    let mounted = true;
    if (isFocused) {
      setIsPlaying(false);
      bikeMoveX.setValue(0);
      ghostBikeOpacity.setValue(0);
      logoOpacity.setValue(1);

      loadActiveRace().then((race) => {
        if (mounted) {
          setSavedRace(race && STAGES[race.stageKey] ? race : null);
        }
      });
    }
    return () => {
      mounted = false;
    };
  }, [isFocused, bikeMoveX, ghostBikeOpacity, logoOpacity]);

  const handlePressPlay = () => {
    if (isPlaying) return;
    setIsPlaying(true);

    Animated.parallel([
      Animated.timing(ghostBikeOpacity, {
        toValue: 1,
        duration: 100,
        useNativeDriver,
      }),
      Animated.timing(bikeMoveX, {
        toValue: width,
        duration: 1150,
        easing: Easing.bezier(0.4, 0, 0.2, 1),
        useNativeDriver,
      }),
      Animated.timing(logoOpacity, {
        toValue: 0,
        duration: 600,
        delay: 200,
        useNativeDriver,
      }),
    ]).start(() => {
      navigation.navigate('Players');
      resetTimerRef.current = setTimeout(() => {
        setIsPlaying(false);
        bikeMoveX.setValue(0);
        ghostBikeOpacity.setValue(0);
        logoOpacity.setValue(1);
      }, 400);
    });
  };

  const handleResumeRace = () => {
    if (!savedRace) return;
    navigation.navigate('Race', {
      stageKey: savedRace.stageKey,
      players: savedRace.ps,
      restoredRace: savedRace,
    });
  };

  const handleDiscardSavedRace = async () => {
    await clearActiveRace();
    setSavedRace(null);
  };

  const posterWidth = Math.min(width - 28, 480);
  const logoHeight = Math.round(posterWidth * 0.56);
  const savedStage = savedRace ? STAGES[savedRace.stageKey] : null;
  const sparkWidth = Math.min(posterWidth - 48, 220);

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 12) }]}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* CARTE POSTER FLANDERS CLASSICS */}
        <View style={[styles.posterCard, { width: posterWidth }]}>
          {/* Bande haute jaune + badge monogramme coin droit (style affiche Image 2) */}
          <View style={styles.posterTopBand}>
            <View style={styles.topBandLeft}>
              <SectorBadge type="cobble" size={22} bgColor={COLORS.ink} inkColor={COLORS.yellow} />
              <Text style={styles.topBandPixel}>CLASSICS SERIES</Text>
            </View>
            <View style={styles.cornerBadge}>
              <FlandersMonogram size={24} color={COLORS.white} />
            </View>
          </View>

          {/* Ruban damier pavés signature (Image 2) */}
          <CobbleRibbon
            color={COLORS.yellow}
            bgColor={COLORS.bgDeep}
            rows={2}
            cellSize={14}
            width={posterWidth}
          />

          {/* Zone Visuel Logo + Animation Vélo */}
          <View style={[styles.logoStage, { height: logoHeight }]}>
            <Animated.View style={[styles.logoWrapper, { opacity: logoOpacity }]}>
              <Image
                source={logoImg}
                style={{ width: posterWidth - 32, height: logoHeight - 16 }}
                resizeMode="contain"
              />
            </Animated.View>

            <Animated.View
              pointerEvents="none"
              style={[
                styles.animatedContainer,
                { transform: [{ translateX: bikeMoveX }] },
              ]}
            >
              <GhostBike opacity={ghostBikeOpacity} />
            </Animated.View>
          </View>

          {/* Bloc éditorial broadcast (filet vertical blanc + méta pill + profil altimétrique) */}
          <View style={styles.posterBody}>
            <View style={styles.metaRow}>
              <MetaPill text="EDITION 2026" color={COLORS.cyan} />
              <Text style={styles.michiText}>PAR LE MICHI</Text>
            </View>

            <View style={styles.broadcastTitleRow}>
              <View style={styles.verticalHairline} />
              <View style={{ flex: 1 }}>
                <Text style={styles.heroTitle}>L'ÉTAPE</Text>
                <Text style={styles.heroSubtitle}>
                  4 étapes mythiques • Jusqu'à 14 coureurs
                </Text>
              </View>
            </View>

            {/* Mini profil altimétrique style Eurosport (Image 1) */}
            <View style={styles.profileStrip}>
              <View>
                <Text style={styles.profileLabel}>PARCOURS</Text>
                <Text style={styles.profileStat}>4 CLASSIQUES</Text>
              </View>
              <ElevationSparkline
                heights={STAGES.everest.heights}
                width={sparkWidth}
                height={38}
                strokeColor={COLORS.white}
                dotColor={COLORS.yellow}
              />
            </View>

            {/* CTA Principal JOUER */}
            <Animated.View style={{ transform: [{ scale: isPlaying ? 1 : pulseAnim }] }}>
              <FlandersButton
                label={isPlaying ? 'DÉPART EN COURS...' : 'LANCER UNE COURSE  →'}
                onPress={handlePressPlay}
                disabled={isPlaying}
                bgColor={COLORS.yellow}
                style={styles.playCta}
                textStyle={styles.playCtaText}
              />
            </Animated.View>

            {/* Palette des 4 étapes (clin d'œil Image 3) */}
            <View style={styles.disciplineStrip}>
              {STAGES_LIST.map((st) => (
                <View key={st.id} style={[styles.disciplineChip, { backgroundColor: st.color }]}>
                  <Text
                    style={[styles.disciplineChipText, { color: getInkForColor(st.color) }]}
                    numberOfLines={1}
                  >
                    {st.category}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* BANDEAU REPRISE DE PARTIE SAUVEGARDÉE */}
        {savedRace && savedStage && !isPlaying && (
          <View style={[styles.resumeCard, { width: posterWidth }]}>
            <View style={styles.resumeHeader}>
              <SectorBadge
                type={savedStage.sectorType || 'cobble'}
                size={24}
                bgColor={savedStage.color}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.resumeEyebrow}>COURSE EN COURS</Text>
                <Text style={styles.resumeStage} numberOfLines={1}>
                  {savedStage.title}
                </Text>
              </View>
              <MetaPill
                text={formatGlobalTime(savedRace.globalTimer)}
                color={savedStage.color}
              />
            </View>

            <Text style={styles.resumeMeta}>
              {savedRace.ps.length} coureurs sur le parcours
            </Text>

            <View style={styles.resumeActions}>
              <FlandersButton
                label="▶  REPRENDRE"
                onPress={handleResumeRace}
                bgColor={savedStage.color}
                style={styles.resumeBtn}
              />
              <TouchableOpacity
                style={styles.discardBtn}
                onPress={handleDiscardSavedRace}
                accessibilityLabel="Supprimer la course sauvegardée"
              >
                <Text style={styles.discardBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        <Text style={styles.footerVersion}>L'ÉTAPE • v2.7 • FLANDERS EDITION</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 20,
    gap: 16,
  },
  posterCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHAPES.cardLg,
  },
  posterTopBand: {
    backgroundColor: COLORS.yellow,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 16,
  },
  topBandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  topBandPixel: {
    fontFamily: FONTS.pixel,
    color: COLORS.ink,
    fontSize: 12,
    letterSpacing: 1,
  },
  cornerBadge: {
    backgroundColor: COLORS.bgDeep,
    height: 46,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.cornerBadge,
  },
  logoStage: {
    width: '100%',
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  logoWrapper: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullLogo: {
    width: '100%',
    height: '100%',
  },
  ghostBike: {
    width: 104,
    height: 62,
  },
  animatedContainer: {
    position: 'absolute',
    bottom: '22%',
    left: '10%',
    zIndex: 10,
  },
  posterBody: {
    padding: 20,
    gap: 16,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  michiText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 2,
  },
  broadcastTitleRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
  },
  verticalHairline: {
    width: 3,
    backgroundColor: COLORS.white,
  },
  heroTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: -0.5,
    lineHeight: 36,
  },
  heroSubtitle: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 4,
  },
  profileStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...SHAPES.tile,
  },
  profileLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  profileStat: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '800',
    marginTop: 2,
  },
  playCta: {
    paddingVertical: 17,
  },
  playCtaText: {
    fontSize: 15,
    letterSpacing: 1.8,
  },
  disciplineStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  disciplineChip: {
    width: '48.5%',
    paddingVertical: 6,
    paddingHorizontal: 8,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  disciplineChipText: {
    fontFamily: FONTS.pixel,
    fontSize: 9,
    letterSpacing: 0.4,
  },
  resumeCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: 16,
    gap: 10,
    ...SHAPES.card,
  },
  resumeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  resumeEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.yellow,
    fontSize: 9,
    letterSpacing: 1,
  },
  resumeStage: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '900',
    marginTop: 1,
  },
  resumeMeta: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  resumeActions: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  resumeBtn: {
    flex: 1,
    paddingVertical: 12,
  },
  discardBtn: {
    width: 46,
    height: 46,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.button,
  },
  discardBtnText: {
    color: COLORS.textSecondary,
    fontSize: 15,
    fontWeight: '700',
  },
  footerVersion: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
    letterSpacing: 2,
    marginTop: 4,
  },
});
