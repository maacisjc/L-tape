// src/screens/PlayersScreen.js
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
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
  ActivityIndicator,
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
import { normalizeProfileName } from '../utils/scoreboardLogic';
import { isSupabaseConfigured } from '../utils/supabaseClient';
import {
  fetchProfiles,
  createProfile,
  updateProfile,
} from '../utils/supabaseService';
import { isProfileVerified, canUserEditProfile } from '../utils/playerAuthLogic';
import { usePlayerAuth } from '../context/PlayerAuthContext';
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
  const cloudEnabled = isSupabaseConfigured();
  const {
    user: authUser,
    isAdmin: isAuthAdmin,
    linkedProfile,
    profilesVersion,
    openAccountModal,
  } = usePlayerAuth();

  const [players, setPlayers] = useState([]);
  const [hydrated, setHydrated] = useState(false);

  // Profils enregistrés sur Supabase
  const [savedProfiles, setSavedProfiles] = useState([]);
  const [profilesLoading, setProfilesLoading] = useState(false);
  const [profileSearch, setProfileSearch] = useState('');

  // Modal ajout / édition / sélection profil existant
  const [modalVisible, setModalVisible] = useState(false);
  const [modalMode, setModalMode] = useState('new'); // 'new' | 'existing'
  const [editingPlayerId, setEditingPlayerId] = useState(null);
  const [editingProfileId, setEditingProfileId] = useState(null);
  const [newPlayerName, setNewPlayerName] = useState('');
  const [newPlayerPhoto, setNewPlayerPhoto] = useState(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [modalNotice, setModalNotice] = useState(null);

  const [feedbackMsg, setFeedbackMsg] = useState(null);
  const [confirmClearVisible, setConfirmClearVisible] = useState(false);

  const shakeAnim = useRef(new Animated.Value(0)).current;
  const feedbackTimerRef = useRef(null);

  const refreshProfiles = useCallback(async () => {
    if (!cloudEnabled) return;
    setProfilesLoading(true);
    const { profiles } = await fetchProfiles();
    setSavedProfiles(profiles || []);
    setProfilesLoading(false);
  }, [cloudEnabled]);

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
    if (isFocused && cloudEnabled) {
      refreshProfiles();
    }
  }, [isFocused, cloudEnabled, profilesVersion, refreshProfiles]);

  // Synchroniser localement les noms/photos des joueurs déjà liés à un profil Supabase
  useEffect(() => {
    if (!hydrated || savedProfiles.length === 0) return;
    const byId = new Map(savedProfiles.map((p) => [p.id, p]));
    setPlayers((curr) => {
      let changed = false;
      const next = curr.map((player) => {
        if (!player.profileId) return player;
        const remote = byId.get(player.profileId);
        if (!remote) return player;
        const remotePhoto = remote.avatar_url || null;
        if (player.name !== remote.name || (player.photo || null) !== remotePhoto) {
          changed = true;
          return { ...player, name: remote.name, photo: remotePhoto };
        }
        return player;
      });
      return changed ? next : curr;
    });
  }, [savedProfiles, hydrated]);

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
    }, 3600);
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

  const openAddModal = useCallback(
    (initialMode = 'new') => {
      if (initialMode === 'new' && players.length >= MAX_PLAYERS) {
        showNotice(`Limite atteinte : maximum ${MAX_PLAYERS} joueurs.`);
        return;
      }
      setEditingPlayerId(null);
      setEditingProfileId(null);
      setNewPlayerName('');
      setNewPlayerPhoto(null);
      setProfileSearch('');
      setModalNotice(null);
      setModalMode(initialMode === 'existing' && cloudEnabled ? 'existing' : 'new');
      setModalVisible(true);
      if (cloudEnabled) {
        refreshProfiles();
      }
    },
    [players.length, showNotice, cloudEnabled, refreshProfiles]
  );

  const openEditModal = (player) => {
    setEditingPlayerId(player.id);
    setEditingProfileId(player.profileId || null);
    setNewPlayerName(player.name);
    setNewPlayerPhoto(player.photo || null);
    setModalNotice(null);
    setModalMode('new');
    setModalVisible(true);
  };

  const closeModal = useCallback(() => {
    if (isSavingProfile) return;
    setModalVisible(false);
    setEditingPlayerId(null);
    setEditingProfileId(null);
    setNewPlayerName('');
    setNewPlayerPhoto(null);
    setProfileSearch('');
    setModalNotice(null);
  }, [isSavingProfile]);

  const isProfileInStartlist = useCallback(
    (profile) =>
      players.some(
        (p) =>
          (p.profileId && p.profileId === profile.id) ||
          normalizeProfileName(p.name) === normalizeProfileName(profile.name)
      ),
    [players]
  );

  const toggleProfileInStartlist = useCallback(
    (profile) => {
      const existing = players.find(
        (p) =>
          (p.profileId && p.profileId === profile.id) ||
          normalizeProfileName(p.name) === normalizeProfileName(profile.name)
      );

      if (existing) {
        setPlayers((curr) => curr.filter((p) => p.id !== existing.id));
        setModalNotice(null);
        return;
      }

      if (players.length >= MAX_PLAYERS) {
        setModalNotice(`Limite atteinte : maximum ${MAX_PLAYERS} coureurs.`);
        return;
      }

      const added = {
        id: generateSecureId('p'),
        profileId: profile.id,
        name: profile.name,
        photo: profile.avatar_url || null,
      };
      setPlayers((curr) => [...curr, added]);
      setModalNotice(null);
    },
    [players]
  );

  const handleUseExistingProfileFromNewTab = (profile) => {
    if (!isProfileInStartlist(profile)) {
      if (players.length >= MAX_PLAYERS) {
        showNotice(`Limite atteinte : maximum ${MAX_PLAYERS} joueurs.`);
        closeModal();
        return;
      }
      setPlayers((curr) => [
        ...curr,
        {
          id: generateSecureId('p'),
          profileId: profile.id,
          name: profile.name,
          photo: profile.avatar_url || null,
        },
      ]);
      showNotice(`Profil de ${profile.name} repris avec succès !`);
    } else {
      showNotice(`${profile.name} est déjà sur la grille de départ.`);
    }
    closeModal();
  };

  const savedProfilesById = useMemo(
    () => new Map(savedProfiles.map((p) => [p.id, p])),
    [savedProfiles]
  );

  const editingRemoteProfile = editingProfileId
    ? savedProfilesById.get(editingProfileId) || null
    : null;
  const isEditingProtectedProfile = Boolean(
    editingRemoteProfile &&
      !canUserEditProfile(editingRemoteProfile, authUser?.id, isAuthAdmin)
  );

  const isLinkedProfileInStartlist = useMemo(() => {
    if (!linkedProfile) return false;
    return players.some(
      (p) =>
        (p.profileId && p.profileId === linkedProfile.id) ||
        normalizeProfileName(p.name) === normalizeProfileName(linkedProfile.name)
    );
  }, [players, linkedProfile]);

  const handleAddLinkedProfile = useCallback(() => {
    if (!linkedProfile) return;
    if (isLinkedProfileInStartlist) {
      showNotice(`${linkedProfile.name} est déjà sur la grille de départ.`);
      return;
    }
    if (players.length >= MAX_PLAYERS) {
      showNotice(`Limite atteinte : maximum ${MAX_PLAYERS} joueurs.`);
      return;
    }
    setPlayers((curr) => [
      ...curr,
      {
        id: generateSecureId('p'),
        profileId: linkedProfile.id,
        name: linkedProfile.name,
        photo: linkedProfile.avatar_url || null,
      },
    ]);
    showNotice(`✓ ${linkedProfile.name} ajouté à la grille !`);
  }, [linkedProfile, isLinkedProfileInStartlist, players.length, showNotice]);

  const handleSavePlayer = async () => {
    if (isSavingProfile) return;
    if (isEditingProtectedProfile) {
      setModalNotice(
        'Ce profil est vérifié et protégé. Seul son propriétaire (ou un admin) peut modifier son nom ou sa photo.'
      );
      shake();
      return;
    }
    const cleaned = sanitizePlayerName(newPlayerName);
    if (!cleaned) {
      shake();
      return;
    }

    setModalNotice(null);

    if (editingPlayerId) {
      let syncedName = cleaned;
      let syncedPhoto = newPlayerPhoto;
      let syncedProfileId = editingProfileId;

      if (cloudEnabled) {
        setIsSavingProfile(true);
        if (editingProfileId) {
          const res = await updateProfile({
            profileId: editingProfileId,
            name: cleaned,
            photoUri: newPlayerPhoto,
          });
          setIsSavingProfile(false);
          if (res.forbidden) {
            setModalNotice(
              res.error ||
                'Ce profil est vérifié et protégé par son propriétaire.'
            );
            shake();
            return;
          }
          if (res.conflict) {
            setModalNotice(res.error || 'Un autre profil utilise déjà ce pseudo.');
            shake();
            return;
          }
          if (res.profile) {
            syncedName = res.profile.name;
            syncedPhoto = res.profile.avatar_url || null;
            syncedProfileId = res.profile.id;
            setSavedProfiles((curr) =>
              curr.map((p) => (p.id === res.profile.id ? res.profile : p))
            );
          }
        } else {
          // Joueur local pas encore lié : on tente de le créer dans Supabase
          const res = await createProfile({ name: cleaned, photoUri: newPlayerPhoto });
          setIsSavingProfile(false);
          if (res.profile) {
            syncedName = res.profile.name;
            syncedPhoto = res.profile.avatar_url || null;
            syncedProfileId = res.profile.id;
            setSavedProfiles((curr) => [res.profile, ...curr]);
          } else if (res.conflict && res.existingProfile) {
            syncedProfileId = res.existingProfile.id;
          }
        }
      }

      setPlayers((curr) =>
        curr.map((p) =>
          p.id === editingPlayerId
            ? {
                ...p,
                name: syncedName,
                photo: syncedPhoto,
                ...(syncedProfileId ? { profileId: syncedProfileId } : {}),
              }
            : p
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

    let profileId = null;
    let finalName = cleaned;
    let finalPhoto = newPlayerPhoto;

    if (cloudEnabled) {
      setIsSavingProfile(true);
      const res = await createProfile({ name: cleaned, photoUri: newPlayerPhoto });
      setIsSavingProfile(false);

      if (res.conflict && res.existingProfile) {
        setModalNotice(
          `« ${res.existingProfile.name} » est déjà inscrit ! Reprends son profil ci-dessous ou choisis un autre pseudo.`
        );
        if (!savedProfiles.some((p) => p.id === res.existingProfile.id)) {
          setSavedProfiles((curr) => [res.existingProfile, ...curr]);
        }
        shake();
        return;
      }

      if (res.profile) {
        profileId = res.profile.id;
        finalName = res.profile.name;
        finalPhoto = res.profile.avatar_url || newPlayerPhoto;
        setSavedProfiles((curr) => [res.profile, ...curr]);
      } else if (res.error) {
        showNotice('Profil ajouté en local (synchronisation indisponible).');
      }
    }

    const newPlayer = {
      id: generateSecureId('p'),
      ...(profileId ? { profileId } : {}),
      name: finalName,
      photo: finalPhoto,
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
        openAddModal('new');
      } else if (e.key === 'Enter' && players.length >= 2) {
        e.preventDefault();
        handleContinue();
      }
    },
    isFocused
  );

  // Détection en direct d'un profil existant portant le même nom dans l'onglet Nouveau
  const matchedExistingProfile = useMemo(() => {
    if (editingPlayerId || !cloudEnabled) return null;
    const norm = normalizeProfileName(newPlayerName);
    if (!norm) return null;
    return (
      savedProfiles.find((p) => normalizeProfileName(p.name) === norm) || null
    );
  }, [newPlayerName, savedProfiles, editingPlayerId, cloudEnabled]);

  const filteredSavedProfiles = useMemo(() => {
    const query = normalizeProfileName(profileSearch);
    if (!query) return savedProfiles;
    return savedProfiles.filter((p) => normalizeProfileName(p.name).includes(query));
  }, [savedProfiles, profileSearch]);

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
            : 'Inscris un nouveau coureur ou reprends un profil déjà enregistré'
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

      {/* BANDEAU COMPTE COUREUR (OPTIONNEL — GOOGLE / EMAIL OTP / INVITÉ) */}
      {cloudEnabled && (
        <View style={styles.accountBannerWrap}>
          <View
            style={[
              styles.accountBanner,
              linkedProfile
                ? styles.accountBannerVerified
                : authUser
                  ? styles.accountBannerPending
                  : null,
            ]}
          >
            <TouchableOpacity
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
              onPress={openAccountModal}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <SectorBadge
                type={linkedProfile ? 'finish' : 'sprint'}
                size={22}
                bgColor={linkedProfile ? COLORS.green : authUser ? COLORS.cyan : COLORS.surfaceElevated}
                inkColor={linkedProfile || authUser ? COLORS.ink : COLORS.yellow}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.accountBannerEyebrow,
                    {
                      color: linkedProfile
                        ? COLORS.green
                        : authUser
                          ? COLORS.cyan
                          : COLORS.textSecondary,
                    },
                  ]}
                >
                  {linkedProfile
                    ? '✓ PROFIL VÉRIFIÉ'
                    : authUser
                      ? 'COMPTE CONNECTÉ'
                      : 'MODE INVITÉ • COMPTE OPTIONNEL'}
                </Text>
                <Text style={styles.accountBannerSub} numberOfLines={1}>
                  {linkedProfile
                    ? linkedProfile.name
                    : authUser
                      ? 'Lie ou crée ton profil pour le protéger'
                      : 'Protège ton profil avec Google ou code email'}
                </Text>
              </View>
            </TouchableOpacity>
            {linkedProfile && !isLinkedProfileInStartlist ? (
              <TouchableOpacity
                style={styles.quickAddMeBtn}
                onPress={handleAddLinkedProfile}
                accessibilityRole="button"
              >
                <Text style={styles.quickAddMeText}>+ M'AJOUTER</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.accountActionPill}
                onPress={openAccountModal}
                accessibilityRole="button"
              >
                <Text style={styles.accountActionPillText}>
                  {linkedProfile ? 'GÉRER' : authUser ? 'LIER →' : 'COMPTE'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {/* NOTIFICATION */}
      {feedbackMsg && (
        <View style={styles.noticeWrap}>
          <View style={styles.noticeBanner}>
            <SectorBadge type="bolt" size={20} bgColor={COLORS.orange} />
            <Text style={styles.noticeText}>{feedbackMsg}</Text>
          </View>
        </View>
      )}

      {/* BANDEAU ACCÈS RAPIDE PROFILS EXISTANTS (si des profils sont enregistrés dans Supabase) */}
      {cloudEnabled && savedProfiles.length > 0 && players.length > 0 && (
        <View style={styles.quickProfilesWrap}>
          <TouchableOpacity
            style={styles.quickProfilesBanner}
            onPress={() => openAddModal('existing')}
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            <View style={styles.quickProfilesLeft}>
              <SectorBadge type="sprint" size={22} bgColor={COLORS.cyan} />
              <View style={{ flex: 1 }}>
                <Text style={styles.quickProfilesEyebrow}>DÉJÀ INSCRIT DANS L'ÉTAPE ?</Text>
                <Text style={styles.quickProfilesSub}>
                  {savedProfiles.length} profil{savedProfiles.length > 1 ? 's' : ''} enregistré
                  {savedProfiles.length > 1 ? 's' : ''} avec photo prêt
                  {savedProfiles.length > 1 ? 's' : ''} à reprendre
                </Text>
              </View>
            </View>
            <Text style={styles.quickProfilesCta}>CHOISIR →</Text>
          </TouchableOpacity>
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
                Ajoute au moins 2 participants ou reprends un profil déjà inscrit avec sa photo.
              </Text>
              {cloudEnabled && savedProfiles.length > 0 && (
                <FlandersButton
                  label={`REPRENDRE UN PROFIL (${savedProfiles.length})`}
                  onPress={() => openAddModal('existing')}
                  bgColor={COLORS.cyan}
                  style={{ marginTop: 18, width: '100%' }}
                />
              )}
              <FlandersButton
                label="+  NOUVEAU COUREUR"
                onPress={() => openAddModal('new')}
                bgColor={COLORS.yellow}
                variant={cloudEnabled && savedProfiles.length > 0 ? 'outline' : 'solid'}
                style={{ marginTop: 10, width: '100%' }}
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
              const remoteProf = item.profileId ? savedProfilesById.get(item.profileId) : null;
              const verified = isProfileVerified(remoteProf);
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
                      <View style={styles.playerNameRow}>
                        <Text style={[styles.playerName, { flexShrink: 1 }]} numberOfLines={1}>
                          {item.name}
                        </Text>
                        {verified && (
                          <View style={styles.verifiedBadge}>
                            <Text style={styles.verifiedBadgeText}>✓ PROFIL VÉRIFIÉ</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.playerSub}>
                        DOSSARD #{dossard}
                        {verified
                          ? ' • PROTÉGÉ'
                          : item.profileId
                            ? ' • PROFIL SYNC'
                            : ' • ÉDITER'}
                      </Text>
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
          {cloudEnabled && savedProfiles.length > 0 && (
            <FlandersButton
              label={`PROFILS (${savedProfiles.length})`}
              onPress={() => openAddModal('existing')}
              variant="outline"
              bgColor={COLORS.cyan}
              style={styles.profilesBtn}
              textStyle={{ fontSize: 12, letterSpacing: 1 }}
            />
          )}
          <FlandersButton
            label="+  NOUVEAU"
            onPress={() => openAddModal('new')}
            disabled={!canAdd}
            variant="outline"
            bgColor={COLORS.yellow}
            style={styles.addBtn}
            textStyle={{ fontSize: 12, letterSpacing: 1 }}
          />
          <FlandersButton
            label="ÉTAPE  →"
            onPress={handleContinue}
            disabled={players.length < 2}
            bgColor={COLORS.yellow}
            style={styles.continueBtn}
          />
        </View>
      </View>

      {/* MODAL AJOUT / ÉDITION / PROFILS EXISTANTS */}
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
                <CobbleRibbon
                  color={modalMode === 'existing' ? COLORS.cyan : COLORS.yellow}
                  bgColor={COLORS.bgDeep}
                  rows={1}
                  cellSize={12}
                  width={460}
                />
                <View style={styles.modalBody}>
                  {/* SÉLECTEUR DE MODE (uniquement hors édition) */}
                  {!editingPlayerId && cloudEnabled && (
                    <View style={styles.modeTabs}>
                      <TouchableOpacity
                        style={[
                          styles.modeTab,
                          modalMode === 'existing' && styles.modeTabActiveCyan,
                        ]}
                        onPress={() => {
                          setModalMode('existing');
                          setModalNotice(null);
                        }}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: modalMode === 'existing' }}
                      >
                        <Text
                          style={[
                            styles.modeTabText,
                            modalMode === 'existing' && styles.modeTabTextActive,
                          ]}
                        >
                          DÉJÀ INSCRIT ({savedProfiles.length})
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.modeTab,
                          modalMode === 'new' && styles.modeTabActiveYellow,
                        ]}
                        onPress={() => {
                          setModalMode('new');
                          setModalNotice(null);
                        }}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: modalMode === 'new' }}
                      >
                        <Text
                          style={[
                            styles.modeTabText,
                            modalMode === 'new' && styles.modeTabTextActive,
                          ]}
                        >
                          + NOUVEAU PROFIL
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {modalMode === 'existing' && !editingPlayerId ? (
                    /* --- ONGLET PROFILS EXISTANTS --- */
                    <View>
                      <Text style={[styles.modalEyebrow, { color: COLORS.cyan }]}>
                        BASE DES COUREURS
                      </Text>
                      <Text style={styles.modalTitle}>REPRENDRE UN PROFIL</Text>

                      <TextInput
                        style={[styles.input, { marginBottom: 12 }]}
                        placeholder="Rechercher un coureur..."
                        placeholderTextColor={COLORS.textMuted}
                        value={profileSearch}
                        onChangeText={setProfileSearch}
                        autoCapitalize="none"
                      />

                      {modalNotice && (
                        <View style={styles.modalNoticeBox}>
                          <Text style={styles.modalNoticeText}>{modalNotice}</Text>
                        </View>
                      )}

                      {profilesLoading && savedProfiles.length === 0 ? (
                        <View style={styles.loadingBox}>
                          <ActivityIndicator color={COLORS.cyan} />
                          <Text style={styles.loadingText}>Chargement des profils...</Text>
                        </View>
                      ) : filteredSavedProfiles.length === 0 ? (
                        <View style={styles.emptyProfilesBox}>
                          <Text style={styles.emptyProfilesText}>
                            {savedProfiles.length === 0
                              ? 'Aucun coureur enregistré pour le moment.'
                              : 'Aucun profil ne correspond à cette recherche.'}
                          </Text>
                          <FlandersButton
                            label="+ CRÉER UN NOUVEAU PROFIL"
                            onPress={() => {
                              setNewPlayerName(profileSearch.trim());
                              setModalMode('new');
                            }}
                            bgColor={COLORS.yellow}
                            style={{ marginTop: 12, width: '100%' }}
                          />
                        </View>
                      ) : (
                        <ScrollView
                          style={styles.profilesListScroll}
                          contentContainerStyle={{ gap: 8, paddingBottom: 4 }}
                          nestedScrollEnabled={true}
                          showsVerticalScrollIndicator={true}
                        >
                          {filteredSavedProfiles.map((profile) => {
                            const selected = isProfileInStartlist(profile);
                            const verified = isProfileVerified(profile);
                            return (
                              <TouchableOpacity
                                key={profile.id}
                                style={[
                                  styles.profileRow,
                                  selected && styles.profileRowSelected,
                                ]}
                                onPress={() => toggleProfileInStartlist(profile)}
                                activeOpacity={0.8}
                                accessibilityRole="button"
                                accessibilityState={{ selected }}
                              >
                                {profile.avatar_url ? (
                                  <Image
                                    source={{ uri: profile.avatar_url }}
                                    style={styles.profileRowAvatar}
                                  />
                                ) : (
                                  <View style={styles.profileRowAvatarPlaceholder}>
                                    <Text style={styles.profileRowInitial}>
                                      {profile.name.charAt(0).toUpperCase()}
                                    </Text>
                                  </View>
                                )}
                                <View style={{ flex: 1 }}>
                                  <View style={styles.playerNameRow}>
                                    <Text style={[styles.profileRowName, { flexShrink: 1 }]} numberOfLines={1}>
                                      {profile.name}
                                    </Text>
                                    {verified && (
                                      <View style={styles.verifiedBadge}>
                                        <Text style={styles.verifiedBadgeText}>✓ PROFIL VÉRIFIÉ</Text>
                                      </View>
                                    )}
                                  </View>
                                  <Text style={styles.profileRowMeta}>
                                    {profile.avatar_url ? 'AVEC PHOTO' : 'SANS PHOTO'}
                                    {verified ? ' • PROTÉGÉ' : ''}
                                  </Text>
                                </View>
                                <View
                                  style={[
                                    styles.profilePickPill,
                                    selected
                                      ? styles.profilePickPillSelected
                                      : styles.profilePickPillIdle,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.profilePickPillText,
                                      selected && { color: COLORS.ink },
                                    ]}
                                  >
                                    {selected ? '✓ ENGAGÉ' : '+ AJOUTER'}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      )}

                      <View style={[styles.modalButtons, { marginTop: 16 }]}>
                        <FlandersButton
                          label={`TERMINÉ (${players.length}/${MAX_PLAYERS})`}
                          onPress={closeModal}
                          bgColor={COLORS.cyan}
                          style={{ flex: 1 }}
                        />
                      </View>
                    </View>
                  ) : (
                    /* --- ONGLET NOUVEAU PROFIL / ÉDITION --- */
                    <View>
                      <Text style={styles.modalEyebrow}>
                        {editingPlayerId ? 'ÉDITION DOSSARD' : 'NOUVEL ENGAGÉ'}
                      </Text>
                      <Text style={styles.modalTitle}>
                        {editingPlayerId ? 'MODIFIER LE COUREUR' : 'AJOUTER UN COUREUR'}
                      </Text>

                      <Text style={styles.inputLabel}>NOM / PSEUDO</Text>
                      <TextInput
                        style={[styles.input, isEditingProtectedProfile && { opacity: 0.6 }]}
                        placeholder="Ex: Michi_666"
                        placeholderTextColor={COLORS.textMuted}
                        value={newPlayerName}
                        onChangeText={(txt) => {
                          setNewPlayerName(txt);
                          setModalNotice(null);
                        }}
                        maxLength={MAX_NAME_LENGTH}
                        autoFocus={modalMode === 'new' && !isEditingProtectedProfile}
                        editable={!isEditingProtectedProfile && !isSavingProfile}
                        onSubmitEditing={handleSavePlayer}
                        returnKeyType="done"
                      />

                      {isEditingProtectedProfile && (
                        <View style={styles.protectedBanner}>
                          <Text style={styles.protectedBannerEyebrow}>✓ PROFIL VÉRIFIÉ PROTÉGÉ</Text>
                          <Text style={styles.protectedBannerText}>
                            Ce profil appartient à un coureur authentifié. Tu peux le garder sur la grille de départ, mais seul son propriétaire peut modifier son nom ou sa photo.
                          </Text>
                        </View>
                      )}

                      {/* DÉTECTION AUTOMATIQUE D'UN PROFIL EXISTANT */}
                      {matchedExistingProfile && (
                        <View style={styles.matchCard}>
                          <View style={styles.matchHeader}>
                            {matchedExistingProfile.avatar_url ? (
                              <Image
                                source={{ uri: matchedExistingProfile.avatar_url }}
                                style={styles.matchAvatar}
                              />
                            ) : (
                              <View style={styles.matchAvatarPlaceholder}>
                                <Text style={styles.matchInitial}>
                                  {matchedExistingProfile.name.charAt(0).toUpperCase()}
                                </Text>
                              </View>
                            )}
                            <View style={{ flex: 1 }}>
                              <Text style={styles.matchEyebrow}>
                                {isProfileVerified(matchedExistingProfile)
                                  ? '✓ PROFIL VÉRIFIÉ DÉJÀ INSCRIT'
                                  : 'PROFIL DÉJÀ INSCRIT'}
                              </Text>
                              <Text style={styles.matchName} numberOfLines={1}>
                                {matchedExistingProfile.name}
                              </Text>
                            </View>
                          </View>
                          <FlandersButton
                            label="REPRENDRE CE PROFIL  →"
                            onPress={() => handleUseExistingProfileFromNewTab(matchedExistingProfile)}
                            bgColor={COLORS.cyan}
                            style={{ paddingVertical: 10 }}
                            textStyle={{ fontSize: 12 }}
                          />
                        </View>
                      )}

                      {modalNotice && (
                        <View style={styles.modalNoticeBox}>
                          <Text style={styles.modalNoticeText}>{modalNotice}</Text>
                        </View>
                      )}

                      {/* PHOTO */}
                      <Text style={styles.inputLabel}>
                        PORTRAIT ({cloudEnabled ? 'OPTIONNEL • SAUVEGARDÉ POUR LES PROCHAINES ÉTAPES' : 'OPTIONNEL • STOCKÉ EN LOCAL'})
                      </Text>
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
                              style={[styles.photoBtn, isEditingProtectedProfile && { opacity: 0.45 }]}
                              onPress={pickPhoto}
                              disabled={isSavingProfile || isEditingProtectedProfile}
                              accessibilityRole="button"
                            >
                              <Text style={styles.photoBtnText}>CAMÉRA</Text>
                            </TouchableOpacity>
                          )}
                          <TouchableOpacity
                            style={[styles.photoBtn, isEditingProtectedProfile && { opacity: 0.45 }]}
                            onPress={pickFromGallery}
                            disabled={isSavingProfile || isEditingProtectedProfile}
                            accessibilityRole="button"
                          >
                            <Text style={styles.photoBtnText}>
                              {Platform.OS === 'web' && !isTouchWeb ? 'CHOISIR UNE PHOTO' : 'GALERIE'}
                            </Text>
                          </TouchableOpacity>
                          {newPlayerPhoto && !isEditingProtectedProfile && (
                            <TouchableOpacity
                              style={[styles.photoBtn, { borderColor: COLORS.red }]}
                              onPress={() => setNewPlayerPhoto(null)}
                              disabled={isSavingProfile}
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
                          disabled={isSavingProfile}
                          variant="ghost"
                          style={{ flex: 1 }}
                        />
                        <FlandersButton
                          label={
                            isSavingProfile
                              ? 'SAUVEGARDE...'
                              : editingPlayerId
                                ? 'ENREGISTRER'
                                : 'AJOUTER  →'
                          }
                          onPress={handleSavePlayer}
                          disabled={isSavingProfile || isEditingProtectedProfile}
                          bgColor={COLORS.yellow}
                          style={{ flex: 1.3 }}
                        />
                      </View>
                    </View>
                  )}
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
              Les {players.length} coureurs engagés seront retirés de la grille de départ (leurs profils enregistrés restent conservés).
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

  quickProfilesWrap: {
    width: '100%',
    maxWidth: LAYOUT.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  quickProfilesBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    paddingVertical: 10,
    paddingHorizontal: 12,
    ...SHAPES.tile,
  },
  quickProfilesLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  quickProfilesEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.cyan,
    fontSize: 9,
    letterSpacing: 1,
  },
  quickProfilesSub: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  quickProfilesCta: {
    fontFamily: FONTS.mono,
    color: COLORS.cyan,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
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
    maxWidth: 400,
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
    gap: 8,
  },
  profilesBtn: {
    flex: 0.9,
    paddingHorizontal: 10,
  },
  addBtn: {
    flex: 0.9,
    paddingHorizontal: 10,
  },
  continueBtn: {
    flex: 1.2,
    paddingHorizontal: 12,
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
    maxWidth: 450,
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

  modeTabs: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 18,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  modeTabActiveCyan: {
    backgroundColor: COLORS.cyan,
    borderColor: COLORS.cyan,
  },
  modeTabActiveYellow: {
    backgroundColor: COLORS.yellow,
    borderColor: COLORS.yellow,
  },
  modeTabText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.textSecondary,
    letterSpacing: 0.9,
  },
  modeTabTextActive: {
    color: COLORS.ink,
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
    marginBottom: 16,
  },
  inputLabel: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textSecondary,
    letterSpacing: 1.2,
    marginBottom: 6,
  },
  input: {
    fontFamily: FONTS.display,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 16,
    padding: 13,
    color: COLORS.white,
    backgroundColor: COLORS.bgDeep,
    ...SHAPES.tile,
  },

  matchCard: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1.5,
    borderColor: COLORS.cyan,
    padding: 12,
    gap: 10,
    marginBottom: 16,
    ...SHAPES.tile,
  },
  matchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  matchAvatar: {
    width: 40,
    height: 40,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    ...SHAPES.badge,
  },
  matchAvatarPlaceholder: {
    width: 40,
    height: 40,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.badge,
  },
  matchInitial: {
    fontFamily: FONTS.display,
    color: COLORS.cyan,
    fontWeight: '900',
    fontSize: 16,
  },
  matchEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.cyan,
    fontSize: 9,
    letterSpacing: 1,
  },
  matchName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '900',
    textTransform: 'uppercase',
    marginTop: 2,
  },

  modalNoticeBox: {
    backgroundColor: '#271408',
    borderWidth: 1,
    borderColor: COLORS.orange,
    padding: 10,
    marginBottom: 14,
    ...SHAPES.badge,
  },
  modalNoticeText: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 12,
    lineHeight: 17,
  },

  loadingBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  emptyProfilesBox: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    alignItems: 'center',
    ...SHAPES.tile,
  },
  emptyProfilesText: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
  profilesListScroll: {
    maxHeight: 280,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHAPES.tile,
  },
  profileRowSelected: {
    borderColor: COLORS.cyan,
    backgroundColor: '#0E1F24',
  },
  profileRowAvatar: {
    width: 38,
    height: 38,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    ...SHAPES.badge,
  },
  profileRowAvatarPlaceholder: {
    width: 38,
    height: 38,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.badge,
  },
  profileRowInitial: {
    fontFamily: FONTS.display,
    color: COLORS.cyan,
    fontWeight: '900',
    fontSize: 15,
  },
  profileRowName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  profileRowMeta: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    letterSpacing: 0.9,
    marginTop: 2,
  },
  profilePickPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    ...SHAPES.badge,
  },
  profilePickPillIdle: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
  },
  profilePickPillSelected: {
    backgroundColor: COLORS.cyan,
  },
  profilePickPillText: {
    fontFamily: FONTS.mono,
    color: COLORS.textPrimary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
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
  accountBannerWrap: {
    width: '100%',
    maxWidth: LAYOUT.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  accountBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 10,
    paddingHorizontal: 12,
    ...SHAPES.tile,
  },
  accountBannerVerified: {
    borderColor: COLORS.green,
    backgroundColor: '#0A1E13',
  },
  accountBannerPending: {
    borderColor: COLORS.cyan,
    backgroundColor: '#0C1E24',
  },
  accountBannerEyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 9,
    letterSpacing: 0.9,
  },
  accountBannerSub: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  quickAddMeBtn: {
    backgroundColor: COLORS.green,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...SHAPES.badge,
  },
  quickAddMeText: {
    fontFamily: FONTS.mono,
    color: COLORS.ink,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.7,
  },
  accountActionPill: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.bgDeep,
    paddingHorizontal: 10,
    paddingVertical: 6,
    ...SHAPES.badge,
  },
  accountActionPillText: {
    fontFamily: FONTS.mono,
    color: COLORS.yellow,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  playerNameRow: {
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
  protectedBanner: {
    backgroundColor: '#0A2416',
    borderWidth: 1,
    borderColor: COLORS.green,
    padding: 10,
    marginBottom: 14,
    gap: 3,
    ...SHAPES.badge,
  },
  protectedBannerEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.green,
    fontSize: 8,
    letterSpacing: 0.8,
  },
  protectedBannerText: {
    fontFamily: FONTS.display,
    color: COLORS.textPrimary,
    fontSize: 12,
    lineHeight: 17,
  },
});
