# Invariants & Règles du Workspace — L'Étape (`LetapeGame`)

Ce fichier définit les règles strictes que toute IA ou développeur doit respecter avant et pendant toute modification dans ce dépôt. Pour la référence technique complète, voir [CONTEXT.md](./CONTEXT.md).

## 1. Pureté Node ESM dans `src/utils/` (et `src/data/StagesData.js`)
- `package.json` ne définit **pas** `"type": "module"` (compatibilité Metro/Expo).
- Les modules de logique pure dans `src/utils/` (notamment `gameLogic.js`, `security.js`, `scoreboardLogic.js`, `gameConfig.js`, `adminRaceCommands.js`) ainsi que `src/data/StagesData.js` **ne doivent contenir aucun import React Native, Expo ou AsyncStorage** (`react-native`, `expo-*`, `@react-native-async-storage/async-storage`), afin que `node --test` passe directement sans bundler.
- Conserver systématiquement les extensions `.js` explicites sur les imports relatifs (`import ... from './security.js'`).
- Ne pas introduire de TypeScript : le projet est en JavaScript (ES6+ / JSX).

## 2. Compatibilité Web — Jamais de `Alert.alert`
- Ne **jamais** utiliser `Alert.alert()` (non fiable sur `react-native-web`).
- Toujours utiliser des `Modal` internes stylisées selon le design system Flanders (`src/theme/flandersTheme.js`, `src/components/FlandersUI.js`).

## 3. Animations compatibles Web
- Toujours passer `useNativeDriver: Platform.OS !== 'web'` sur les animations `Animated.timing` / `Animated.spring`.
- Utiliser `useNativeDriver: false` lorsqu'une animation porte sur des propriétés de layout (`left`, `top`, `width`, `height`, etc.).

## 4. CSP stricte (`vercel.json`)
- Respecter impérativement la Content Security Policy de `vercel.json` :
  - **Jamais** de `fetch('data:...')` (pour convertir un data URI d'image, utiliser le décodeur base64 pur JS `base64ToUint8Array` dans `src/utils/supabaseService.js`).
  - **Jamais** de script inline ni d'`eval`.
  - **Jamais** d'URL image externe hors du bucket public Supabase `avatars` (`isSafeImageUri` / `isSafeSupabaseAvatarUrl` dans `src/utils/security.js`).
- En cas de changement de projet Supabase, synchroniser l'URL dans les 3 endroits requis : `vercel.json`, `src/utils/security.js` et les contraintes `CHECK` PostgreSQL (`profiles.avatar_url`, `race_results.avatar_url`).

## 5. Immutabilité de `STAGES` (`src/data/StagesData.js`)
- Ne **jamais** muter `STAGES` ou `STAGES_LIST` en place.
- Toujours passer par les helpers non-mutants de `src/utils/gameConfig.js` :
  - `resolveStageConfig(stageKey, STAGES[stageKey], gameSettings)`
  - `resolveStagesList(STAGES_LIST, gameSettings)`
- Pour ajouter ou renommer une étape (`stage_id`), synchroniser les 3 couches : `src/data/StagesData.js`, `allowedIds` dans `src/utils/gameConfig.js`, et les contraintes `CHECK` / politiques RLS sur `public.races` et `public.live_races`.

## 6. Sécurité & Secrets
- Ne jamais exposer de clé `service_role` côté client et ne jamais lire ni commiter `.env.local` ou `recovery-codes.txt`.
- Respecter les limites de `src/utils/security.js` et de la base de données (ex. `live_races.state_json` ≤ 64 KB : ne pas inclure de photos `data:` dans la télémétrie live).

## 7. Vérifications obligatoires avant toute fin de tâche
Avant de conclure toute tâche modifiant le projet :
1. Exécuter **`node --test`** (ou `npm test`) et vérifier que tous les tests passent sans erreur.
2. Exécuter **`npx expo export -p web`** (ou `npm run build`) et vérifier que l'export Web compile sans erreur.
