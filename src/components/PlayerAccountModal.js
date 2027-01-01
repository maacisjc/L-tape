// src/components/PlayerAccountModal.js
// Flanders-styled modal for optional passwordless player auth:
//   - Google OAuth (PKCE full redirect on Web, zero external scripts)
//   - 6-digit Email OTP fallback (for non-Google users & WebViews)
//   - 100% preserved Guest mode
//   - Link/claim unclaimed guest profile OR create a new verified profile (NEVER copies Google avatar_url)
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Image,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { usePlayerAuth } from '../context/PlayerAuthContext';
import {
  signInWithGoogleOAuth,
  sendEmailOtp,
  verifyEmailOtp,
  signOutPlayer,
  claimExistingProfile,
  createVerifiedProfile,
  unlinkOwnProfile,
} from '../utils/playerAuthService';
import { fetchProfiles, updateProfile } from '../utils/supabaseService';
import {
  extractOAuthSuggestedName,
  resolveProfileForAccount,
  getClaimableProfiles,
  normalizeOtpCode,
  isValidOtpCode,
  isValidEmail,
} from '../utils/playerAuthLogic';
import { MAX_NAME_LENGTH, sanitizePlayerName } from '../utils/security';
import { pickWebPortraitFile, sanitizePickedImageUri } from '../utils/imageSecurity';
import { COLORS, FONTS, SHAPES } from '../theme/flandersTheme';
import {
  CobbleRibbon,
  SectorBadge,
  MetaPill,
  FlandersButton,
} from './FlandersUI';

export default function PlayerAccountModal() {
  const {
    cloudEnabled,
    user,
    linkedProfile,
    setLinkedProfile,
    modalVisible,
    oauthError,
    setOauthError,
    closeAccountModal,
    notifyProfilesChanged,
  } = usePlayerAuth();

  // Auth / Login state
  const [email, setEmail] = useState('');
  const [otpStep, setOtpStep] = useState('email'); // 'email' | 'code'
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null); // { tone: 'error'|'success'|'info', text }

  // Linking state (signed in, no linked profile)
  const [profiles, setProfiles] = useState([]);
  const [profilesLoading, setProfilesLoading] = useState(false);
  const [linkTab, setLinkTab] = useState('create'); // 'create' | 'claim'
  const [claimSearch, setClaimSearch] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhotoUri, setNewPhotoUri] = useState(null);
  const [nameInitializedFor, setNameInitializedFor] = useState(null);

  // Edit linked profile state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhotoUri, setEditPhotoUri] = useState(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  const loadProfilesList = useCallback(async () => {
    if (!cloudEnabled) return;
    setProfilesLoading(true);
    const { profiles: loaded } = await fetchProfiles();
    setProfiles(loaded || []);
    setProfilesLoading(false);
  }, [cloudEnabled]);

  // Reset transient notices when modal opens
  useEffect(() => {
    if (!modalVisible) return;
    setStatusMsg(oauthError ? { tone: 'error', text: oauthError } : null);
    setConfirmUnlink(false);
    setEditing(false);

    if (user && !linkedProfile) {
      loadProfilesList();
      const suggested = extractOAuthSuggestedName(user);
      if (nameInitializedFor !== user.id) {
        setNewName(suggested);
        setNewPhotoUri(null);
        setNameInitializedFor(user.id);
      }
    }

    if (linkedProfile) {
      setEditName(linkedProfile.name);
      setEditPhotoUri(linkedProfile.avatar_url || null);
    }
  }, [modalVisible, user, linkedProfile, oauthError, loadProfilesList, nameInitializedFor]);

  useEffect(() => {
    if (!user) {
      setNameInitializedFor(null);
      setOtpStep('email');
      setOtpCode('');
      setEditing(false);
      setConfirmUnlink(false);
    }
  }, [user]);

  const accountResolution = useMemo(
    () => resolveProfileForAccount({ profiles, user }),
    [profiles, user]
  );

  const filteredClaimable = useMemo(
    () => getClaimableProfiles(profiles, claimSearch, accountResolution.suggestedName),
    [profiles, claimSearch, accountResolution.suggestedName]
  );

  // Pick portrait (local/camera only — NEVER Google avatar_url)
  const pickPortrait = async ({ capture = false, target = 'new' } = {}) => {
    const apply = (uri) => {
      if (target === 'edit') setEditPhotoUri(uri);
      else setNewPhotoUri(uri);
    };

    if (Platform.OS === 'web') {
      const { uri, error } = await pickWebPortraitFile({ capture });
      if (error) setStatusMsg({ tone: 'error', text: error });
      if (uri) apply(uri);
      return;
    }

    try {
      const perm = capture
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== 'granted') {
        setStatusMsg({
          tone: 'error',
          text: capture
            ? "Autorise l'accès à la caméra pour prendre un portrait."
            : "Autorise l'accès aux photos dans les réglages.",
        });
        return;
      }
      const res = capture
        ? await ImagePicker.launchCameraAsync({ quality: 0.6, allowsEditing: true, aspect: [1, 1] })
        : await ImagePicker.launchImageLibraryAsync({ quality: 0.6, allowsEditing: true, aspect: [1, 1] });
      if (!res.canceled) {
        const safeUri = await sanitizePickedImageUri(res.assets?.[0]?.uri);
        if (safeUri) apply(safeUri);
        else setStatusMsg({ tone: 'error', text: 'Format photo non valide.' });
      }
    } catch {
      setStatusMsg({ tone: 'error', text: 'Sélection photo indisponible.' });
    }
  };

  // --- AUTH ACTIONS ---
  const handleGoogleLogin = async () => {
    setGoogleBusy(true);
    setStatusMsg(null);
    setOauthError(null);
    const res = await signInWithGoogleOAuth();
    if (!res.ok) {
      setGoogleBusy(false);
      setStatusMsg({ tone: 'error', text: res.error });
    }
    // On success on Web, browser redirects to Google / Supabase Auth.
  };

  const handleSendOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      setStatusMsg({ tone: 'error', text: 'Entre une adresse email valide.' });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    const res = await sendEmailOtp(cleanEmail);
    setBusy(false);
    if (!res.ok) {
      setStatusMsg({ tone: 'error', text: res.error });
      return;
    }
    setEmail(res.email);
    setOtpCode('');
    setOtpStep('code');
    setStatusMsg({
      tone: 'success',
      text: `Code à 6 chiffres envoyé à ${res.email}. Pense à vérifier tes spams.`,
    });
  };

  const handleVerifyOtp = async () => {
    if (!isValidOtpCode(otpCode)) {
      setStatusMsg({ tone: 'error', text: 'Entre les 6 chiffres du code reçu.' });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    const res = await verifyEmailOtp(email, otpCode);
    setBusy(false);
    if (res.error || !res.user) {
      setStatusMsg({ tone: 'error', text: res.error || 'Code invalide.' });
      return;
    }
    setOtpCode('');
    setOtpStep('email');
    setStatusMsg({ tone: 'success', text: 'Connecté ! Lie maintenant ton profil coureur.' });
  };

  const handleSignOut = async () => {
    setBusy(true);
    setStatusMsg(null);
    await signOutPlayer();
    setBusy(false);
    setLinkedProfile(null);
    setConfirmUnlink(false);
    setEditing(false);
    notifyProfilesChanged();
    setStatusMsg({ tone: 'info', text: 'Tu es repassé en mode Invité.' });
  };

  // --- PROFILE LINKING ACTIONS ---
  const handleClaimProfile = async (profile) => {
    if (!user?.id || !profile?.id) return;
    setBusy(true);
    setStatusMsg(null);
    const res = await claimExistingProfile({ profileId: profile.id, userId: user.id });
    setBusy(false);
    if (res.error || !res.profile) {
      setStatusMsg({ tone: 'error', text: res.error || 'Impossible de revendiquer ce profil.' });
      loadProfilesList();
      return;
    }
    setLinkedProfile(res.profile);
    notifyProfilesChanged();
    setStatusMsg({
      tone: 'success',
      text: `Profil « ${res.profile.name} » vérifié et lié à ton compte !`,
    });
  };

  const handleCreateVerified = async () => {
    const cleaned = sanitizePlayerName(newName);
    if (!cleaned) {
      setStatusMsg({ tone: 'error', text: 'Entre un nom de coureur valide (1–24 car.).' });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    const res = await createVerifiedProfile({
      name: cleaned,
      photoUri: newPhotoUri,
      userId: user.id,
    });
    setBusy(false);
    if (res.conflict && res.existingProfile) {
      if (!res.existingProfile.user_id) {
        setLinkTab('claim');
        setClaimSearch(res.existingProfile.name);
        setStatusMsg({
          tone: 'info',
          text: `« ${res.existingProfile.name} » existe déjà et est libre. Clique sur « REVENDIQUER » ci-dessous.`,
        });
      } else {
        setStatusMsg({ tone: 'error', text: res.error });
      }
      return;
    }
    if (res.error || !res.profile) {
      setStatusMsg({ tone: 'error', text: res.error || 'Erreur lors de la création.' });
      return;
    }
    setLinkedProfile(res.profile);
    setNewPhotoUri(null);
    notifyProfilesChanged();
    setStatusMsg({
      tone: 'success',
      text: `Profil « ${res.profile.name} » créé et protégé !`,
    });
  };

  const handleSaveEdit = async () => {
    if (!linkedProfile) return;
    const cleaned = sanitizePlayerName(editName);
    if (!cleaned) {
      setStatusMsg({ tone: 'error', text: 'Nom de coureur invalide.' });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    const res = await updateProfile({
      profileId: linkedProfile.id,
      name: cleaned,
      photoUri: editPhotoUri,
    });
    setBusy(false);
    if (res.error || !res.profile) {
      setStatusMsg({ tone: 'error', text: res.error || 'Impossible de mettre à jour le profil.' });
      return;
    }
    setLinkedProfile(res.profile);
    setEditing(false);
    notifyProfilesChanged();
    setStatusMsg({ tone: 'success', text: 'Profil vérifié mis à jour.' });
  };

  const handleUnlink = async () => {
    if (!linkedProfile || !user?.id) return;
    setBusy(true);
    setStatusMsg(null);
    const res = await unlinkOwnProfile({ profileId: linkedProfile.id, userId: user.id });
    setBusy(false);
    if (!res.ok) {
      setStatusMsg({ tone: 'error', text: res.error || 'Impossible de dissocier.' });
      return;
    }
    setConfirmUnlink(false);
    setEditing(false);
    setLinkedProfile(null);
    notifyProfilesChanged();
    loadProfilesList();
    setStatusMsg({
      tone: 'info',
      text: 'Profil dissocié. Tu peux revendiquer un autre profil ou en créer un nouveau.',
    });
  };

  const isTouchWeb =
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

  const ribbonColor = linkedProfile
    ? COLORS.green
    : user
      ? COLORS.cyan
      : COLORS.yellow;

  return (
    <Modal
      animationType="fade"
      transparent
      visible={modalVisible}
      onRequestClose={closeAccountModal}
    >
      <View style={styles.overlay}>
        <KeyboardAvoidingView
          style={styles.keyboardWrap}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={styles.scrollCenter}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.card}>
              <CobbleRibbon
                color={ribbonColor}
                bgColor={COLORS.bgDeep}
                rows={1}
                cellSize={12}
                width={460}
              />

              <View style={styles.body}>
                {/* Header */}
                <View style={styles.headerRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.eyebrow, { color: ribbonColor }]}>
                      {linkedProfile
                        ? '✓ PROFIL VÉRIFIÉ'
                        : user
                          ? 'COMPTE CONNECTÉ'
                          : 'COMPTE COUREUR • OPTIONNEL'}
                    </Text>
                    <Text style={styles.title}>MON COMPTE COUREUR</Text>
                  </View>
                  <TouchableOpacity
                    onPress={closeAccountModal}
                    style={styles.closeBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Fermer"
                  >
                    <Text style={styles.closeBtnText}>✕</Text>
                  </TouchableOpacity>
                </View>

                {/* Status / Error banner */}
                {statusMsg ? (
                  <View
                    style={[
                      styles.statusBanner,
                      statusMsg.tone === 'error'
                        ? styles.statusError
                        : statusMsg.tone === 'success'
                          ? styles.statusSuccess
                          : styles.statusInfo,
                    ]}
                  >
                    <Text style={styles.statusText}>{statusMsg.text}</Text>
                  </View>
                ) : null}

                {!cloudEnabled ? (
                  <View style={styles.offlineBox}>
                    <Text style={styles.offlineText}>
                      Supabase n'est pas configuré sur cet environnement. Le mode Invité reste pleinement disponible en local.
                    </Text>
                    <FlandersButton
                      label="CONTINUER EN MODE INVITÉ"
                      onPress={closeAccountModal}
                      bgColor={COLORS.yellow}
                      style={{ marginTop: 12 }}
                    />
                  </View>
                ) : !user ? (
                  /* =========================================================
                   * VUE 1 : NON CONNECTÉ (GOOGLE OAUTH + EMAIL OTP + INVITÉ)
                   * ========================================================= */
                  <View style={{ gap: 12 }}>
                    <Text style={styles.desc}>
                      Connecte-toi sans mot de passe pour protéger ton nom et ta photo avec le badge{' '}
                      <Text style={{ color: COLORS.green, fontWeight: '800' }}>✓ PROFIL VÉRIFIÉ</Text>.
                      Aucune obligation : le mode Invité reste 100 % accessible.
                    </Text>

                    {/* OPTION 1 : GOOGLE OAUTH PKCE */}
                    {Platform.OS === 'web' && (
                      <FlandersButton
                        label={
                          googleBusy
                            ? 'REDIRECTION VERS GOOGLE...'
                            : 'CONTINUER AVEC GOOGLE  →'
                        }
                        onPress={handleGoogleLogin}
                        disabled={googleBusy || busy}
                        bgColor={COLORS.yellow}
                      />
                    )}

                    <View style={styles.dividerRow}>
                      <View style={styles.dividerLine} />
                      <Text style={styles.dividerLabel}>
                        {Platform.OS === 'web'
                          ? 'OU CODE PAR EMAIL (6 CHIFFRES)'
                          : 'CODE PAR EMAIL (6 CHIFFRES)'}
                      </Text>
                      <View style={styles.dividerLine} />
                    </View>

                    {/* OPTION 2 : EMAIL OTP 6 CHIFFRES */}
                    {otpStep === 'email' ? (
                      <View style={{ gap: 8 }}>
                        <Text style={styles.fieldLabel}>ADRESSE EMAIL</Text>
                        <TextInput
                          style={styles.input}
                          placeholder="coureur@exemple.com"
                          placeholderTextColor={COLORS.textMuted}
                          value={email}
                          onChangeText={setEmail}
                          keyboardType="email-address"
                          autoCapitalize="none"
                          autoCorrect={false}
                          onSubmitEditing={handleSendOtp}
                          editable={!busy && !googleBusy}
                        />
                        <FlandersButton
                          label={busy ? 'ENVOI EN COURS...' : 'ENVOYER LE CODE (6 CHIFFRES)'}
                          onPress={handleSendOtp}
                          disabled={busy || googleBusy || !email.trim()}
                          variant="outline"
                          bgColor={COLORS.cyan}
                        />
                      </View>
                    ) : (
                      <View style={{ gap: 8 }}>
                        <Text style={styles.fieldLabel}>
                          CODE À 6 CHIFFRES REÇU À {email.toUpperCase()}
                        </Text>
                        <TextInput
                          style={[styles.input, styles.otpInput]}
                          placeholder="123456"
                          placeholderTextColor={COLORS.textMuted}
                          value={otpCode}
                          onChangeText={(txt) => setOtpCode(normalizeOtpCode(txt))}
                          keyboardType="number-pad"
                          maxLength={6}
                          autoFocus
                          onSubmitEditing={handleVerifyOtp}
                          editable={!busy}
                        />
                        <FlandersButton
                          label={busy ? 'VÉRIFICATION...' : 'VÉRIFIER LE CODE  →'}
                          onPress={handleVerifyOtp}
                          disabled={busy || otpCode.length !== 6}
                          bgColor={COLORS.cyan}
                        />
                        <View style={styles.otpLinksRow}>
                          <TouchableOpacity onPress={handleSendOtp} disabled={busy}>
                            <Text style={styles.otpLink}>RENVOYER LE CODE</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => {
                              setOtpStep('email');
                              setOtpCode('');
                              setStatusMsg(null);
                            }}
                            disabled={busy}
                          >
                            <Text style={styles.otpLink}>CHANGER D'EMAIL</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}

                    <View style={styles.guestFooter}>
                      <FlandersButton
                        label="CONTINUER EN MODE INVITÉ"
                        onPress={closeAccountModal}
                        variant="ghost"
                      />
                    </View>
                  </View>
                ) : !linkedProfile ? (
                  /* =========================================================
                   * VUE 2 : CONNECTÉ SANS PROFIL LIÉ (CRÉER OU REVENDIQUER)
                   * ========================================================= */
                  <View style={{ gap: 12 }}>
                    <View style={styles.signedBanner}>
                      <SectorBadge type="sprint" size={20} bgColor={COLORS.cyan} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.signedEyebrow}>CONNECTÉ EN TANT QUE</Text>
                        <Text style={styles.signedEmail} numberOfLines={1}>
                          {user.email || 'Compte vérifié'}
                        </Text>
                      </View>
                      <TouchableOpacity onPress={handleSignOut} disabled={busy}>
                        <Text style={styles.signOutMini}>SORTIR</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Quick match suggestion */}
                    {accountResolution.matchingUnclaimedProfile && linkTab === 'create' && (
                      <View style={styles.matchBox}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.matchEyebrow}>PROFIL EXISTANT DÉTECTÉ</Text>
                          <Text style={styles.matchName}>
                            {accountResolution.matchingUnclaimedProfile.name}
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={styles.claimPill}
                          onPress={() =>
                            handleClaimProfile(accountResolution.matchingUnclaimedProfile)
                          }
                          disabled={busy}
                        >
                          <Text style={styles.claimPillText}>REVENDIQUER</Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    {/* Tabs */}
                    <View style={styles.tabsRow}>
                      <TouchableOpacity
                        style={[
                          styles.tabBtn,
                          linkTab === 'create' && {
                            backgroundColor: COLORS.yellow,
                            borderColor: COLORS.yellow,
                          },
                        ]}
                        onPress={() => setLinkTab('create')}
                      >
                        <Text
                          style={[
                            styles.tabText,
                            linkTab === 'create' && { color: COLORS.ink },
                          ]}
                        >
                          CRÉER MON PROFIL
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.tabBtn,
                          linkTab === 'claim' && {
                            backgroundColor: COLORS.cyan,
                            borderColor: COLORS.cyan,
                          },
                        ]}
                        onPress={() => setLinkTab('claim')}
                      >
                        <Text
                          style={[
                            styles.tabText,
                            linkTab === 'claim' && { color: COLORS.ink },
                          ]}
                        >
                          REVENDIQUER ({accountResolution.claimableProfiles.length})
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {linkTab === 'create' ? (
                      <View style={{ gap: 10 }}>
                        <Text style={styles.fieldLabel}>NOM / PSEUDO COUREUR</Text>
                        <TextInput
                          style={styles.input}
                          placeholder="Ex: Eddy"
                          placeholderTextColor={COLORS.textMuted}
                          value={newName}
                          onChangeText={setNewName}
                          maxLength={MAX_NAME_LENGTH}
                          editable={!busy}
                        />
                        <Text style={styles.hintText}>
                          Pour ta sécurité, ta photo Google n'est jamais importée automatiquement.
                          Tu peux ajouter un portrait dédié ci-dessous (optionnel).
                        </Text>

                        <View style={styles.photoRow}>
                          <View style={styles.photoPreview}>
                            {newPhotoUri ? (
                              <Image source={{ uri: newPhotoUri }} style={styles.photoImg} />
                            ) : (
                              <Text style={styles.photoInitial}>
                                {(newName.trim() || '?').charAt(0).toUpperCase()}
                              </Text>
                            )}
                          </View>
                          <View style={{ flex: 1, gap: 6 }}>
                            {(Platform.OS !== 'web' || isTouchWeb) && (
                              <TouchableOpacity
                                style={styles.photoBtn}
                                onPress={() => pickPortrait({ capture: true, target: 'new' })}
                                disabled={busy}
                              >
                                <Text style={styles.photoBtnText}>CAMÉRA</Text>
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity
                              style={styles.photoBtn}
                              onPress={() => pickPortrait({ capture: false, target: 'new' })}
                              disabled={busy}
                            >
                              <Text style={styles.photoBtnText}>
                                {Platform.OS === 'web' && !isTouchWeb
                                  ? 'CHOISIR UN PORTRAIT'
                                  : 'GALERIE'}
                              </Text>
                            </TouchableOpacity>
                            {newPhotoUri ? (
                              <TouchableOpacity
                                style={[styles.photoBtn, { borderColor: COLORS.red }]}
                                onPress={() => setNewPhotoUri(null)}
                                disabled={busy}
                              >
                                <Text style={[styles.photoBtnText, { color: COLORS.red }]}>
                                  ✕ RETIRER
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        </View>

                        <FlandersButton
                          label={busy ? 'CRÉATION...' : 'CRÉER MON PROFIL VÉRIFIÉ  →'}
                          onPress={handleCreateVerified}
                          disabled={busy || !newName.trim()}
                          bgColor={COLORS.yellow}
                        />
                      </View>
                    ) : (
                      <View style={{ gap: 10 }}>
                        <TextInput
                          style={styles.input}
                          placeholder="Rechercher un profil existant..."
                          placeholderTextColor={COLORS.textMuted}
                          value={claimSearch}
                          onChangeText={setClaimSearch}
                          autoCapitalize="none"
                        />

                        {profilesLoading ? (
                          <View style={styles.loadingRow}>
                            <ActivityIndicator color={COLORS.cyan} />
                            <Text style={styles.hintText}>Chargement des profils...</Text>
                          </View>
                        ) : filteredClaimable.length === 0 ? (
                          <View style={styles.emptyBox}>
                            <Text style={styles.hintText}>
                              Aucun profil invité disponible ne correspond à cette recherche.
                            </Text>
                          </View>
                        ) : (
                          <ScrollView style={styles.claimScroll} nestedScrollEnabled>
                            <View style={{ gap: 8 }}>
                              {filteredClaimable.map((prof) => (
                                <View key={prof.id} style={styles.claimRow}>
                                  {prof.avatar_url ? (
                                    <Image
                                      source={{ uri: prof.avatar_url }}
                                      style={styles.claimAvatar}
                                    />
                                  ) : (
                                    <View style={styles.claimAvatarPlaceholder}>
                                      <Text style={styles.claimInitial}>
                                        {prof.name.charAt(0).toUpperCase()}
                                      </Text>
                                    </View>
                                  )}
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.claimName} numberOfLines={1}>
                                      {prof.name}
                                    </Text>
                                    <Text style={styles.claimMeta}>PROFIL INVITÉ • #{prof.id}</Text>
                                  </View>
                                  <TouchableOpacity
                                    style={styles.claimPill}
                                    onPress={() => handleClaimProfile(prof)}
                                    disabled={busy}
                                  >
                                    <Text style={styles.claimPillText}>REVENDIQUER</Text>
                                  </TouchableOpacity>
                                </View>
                              ))}
                            </View>
                          </ScrollView>
                        )}
                      </View>
                    )}
                  </View>
                ) : (
                  /* =========================================================
                   * VUE 3 : CONNECTÉ AVEC PROFIL VÉRIFIÉ LIÉ
                   * ========================================================= */
                  <View style={{ gap: 12 }}>
                    <View style={styles.verifiedCard}>
                      {linkedProfile.avatar_url ? (
                        <Image
                          source={{ uri: linkedProfile.avatar_url }}
                          style={styles.verifiedAvatar}
                        />
                      ) : (
                        <View style={styles.verifiedAvatarPlaceholder}>
                          <Text style={styles.verifiedInitial}>
                            {linkedProfile.name.charAt(0).toUpperCase()}
                          </Text>
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <MetaPill text="✓ PROFIL VÉRIFIÉ" color={COLORS.green} />
                        <Text style={styles.verifiedName} numberOfLines={1}>
                          {linkedProfile.name}
                        </Text>
                        <Text style={styles.signedEmail} numberOfLines={1}>
                          {user.email || 'Compte vérifié'}
                        </Text>
                      </View>
                    </View>

                    {editing ? (
                      <View style={{ gap: 10 }}>
                        <Text style={styles.fieldLabel}>MODIFIER MON NOM</Text>
                        <TextInput
                          style={styles.input}
                          value={editName}
                          onChangeText={setEditName}
                          maxLength={MAX_NAME_LENGTH}
                          editable={!busy}
                        />
                        <View style={styles.photoRow}>
                          <View style={styles.photoPreview}>
                            {editPhotoUri ? (
                              <Image source={{ uri: editPhotoUri }} style={styles.photoImg} />
                            ) : (
                              <Text style={styles.photoInitial}>
                                {(editName.trim() || '?').charAt(0).toUpperCase()}
                              </Text>
                            )}
                          </View>
                          <View style={{ flex: 1, gap: 6 }}>
                            <TouchableOpacity
                              style={styles.photoBtn}
                              onPress={() => pickPortrait({ capture: false, target: 'edit' })}
                              disabled={busy}
                            >
                              <Text style={styles.photoBtnText}>CHANGER LE PORTRAIT</Text>
                            </TouchableOpacity>
                            {editPhotoUri ? (
                              <TouchableOpacity
                                style={[styles.photoBtn, { borderColor: COLORS.red }]}
                                onPress={() => setEditPhotoUri(null)}
                                disabled={busy}
                              >
                                <Text style={[styles.photoBtnText, { color: COLORS.red }]}>
                                  ✕ SUPPRIMER
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <FlandersButton
                            label="ANNULER"
                            onPress={() => {
                              setEditing(false);
                              setEditName(linkedProfile.name);
                              setEditPhotoUri(linkedProfile.avatar_url || null);
                            }}
                            variant="ghost"
                            style={{ flex: 1 }}
                          />
                          <FlandersButton
                            label={busy ? 'SAUVEGARDE...' : 'ENREGISTRER'}
                            onPress={handleSaveEdit}
                            disabled={busy}
                            bgColor={COLORS.yellow}
                            style={{ flex: 1.2 }}
                          />
                        </View>
                      </View>
                    ) : confirmUnlink ? (
                      <View style={styles.unlinkConfirmBox}>
                        <Text style={styles.unlinkTitle}>DISSOCIER CE PROFIL ?</Text>
                        <Text style={styles.hintText}>
                          « {linkedProfile.name} » redeviendra un profil invité non protégé et ton
                          historique restera conservé.
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                          <FlandersButton
                            label="ANNULER"
                            onPress={() => setConfirmUnlink(false)}
                            variant="ghost"
                            style={{ flex: 1 }}
                          />
                          <FlandersButton
                            label={busy ? '...' : 'CONFIRMER'}
                            onPress={handleUnlink}
                            disabled={busy}
                            bgColor={COLORS.red}
                            style={{ flex: 1 }}
                          />
                        </View>
                      </View>
                    ) : (
                      <View style={{ gap: 8 }}>
                        <FlandersButton
                          label="MODIFIER NOM / PORTRAIT"
                          onPress={() => {
                            setEditName(linkedProfile.name);
                            setEditPhotoUri(linkedProfile.avatar_url || null);
                            setEditing(true);
                          }}
                          variant="outline"
                          bgColor={COLORS.yellow}
                        />
                        <FlandersButton
                          label="DISSOCIER MON PROFIL"
                          onPress={() => setConfirmUnlink(true)}
                          variant="outline"
                          bgColor={COLORS.orange}
                        />
                        <FlandersButton
                          label={busy ? '...' : 'SE DÉCONNECTER'}
                          onPress={handleSignOut}
                          disabled={busy}
                          variant="ghost"
                        />
                      </View>
                    )}
                  </View>
                )}
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  keyboardWrap: {
    width: '100%',
    maxHeight: '100%',
  },
  scrollCenter: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
    ...SHAPES.cardLg,
  },
  body: {
    padding: 20,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  eyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 9,
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  title: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 21,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 36,
    height: 36,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.badge,
  },
  closeBtnText: {
    color: COLORS.textSecondary,
    fontSize: 15,
    fontWeight: '700',
  },
  desc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  statusBanner: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    ...SHAPES.badge,
  },
  statusError: {
    backgroundColor: '#2A080A',
    borderColor: COLORS.red,
  },
  statusSuccess: {
    backgroundColor: '#0A2416',
    borderColor: COLORS.green,
  },
  statusInfo: {
    backgroundColor: '#0C1E24',
    borderColor: COLORS.cyan,
  },
  statusText: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '700',
  },
  offlineBox: {
    paddingVertical: 8,
  },
  offlineText: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginVertical: 2,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.border,
  },
  dividerLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
  },
  fieldLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  input: {
    fontFamily: FONTS.display,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '700',
    paddingHorizontal: 13,
    paddingVertical: 11,
    ...SHAPES.tile,
  },
  otpInput: {
    fontFamily: FONTS.mono,
    fontSize: 22,
    letterSpacing: 8,
    textAlign: 'center',
  },
  otpLinksRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  otpLink: {
    fontFamily: FONTS.mono,
    color: COLORS.cyan,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  guestFooter: {
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  signedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: 10,
    ...SHAPES.tile,
  },
  signedEyebrow: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1,
  },
  signedEmail: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 11,
    marginTop: 1,
  },
  signOutMini: {
    fontFamily: FONTS.mono,
    color: COLORS.red,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  matchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#0E1F24',
    borderWidth: 1.5,
    borderColor: COLORS.cyan,
    padding: 10,
    ...SHAPES.tile,
  },
  matchEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.cyan,
    fontSize: 8,
    letterSpacing: 0.8,
  },
  matchName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '900',
    textTransform: 'uppercase',
    marginTop: 2,
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 8,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  tabText: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  hintText: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 11,
    lineHeight: 16,
  },
  photoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  photoPreview: {
    width: 64,
    height: 64,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    ...SHAPES.tile,
  },
  photoImg: {
    width: '100%',
    height: '100%',
  },
  photoInitial: {
    fontFamily: FONTS.display,
    color: COLORS.yellow,
    fontSize: 24,
    fontWeight: '900',
  },
  photoBtn: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  photoBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 18,
  },
  emptyBox: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    alignItems: 'center',
    ...SHAPES.tile,
  },
  claimScroll: {
    maxHeight: 220,
  },
  claimRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 9,
    ...SHAPES.tile,
  },
  claimAvatar: {
    width: 36,
    height: 36,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    ...SHAPES.badge,
  },
  claimAvatarPlaceholder: {
    width: 36,
    height: 36,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.badge,
  },
  claimInitial: {
    fontFamily: FONTS.display,
    color: COLORS.cyan,
    fontWeight: '900',
    fontSize: 14,
  },
  claimName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  claimMeta: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    marginTop: 1,
  },
  claimPill: {
    backgroundColor: COLORS.cyan,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...SHAPES.badge,
  },
  claimPillText: {
    fontFamily: FONTS.mono,
    color: COLORS.ink,
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.7,
  },
  verifiedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#0A1E13',
    borderWidth: 1.5,
    borderColor: COLORS.green,
    padding: 14,
    ...SHAPES.tile,
  },
  verifiedAvatar: {
    width: 56,
    height: 56,
    borderWidth: 1.5,
    borderColor: COLORS.green,
    ...SHAPES.tile,
  },
  verifiedAvatarPlaceholder: {
    width: 56,
    height: 56,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1.5,
    borderColor: COLORS.green,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.tile,
  },
  verifiedInitial: {
    fontFamily: FONTS.display,
    color: COLORS.green,
    fontSize: 22,
    fontWeight: '900',
  },
  verifiedName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 18,
    fontWeight: '900',
    textTransform: 'uppercase',
    marginTop: 5,
  },
  unlinkConfirmBox: {
    backgroundColor: '#24140B',
    borderWidth: 1,
    borderColor: COLORS.orange,
    padding: 14,
    gap: 6,
    ...SHAPES.tile,
  },
  unlinkTitle: {
    fontFamily: FONTS.display,
    color: COLORS.orange,
    fontSize: 14,
    fontWeight: '900',
  },
});
