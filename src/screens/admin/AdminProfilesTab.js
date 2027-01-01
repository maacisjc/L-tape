// src/screens/admin/AdminProfilesTab.js
import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  Image,
  Platform,
  ScrollView,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { pickWebPortraitFile, sanitizePickedImageUri } from '../../utils/imageSecurity';
import { aggregateLeaderboard } from '../../utils/scoreboardLogic';
import { isProfileVerified } from '../../utils/playerAuthLogic';
import {
  adminCreateProfile,
  adminUpdateProfile,
  adminDeleteProfile,
  adminMergeProfiles,
  findDuplicateProfileHints,
} from '../../utils/adminService';
import { COLORS, FONTS, SHAPES } from '../../theme/flandersTheme';
import { FlandersButton, MetaPill } from '../../components/FlandersUI';

export default function AdminProfilesTab({
  profiles = [],
  races = [],
  onRefresh,
  onNotify,
}) {
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  // Create / Edit Profile Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState(null);
  const [nameInput, setNameInput] = useState('');
  const [photoUri, setPhotoUri] = useState(null);
  const [clearAvatar, setClearAvatar] = useState(false);

  // Merge Modal
  const [mergeSource, setMergeSource] = useState(null);
  const [mergeTargetId, setMergeTargetId] = useState(null);

  // Delete Confirm Modal
  const [deleteTarget, setDeleteTarget] = useState(null);

  const statsByProfileId = useMemo(() => {
    const board = aggregateLeaderboard(races, profiles, 'all');
    const map = new Map();
    for (const entry of board) {
      if (entry.profileId) map.set(entry.profileId, entry);
    }
    return map;
  }, [races, profiles]);

  const duplicateHints = useMemo(() => findDuplicateProfileHints(profiles), [profiles]);

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(
      (p) => p.name.toLowerCase().includes(q) || String(p.id).includes(q)
    );
  }, [profiles, search]);

  const openCreate = () => {
    setEditingProfile(null);
    setNameInput('');
    setPhotoUri(null);
    setClearAvatar(false);
    setModalOpen(true);
  };

  const openEdit = (prof) => {
    setEditingProfile(prof);
    setNameInput(prof.name);
    setPhotoUri(prof.avatar_url || null);
    setClearAvatar(false);
    setModalOpen(true);
  };

  const handlePickPhoto = async () => {
    if (Platform.OS === 'web') {
      const { uri, error } = await pickWebPortraitFile({ capture: false });
      if (error) onNotify?.(error, 'error');
      if (uri) {
        setPhotoUri(uri);
        setClearAvatar(false);
      }
      return;
    }
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        onNotify?.("Autorise l'accès à la galerie.", 'error');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        quality: 0.6,
        allowsEditing: true,
        aspect: [1, 1],
      });
      if (!res.canceled) {
        const safe = await sanitizePickedImageUri(res.assets?.[0]?.uri);
        if (safe) {
          setPhotoUri(safe);
          setClearAvatar(false);
        }
      }
    } catch {
      onNotify?.('Galerie indisponible.', 'error');
    }
  };

  const handleSaveProfile = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      onNotify?.('Entre un nom de coureur.', 'error');
      return;
    }
    setSaving(true);
    let res;
    if (editingProfile) {
      res = await adminUpdateProfile({
        profileId: editingProfile.id,
        name: trimmed,
        photoUri,
        clearAvatar,
        previousAvatarUrl: editingProfile.avatar_url || null,
      });
    } else {
      res = await adminCreateProfile({ name: trimmed, photoUri });
    }
    setSaving(false);
    if (res.error) onNotify?.(res.error, 'error');
    else {
      setModalOpen(false);
      onNotify?.(editingProfile ? 'Profil mis à jour.' : 'Profil créé.', 'success');
      onRefresh?.();
    }
  };

  const handleConfirmMerge = async () => {
    if (!mergeSource || !mergeTargetId) return;
    setSaving(true);
    const res = await adminMergeProfiles(mergeSource.id, mergeTargetId);
    setSaving(false);
    if (res.error) onNotify?.(res.error, 'error');
    else {
      setMergeSource(null);
      setMergeTargetId(null);
      onNotify?.(`Profils fusionnés (${res.movedCount} résultats transférés).`, 'success');
      onRefresh?.();
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    const res = await adminDeleteProfile(deleteTarget.id, deleteTarget.avatar_url);
    setSaving(false);
    if (res.error) onNotify?.(res.error, 'error');
    else {
      setDeleteTarget(null);
      onNotify?.('Profil supprimé.', 'success');
      onRefresh?.();
    }
  };

  return (
    <View style={{ gap: 12 }}>
      {/* Barre recherche + création */}
      <View style={styles.topRow}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Rechercher un coureur..."
          placeholderTextColor={COLORS.textMuted}
          style={[styles.searchInput, { flex: 1 }]}
        />
        <FlandersButton
          label="+ NOUVEAU PROFIL"
          onPress={openCreate}
          bgColor={COLORS.yellow}
          style={{ paddingVertical: 10, paddingHorizontal: 14, minHeight: 40 }}
          textStyle={{ fontSize: 11, letterSpacing: 1 }}
        />
      </View>

      {/* Alertes doublons potentiels */}
      {duplicateHints.length > 0 && (
        <View style={styles.dupBox}>
          <Text style={styles.dupEyebrow}>⚠ DOUBLONS POTENTIELS DÉTECTÉS ({duplicateHints.length})</Text>
          {duplicateHints.slice(0, 4).map(([a, b]) => (
            <View key={`${a.id}-${b.id}`} style={styles.dupRow}>
              <Text style={styles.dupText}>
                {a.name} (#{a.id}) ↔ {b.name} (#{b.id})
              </Text>
              <TouchableOpacity
                style={styles.dupBtn}
                onPress={() => {
                  setMergeSource(b);
                  setMergeTargetId(a.id);
                }}
              >
                <Text style={styles.dupBtnText}>⇄ FUSIONNER</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      {/* Liste des profils */}
      <Text style={styles.sectionLabel}>
        PROFILS COUREURS ({filteredProfiles.length})
      </Text>

      {filteredProfiles.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>AUCUN PROFIL TROUVÉ</Text>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          {filteredProfiles.map((prof) => {
            const st = statsByProfileId.get(prof.id);
            return (
              <View key={prof.id} style={styles.profileCard}>
                {prof.avatar_url ? (
                  <Image source={{ uri: prof.avatar_url }} style={styles.avatar} />
                ) : (
                  <View style={styles.avatarPlaceholder}>
                    <Text style={styles.avatarInitial}>
                      {prof.name.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                )}

                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <Text style={styles.profileName} numberOfLines={1}>
                      {prof.name}
                    </Text>
                    <MetaPill text={`#${prof.id}`} color={COLORS.textMuted} />
                    {isProfileVerified(prof) && (
                      <MetaPill text="✓ VÉRIFIÉ" color={COLORS.green} />
                    )}
                  </View>
                  <Text style={styles.profileStats}>
                    {st
                      ? `${st.points} PTS • ${st.wins}V • ${st.racesPlayed} COURSE${st.racesPlayed > 1 ? 'S' : ''}`
                      : 'Aucune course enregistrée'}
                  </Text>
                </View>

                <View style={styles.profileActions}>
                  <TouchableOpacity style={styles.actionBtn} onPress={() => openEdit(prof)}>
                    <Text style={[styles.actionBtnText, { color: COLORS.yellow }]}>✎</Text>
                  </TouchableOpacity>
                  {profiles.length > 1 && (
                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={() => {
                        setMergeSource(prof);
                        const firstOther = profiles.find((p) => p.id !== prof.id);
                        setMergeTargetId(firstOther?.id || null);
                      }}
                    >
                      <Text style={[styles.actionBtnText, { color: COLORS.cyan }]}>⇄</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => setDeleteTarget(prof)}
                  >
                    <Text style={[styles.actionBtnText, { color: COLORS.red }]}>🗑</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* MODAL CRÉER / MODIFIER PROFIL */}
      <Modal visible={modalOpen} transparent animationType="fade" onRequestClose={() => setModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalEyebrow}>
              {editingProfile ? `PROFIL #${editingProfile.id}` : 'NOUVEAU COUREUR'}
            </Text>
            <Text style={styles.modalTitle}>
              {editingProfile ? 'MODIFIER LE PROFIL' : 'CRÉER UN PROFIL'}
            </Text>

            <View style={styles.avatarEditRow}>
              {photoUri && !clearAvatar ? (
                <Image source={{ uri: photoUri }} style={styles.modalAvatar} />
              ) : (
                <View style={styles.modalAvatarPlaceholder}>
                  <Text style={styles.modalAvatarInitial}>
                    {(nameInput || '?').charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
              <View style={{ flex: 1, gap: 6 }}>
                <TouchableOpacity style={styles.photoBtn} onPress={handlePickPhoto}>
                  <Text style={styles.photoBtnText}>📷 CHOISIR UNE PHOTO</Text>
                </TouchableOpacity>
                {photoUri && !clearAvatar ? (
                  <TouchableOpacity
                    style={[styles.photoBtn, { borderColor: COLORS.red }]}
                    onPress={() => {
                      setPhotoUri(null);
                      setClearAvatar(true);
                    }}
                  >
                    <Text style={[styles.photoBtnText, { color: COLORS.red }]}>
                      SUPPRIMER LA PHOTO
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            <Text style={styles.fieldLabel}>NOM DU COUREUR</Text>
            <TextInput
              value={nameInput}
              onChangeText={setNameInput}
              placeholder="Ex: Eddy Merckx"
              placeholderTextColor={COLORS.textMuted}
              maxLength={24}
              style={styles.input}
            />

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <FlandersButton label="ANNULER" variant="ghost" onPress={() => setModalOpen(false)} style={{ flex: 1 }} />
              <FlandersButton
                label={saving ? '...' : 'ENREGISTRER'}
                bgColor={COLORS.yellow}
                disabled={saving}
                onPress={handleSaveProfile}
                style={{ flex: 1.2 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL FUSION DE PROFILS */}
      <Modal visible={Boolean(mergeSource)} transparent animationType="fade" onRequestClose={() => setMergeSource(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={[styles.modalEyebrow, { color: COLORS.cyan }]}>FUSION DE DOUBLONS</Text>
            <Text style={styles.modalTitle}>FUSIONNER {mergeSource?.name}</Text>
            <Text style={styles.modalDesc}>
              Tous les résultats de « {mergeSource?.name} » seront transférés vers le profil cible ci-dessous, puis « {mergeSource?.name} » sera supprimé.
            </Text>

            <Text style={styles.fieldLabel}>PROFIL CIBLE À CONSERVER</Text>
            <ScrollView style={{ maxHeight: 200, marginBottom: 14 }}>
              <View style={{ gap: 6 }}>
                {profiles
                  .filter((p) => p.id !== mergeSource?.id)
                  .map((p) => {
                    const sel = p.id === mergeTargetId;
                    return (
                      <TouchableOpacity
                        key={p.id}
                        style={[
                          styles.mergeOption,
                          sel && { borderColor: COLORS.cyan, backgroundColor: COLORS.surfaceElevated },
                        ]}
                        onPress={() => setMergeTargetId(p.id)}
                      >
                        <Text style={styles.mergeOptionText}>
                          {sel ? '● ' : '○ '}
                          {p.name} (#{p.id})
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
              </View>
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <FlandersButton label="ANNULER" variant="ghost" onPress={() => setMergeSource(null)} style={{ flex: 1 }} />
              <FlandersButton
                label={saving ? '...' : 'FUSIONNER'}
                bgColor={COLORS.cyan}
                disabled={saving || !mergeTargetId}
                onPress={handleConfirmMerge}
                style={{ flex: 1.2 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL SUPPRESSION PROFIL */}
      <Modal visible={Boolean(deleteTarget)} transparent animationType="fade" onRequestClose={() => setDeleteTarget(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={[styles.modalEyebrow, { color: COLORS.red }]}>SUPPRESSION PROFIL</Text>
            <Text style={styles.modalTitle}>SUPPRIMER {deleteTarget?.name} ?</Text>
            <Text style={styles.modalDesc}>
              Le profil et son avatar seront supprimés. Les lignes d'historique de ses courses passées resteront visibles avec son nom.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <FlandersButton label="ANNULER" variant="ghost" onPress={() => setDeleteTarget(null)} style={{ flex: 1 }} />
              <FlandersButton
                label={saving ? '...' : 'SUPPRIMER'}
                bgColor={COLORS.red}
                disabled={saving}
                onPress={handleConfirmDelete}
                style={{ flex: 1.2 }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  searchInput: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    color: COLORS.white,
    fontFamily: FONTS.display,
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minWidth: 200,
    ...SHAPES.badge,
  },
  dupBox: {
    backgroundColor: '#241B08',
    borderWidth: 1,
    borderColor: COLORS.orange,
    padding: 12,
    gap: 8,
    ...SHAPES.tile,
  },
  dupEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.orange,
    fontSize: 9,
    letterSpacing: 1,
  },
  dupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  dupText: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  dupBtn: {
    backgroundColor: COLORS.orange,
    paddingHorizontal: 10,
    paddingVertical: 5,
    ...SHAPES.badge,
  },
  dupBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.ink,
    fontSize: 10,
    fontWeight: '800',
  },
  sectionLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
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
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '800',
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    ...SHAPES.tile,
  },
  avatar: {
    width: 40,
    height: 40,
    ...SHAPES.badge,
  },
  avatarPlaceholder: {
    width: 40,
    height: 40,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.badge,
  },
  avatarInitial: {
    fontFamily: FONTS.display,
    color: COLORS.yellow,
    fontSize: 16,
    fontWeight: '900',
  },
  profileName: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  profileStats: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    marginTop: 2,
  },
  profileActions: {
    flexDirection: 'row',
    gap: 6,
  },
  actionBtn: {
    width: 32,
    height: 32,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 3,
  },
  actionBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.88)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalBox: {
    width: '100%',
    maxWidth: 420,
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
    marginBottom: 10,
  },
  modalDesc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 14,
  },
  avatarEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  modalAvatar: {
    width: 64,
    height: 64,
    ...SHAPES.tile,
  },
  modalAvatarPlaceholder: {
    width: 64,
    height: 64,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHAPES.tile,
  },
  modalAvatarInitial: {
    fontFamily: FONTS.display,
    color: COLORS.yellow,
    fontSize: 24,
    fontWeight: '900',
  },
  photoBtn: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.bgDeep,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  photoBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '800',
  },
  fieldLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 5,
  },
  input: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    color: COLORS.white,
    fontFamily: FONTS.display,
    fontSize: 14,
    paddingHorizontal: 11,
    paddingVertical: 10,
    ...SHAPES.badge,
  },
  mergeOption: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    ...SHAPES.badge,
  },
  mergeOptionText: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '800',
  },
});
