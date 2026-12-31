// src/components/ErrorBoundary.js
import React from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import { COLORS, FONTS, SHAPES } from '../theme/flandersTheme';
import { FlandersButton, SectorBadge, CobbleRibbon } from './FlandersUI';
import { clearAllLocalData } from '../utils/storage';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    // Log minimal info in development without exposing stack traces in UI
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.error('ErrorBoundary caught an error:', error);
    }
  }

  handleReload = () => {
    this.setState({ hasError: false });
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  handleResetData = async () => {
    await clearAllLocalData();
    this.handleReload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <View style={styles.container}>
        <View style={styles.card}>
          <View style={styles.banner}>
            <Text style={styles.bannerText}>INCIDENT TECHNIQUE</Text>
            <SectorBadge type="bolt" size={22} bgColor={COLORS.ink} inkColor={COLORS.red} />
          </View>
          <CobbleRibbon color={COLORS.red} bgColor={COLORS.bgDeep} rows={1} cellSize={12} width={420} />
          <View style={styles.body}>
            <Text style={styles.title}>UNE ERREUR EST SURVENUE</Text>
            <Text style={styles.desc}>
              L'application a interrompu son affichage par sécurité. Tu peux relancer l'écran ou réinitialiser les données locales si le problème persiste.
            </Text>
            <View style={styles.actions}>
              <FlandersButton
                label="RELANCER L'APPLICATION"
                onPress={this.handleReload}
                bgColor={COLORS.yellow}
              />
              <FlandersButton
                label="RÉINITIALISER LES DONNÉES LOCALES"
                onPress={this.handleResetData}
                variant="ghost"
              />
            </View>
          </View>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.red,
    overflow: 'hidden',
    ...SHAPES.cardLg,
  },
  banner: {
    backgroundColor: COLORS.red,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  bannerText: {
    fontFamily: FONTS.pixel,
    color: COLORS.white,
    fontSize: 11,
    letterSpacing: 1,
  },
  body: {
    padding: 22,
    gap: 14,
  },
  title: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 22,
    fontWeight: '900',
  },
  desc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    gap: 10,
    marginTop: 6,
  },
});
