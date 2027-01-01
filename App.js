import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import ErrorBoundary from './src/components/ErrorBoundary.js';
import { PlayerAuthProvider } from './src/context/PlayerAuthContext.js';
import PlayerAccountModal from './src/components/PlayerAccountModal.js';
import HomeScreen from './src/screens/HomeScreen.js';
import PlayersScreen from './src/screens/PlayersScreen.js';
import StageSelectionScreen from './src/screens/StageSelectionScreen.js';
import GameScreen from './src/screens/GameScreen.js';
import PodiumScreen from './src/screens/PodiumScreen.js';
import ScoreboardScreen from './src/screens/ScoreboardScreen.js';
import AdminScreen from './src/screens/AdminScreen.js';
import CompanionScreen from './src/screens/CompanionScreen.js';
import { COLORS, injectWebFlandersStyles } from './src/theme/flandersTheme.js';
import { registerPwaServiceWorker } from './src/utils/pwa.js';

const Stack = createNativeStackNavigator();

const FLANDERS_NAV_THEME = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: COLORS.bg,
    card: COLORS.surface,
    text: COLORS.textPrimary,
    border: COLORS.border,
    primary: COLORS.yellow,
  },
};

const LINKING_CONFIG = {
  prefixes: [],
  config: {
    screens: {
      Home: '',
      Players: 'players',
      StageSelection: 'stages',
      Race: 'race',
      Podium: 'podium',
      Scoreboard: 'scores',
      Admin: 'admin',
      Companion: 'join/:raceUid',
    },
  },
};

injectWebFlandersStyles();

export default function App() {
  useEffect(() => {
    injectWebFlandersStyles();
    registerPwaServiceWorker();
  }, []);

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <PlayerAuthProvider>
          <NavigationContainer theme={FLANDERS_NAV_THEME} linking={LINKING_CONFIG}>
            <Stack.Navigator
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: COLORS.bg },
              }}
            >
              <Stack.Screen name="Home" component={HomeScreen} />
              <Stack.Screen name="Players" component={PlayersScreen} />
              <Stack.Screen name="StageSelection" component={StageSelectionScreen} />
              <Stack.Screen name="Race" component={GameScreen} />
              <Stack.Screen name="Podium" component={PodiumScreen} />
              <Stack.Screen name="Scoreboard" component={ScoreboardScreen} />
              <Stack.Screen name="Admin" component={AdminScreen} />
              <Stack.Screen name="Companion" component={CompanionScreen} />
            </Stack.Navigator>
          </NavigationContainer>
          <PlayerAccountModal />
        </PlayerAuthProvider>
        {Platform.OS === 'web' && (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        )}
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
