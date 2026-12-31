// src/screens/admin/AdminAuditTab.js
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { formatRaceDate } from '../../utils/scoreboardLogic';
import { COLORS, FONTS, SHAPES, getInkForColor } from '../../theme/flandersTheme';

const TARGET_META = {
  live_race: { label: 'LIVE', color: COLORS.green },
  race: { label: 'COURSE', color: COLORS.yellow },
  race_result: { label: 'SCORE', color: COLORS.cyan },
  profile: { label: 'PROFIL', color: COLORS.orange },
  settings: { label: 'CONFIG', color: COLORS.purpleBright },
  system: { label: 'SYSTÈME', color: COLORS.surfaceElevated },
};

export default function AdminAuditTab({ logs = [] }) {
  return (
    <View style={{ gap: 10 }}>
      <Text style={styles.sectionLabel}>
        JOURNAL D'AUDIT DIRECTION DE COURSE ({logs.length})
      </Text>

      {logs.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>AUCUNE ACTION ENREGISTRÉE</Text>
          <Text style={styles.emptyDesc}>
            Chaque commande live, modification de score, fusion de profil ou changement de configuration apparaît ici.
          </Text>
        </View>
      ) : (
        logs.map((entry) => {
          const meta = TARGET_META[entry.target_type] || TARGET_META.system;
          const detailsStr =
            entry.details && Object.keys(entry.details).length > 0
              ? JSON.stringify(entry.details)
              : '';

          return (
            <View key={entry.id} style={styles.logCard}>
              <View style={styles.logTop}>
                <View style={[styles.targetPill, { backgroundColor: meta.color }]}>
                  <Text style={[styles.targetPillText, { color: getInkForColor(meta.color) }]}>
                    {meta.label}
                  </Text>
                </View>
                <Text style={styles.actionText} numberOfLines={1}>
                  {entry.action}
                </Text>
                <Text style={styles.timeText}>{formatRaceDate(entry.created_at)}</Text>
              </View>
              <View style={styles.logBottom}>
                <Text style={styles.actorText}>
                  {entry.actor_email || 'Admin'}
                  {entry.target_id ? ` • Cible #${entry.target_id}` : ''}
                </Text>
                {detailsStr ? (
                  <Text style={styles.detailsText} numberOfLines={2}>
                    {detailsStr}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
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
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '900',
    marginBottom: 6,
  },
  emptyDesc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  logCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    gap: 6,
    ...SHAPES.tile,
  },
  logTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  targetPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 2,
  },
  targetPillText: {
    fontFamily: FONTS.mono,
    fontSize: 9,
    fontWeight: '800',
  },
  actionText: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '800',
    flex: 1,
  },
  timeText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
  },
  logBottom: {
    gap: 3,
  },
  actorText: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
  },
  detailsText: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 10,
  },
});
