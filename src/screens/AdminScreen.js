// src/screens/AdminScreen.js
// Direction de Course — Full Admin Control Center (/admin)
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  StatusBar,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isSupabaseConfigured } from '../utils/supabaseClient';
import { fetchScoreboardData } from '../utils/supabaseService';
import { DEFAULT_GAME_SETTINGS } from '../utils/gameConfig';
import {
  getAdminSession,
  signInAdmin,
  signOutAdmin,
  fetchLiveRaces,
  subscribeLiveRaces,
  fetchGameSettings,
  fetchAdminAuditLogs,
} from '../utils/adminService';
import { COLORS, FONTS, SHAPES, LAYOUT, getInkForColor } from '../theme/flandersTheme';
import {
  BroadcastHeader,
  CobbleRibbon,
  SectorBadge,
  FlandersButton,
} from '../components/FlandersUI';
import AdminLiveTab from './admin/AdminLiveTab';
import AdminRacesTab from './admin/AdminRacesTab';
import AdminProfilesTab from './admin/AdminProfilesTab';
import AdminSettingsTab from './admin/AdminSettingsTab';
import AdminAuditTab from './admin/AdminAuditTab';

const ADMIN_TABS = [
  { id: 'live', label: 'EN DIRECT', color: COLORS.green },
  { id: 'races', label: 'SCORES & COURSES', color: COLORS.yellow },
  { id: 'profiles', label: 'PROFILS', color: COLORS.cyan },
  { id: 'settings', label: 'CONFIGURATION', color: COLORS.orange },
  { id: 'audit', label: 'JOURNAL', color: COLORS.purpleBright },
];

export default function AdminScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const cloudEnabled = isSupabaseConfigured();

  // Auth state
  const [authLoading, setAuthLoading] = useState(true);
  const [adminUser, setAdminUser] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState(null);
  const [signingIn, setSigningIn] = useState(false);

  // Dashboard state
  const [activeTab, setActiveTab] = useState('live');
  const [loadingData, setLoadingData] = useState(false);
  const [liveRaces, setLiveRaces] = useState([]);
  const [commandsByRace, setCommandsByRace] = useState({});
  const [races, setRaces] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [gameSettings, setGameSettings] = useState(DEFAULT_GAME_SETTINGS);
  const [auditLogs, setAuditLogs] = useState([]);

  // Toast feedback
  const [toast, setToast] = useState(null); // { msg, type }
  const toastTimerRef = useRef(null);

  const notify = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const checkSession = useCallback(async () => {
    setAuthLoading(true);
    const res = await getAdminSession();
    if (res.isAdmin && res.user) {
      setAdminUser(res.user);
      setLoginError(null);
    } else {
      setAdminUser(null);
      if (res.user && res.error) setLoginError(res.error);
    }
    setAuthLoading(false);
  }, []);

  useEffect(() => {
    if (isFocused) {
      checkSession();
    }
  }, [isFocused, checkSession]);

  const loadAllData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoadingData(true);
    const [liveRes, boardRes, settingsRes, logsRes] = await Promise.all([
      fetchLiveRaces(),
      fetchScoreboardData(),
      fetchGameSettings(),
      fetchAdminAuditLogs(80),
    ]);
    if (!liveRes.error) {
      setLiveRaces(liveRes.liveRaces || []);
      setCommandsByRace(liveRes.commandsByRace || {});
    }
    if (!boardRes.error) {
      setProfiles(boardRes.profiles || []);
      setRaces(boardRes.races || []);
    }
    if (settingsRes?.settings) {
      setGameSettings(settingsRes.settings);
    }
    if (!logsRes.error) {
      setAuditLogs(logsRes.logs || []);
    }
    if (!silent) setLoadingData(false);
  }, []);

  // Initial load + Realtime subscription + 6s lightweight live refresh when authenticated
  useEffect(() => {
    if (!adminUser || !isFocused) return undefined;
    loadAllData();
    const unsubLive = subscribeLiveRaces(() => {
      fetchLiveRaces().then((liveRes) => {
        if (!liveRes.error) {
          setLiveRaces(liveRes.liveRaces || []);
          setCommandsByRace(liveRes.commandsByRace || {});
        }
      });
    });
    const timer = setInterval(() => {
      fetchLiveRaces().then((liveRes) => {
        if (!liveRes.error) {
          setLiveRaces(liveRes.liveRaces || []);
          setCommandsByRace(liveRes.commandsByRace || {});
        }
      });
    }, 6000);
    return () => {
      unsubLive();
      clearInterval(timer);
    };
  }, [adminUser, isFocused, loadAllData]);

  const handleLogin = async () => {
    setSigningIn(true);
    setLoginError(null);
    const res = await signInAdmin(email, password);
    setSigningIn(false);
    if (res.error || !res.isAdmin) {
      setLoginError(res.error || 'Connexion refusée.');
      return;
    }
    setPassword('');
    setAdminUser(res.user);
    notify('Connecté à la Direction de Course.', 'success');
  };

  const handleLogout = async () => {
    await signOutAdmin();
    setAdminUser(null);
    setLiveRaces([]);
    setRaces([]);
    setProfiles([]);
    setAuditLogs([]);
  };

  const activeLiveCount = liveRaces.filter(
    (r) => r.status === 'running' || r.status === 'paused'
  ).length;
  const activeTabMeta = ADMIN_TABS.find((t) => t.id === activeTab) || ADMIN_TABS[0];

  // ============================================================================
  // AUTH GATE (LOGIN SCREEN)
  // ============================================================================
  if (authLoading || !adminUser) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />
        <BroadcastHeader
          eyebrow="ACCÈS RESTREINT"
          title="DIRECTION DE COURSE"
          subtitle="Console d'administration temps réel, scores, profils et réglages"
          accentColor={COLORS.yellow}
          onBack={() =>
            navigation.canGoBack()
              ? navigation.goBack()
              : navigation.reset({ index: 0, routes: [{ name: 'Home' }] })
          }
          backLabel="ACCUEIL"
          topInset={insets.top}
        />

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <ScrollView
            contentContainerStyle={styles.loginScroll}
            showsVerticalScrollIndicator={false}
          >
            {authLoading ? (
              <View style={styles.loginCard}>
                <ActivityIndicator size="large" color={COLORS.yellow} />
                <Text style={styles.loadingText}>VÉRIFICATION DE LA SESSION...</Text>
              </View>
            ) : !cloudEnabled ? (
              <View style={styles.loginCard}>
                <SectorBadge type="bolt" size={34} bgColor={COLORS.red} style={{ marginBottom: 12 }} />
                <Text style={styles.loginTitle}>SUPABASE NON CONFIGURÉ</Text>
                <Text style={styles.loginDesc}>
                  Renseigne EXPO_PUBLIC_SUPABASE_URL et EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY pour activer la console d'administration.
                </Text>
              </View>
            ) : (
              <View style={styles.loginCard}>
                <CobbleRibbon color={COLORS.yellow} bgColor={COLORS.bgDeep} rows={1} cellSize={12} width={440} />
                <View style={styles.loginBody}>
                  <View style={styles.loginBadgeRow}>
                    <SectorBadge type="cobble" size={24} bgColor={COLORS.yellow} />
                    <Text style={styles.loginEyebrow}>AUTHENTIFICATION ADMIN</Text>
                  </View>
                  <Text style={styles.loginTitle}>CONNEXION REQUISE</Text>
                  <Text style={styles.loginDesc}>
                    Connecte-toi avec ton compte administrateur Supabase pour piloter les courses en direct et gérer la base de données.
                  </Text>

                  <Text style={styles.fieldLabel}>ADRESSE EMAIL</Text>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    placeholder="admin@exemple.com"
                    placeholderTextColor={COLORS.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    style={styles.input}
                  />

                  <Text style={styles.fieldLabel}>MOT DE PASSE</Text>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder="••••••••••••"
                    placeholderTextColor={COLORS.textMuted}
                    secureTextEntry
                    onSubmitEditing={handleLogin}
                    style={styles.input}
                  />

                  {loginError ? (
                    <View style={styles.errorBanner}>
                      <Text style={styles.errorBannerText}>⚠ {loginError}</Text>
                    </View>
                  ) : null}

                  <FlandersButton
                    label={signingIn ? 'CONNEXION...' : 'SE CONNECTER  →'}
                    onPress={handleLogin}
                    disabled={signingIn || !email.trim() || !password}
                    bgColor={COLORS.yellow}
                    style={{ marginTop: 8 }}
                  />
                </View>
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    );
  }

  // ============================================================================
  // AUTHENTICATED ADMIN CONSOLE
  // ============================================================================
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      <BroadcastHeader
        eyebrow={`DIRECTION DE COURSE • ${adminUser.email || 'ADMIN'}`}
        title="CONSOLE ADMIN"
        subtitle="Pilotage des courses en direct, gestion des scores, profils et règles"
        accentColor={activeTabMeta.color}
        onBack={() =>
          navigation.canGoBack()
            ? navigation.goBack()
            : navigation.reset({ index: 0, routes: [{ name: 'Home' }] })
        }
        backLabel="JEU"
        topInset={insets.top}
        rightAction={
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity
              onPress={() => loadAllData()}
              style={styles.headerBtn}
              disabled={loadingData}
            >
              <Text style={[styles.headerBtnText, { color: COLORS.yellow }]}>
                {loadingData ? '...' : '↻ MAJ'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleLogout} style={styles.headerBtn}>
              <Text style={[styles.headerBtnText, { color: COLORS.red }]}>SORTIR</Text>
            </TouchableOpacity>
          </View>
        }
      >
        {/* KPI STRIP */}
        <View style={styles.kpiRow}>
          <View style={styles.kpiCell}>
            <Text style={[styles.kpiVal, { color: activeLiveCount > 0 ? COLORS.green : COLORS.white }]}>
              {String(activeLiveCount).padStart(2, '0')}
            </Text>
            <Text style={styles.kpiLbl}>EN DIRECT</Text>
          </View>
          <View style={styles.kpiDiv} />
          <View style={styles.kpiCell}>
            <Text style={[styles.kpiVal, { color: COLORS.yellow }]}>
              {String(races.length).padStart(2, '0')}
            </Text>
            <Text style={styles.kpiLbl}>COURSES</Text>
          </View>
          <View style={styles.kpiDiv} />
          <View style={styles.kpiCell}>
            <Text style={[styles.kpiVal, { color: COLORS.cyan }]}>
              {String(profiles.length).padStart(2, '0')}
            </Text>
            <Text style={styles.kpiLbl}>PROFILS</Text>
          </View>
          <View style={styles.kpiDiv} />
          <View style={styles.kpiCell}>
            <Text
              style={[
                styles.kpiVal,
                {
                  fontSize: 12,
                  color: gameSettings.maintenance_mode ? COLORS.red : COLORS.green,
                },
              ]}
            >
              {gameSettings.maintenance_mode ? 'PAUSE' : 'OUVERT'}
            </Text>
            <Text style={styles.kpiLbl}>STATUT</Text>
          </View>
        </View>

        {/* ONGLETS ADMIN */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabRow}
        >
          {ADMIN_TABS.map((tab) => {
            const active = activeTab === tab.id;
            const badgeCount =
              tab.id === 'live'
                ? activeLiveCount
                : tab.id === 'races'
                  ? races.length
                  : tab.id === 'profiles'
                    ? profiles.length
                    : null;

            return (
              <TouchableOpacity
                key={tab.id}
                onPress={() => setActiveTab(tab.id)}
                style={[
                  styles.tabChip,
                  active
                    ? { backgroundColor: tab.color, borderColor: tab.color }
                    : { borderColor: COLORS.borderStrong },
                ]}
              >
                <Text
                  style={[
                    styles.tabChipText,
                    { color: active ? getInkForColor(tab.color) : COLORS.textSecondary },
                  ]}
                >
                  {tab.label}
                  {badgeCount !== null ? ` (${badgeCount})` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </BroadcastHeader>

      {/* TOAST FEEDBACK */}
      {toast ? (
        <View
          style={[
            styles.toastBar,
            {
              backgroundColor:
                toast.type === 'error'
                  ? COLORS.red
                  : toast.type === 'success'
                    ? COLORS.green
                    : COLORS.yellow,
            },
          ]}
        >
          <Text
            style={[
              styles.toastText,
              { color: toast.type === 'error' ? COLORS.white : COLORS.ink },
            ]}
          >
            {toast.msg}
          </Text>
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 32, 40) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.contentColumn}>
          {activeTab === 'live' && (
            <AdminLiveTab
              liveRaces={liveRaces}
              commandsByRace={commandsByRace}
              onRefresh={() => loadAllData({ silent: true })}
              onNotify={notify}
            />
          )}
          {activeTab === 'races' && (
            <AdminRacesTab
              races={races}
              profiles={profiles}
              gameSettings={gameSettings}
              onRefresh={() => loadAllData({ silent: true })}
              onNotify={notify}
            />
          )}
          {activeTab === 'profiles' && (
            <AdminProfilesTab
              profiles={profiles}
              races={races}
              onRefresh={() => loadAllData({ silent: true })}
              onNotify={notify}
            />
          )}
          {activeTab === 'settings' && (
            <AdminSettingsTab
              gameSettings={gameSettings}
              onSettingsUpdated={setGameSettings}
              onRefresh={() => loadAllData({ silent: true })}
              onNotify={notify}
            />
          )}
          {activeTab === 'audit' && <AdminAuditTab logs={auditLogs} />}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  loginScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  loginCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
    ...SHAPES.cardLg,
  },
  loginBody: {
    padding: 22,
    gap: 8,
  },
  loginBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  loginEyebrow: {
    fontFamily: FONTS.pixel,
    color: COLORS.yellow,
    fontSize: 10,
    letterSpacing: 1.2,
  },
  loginTitle: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 22,
    fontWeight: '900',
  },
  loginDesc: {
    fontFamily: FONTS.display,
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 8,
  },
  loadingText: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 11,
    marginTop: 14,
    paddingBottom: 24,
    textAlign: 'center',
  },
  fieldLabel: {
    fontFamily: FONTS.mono,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    marginTop: 6,
  },
  input: {
    backgroundColor: COLORS.bgDeep,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    color: COLORS.white,
    fontFamily: FONTS.display,
    fontSize: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    ...SHAPES.badge,
  },
  errorBanner: {
    backgroundColor: '#2A080A',
    borderWidth: 1,
    borderColor: COLORS.red,
    padding: 10,
    marginTop: 4,
    ...SHAPES.badge,
  },
  errorBannerText: {
    fontFamily: FONTS.display,
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '700',
  },

  headerBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    minHeight: 34,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    ...SHAPES.badge,
  },
  headerBtnText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },

  kpiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 9,
    marginTop: 14,
    ...SHAPES.tile,
  },
  kpiCell: { flex: 1, alignItems: 'center' },
  kpiVal: {
    fontFamily: FONTS.mono,
    color: COLORS.white,
    fontSize: 18,
    fontWeight: '800',
  },
  kpiLbl: {
    fontFamily: FONTS.mono,
    color: COLORS.textMuted,
    fontSize: 9,
    letterSpacing: 1.1,
    marginTop: 2,
  },
  kpiDiv: { width: 1, height: 28, backgroundColor: COLORS.border },

  tabRow: {
    gap: 8,
    paddingTop: 12,
    paddingBottom: 2,
  },
  tabChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    backgroundColor: COLORS.bgDeep,
    ...SHAPES.badge,
  },
  tabChipText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
  },

  toastBar: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  toastText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },

  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  contentColumn: {
    width: '100%',
    maxWidth: LAYOUT.maxContentWidth,
    alignSelf: 'center',
  },
});
