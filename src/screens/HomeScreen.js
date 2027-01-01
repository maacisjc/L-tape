// src/screens/HomeScreen.js
import React, { useEffect, useRef, useState, useCallback } from 'react';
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
import { DEFAULT_GAME_SETTINGS } from '../utils/gameConfig';
import { fetchGameSettings, subscribeGameSettings } from '../utils/adminService';
import { usePlayerAuth } from '../context/PlayerAuthContext';
import { usePwaInstall } from '../utils/pwa';
import { useKeyboardShortcuts } from '../utils/useKeyboardShortcuts';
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
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const { canInstallNative, showIosInstallHint, promptInstall } = usePwaInstall();
  const {
    cloudEnabled,
    user: authUser,
    linkedProfile,
    openAccountModal,
  } = usePlayerAuth();

  const [isPlaying, setIsPlaying] = useState(false);
  const [savedRace, setSavedRace] = useState(null);
  const [iosGuideExpanded, setIosGuideExpanded] = useState(false);
  const [gameSettings, setGameSettings] = useState(DEFAULT_GAME_SETTINGS);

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

      fetchGameSettings().then(({ settings }) => {
        if (mounted && settings) {
          setGameSettings(settings);
        }
      });
    }
    const unsubSettings = subscribeGameSettings((nextSettings) => {
      if (mounted && nextSettings) setGameSettings(nextSettings);
    });
    return () => {
      mounted = false;
      unsubSettings();
    };
  }, [isFocused, bikeMoveX, ghostBikeOpacity, logoOpacity]);

  const handlePressPlay = useCallback(() => {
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
  }, [isPlaying, ghostBikeOpacity, bikeMoveX, logoOpacity, width, navigation, useNativeDriver]);

  useKeyboardShortcuts(
    (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        navigation.navigate('Admin');
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter' && !isPlaying && !gameSettings.maintenance_mode) {
        e.preventDefault();
        handlePressPlay();
      }
    },
    isFocused,
    { allowModifiers: true }
  );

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

  const isWideDesktop = width >= 860;
  const posterWidth = isWideDesktop ? Math.min(width - 48, 920) : Math.min(width - 28, 480);
  const logoStageWidth = isWideDesktop ? Math.round(posterWidth * 0.48) : posterWidth;
  const logoHeight = isWideDesktop
    ? Math.max(260, Math.min(340, Math.round(height * 0.45)))
    : Math.min(270, Math.round(posterWidth * 0.56));
  const savedStage = savedRace ? STAGES[savedRace.stageKey] : null;
  const sparkWidth = isWideDesktop
    ? Math.min(Math.round(posterWidth * 0.48) - 130, 240)
    : Math.min(posterWidth - 130, 220);

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 12) }]}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* BANNIÈRE ANNONCE GLOBALE (DIRECTION DE COURSE) */}
        {gameSettings.global_banner_active && Boolean(gameSettings.global_banner_text) && (
          <View
            style={[
              styles.globalBanner,
              {
                width: posterWidth,
                backgroundColor: gameSettings.global_banner_color || COLORS.yellow,
              },
            ]}
          >
            <SectorBadge
              type="bolt"
              size={20}
              bgColor={getInkForColor(gameSettings.global_banner_color) === COLORS.white ? 'rgba(0,0,0,0.28)' : COLORS.ink}
              inkColor={gameSettings.global_banner_color || COLORS.yellow}
            />
            <Text
              style={[
                styles.globalBannerText,
                { color: getInkForColor(gameSettings.global_banner_color) },
              ]}
            >
              {gameSettings.global_banner_text}
            </Text>
          </View>
        )}

        {/* BANDEAU MODE MAINTENANCE */}
        {gameSettings.maintenance_mode && (
          <View style={[styles.maintenanceBanner, { width: posterWidth }]}>
            <Text style={styles.maintenanceEyebrow}>DIRECTION DE COURSE • PAUSE TECHNIQUE</Text>
            <Text style={styles.maintenanceText}>
              {gameSettings.maintenance_message ||
                'Les départs sont temporairement suspendus par la Direction de Course.'}
            </Text>
          </View>
        )}

        {/* CARTE POSTER FLANDERS CLASSICS (2 colonnes sur Desktop/Tablette large, vertical sur Mobile) */}
        <View style={[styles.posterCard, { width: posterWidth }]}>
          {/* Bande haute jaune + badge monogramme coin droit */}
          <View style={styles.posterTopBand}>
            <View style={styles.topBandLeft}>
              <SectorBadge type="cobble" size={22} bgColor={COLORS.ink} inkColor={COLORS.yellow} />
              <Text style={styles.topBandPixel}>CLASSICS SERIES</Text>
            </View>
            <View style={styles.cornerBadge}>
              <FlandersMonogram size={24} color={COLORS.white} />
            </View>
          </View>

          {/* Ruban damier pavés signature */}
          <CobbleRibbon
            color={COLORS.yellow}
            bgColor={COLORS.bgDeep}
            rows={2}
            cellSize={14}
            width={posterWidth}
          />

          <View style={isWideDesktop ? styles.posterSplitRow : undefined}>
            {/* Zone Visuel Logo + Animation Vélo */}
            <View
              style={[
                styles.logoStage,
                isWideDesktop
                  ? {
                      width: logoStageWidth,
                      minHeight: logoHeight,
                      borderBottomWidth: 0,
                      borderRightWidth: 1,
                      borderRightColor: COLORS.border,
                    }
                  : { height: logoHeight },
              ]}
            >
              <Animated.View style={[styles.logoWrapper, { opacity: logoOpacity }]}>
                <Image
                  source={logoImg}
                  style={{ width: logoStageWidth - 36, height: logoHeight - 20 }}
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

            {/* Bloc éditorial broadcast */}
            <View style={[styles.posterBody, isWideDesktop && styles.posterBodyWide]}>
              <View style={styles.metaRow}>
                <MetaPill text="EDITION 2026" color={COLORS.cyan} />
                <Text style={styles.michiText}>PAR LE MICHI</Text>
              </View>

              <View style={styles.broadcastTitleRow}>
                <View style={styles.verticalHairline} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.heroTitle, isWideDesktop && { fontSize: 40, lineHeight: 42 }]}>
                    L'ÉTAPE
                  </Text>
                  <Text style={styles.heroSubtitle}>
                    4 étapes mythiques • Jusqu'à 14 coureurs
                  </Text>
                </View>
              </View>

              {/* Mini profil altimétrique style Eurosport */}
              <View style={styles.profileStrip}>
                <View>
                  <Text style={styles.profileLabel}>PARCOURS</Text>
                  <Text style={styles.profileStat}>4 CLASSIQUES</Text>
                </View>
                <ElevationSparkline
                  heights={STAGES.everest.heights}
                  width={Math.max(120, sparkWidth)}
                  height={38}
                  strokeColor={COLORS.white}
                  dotColor={COLORS.yellow}
                />
              </View>

              {/* CTA Principal JOUER + Tableau des scores */}
              <Animated.View style={{ transform: [{ scale: isPlaying || gameSettings.maintenance_mode ? 1 : pulseAnim }] }}>
                <FlandersButton
                  label={
                    gameSettings.maintenance_mode
                      ? 'DÉPARTS SUSPENDUS'
                      : isPlaying
                        ? 'DÉPART EN COURS...'
                        : 'LANCER UNE COURSE  →'
                  }
                  onPress={handlePressPlay}
                  disabled={isPlaying || gameSettings.maintenance_mode}
                  bgColor={COLORS.yellow}
                  style={styles.playCta}
                  textStyle={styles.playCtaText}
                />
              </Animated.View>

              <FlandersButton
                label="TABLEAU DES SCORES"
                onPress={() => navigation.navigate('Scoreboard')}
                disabled={isPlaying}
                variant="outline"
                bgColor={COLORS.cyan}
                style={styles.scoreboardCta}
                textStyle={styles.scoreboardCtaText}
              />

              {cloudEnabled && (
                <TouchableOpacity
                  style={[
                    styles.accountPillBtn,
                    linkedProfile
                      ? styles.accountPillVerified
                      : authUser
                        ? styles.accountPillPending
                        : null,
                  ]}
                  onPress={openAccountModal}
                  disabled={isPlaying}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Ouvrir Mon Compte Coureur"
                >
                  <Text
                    style={[
                      styles.accountPillText,
                      {
                        color: linkedProfile
                          ? COLORS.green
                          : authUser
                            ? COLORS.cyan
                            : COLORS.textSecondary,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {linkedProfile
                      ? `✓ ${linkedProfile.name.toUpperCase()} • PROFIL VÉRIFIÉ`
                      : authUser
                        ? 'COMPTE CONNECTÉ • LIER MON PROFIL'
                        : 'MON COMPTE COUREUR (INVITÉ)'}
                  </Text>
                  <Text
                    style={[
                      styles.accountPillAction,
                      { color: linkedProfile ? COLORS.green : COLORS.yellow },
                    ]}
                  >
                    {linkedProfile ? 'GÉRER' : authUser ? 'LIER →' : 'CONNEXION'}
                  </Text>
                </TouchableOpacity>
              )}

              {/* Palette des 4 étapes */}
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
                accessibilityRole="button"
                accessibilityLabel="Supprimer la course sauvegardée"
              >
                <Text style={styles.discardBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* BANDEAU INSTALLATION APP NATIVE (PWA Desktop / Android / iOS Safari) */}
        {Platform.OS === 'web' && !isPlaying && (canInstallNative || showIosInstallHint) && (
          <View style={[styles.installCard, { width: posterWidth }]}>
            <View style={styles.installRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.installEyebrow}>MODE APPLICATION NATIVE</Text>
                <Text style={styles.installText}>
                  Installe L'Étape sur cet appareil pour jouer en plein écran et hors-ligne.
                </Text>
              </View>
              {canInstallNative ? (
                <FlandersButton
                  label="INSTALLER"
                  onPress={promptInstall}
                  variant="outline"
                  bgColor={COLORS.cyan}
                  style={styles.installBtn}
                  textStyle={{ fontSize: 11, letterSpacing: 1.2 }}
                />
              ) : (
                <FlandersButton
                  label={iosGuideExpanded ? 'MASQUER' : 'COMMENT ?'}
                  onPress={() => setIosGuideExpanded((v) => !v)}
                  variant="outline"
                  bgColor={COLORS.cyan}
                  style={styles.installBtn}
                  textStyle={{ fontSize: 11, letterSpacing: 1.2 }}
                />
              )}
            </View>
            {showIosInstallHint && iosGuideExpanded && (
              <Text style={styles.iosGuideText}>
                Sur Safari iOS/iPadOS : appuie sur le bouton Partager (□↑) puis choisis « Sur l'écran d'accueil ».
              </Text>
            )}
          </View>
        )}

        <View style={styles.footerRow}>
          <Text style={styles.footerVersion}>
            L'ÉTAPE • v3.0.0-alpha • FLANDERS EDITION{Platform.OS === 'web' && isWideDesktop ? ' • ENTRÉE POUR JOUER' : ''}
          </Text>
          <TouchableOpacity
            onPress={() => navigation.navigate('Admin')}
            style={styles.adminEntryBtn}
            accessibilityRole="button"
            accessibilityLabel="Ouvrir la console d'administration Direction de Course"
          >
            <Text style={styles.adminEntryText}>⚙ DIRECTION DE COURSE</Text>
          </TouchableOpacity>
        </View>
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
  posterSplitRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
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
    overflow: 'hidden',
  },
  logoWrapper: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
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
  posterBodyWide: {
    flex: 1,
    padding: 28,
    justifyContent: 'center',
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
  scoreboardCta: {
    paddingVertical: 13,
  },
  scoreboardCtaText: {
    fontSize: 13,
    letterSpacing: 1.5,
  },
  accountPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...SHAPES.badge,
  },
  accountPillVerified: {
    borderColor: COLORS.green,
    backgroundColor: '#0A1E13',
  },
  accountPillPending: {
    borderColor: COLORS.cyan,
    backgroundColor: '#0C1E24',
  },
  accountPillText: {
    flex: 1,
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  accountPillAction: {
    fontFamily: FONTS.mono,
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.9,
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
  installCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
    ...SHAPES.tile,
  },
  installRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  installEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.cyan,
    fontSize: 9,
    letterSpacing: 1,
    marginBottom: 3,
  },
  installText: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  installBtn: {
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  iosGuideText: {
    fontFamily: FONTS.mono,
    color: COLORS.textPrimary,
    fontSize: 11,
    lineHeight: 17,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    ...SHAPES.badge,
  },
  globalBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...SHAPES.tile,
  },
  globalBannerText: {
    flex: 1,
    fontFamily: FONTS.display,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  maintenanceBanner: {
    backgroundColor: '#240B0E',
    borderWidth: 1,
    borderColor: COLORS.red,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 3,
    ...SHAPES.tile,
  },
  maintenanceEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.red,
    fontSize: 9,
    letterSpacing: 1,
  },
  maintenanceText: {
    fontFamily: FONTS.display,
    color: COLORS.textPrimary,
    fontSize: 12,
    lineHeight: 17,
  },
  footerRow: {
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  footerVersion: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
    letterSpacing: 2,
    textAlign: 'center',
  },
  adminEntryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bgDeep,
    ...SHAPES.badge,
  },
  adminEntryText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
});
