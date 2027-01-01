// src/utils/storage.js
import AsyncStorage from '@react-native-async-storage/async-storage';
import { STAGES } from '../data/StagesData';
import {
  safeJsonParse,
  sanitizePlayersList,
  sanitizeRaceState,
} from './security';

const PLAYERS_KEY = '@letapegame:players:v1';
const ACTIVE_RACE_KEY = '@letapegame:active_race:v1';
const CACHED_PROFILES_KEY = '@letapegame:cached_profiles:v1';
const CACHED_SETTINGS_KEY = '@letapegame:game_settings:v1';

export async function savePlayers(players) {
  try {
    const clean = sanitizePlayersList(players);
    await AsyncStorage.setItem(PLAYERS_KEY, JSON.stringify(clean));
  } catch (err) {
    console.warn('savePlayers failed:', err);
  }
}

export async function loadPlayers() {
  try {
    const raw = await AsyncStorage.getItem(PLAYERS_KEY);
    if (!raw) return [];
    const parsed = safeJsonParse(raw);
    if (!Array.isArray(parsed)) {
      await AsyncStorage.removeItem(PLAYERS_KEY);
      return [];
    }
    return sanitizePlayersList(parsed);
  } catch (err) {
    console.warn('loadPlayers failed:', err);
    return [];
  }
}

export async function saveActiveRace(raceState) {
  try {
    if (!raceState) {
      await AsyncStorage.removeItem(ACTIVE_RACE_KEY);
      return;
    }
    const sanitized = sanitizeRaceState(
      { ...raceState, savedAt: Date.now() },
      STAGES
    );
    if (!sanitized) return;
    await AsyncStorage.setItem(ACTIVE_RACE_KEY, JSON.stringify(sanitized));
  } catch (err) {
    console.warn('saveActiveRace failed:', err);
  }
}

export async function loadActiveRace() {
  try {
    const raw = await AsyncStorage.getItem(ACTIVE_RACE_KEY);
    if (!raw) return null;
    const parsed = safeJsonParse(raw);
    const sanitized = sanitizeRaceState(parsed, STAGES);
    if (!sanitized) {
      // Remove corrupted or tampered persisted state
      await AsyncStorage.removeItem(ACTIVE_RACE_KEY);
      return null;
    }
    return sanitized;
  } catch (err) {
    console.warn('loadActiveRace failed:', err);
    return null;
  }
}

export async function clearActiveRace() {
  try {
    await AsyncStorage.removeItem(ACTIVE_RACE_KEY);
  } catch (err) {
    console.warn('clearActiveRace failed:', err);
  }
}

export async function saveCachedProfiles(profiles) {
  try {
    if (!Array.isArray(profiles)) return;
    await AsyncStorage.setItem(CACHED_PROFILES_KEY, JSON.stringify(profiles.slice(0, 200)));
  } catch (err) {
    console.warn('saveCachedProfiles failed:', err);
  }
}

export async function loadCachedProfiles() {
  try {
    const raw = await AsyncStorage.getItem(CACHED_PROFILES_KEY);
    if (!raw) return [];
    const parsed = safeJsonParse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('loadCachedProfiles failed:', err);
    return [];
  }
}

export async function clearAllLocalData() {
  try {
    await AsyncStorage.multiRemove([
      PLAYERS_KEY,
      ACTIVE_RACE_KEY,
      CACHED_PROFILES_KEY,
      CACHED_SETTINGS_KEY,
    ]);
  } catch (err) {
    console.warn('clearAllLocalData failed:', err);
  }
}
