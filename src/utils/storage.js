// src/utils/storage.js
import AsyncStorage from '@react-native-async-storage/async-storage';

const PLAYERS_KEY = '@letapegame:players:v1';
const ACTIVE_RACE_KEY = '@letapegame:active_race:v1';

export async function savePlayers(players) {
  try {
    await AsyncStorage.setItem(PLAYERS_KEY, JSON.stringify(players || []));
  } catch (err) {
    console.warn('savePlayers failed:', err);
  }
}

export async function loadPlayers() {
  try {
    const raw = await AsyncStorage.getItem(PLAYERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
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
    const payload = {
      ...raceState,
      savedAt: Date.now(),
    };
    await AsyncStorage.setItem(ACTIVE_RACE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn('saveActiveRace failed:', err);
  }
}

export async function loadActiveRace() {
  try {
    const raw = await AsyncStorage.getItem(ACTIVE_RACE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.stageKey || !Array.isArray(parsed.ps) || parsed.ps.length === 0) {
      return null;
    }
    return parsed;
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
