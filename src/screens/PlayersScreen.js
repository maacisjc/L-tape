// src/screens/PlayersScreen.js
import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  TextInput,
  Modal,
  StatusBar,
  Image,
  Animated,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { loadPlayers, savePlayers } from '../utils/storage';
import {
  MAX_PLAYERS,
  MAX_NAME_LENGTH,
  sanitizePlayerName,
  generateSecureId,
} from '../utils/security';
import { pickWebPortraitFile, sanitizePickedImageUri } from '../utils/imageSecurity';
import { useKeyboardShortcuts } from '../utils/useKeyboardShortcuts';
import { COLORS, FONTS, SHAPES, LAYOUT } from '../theme/flandersTheme';
import {
  BroadcastHeader,
  SectorBadge,
  MetaPill,
  FlandersButton,
  CobbleRibbon,
} from '../components/FlandersUI';

export default function PlayersScreen({ navigation }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const useNativeDriver = Platform.OS !== 'web';

  const [players, setPlayers] = useState([]);
  const [hydrated, setHydrated] = useState(false);

  const [modalVisible, setModalVisible] = useState(false);
  const [editingPlayerId, setEditingPlayerId] = useState(null);
  const [newPlayerName, setNewPlayerName] = useState('');
  const [newPlayerPhoto, setNewPlayerPhoto] = useState(null);
  const [feedbackMsg, setFeedbackMsg] = useState(null);
  const [confirmClearVisible, setConfirmClearVisible] = useState(false);

  const shakeAnim = useRef(new Animated.Value(0)).current;
  const feedbackTimerRef = useRef(null);

  useEffect(() => {
    let mounted = true;
    loadPlayers().then((saved) => {
      if (mounted) {
        if (saved.length > 0) setPlayers(saved.slice(0, MAX_PLAYERS));
        setHydrated(true);
      }
    });
    return () => {
      mounted = false;
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (hydrated) {
      savePlayers(players);
    }
  }, [players, hydrated]);

  const showNotice = useCallback((msg) => {
    setFeedbackMsg(msg);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setFeedbackMsg(null);
    }, 3400);
  }, []);

  const shake = () => {
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 8, duration: 60, useNativeDriver }),
      Animated.timing(shakeAnim, { toValue: -8, duration: 60, useNativeDriver }),
      Animated.timing(shakeAnim, { toValue: 6, duration: 60, useNativeDriver }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 60, useNativeDriver }),
    ]).start();
  };

  const pickPhoto = async () => {
    if (Platform.OS === 'web') {
      const { uri, error } = await pickWebPortraitFile({ capture: true });
      if (error) showNotice(error);
      if (uri) setNewPlayerPhoto(uri);
      return;
    }

    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        showNotice("Autorise l'accès à la caméra pour prendre une photo.");
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        quality: 0.6,
        allowsEditing: true,
        aspect: [1, 1],
      });
      if (!res.canceled) {
        const safeUri = await sanitizePickedImageUri(res.assets?.[0]?.uri);
        if (safeUri) setNewPlayerPhoto(safeUri);
        else showNotice('Format photo non valide.');
      }
    } catch (err) {
      console.warn('pickPhoto error:', err);
      showNotice('Caméra indisponible sur cet appareil.');
    }
  };

  const pickFromGallery = async () => {
    if (Platform.OS === 'web') {
      const { uri, error } = await pickWebPortraitFile({ capture: false });
      if (error) showNotice(error);
      if (uri) setNewPlayerPhoto(uri);
      return;
    }

    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        showNotice("Autorise l'accès aux photos dans les réglages.");
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        quality: 0.6,
        allowsEditing: true,
        aspect: [1, 1],
      });
      if (!res.canceled) {
        const safeUri = await sanitizePickedImageUri(res.assets?.[0]?.uri);
        if (safeUri) setNewPlayerPhoto(safeUri);
        else showNotice('Format photo non valide.');
      }
    } catch (err) {
      console.warn('pickFromGallery error:', err);
      showNotice("Impossible d'ouvrir la galerie.");
    }
  };

  const openAddModal = useCallback(() => {
    if (players.length >= MAX_PLAYERS) {
      showNotice(`Limite atteinte : maximum ${MAX_PLAYERS} joueurs.`);
      return;
    }
    setEditingPlayerId(null);
    setNewPlayerName('');
    setNewPlayerPhoto(null);
    setModalVisible(true);
  }, [players.length, showNotice]);

  const openEditModal = (player) => {
    setEditingPlayerId(player.id);
    setNewPlayerName(player.name);
    setNewPlayerPhoto(player.photo || null);
    setModalVisible(true);
  };

  const closeModal = useCallback(() => {
    setModalVisible(false);
    setEditingPlayerId(null);
    setNewPlayerName('');
    setNewPlayerPhoto(null);
  }, []);

  const handleSavePlayer = () => {
    const cleaned = sanitizePlayerName(newPlayerName);
    if (!cleaned) {
      shake();
      return;
    }

    if (editingPlayerId) {
      setPlayers((curr) =>
        curr.map((p) =>
          p.id === editingPlayerId ? { ...p, name: cleaned, photo: newPlayerPhoto } : p
        )
      );
      closeModal();
      return;
    }

    if (players.length >= MAX_PLAYERS) {
      showNotice(`Limite atteinte : maximum ${MAX_PLAYERS} joueurs.`);
      closeModal();
      return;
    }

    const newPlayer = {
      id: generateSecureId('p'),
      name: cleaned,
      photo: newPlayerPhoto,
    };
    setPlayers((curr) => [...curr, newPlayer]);
    closeModal();
  };

  const handleContinue = useCallback(() => {
    if (players.length < 2) {
      showNotice('Il faut au moins 2 coureurs pour lancer la course !');
      return;
    }
    navigation.navigate('StageSelection', { players });
  }, [players, navigation, showNotice]);

  const removePlayer = (id) => {
    setPlayers((curr) => curr.filter((p) => p.id !== id));
  };

  const clearAllPlayers = () => {
    setPlayers([]);
    setConfirmClearVisible(false);
  };

  useKeyboardShortcuts(
    (e) => {
      if (e.key === 'Escape') {
        if (modalVisible) closeModal();
        else if (confirmClearVisible) setConfirmClearVisible(false);
        return;
      }
      if (modalVisible || confirmClearVisible) return;
      if (e.key === '+' || e.key.toLowerCase() === 'n') {
        e.preventDefault();
        openAddModal();
      } else if (e.key === 'Enter' && players.length >= 2) {
        e.preventDefault();
        handleContinue();
      }
    },
    isFocused
  );

  const canAdd = players.length < MAX_PLAYERS;
  const fillRatio = players.length / MAX_PLAYERS;
  const countStr = `${String(players.length).padStart(2, '0')} / ${MAX_PLAYERS}`;
  const isWide = width >= LAYOUT.tabletBreakpoint;
  const numColumns = isWide ? 2 : 1;
  const isTouchWeb =
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      {/* HEADER UNIFIÉ FLANDERS CLASSICS */}
      <BroadcastHeader
        eyebrow="STARTLIST"
        title="COUREURS"
        subtitle={
          players.length > 0
            ? 'Sélectionne un dossard pour modifier son nom ou sa photo'
            : 'Ajoute entre 2 et 14 coureurs sur la grille de départ'
        }
        accentColor={COLORS.yellow}
        onBack={() => navigation.goBack()}
        backLabel="ACCUEIL"
        topInset={insets.top}
        rightAction={
          players.length > 0 ? (
            <TouchableOpacity
              onPress={() => setConfirmClearVisible(true)}
              style={styles.clearAllBtn}
              accessibilityRole="button"
              accessibilityLabel="Effacer tous les coureurs"
            >
              <Text style={styles.clearAllText}>EFFACER</Text>
            </TouchableOpacity>
          ) : null
        }
      >
        <View style={styles.progressSection}>
          <View style={styles.progressMetaRow}>
            <MetaPill text={`${countStr} ENGAGÉS`} color={COLORS.yellow} />
            <Text style={styles.minHint}>MIN. 02 COUREURS</Text>
          </View>
          <View style={styles.fillBarBg}>
            <View style={[styles.fillBarFill, { width: `${fillRatio * 100}%` }]} />
          </View>
        </View>
      </BroadcastHeader>

      {/* NOTIFICATION */}
      {feedbackMsg && (
        <View style={styles.noticeWrap}>
          <View style={styles.noticeBanner}>
            <SectorBadge type="bolt" size={20} bgColor={COLORS.orange} />
            <Text style={styles.noticeText}>{feedbackMsg}</Text>
          </View>
        </View>
      )}

      {/* LISTE DES COUREURS (2 colonnes sur Tablette/Desktop, 1 colonne sur Mobile) */}
      <View style={styles.listContainer}>
        {players.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyCard}>
              <SectorBadge type="cobble" size={40} bgColor={COLORS.yellow} style={{ marginBottom: 14 }} />
              <Text style={styles.emptyEyebrow}>GRILLE VIDE</Text>
              <Text style={styles.emptyText}>Aucun coureur inscrit au départ</Text>
              <Text style={styles.emptyHint}>
                Ajoute au moins 2 participants pour composer le peloton.
              </Text>
              <FlandersButton
                label="+  AJOUTER UN COUREUR"
                onPress={openAddModal}
                bgColor={COLORS.yellow}
                style={{ marginTop: 18, width: '100%' }}
              />
            </View>
          </View>
        ) : (
          <FlatList
            key={`players-${numColumns}`}
            data={players}
            numColumns={numColumns}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            columnWrapperStyle={isWide ? { gap: 10 } : undefined}
            showsVerticalScrollIndicator={false}
            renderItem={({ item, index }) => {
              const dossard = String(index + 1).padStart(2, '0');
              return (
                <View style={[styles.playerCard, isWide && { flex: 1 }]}>
                  <TouchableOpacity
                    style={styles.playerLeft}
                    onPress={() => openEditModal(item)}
                    activeOpacity={0.78}
                    accessibilityRole="button"
                    accessibilityLabel={`Modifier ${item.name}`}
                  >
                    <SectorBadge
                      type="number"
                      label={dossard}
                      size={32}
                      bgColor={COLORS.yellow}
                      inkColor={COLORS.ink}
                    />
                    {item.photo ? (
                      <Image source={{ uri: item.photo }} style={styles.playerPhoto} />
                    ) : (
                      <View style={styles.playerPhotoPlaceholder}>
                        <Text style={styles.playerInitial}>
                          {item.name.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.playerName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={styles.playerSub}>DOSSARD #{dossard} • ÉDITER</Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.deleteBtn}
                    onPress={() => removePlayer(item.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Retirer ${item.name}`}
                  >
                    <Text style={styles.deleteBtnText}>✕</Text>
                  </TouchableOpacity>
                </View>
              );
            }}
          />
        )}
      </View>

      {/* FOOTER UNIFIÉ */}
      <View style={[styles.footerOuter, { paddingBottom: Math.max(insets.bottom + 12, 16) }]}>
        <View style={styles.footerInner}>
          <FlandersButton
            label="+  COUREUR"
            onPress={openAddModal}
            disabled={!canAdd}
            variant="outline"
            bgColor={COLORS.yellow}
            style={styles.addBtn}
          />
          <FlandersButton
            label="CHOISIR L'ÉTAPE  →"
            onPress={handleContinue}
            disabled={players.length < 2}
            bgColor={COLORS.yellow}
            style={styles.continueBtn}
          />
        </View>
      </View>

      {/* MODAL AJOUT / ÉDITION */}
      <Modal animationType="fade" transparent={true} visible={modalVisible} onRequestClose={closeModal}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView
            style={styles.modalKeyboardWrap}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView
              contentContainerStyle={styles.modalScrollCenter}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Animated.View style={[styles.modalContent, { transform: [{ translateX: shakeAnim }] }]}>
                <CobbleRibbon color={COLORS.yellow} bgColor={COLORS.bgDeep} rows={1} cellSize={12} width={440} />
                <View style={styles.modalBody}>
                  <Text style={styles.modalEyebrow}>
                    {editingPlayerId ? 'ÉDITION DOSSARD' : 'NOUVEL ENGAGÉ'}
                  </Text>
                  <Text style={styles.modalTitle}>
                    {editingPlayerId ? 'MODIFIER LE COUREUR' : 'AJOUTER UN COUREUR'}
                  </Text>

                  <Text style={styles.inputLabel}>NOM / PSEUDO</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ex: Michi_666"
                    placeholderTextColor={COLORS.textMuted}
                    value={newPlayerName}
                    onChangeText={setNewPlayerName}
                    maxLength={MAX_NAME_LENGTH}
                    autoFocus={true}
                    onSubmitEditing={handleSavePlayer}
                    returnKeyType="done"
                  />

                  {/* PHOTO */}
                  <Text style={styles.inputLabel}>PORTRAIT (OPTIONNEL • STOCKÉ EN LOCAL)</Text>
                  <View style={styles.photoSection}>
                    <View style={styles.photoPreview}>
                      {newPlayerPhoto ? (
                        <Image source={{ uri: newPlayerPhoto }} style={{ width: '100%', height: '100%' }} />
                      ) : (
                        <Text style={styles.photoPlaceholderText}>
                          {newPlayerName.trim() ? newPlayerName.trim().charAt(0).toUpperCase() : '?'}
                        </Text>
                      )}
                    </View>
                    <View style={styles.photoButtons}>
                      {(Platform.OS !== 'web' || isTouchWeb) && (
                        <TouchableOpacity
                          style={styles.photoBtn}
                          onPress={pickPhoto}
                          accessibilityRole="button"
                        >
                          <Text style={styles.photoBtnText}>CAMÉRA</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={styles.photoBtn}
                        onPress={pickFromGallery}
                        accessibilityRole="button"
                      >
                        <Text style={styles.photoBtnText}>
                          {Platform.OS === 'web' && !isTouchWeb ? 'CHOISIR UNE PHOTO' : 'GALERIE'}
                        </Text>
                      </TouchableOpacity>
                      {newPlayerPhoto && (
                        <TouchableOpacity
                          style={[styles.photoBtn, { borderColor: COLORS.red }]}
                          onPress={() => setNewPlayerPhoto(null)}
                          accessibilityRole="button"
                        >
                          <Text style={[styles.photoBtnText, { color: COLORS.red }]}>✕ SUPPRIMER</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>

                  {/* BOUTONS */}
                  <View style={styles.modalButtons}>
                    <FlandersButton
                      label="ANNULER"
                      onPress={closeModal}
                      variant="ghost"
                      style={{ flex: 1 }}
                    />
                    <FlandersButton
                      label={editingPlayerId ? 'ENREGISTRER' : 'AJOUTER  →'}
                      onPress={handleSavePlayer}
                      bgColor={COLORS.yellow}
                      style={{ flex: 1.3 }}
                    />
                  </View>
                </View>
              </Animated.View>
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* MODAL CONFIRMATION TOUT EFFACER */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={confirmClearVisible}
        onRequestClose={() => setConfirmClearVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.confirmBox}>
            <Text style={[styles.modalEyebrow, { color: COLORS.red }]}>ACTION IRRÉVERSIBLE</Text>
            <Text style={styles.modalTitle}>EFFACER LA STARTLIST ?</Text>
            <Text style={styles.confirmDesc}>
              Les {players.length} coureurs engagés seront retirés de la grille de départ.
            </Text>
            <View style={styles.modalButtons}>
              <FlandersButton
                label="ANNULER"
                onPress={() => setConfirmClearVisible(false)}
                variant="ghost"
                style={{ flex: 1 }}
              />
              <FlandersButton
                label="EFFACER"
                onPress={clearAllPlayers}
                bgColor={COLORS.red}
                style={{ flex: 1 }}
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

  clearAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    minHeight: 34,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    ...SHAPES.badge,
  },
  clearAllText: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  progressSection: {
    marginTop: 14,
    gap: 8,
  },
  progressMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  minHint: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  fillBarBg: {
    height: 4,
    backgroundColor: COLORS.surfaceElevated,
    overflow: 'hidden',
  },
  fillBarFill: {
    height: 4,
    backgroundColor: COLORS.yellow,
  },

  noticeWrap: {
    width: '100%',
    maxWidth: LAYOUT.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.orange,
    ...SHAPES.tile,
  },
  noticeText: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },

  listContainer: {
    flex: 1,
    width: '100%',
    maxWidth: LAYOUT.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 20,
  },
  listContent: {
    paddingTop: 14,
    paddingBottom: 20,
    gap: 10,
  },

  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 30,
  },
  emptyCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 26,
    alignItems: 'center',
    ...SHAPES.card,
  },
  emptyEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.yellow,
    fontSize: 11,
    letterSpacing: 1.5,
    marginBottom: 6,
  },
  emptyText: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 18,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 6,
  },
  emptyHint: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },

  playerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHAPES.tile,
  },
  playerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  playerPhoto: {
    width: 38,
    height: 38,
    ...SHAPES.badge,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  playerPhotoPlaceholder: {
    width: 38,
    height: 38,
    backgroundColor: COLORS.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    ...SHAPES.badge,
  },
  playerInitial: {
    fontFamily: FONTS.display,
    color: COLORS.yellow,
    fontWeight: '900',
    fontSize: 16,
  },
  playerName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  playerSub: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
    letterSpacing: 0.8,
  },
  deleteBtn: {
    width: 38,
    height: 38,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHAPES.badge,
    marginLeft: 10,
  },
  deleteBtnText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '700',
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
    flexDirection: 'row',
    gap: 10,
  },
  addBtn: {
    flex: 0.85,
  },
  continueBtn: {
    flex: 1.35,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalKeyboardWrap: {
    width: '100%',
    maxHeight: '100%',
  },
  modalScrollCenter: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '100%',
    maxWidth: 430,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
    ...SHAPES.cardLg,
  },
  modalBody: {
    padding: 22,
    backgroundColor: COLORS.surface,
  },
  modalEyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 10,
    color: COLORS.yellow,
    letterSpacing: 1.4,
    marginBottom: 4,
  },
  modalTitle: {
    fontFamily: FONTS.display,
    fontSize: 22,
    fontWeight: '900',
    color: COLORS.white,
    letterSpacing: -0.3,
    marginBottom: 18,
  },
  inputLabel: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textSecondary,
    letterSpacing: 1.4,
    marginBottom: 6,
  },
  input: {
    fontFamily: FONTS.display,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 18,
    padding: 13,
    color: COLORS.white,
    backgroundColor: COLORS.bgDeep,
    ...SHAPES.tile,
  },

  photoSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 22,
  },
  photoPreview: {
    width: 76,
    height: 76,
    backgroundColor: COLORS.bgDeep,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.yellow,
    overflow: 'hidden',
    ...SHAPES.tile,
  },
  photoPlaceholderText: {
    fontFamily: FONTS.display,
    fontSize: 28,
    fontWeight: '900',
    color: COLORS.yellow,
  },
  photoButtons: {
    flex: 1,
    gap: 8,
  },
  photoBtn: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.bgDeep,
    paddingVertical: 11,
    paddingHorizontal: 12,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  photoBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
  },

  modalButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  confirmBox: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: COLORS.surface,
    padding: 22,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    ...SHAPES.card,
  },
  confirmDesc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 22,
  },
});
