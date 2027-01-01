// src/screens/admin/AdminSettingsTab.js
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
} from 'react-native';
import { STAGES_LIST } from '../../data/StagesData';
import { normalizeGameSettings } from '../../utils/gameConfig';
import {
  adminUpdateGameSettings,
  adminRecalculateAllPoints,
} from '../../utils/adminService';
import { COLORS, FONTS, SHAPES, getInkForColor } from '../../theme/flandersTheme';
import { FlandersButton, SectorBadge } from '../../components/FlandersUI';

const BANNER_COLORS = [
  { hex: '#F7E300', label: 'JAUNE' },
  { hex: '#62D4E3', label: 'CYAN' },
  { hex: '#E30613', label: 'ROUGE' },
  { hex: '#EE6C1E', label: 'ORANGE' },
  { hex: '#2ED573', label: 'VERT' },
];

const MULTIPLIER_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const DIFFICULTY_OPTIONS = ['Facile', 'Moyen', 'Difficile', 'Extrême'];

export default function AdminSettingsTab({
  gameSettings,
  onSettingsUpdated,
  onRefresh,
  onNotify,
}) {
  const [draft, setDraft] = useState(() => normalizeGameSettings(gameSettings));
  const [saving, setSaving] = useState(false);
  const [recalcModalOpen, setRecalcModalOpen] = useState(false);
  const [recalculating, setRecalculating] = useState(false);

  useEffect(() => {
    setDraft(normalizeGameSettings(gameSettings));
  }, [gameSettings]);

  const updatePoint = (key, val) => {
    const cleanNum = val === '' ? 0 : Math.max(0, Math.min(100, parseInt(val, 10) || 0));
    setDraft((curr) => ({
      ...curr,
      points_by_rank: {
        ...curr.points_by_rank,
        [key]: cleanNum,
      },
    }));
  };

  const updateStageOverride = (stageId, patch) => {
    setDraft((curr) => ({
      ...curr,
      stage_overrides: {
        ...curr.stage_overrides,
        [stageId]: {
          ...(curr.stage_overrides?.[stageId] || {}),
          ...patch,
        },
      },
    }));
  };

  const resetStageOverride = (stageId) => {
    setDraft((curr) => {
      const next = { ...(curr.stage_overrides || {}) };
      delete next[stageId];
      return { ...curr, stage_overrides: next };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    const res = await adminUpdateGameSettings(draft);
    setSaving(false);
    if (res.error) {
      onNotify?.(res.error, 'error');
    } else {
      onSettingsUpdated?.(res.settings);
      onNotify?.('Configuration enregistrée et diffusée en direct !', 'success');
      onRefresh?.();
    }
  };

  const handleRecalculatePoints = async () => {
    setRecalculating(true);
    const saveRes = await adminUpdateGameSettings(draft);
    if (saveRes.error) {
      setRecalculating(false);
      setRecalcModalOpen(false);
      onNotify?.(saveRes.error, 'error');
      return;
    }
    const res = await adminRecalculateAllPoints(saveRes.settings.points_by_rank);
    setRecalculating(false);
    setRecalcModalOpen(false);
    if (res.error) {
      onNotify?.(res.error, 'error');
    } else {
      onSettingsUpdated?.(saveRes.settings);
      onNotify?.(
        `Barème appliqué : ${res.updatedCount} résultat${res.updatedCount > 1 ? 's' : ''} recalculé${res.updatedCount > 1 ? 's' : ''}.`,
        'success'
      );
      onRefresh?.();
    }
  };

  const bannerInk = getInkForColor(draft.global_banner_color);

  return (
    <View style={{ gap: 16 }}>
      {/* SECTION 1: BANNIÈRE ANNONCE GLOBALE */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionEyebrow}>DIFFUSION GLOBALE</Text>
            <Text style={styles.sectionTitle}>BANNIÈRE D'ANNONCE</Text>
          </View>
          <TouchableOpacity
            style={[
              styles.togglePill,
              draft.global_banner_active
                ? { backgroundColor: COLORS.green, borderColor: COLORS.green }
                : { borderColor: COLORS.borderStrong },
            ]}
            onPress={() =>
              setDraft((c) => ({ ...c, global_banner_active: !c.global_banner_active }))
            }
          >
            <Text
              style={[
                styles.togglePillText,
                { color: draft.global_banner_active ? COLORS.ink : COLORS.textSecondary },
              ]}
            >
              {draft.global_banner_active ? '● ACTIVE' : '○ INACTIVE'}
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.fieldLabel}>MESSAGE AFFICHÉ SUR L'ACCUEIL EN TEMPS RÉEL</Text>
        <TextInput
          value={draft.global_banner_text}
          onChangeText={(v) => setDraft((c) => ({ ...c, global_banner_text: v }))}
          placeholder="Ex: GRANDE FINALE CE SOIR À 21H • POINTS X2 !"
          placeholderTextColor={COLORS.textMuted}
          maxLength={200}
          style={styles.input}
        />

        <Text style={styles.fieldLabel}>COULEUR DE LA BANNIÈRE</Text>
        <View style={styles.chipRow}>
          {BANNER_COLORS.map((bc) => {
            const active = draft.global_banner_color.toUpperCase() === bc.hex.toUpperCase();
            return (
              <TouchableOpacity
                key={bc.hex}
                style={[
                  styles.colorSwatch,
                  { backgroundColor: bc.hex, opacity: active ? 1 : 0.45 },
                  active && { borderWidth: 2, borderColor: COLORS.white },
                ]}
                onPress={() => setDraft((c) => ({ ...c, global_banner_color: bc.hex }))}
              >
                <Text style={[styles.colorSwatchText, { color: getInkForColor(bc.hex) }]}>
                  {bc.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {Boolean(draft.global_banner_text.trim()) && (
          <View style={[styles.previewBanner, { backgroundColor: draft.global_banner_color }]}>
            <SectorBadge
              type="bolt"
              size={18}
              bgColor={bannerInk === COLORS.white ? 'rgba(0,0,0,0.28)' : COLORS.ink}
              inkColor={draft.global_banner_color}
            />
            <Text style={[styles.previewBannerText, { color: bannerInk }]}>
              {draft.global_banner_text}
            </Text>
          </View>
        )}
      </View>

      {/* SECTION 2: MODE MAINTENANCE */}
      <View style={[styles.sectionCard, draft.maintenance_mode && { borderColor: COLORS.red }]}>
        <View style={styles.sectionHeader}>
          <View>
            <Text style={[styles.sectionEyebrow, { color: COLORS.red }]}>SÉCURITÉ DÉPARTS</Text>
            <Text style={styles.sectionTitle}>MODE PAUSE / MAINTENANCE</Text>
          </View>
          <TouchableOpacity
            style={[
              styles.togglePill,
              draft.maintenance_mode
                ? { backgroundColor: COLORS.red, borderColor: COLORS.red }
                : { borderColor: COLORS.borderStrong },
            ]}
            onPress={() => setDraft((c) => ({ ...c, maintenance_mode: !c.maintenance_mode }))}
          >
            <Text
              style={[
                styles.togglePillText,
                { color: draft.maintenance_mode ? COLORS.white : COLORS.textSecondary },
              ]}
            >
              {draft.maintenance_mode ? '⛔ DÉPARTS BLOQUÉS' : '✓ JEU OUVERT'}
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.fieldLabel}>MESSAGE DE MAINTENANCE</Text>
        <TextInput
          value={draft.maintenance_message}
          onChangeText={(v) => setDraft((c) => ({ ...c, maintenance_message: v }))}
          placeholder="Les départs sont temporairement suspendus par la Direction de Course."
          placeholderTextColor={COLORS.textMuted}
          maxLength={240}
          style={styles.input}
        />
      </View>

      {/* SECTION 3: BARÈME DE POINTS & PIF PAF */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionEyebrow}>RÈGLEMENT OFFICIEL</Text>
        <Text style={styles.sectionTitle}>BARÈME DE POINTS & PIF PAF</Text>

        <View style={styles.pointsGrid}>
          {[
            { key: '1', label: '1ER' },
            { key: '2', label: '2E' },
            { key: '3', label: '3E' },
            { key: '4', label: '4E' },
            { key: '5', label: '5E' },
            { key: 'default', label: '6E+' },
          ].map((item) => (
            <View key={item.key} style={styles.pointCell}>
              <Text style={styles.pointLabel}>{item.label}</Text>
              <TextInput
                value={String(draft.points_by_rank?.[item.key] ?? 0)}
                onChangeText={(v) => updatePoint(item.key, v)}
                keyboardType="numeric"
                style={styles.pointInput}
              />
            </View>
          ))}
        </View>

        <View style={{ marginTop: 10 }}>
          <Text style={styles.fieldLabel}>DURÉE DU CHRONO PIF PAF FINAL (MINUTES)</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              value={String(Math.round((draft.pif_paf_duration || 600) / 60))}
              onChangeText={(v) => {
                const mins = Math.max(1, Math.min(60, parseInt(v, 10) || 10));
                setDraft((c) => ({ ...c, pif_paf_duration: mins * 60 }));
              }}
              keyboardType="numeric"
              style={[styles.input, { width: 90, textAlign: 'center', marginBottom: 0 }]}
            />
            <Text style={styles.helperText}>
              Soit {draft.pif_paf_duration} secondes (par défaut 10 min)
            </Text>
          </View>
        </View>

        <View
          style={{
            marginTop: 12,
            paddingTop: 12,
            borderTopWidth: 1,
            borderTopColor: COLORS.border,
            gap: 6,
          }}
        >
          <View style={styles.sectionHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>ACTIVER LES RAVITOS (MINI-JEUX)</Text>
              <Text style={styles.helperText}>
                En pause par défaut en attendant une future refonte avec impact mécanique.
              </Text>
            </View>
            <TouchableOpacity
              style={[
                styles.togglePill,
                draft.ravito_enabled
                  ? { backgroundColor: COLORS.green, borderColor: COLORS.green }
                  : { borderColor: COLORS.borderStrong },
              ]}
              onPress={() => setDraft((c) => ({ ...c, ravito_enabled: !c.ravito_enabled }))}
              accessibilityRole="switch"
              accessibilityState={{ checked: Boolean(draft.ravito_enabled) }}
            >
              <Text
                style={[
                  styles.togglePillText,
                  { color: draft.ravito_enabled ? COLORS.ink : COLORS.textSecondary },
                ]}
              >
                {draft.ravito_enabled ? '● ACTIFS' : '○ EN PAUSE'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <TouchableOpacity
          style={styles.recalcBtn}
          onPress={() => setRecalcModalOpen(true)}
        >
          <Text style={styles.recalcBtnText}>
            ↻ APPLIQUER CE BARÈME AUX COURSES PASSÉES
          </Text>
        </TouchableOpacity>
      </View>

      {/* SECTION 4: PERSONNALISATION DES ÉTAPES */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionEyebrow}>PARCOURS CLASSIQUES</Text>
        <Text style={styles.sectionTitle}>PARAMÈTRES DES 4 ÉTAPES</Text>

        <View style={{ gap: 10, marginTop: 8 }}>
          {STAGES_LIST.map((st) => {
            const ov = draft.stage_overrides?.[st.id] || {};
            const isEnabled = ov.enabled !== false;
            const mult = ov.timerMultiplier ?? 1;
            const diff = ov.difficulty || st.difficulty;

            return (
              <View key={st.id} style={styles.stageRowCard}>
                <View style={styles.stageRowHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    <View style={[styles.stageDot, { backgroundColor: st.color }]} />
                    <Text style={styles.stageRowTitle}>{ov.title || st.name}</Text>
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.miniToggle,
                      isEnabled
                        ? { borderColor: COLORS.green, backgroundColor: '#0E2417' }
                        : { borderColor: COLORS.red, backgroundColor: '#240B0E' },
                    ]}
                    onPress={() => updateStageOverride(st.id, { enabled: !isEnabled })}
                  >
                    <Text
                      style={[
                        styles.miniToggleText,
                        { color: isEnabled ? COLORS.green : COLORS.red },
                      ]}
                    >
                      {isEnabled ? 'ACTIVE' : 'MASQUÉE'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.fieldLabel}>TITRE PERSONNALISÉ</Text>
                <TextInput
                  value={ov.title ?? st.name}
                  onChangeText={(v) => updateStageOverride(st.id, { title: v })}
                  style={styles.input}
                  maxLength={48}
                />

                <Text style={styles.fieldLabel}>MULTIPLICATEUR DE CHRONOS ({mult}x)</Text>
                <View style={styles.chipRow}>
                  {MULTIPLIER_OPTIONS.map((m) => {
                    const active = mult === m;
                    return (
                      <TouchableOpacity
                        key={m}
                        style={[
                          styles.optChip,
                          active && { backgroundColor: st.color, borderColor: st.color },
                        ]}
                        onPress={() => updateStageOverride(st.id, { timerMultiplier: m })}
                      >
                        <Text
                          style={[
                            styles.optChipText,
                            active && { color: getInkForColor(st.color) },
                          ]}
                        >
                          {m}x
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.fieldLabel}>DIFFICULTÉ AFFICHÉE</Text>
                <View style={styles.chipRow}>
                  {DIFFICULTY_OPTIONS.map((d) => {
                    const active = diff === d;
                    return (
                      <TouchableOpacity
                        key={d}
                        style={[
                          styles.optChip,
                          active && { backgroundColor: COLORS.yellow, borderColor: COLORS.yellow },
                        ]}
                        onPress={() => updateStageOverride(st.id, { difficulty: d })}
                      >
                        <Text style={[styles.optChipText, active && { color: COLORS.ink }]}>
                          {d}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {Object.keys(ov).length > 0 && (
                  <TouchableOpacity
                    style={{ alignSelf: 'flex-end', marginTop: 4 }}
                    onPress={() => resetStageOverride(st.id)}
                  >
                    <Text style={styles.resetStageText}>↺ RÉINITIALISER CETTE ÉTAPE</Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          })}
        </View>
      </View>

      {/* BOUTON SAUVEGARDE GLOBAL */}
      <FlandersButton
        label={saving ? 'ENREGISTREMENT...' : 'ENREGISTRER LA CONFIGURATION'}
        onPress={handleSave}
        disabled={saving}
        bgColor={COLORS.yellow}
        style={{ paddingVertical: 16 }}
      />

      {/* MODAL CONFIRMATION RECALCUL POINTS */}
      <Modal visible={recalcModalOpen} transparent animationType="fade" onRequestClose={() => setRecalcModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.sectionEyebrow}>RECALCUL HISTORIQUE</Text>
            <Text style={[styles.sectionTitle, { marginBottom: 8 }]}>
              RECALCULER TOUS LES SCORES ?
            </Text>
            <Text style={styles.modalDesc}>
              Le nouveau barème ({draft.points_by_rank[1]}/{draft.points_by_rank[2]}/{draft.points_by_rank[3]}/{draft.points_by_rank[4]}/{draft.points_by_rank[5]}/{draft.points_by_rank.default}) sera enregistré et appliqué rétroactivement à tous les résultats enregistrés dans la base.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <FlandersButton label="ANNULER" variant="ghost" onPress={() => setRecalcModalOpen(false)} style={{ flex: 1 }} />
              <FlandersButton
                label={recalculating ? '...' : 'RECALCULER'}
                bgColor={COLORS.cyan}
                disabled={recalculating}
                onPress={handleRecalculatePoints}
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
  sectionCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 8,
    ...SHAPES.card,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  sectionEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.yellow,
    fontSize: 9,
    letterSpacing: 1.2,
  },
  sectionTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 17,
    fontWeight: '900',
    marginTop: 2,
  },
  togglePill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    backgroundColor: COLORS.bgDeep,
    ...SHAPES.badge,
  },
  togglePillText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  fieldLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 6,
  },
  input: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    color: COLORS.white,
    fontFamily: FONTS.display,
    fontSize: 13,
    paddingHorizontal: 11,
    paddingVertical: 9,
    ...SHAPES.badge,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  colorSwatch: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    ...SHAPES.badge,
  },
  colorSwatchText: {
    fontFamily: FONTS.mono,
    fontSize: 9,
    fontWeight: '800',
  },
  previewBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 4,
    ...SHAPES.badge,
  },
  previewBannerText: {
    flex: 1,
    fontFamily: FONTS.display,
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  pointsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  pointCell: {
    width: 72,
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 8,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  pointLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.yellow,
    fontSize: 10,
    fontWeight: '800',
    marginBottom: 4,
  },
  pointInput: {
    width: '100%',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    color: COLORS.white,
    fontFamily: FONTS.mono,
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
    paddingVertical: 5,
    borderRadius: 2,
  },
  helperText: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  recalcBtn: {
    marginTop: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: COLORS.cyan,
    backgroundColor: COLORS.bgDeep,
    alignItems: 'center',
    ...SHAPES.badge,
  },
  recalcBtnText: {
    fontFamily: FONTS.mono,
    color: COLORS.cyan,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  stageRowCard: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 6,
    ...SHAPES.tile,
  },
  stageRowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stageDot: {
    width: 10,
    height: 10,
    borderRadius: 2,
  },
  stageRowTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  miniToggle: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
    borderRadius: 2,
  },
  miniToggleText: {
    fontFamily: FONTS.mono,
    fontSize: 9,
    fontWeight: '800',
  },
  optChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 2,
  },
  optChipText: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
  },
  resetStageText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    fontWeight: '700',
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
  modalDesc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 16,
  },
});
