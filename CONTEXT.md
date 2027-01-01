# CONTEXT.md — L'Étape (Classics Series)

> Document de référence technique et métier complet destiné à toute IA ou développeur externe rejoignant le projet **L'Étape** (`LetapeGame`).
> Toutes les informations ci-dessous sont vérifiées directement sur le code source, les tests et le schéma Supabase actif.

---

## 1. Vue d'ensemble du projet

**L'Étape** est un jeu de soirée / course cycliste festif inspiré des classiques flandriennes (*Flanders Classics*), permettant à **2 à 14 coureurs** de s'affronter sur **4 étapes mythiques** (parcours découpés en niveaux chronométrés avec événements collectifs, crevaisons, pénalités et sprint final « Pif Paf »).

### Plateformes & déploiement
- **Web (cible principale de production)** : export statique Expo Web (`npx expo export -p web` → `dist/`) déployé sur **Vercel**, avec support **PWA natif** (installable sur Desktop, Android, iOS Safari + mode hors-ligne via Service Worker).
- **Mobile natif** : compatible iOS et Android via Expo (`expo start --ios` / `--android`, `newArchEnabled: true`, `edgeToEdgeEnabled: true`).
- **Dépôt Git** : `https://github.com/maacisjc/L-tape` (branche principale : `main`).

### Stack technique exacte (`package.json`)
| Couche | Technologie / Package | Version |
| :--- | :--- | :--- |
| Framework | `expo` (`@expo/metro-runtime`) | `~54.0.33` (`~6.1.2`) |
| UI / Runtime | `react`, `react-dom`, `react-native`, `react-native-web` | `19.1.0` / `0.81.5` / `^0.21.0` |
| Navigation | `@react-navigation/native`, `@react-navigation/native-stack`, `react-native-screens`, `react-native-safe-area-context` | `^7.1.28` / `^7.12.0` / `~4.16.0` / `~5.6.0` |
| Graphismes vectoriels | `react-native-svg` | `15.12.1` |
| Stockage local | `@react-native-async-storage/async-storage` | `2.2.0` |
| Backend / Cloud | `@supabase/supabase-js` (PostgreSQL, Auth, Realtime, Storage) | `2.121.0` |
| Caméra / Galerie / Veille | `expo-image-picker`, `expo-keep-awake`, `expo-status-bar` | `~17.0.10` / `~15.0.8` / `~3.0.9` |
| Télémétrie Web | `@vercel/analytics`, `@vercel/speed-insights` | `^2.0.1` / `^2.0.0` |
| Tests | Node.js built-in test runner (`node --test`, ES Modules `.mjs`) | Natif Node |
| Langage | JavaScript (ES6+ / JSX, **pas de TypeScript**) | — |

> **Note de versionning** : `package.json` indique `1.0.0`, `app.json` indique `2.8.0`, et le pied de page de `HomeScreen.js` affiche `v2.9 • FLANDERS EDITION`.

---

## 2. Arborescence complète du projet

```text
LetapeGame/
├── index.js                         # Entrée Expo (registerRootComponent(App))
├── App.js                           # NavigationContainer, Deep Linking Web, ErrorBoundary, PWA init, Vercel Analytics/SpeedInsights
├── app.json                         # Configuration Expo (nom, icônes, permissions iOS/Android, métadonnées Web)
├── package.json                     # Dépendances et scripts npm
├── vercel.json                      # Build Vercel, headers de sécurité (CSP stricte, HSTS, COOP/CORP), cache, rewrites SPA
├── .env.example                     # Modèle des variables d'environnement Supabase publiques
├── .gitignore                       # Ignore node_modules, dist, .expo, .env*.local, recovery-codes.txt
│
├── assets/                          # Assets Expo bundlés (logo-etape.jpeg, icon.png, adaptive-icon.png, splash-icon.png, favicon.png)
├── public/                          # Fichiers statiques servis à la racine en prod Web
│   ├── index.html                   # Shell HTML Expo Web (viewport-fit=cover, meta PWA iOS/Android, #0A0A0A)
│   ├── manifest.webmanifest         # Manifeste PWA (standalone, window-controls-overlay, icônes 192/512/maskable)
│   ├── sw.js                        # Service Worker offline-ready (network-first navigation, cache-first statique, same-origin strict)
│   ├── robots.txt                   # Allow: /
│   ├── favicon.png
│   └── icons/                       # apple-touch-icon.png, icon-192.png, icon-512.png
│
├── src/
│   ├── data/
│   │   └── StagesData.js            # Définition statique des 4 étapes (STAGES + STAGES_LIST)
│   ├── theme/
│   │   └── flandersTheme.js         # Tokens design system (COLORS, FONTS, SHAPES, LAYOUT, getInkForColor, injectWebFlandersStyles)
│   ├── components/
│   │   ├── FlandersUI.js            # Bibliothèque UI partagée (FlandersMonogram, CobbleRibbon, SectorBadge, MetaPill, ElevationSparkline, BroadcastHeader, FlandersButton)
│   │   └── ErrorBoundary.js         # Capture d'erreurs React avec écran "INCIDENT TECHNIQUE" + reset local
│   ├── screens/
│   │   ├── HomeScreen.js            # Écran d'accueil poster, bannière admin/maintenance, reprise de course, CTA PWA, accès /admin
│   │   ├── PlayersScreen.js         # Startlist (2–14 coureurs), CRUD local + profils Supabase réutilisables, upload/crop avatar
│   │   ├── StageSelectionScreen.js  # Choix parmi les 4 étapes (surcharges admin appliquées), modal profil altimétrique & ravitos
│   │   ├── GameScreen.js            # Écran de course live (profil SVG animé, grille cartes coureurs, timers, modals, sync Supabase Live & commandes admin)
│   │   ├── PodiumScreen.js          # Classement provisoire/final, podium animé + confettis, sauvegarde auto idempotente sur Supabase
│   │   ├── ScoreboardScreen.js      # Tableau des scores (classement général, filtre par étape, historique des courses, fiche coureur)
│   │   ├── AdminScreen.js           # Console "Direction de Course" (/admin) : Auth gate Supabase + 5 onglets
│   │   └── admin/
│   │       ├── AdminLiveTab.js      # Supervision temps réel des courses actives + télécommande de course & par coureur
│   │       ├── AdminRacesTab.js     # CRUD complet courses & résultats + saisie manuelle d'une course officielle
│   │       ├── AdminProfilesTab.js  # CRUD profils coureurs, détection de doublons, fusion de profils (merge)
│   │       ├── AdminSettingsTab.js  # Configuration globale (bannière, maintenance, barème, durée Pif Paf, overrides par étape, recalcul rétroactif)
│   │       └── AdminAuditTab.js     # Journal d'audit chronologique des actions administrateur
│   └── utils/
│       ├── gameLogic.js             # Moteur de jeu pur (état initial, tick, press, vomi, revive, Pif Paf, positions, formatters)
│       ├── gameConfig.js            # Normalisation de game_settings et résolution non-mutante des stage_overrides
│       ├── scoreboardLogic.js       # Calcul de points, construction des lignes de résultat, agrégation du classement, dates FR
│       ├── adminRaceCommands.js     # Reducer pur appliquant les 14 commandes admin temps réel sur raceState
│       ├── security.js              # Constantes limites, safeJsonParse, sanitizers noms/IDs/photos/raceState, secureRandom/ID
│       ├── imageSecurity.js         # Sélection Web sécurisée + ré-encodage Canvas 256x256 JPEG (suppression EXIF/GPS)
│       ├── storage.js               # Persistance AsyncStorage sécurisée (joueurs, course active, cache profils)
│       ├── supabaseClient.js        # Initialisation conditionnelle du client Supabase (mode offline si non configuré)
│       ├── supabaseService.js       # Service public Supabase (upload avatars base64->Uint8Array, profils, saveCompletedRace, scoreboard)
│       ├── adminService.js          # Service admin Supabase (Auth, Audit, Settings + Realtime, Live Telemetry/Commands, CRUD Races/Profiles)
│       ├── pwa.js                   # Enregistrement Service Worker + hook usePwaInstall (Desktop/Android/iOS Safari)
│       ├── useKeyboardShortcuts.js  # Hook raccourcis clavier Web (ignore les champs éditables et modificateurs Ctrl/Meta/Alt)
│       └── useScreenWakeLock.js     # Maintien écran allumé sur Web via Screen Wake Lock API (auto-réacquisition au visibilitychange)
│
└── tests/                           # Suite de tests unitaires (node --test) — 20 tests, 0 dépendance externe
    ├── gameLogic.test.mjs           # Règles de course (ravito, crevaison, Pif Paf, vomi post-arrivée, DNF, positions)
    ├── security.test.mjs            # Anti-prototype-pollution, sanitisation noms/images/raceState, bornes
    ├── scoreboardLogic.test.mjs     # Barème points, déduplication résultats, agrégation classement, allowlist URL Supabase
    └── adminLogic.test.mjs          # Normalisation settings, résolution overrides, reducer des commandes admin live
```

---

## 3. Architecture applicative & Navigation

### Routes (`App.js`)
Stack Navigator sans header natif (`headerShown: false`), thème sombre `FLANDERS_NAV_THEME`, et deep-linking Web configuré dans `LINKING_CONFIG` :

| Nom de route | Chemin Web | Composant | Paramètres `route.params` |
| :--- | :--- | :--- | :--- |
| `Home` | `/` | `HomeScreen` | — |
| `Players` | `/players` | `PlayersScreen` | — |
| `StageSelection` | `/stages` | `StageSelectionScreen` | `{ players }` |
| `Race` | `/race` | `GameScreen` | `{ stageKey, players, restoredRace?, gameSettings? }` |
| `Podium` | `/podium` | `PodiumScreen` | `{ ranking, eliminated, allPlayers, isGameOver, stageKey, stageTitle, globalTimer, raceUid }` |
| `Scoreboard` | `/scores` | `ScoreboardScreen` | `{ stageId? }` |
| `Admin` | `/admin` | `AdminScreen` | — |

### Flux principal utilisateur
```text
Home ──(Lancer une course)──► Players ──(≥ 2 coureurs)──► StageSelection ──► Race (GameScreen)
  │                                                                              │
  ├──(Reprendre partie sauvegardée)──────────────────────────────────────────────┤
  ├──(Tableau des scores)──► Scoreboard                                          ▼
  └──(⚙ Direction de Course / /admin)──► Admin                           Podium (provisoire ou final)
                                                                                 │
                                                                    (auto-save Supabase si isGameOver)
```

### Résilience & dégradation gracieuse
- **`ErrorBoundary`** encapsule toute l'app et propose de relancer l'écran ou d'appeler `clearAllLocalData()`.
- **Mode hors-ligne** : si `EXPO_PUBLIC_SUPABASE_URL` ou `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` manquent, `isSupabaseConfigured()` vaut `false` (`supabase === null`). Le jeu fonctionne intégralement en local (`AsyncStorage` + `DEFAULT_GAME_SETTINGS` + cache profils).
- **Protection de sortie en course** : sur `GameScreen`, `beforeRemove` (React Navigation) et `beforeunload` / `pagehide` (Web) sauvegardent automatiquement la course et demandent confirmation avant de quitter.

---

## 4. Règles métier complètes du jeu

### 4.1 Les 4 étapes (`src/data/StagesData.js`)
Chaque étape possède un `id`, un `title`, une `color`, une `category`, un `sectorType` (`climb` | `cobble` | `sprint`), un profil altimétrique `heights` (`{ 1: h1, ..., N: hN }`) et une table `data` (`{ lvl: { t: secondes, r?: true } }` où `r: true` indique un secteur **Ravito**).

| `id` | Code | Nom affiché | Couleur | Difficulté | Niveaux | Ravitos (niveaux) | Profil / Caractéristiques |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- | :--- |
| `enfer_du_nord` | `01` | L'Enfer du Nord | `#F7E300` (Jaune) | Difficile | 15 | 4 (lvl 3, 6, 9, 12) | Pavés & Classiques : alternance calme (600–900s) et murs courts (180–300s), final 120s |
| `everest` | `02` | L'Everest | `#E30613` (Rouge) | Extrême | 20 | 6 (lvl 3, 6, 9, 12, 15, 18) | Haute Montagne : profil très varié, murs de 180s (lvl 11, 15, 18) et descentes 900s |
| `la_soif` | `03` | L'Apéro Sprint | `#8B2D7A` (Violet) | Facile | 10 | 3 (lvl 3, 6, 9) | Sprint Express : nombreux murs de 3 min (180s), final Pif Paf 600s |
| `mont_ventoux` | `04` | Mont Ventoux | `#EE6C1E` (Orange) | Moyen | 20 | 6 (lvl 3, 6, 9, 12, 15, 18) | Ascension Continue : longue montée constante à 300s, replat Chalet Reynard (9–10 à 600s), mur 19 à 180s |

### 4.2 Modèle d'état d'une course (`raceState` dans `src/utils/gameLogic.js`)
```js
{
  raceUid: 'race_<uuid>',       // Identifiant unique (sert à l'idempotence DB et au live sync)
  stageKey: 'everest',          // Clé dans STAGES
  stageLength: 20,              // Nombre total de niveaux (Object.keys(stage.heights).length)
  pifPafDuration: 600,          // Durée du chrono Pif Paf en secondes (défaut 600s = 10 min, surchargeable par admin)
  globalTimer: 0,               // Temps écoulé de course en secondes (hors pauses)
  ps: [                         // Tableau des coureurs (max 14)
    {
      id: 'p_<uuid>',           // ID local unique de session
      profileId: 42,            // Optionnel : ID du profil dans public.profiles
      name: 'Eddy',             // Nom sanitisé (1–24 car.)
      photo: 'https://...|data:image/...|null',
      lvl: 1,                   // Niveau actuel (1 .. stageLength)
      t: 600,                   // Compte à rebours restant (secondes) pour le niveau actuel (ou chrono post-arrivée si f=true)
      n: 1,                     // Numéro de dossard (1 .. ps.length)
      f: false,                 // A franchi la ligne d'arrivée
      dnf: false,               // Éliminé par dépassement de temps (réanimable via REVIVRE)
      dope: false,              // Disqualifié définitivement (vomi pendant le chrono post-arrivée)
      isPunctured: false,       // Actuellement en crevaison sur ce secteur (boire X2)
      puncturedOnce: false,     // A déjà subi sa crevaison unique dans cette course
      punctureLvl: 7,           // Niveau aléatoire pré-tiré dans [min(4, max(2, len-2)), len-3]
    }
  ],
  spr: false,                   // Sprint final Pif Paf actif
  st: 600,                      // Compte à rebours restant du Pif Paf (secondes)
  sprintActivatorId: null,      // ID du coureur ayant déclenché le Pif Paf
  isPifPafCompleted: false,     // Le classement photo-finish du Pif Paf a déjà été validé
  pifPafPendingRanking: false,  // st === 0 atteint, en attente de saisie manuelle de l'ordre d'arrivée
  ravitoVisited: {},            // { [level]: [playerId, ...] } — évite le double-comptage après vomi
  ravitoTriggered: {},          // { [level]: true } — chaque ravito ne déclenche qu'une seule fois
  ranking: [],                  // Coureurs arrivés dans l'ordre exact d'arrivée
}
```

### 4.3 Mécaniques détaillées (`src/utils/gameLogic.js`)
1. **Horloge réelle anti-dérive (`GameScreen.js` + `tickRaceState`)** :
   - Un `setInterval(..., 500)` calcule `deltaSec = Math.floor((Date.now() - lastTickAtRef.current) / 1000)` pour rester exact même si le navigateur throttle les timers.
   - **Auto-pause** (`isEffectivelyPaused`) dès que : bouton pause actif, écran non focus, une modal est ouverte (Ravito, Sprint, Crevaison, Classement Pif Paf, Quitter), ou la course est terminée.
   - Chaque seconde active décrémente `p.t` des coureurs actifs. Si `p.t <= 0` → `p.dnf = true, p.t = 0`.
   - **Exceptions au tick** :
     - Si `p.f === true`, `p.t` continue de décrémenter jusqu'à `0` (**chrono de validation post-arrivée**). Tant que `p.t > 0`, le coureur peut encore être disqualifié (`DOPÉ`) s'il vomit ; à `p.t === 0`, son arrivée est validée définitivement (`✓ OK` / `VALIDÉ`).
     - Si `p.lvl === stageLength && state.spr && (state.st > 0 || state.pifPafPendingRanking)`, le chrono individuel du coureur est **gelé** pendant l'attente du Pif Paf.
2. **Progression (`pressPlayer`)** :
   - Tap sur la carte (ou touches `1`–`9` / `0` sur desktop) fait passer un coureur actif de `lvl` à `lvl + 1` avec reset de `t` à `stage.data[n].t`.
   - **Crevaison** : si `n === p.punctureLvl && !p.puncturedOnce`, déclenche l'événement `PUNCTURE` (`isPunctured = true`, `puncturedOnce = true`, badge `🔧 X2`). Ne se déclenche qu'une seule fois par coureur même s'il recule après un vomi.
   - **Ravito** : si `stage.data[n].r === true`, ajoute `playerId` dans `ravitoVisited[n]` (dédupliqué). Quand `ravitoVisited[n].length >= Math.min(3, Math.max(1, aliveCount))` et `!ravitoTriggered[n]`, déclenche l'événement `RAVITO` (met en pause et propose les mini-jeux : Ding Ding, Viking, Grenouille, Autre).
   - **Atteinte du dernier niveau (`n === stageLength`)** :
     - Si `!state.spr && !state.isPifPafCompleted` : déclenche le **Pif Paf Général** (`spr = true`, `st = pifPafDuration`, `sprintActivatorId = playerId`, événement `SPRINT_ALERT`).
     - Les autres coureurs qui atteignent `stageLength` pendant le Pif Paf rejoignent la zone d'attente Pif Paf (chrono gelé).
   - **Validation de l'arrivée (`p.lvl === stageLength`)** :
     - Avant la fin du Pif Paf (`!isPifPafCompleted`) : impossible de finir individuellement tant que `st > 0` ; si `pifPafPendingRanking`, ouvre la modal `OPEN_PIF_PAF`.
     - Après le Pif Paf (`isPifPafCompleted === true`) : les retardataires arrivant ensuite au dernier niveau finissent directement en tapant leur carte (`f = true`, ajoutés à `ranking`, événement `PLAYER_FINISHED`).
3. **Photo-Finish Pif Paf (`completePifPafRanking`)** :
   - Quand `st` atteint `0`, `pifPafPendingRanking = true` et la modal « CLASSEMENT PIF PAF » s'ouvre.
   - L'utilisateur tape les coureurs présents au dernier niveau dans leur ordre d'arrivée (avec boutons `↑`/`↓` pour réordonner).
   - À la validation : tous les coureurs classés passent `f = true` (avec chrono post-arrivée `stageData[stageLength].t`), sont ajoutés à `ranking`, `isPifPafCompleted = true`, `spr = false`.
4. **Pénalité Vomi (`vomiPlayer`, bouton 🤮)** :
   - **En course (`!p.f`)** : recule de `lvl - 1` (si `lvl > 1`), réinitialise son chrono au niveau précédent, retire une éventuelle crevaison. Si le coureur quitte `stageLength` pendant le Pif Paf :
     - S'il ne reste plus personne à `stageLength`, le Pif Paf est annulé/réinitialisé (`spr = false`, `st = pifPafDuration`).
     - S'il était `sprintActivatorId` et que d'autres restent à `stageLength`, le rôle d'activateur est transféré au premier restant.
   - **Post-arrivée (`p.f && p.t > 0`)** : **disqualification définitive** → `dope = true, f = false, t = 0`, retiré du tableau `ranking` ! (Peut déclencher `RACE_OVER` si tous les autres survivants ont déjà fini).
   - **Post-arrivée validé (`p.f && p.t <= 0`)** : immunisé, le bouton est désactivé.
5. **Réanimation (`revivePlayer`)** : un coureur `dnf` peut être remis en course au même niveau avec le chrono plein (`dnf = false`). Un coureur `dope` ne peut pas être réanimé depuis l'écran de jeu (uniquement via la console Admin `SET_PLAYER_STATUS: active`).
6. **Conditions de fin** :
   - `getSurvivors(ps)` = coureurs avec `!dnf && !dope`.
   - `isRaceOver(state)` = `ranking.length > 0 && ranking.length >= survivors.length`.
   - `areAllEliminated(state)` = `ps.length > 0 && survivors.length === 0 && ranking.length === 0` (affiche un bandeau spécifique avec bouton `TERMINER` plutôt qu'un faux podium).
7. **Classement temps réel (`getPositions`)** :
   - Finisseurs classés selon leur ordre exact dans `ranking`, puis coureurs en piste triés par `lvl` décroissant, puis à niveau égal par `t` **croissant** (le moins de temps restant = celui entré le plus tôt dans le niveau).

---

## 5. Système de Scores, Profils & Synchronisation Cloud

### Barème de points (`src/utils/scoreboardLogic.js` & `src/utils/gameConfig.js`)
Par défaut (`POINTS_BY_RANK` / `DEFAULT_POINTS_BY_RANK`, modifiable dynamiquement via `game_settings.points_by_rank`) :
- **1er** : `10 pts` | **2e** : `6 pts` | **3e** : `4 pts` | **4e** : `3 pts` | **5e** : `2 pts` | **6e+ finisseur** : `1 pt`
- **DNF / DOPÉ** : `0 pt`

### Agrégation du classement (`aggregateLeaderboard`)
- Regroupe par `profile:${profile_id}` si lié à un profil, sinon par `name:${normalizeProfileName(player_name)}`.
- Utilise le nom et l'avatar **les plus récents** du profil Supabase quand `profile_id` correspond.
- Tri déterministe (tie-breakers) : `points` ↓ → `wins` ↓ → `podiums` ↓ → `finishedCount` ↓ → `bestRank` ↑ → `name` (locale `'fr'`).
- Filtre natif par étape (`'all'` ou `stage_id`) avec répartition `byStage` pour la fiche individuelle du coureur.

### Profils réutilisables (`PlayersScreen.js` + `supabaseService.js`)
- Les joueurs peuvent créer un nouveau profil ou reprendre un profil déjà enregistré (onglet « DÉJÀ INSCRIT ») avec son avatar hébergé sur Supabase Storage.
- Unicité insensible à la casse garantie côté PostgreSQL par la colonne générée `normalized_name = lower(trim(name))` + détection en direct côté UI pour proposer la réutilisation en cas de doublon.
- **Upload d'avatars (`uploadAvatarFromUri`)** : convertit les data URIs `data:image/(jpeg|png|webp);base64,...` en `Uint8Array` via un **décodeur base64 pur JS** (sans `fetch('data:...')`, bloqué par la CSP stricte), vérifie la limite `512 KB`, et upload dans le bucket public `avatars`.

### Sauvegarde automatique et idempotente des courses (`saveCompletedRace`)
Déclenchée automatiquement sur `PodiumScreen` lorsque `isGameOver === true` :
1. Récupère `points_by_rank` depuis `game_settings` (fallback sur `POINTS_BY_RANK`).
2. Vérifie l'idempotence via `races.client_race_uid = raceUid` (aucun doublon même en cas de rechargement ou retry).
3. Résout/crée les profils manquants dans `profiles` (et upload l'avatar si le profil n'en avait pas), tout en évitant toute collision sur l'index unique `(race_id, profile_id)`.
4. Insère la course dans `races` puis les lignes dans `race_results`.
5. Affiche le statut sur le podium (`SAUVEGARDE SCORES...` → `✓ SCORES ENREGISTRÉS` ou bouton `⚠ ERREUR SYNC • RÉESSAYER`).

---

## 6. Direction de Course — Console d'Administration (`/admin`)

Accessible via le bouton discret `⚙ DIRECTION DE COURSE` en bas de `HomeScreen` ou directement via l'URL `/admin`.

### Authentification & Autorisation (`src/utils/adminService.js`)
- Utilise **Supabase Auth** (`signInWithPassword` avec email/mot de passe).
- Vérifie que l'utilisateur est autorisé via `user.app_metadata?.role === 'admin'` **OU** présence dans la table `public.admin_users`. Sinon déconnexion immédiate.
- Toutes les écritures sensibles sont protégées côté PostgreSQL par RLS (voir section 7) et tracées dans `public.admin_audit_logs` via `logAdminAction()`.

### Architecture Live Telemetry & Remote Control
```text
[Appareil Course - GameScreen]                    [Supabase Realtime + Postgres]               [AdminScreen - AdminLiveTab]
       │                                                       │                                             │
       ├── upsert snapshot compact (sans base64) ─────────────►│ table: live_races                           │
       │   (au démarrage, pause, action, ou toutes les 3s)     │────────── postgres_changes ────────────────►│ Affiche peloton, chronos,
       │                                                       │                                             │ statut, sparkline, historique
       │                                                       │                                             │
       │                                                       │ table: live_race_commands                   │
       │◄───────── postgres_changes (INSERT) + poll 5s ────────│◄───────── sendLiveRaceCommand() ────────────┤ Boutons télécommande
       │                                                       │                                             │
       ├── applyAdminRaceCommand() (reducer pur)               │                                             │
       ├── acknowledgeRaceCommand('applied' | 'failed', note)─►│ trigger guard_live_race_command_update      │
       └── pushLiveSnapshot() (état mis à jour) ──────────────►│────────── rafraîchissement UI ─────────────►│
```

### Les 14 commandes Live (`src/utils/adminRaceCommands.js`)
| `command_type` | `payload` attendu | Effet sur la course en direct |
| :--- | :--- | :--- |
| `PAUSE` | `{}` | Met la course en pause + bandeau notice cyan |
| `RESUME` | `{}` | Reprend la course + bandeau notice cyan |
| `ADVANCE_PLAYER` | `{ playerId }` | Appelle `pressPlayer` (avec événements crevaison/ravito/sprint/finish) |
| `REWIND_PLAYER` | `{ playerId }` | Appelle `vomiPlayer` (recul ou disqualification post-arrivée) |
| `SET_PLAYER_LEVEL` | `{ playerId, level }` | Place le coureur au niveau `1..stageLength`, réinitialise son statut actif & gère l'état Pif Paf |
| `ADJUST_PLAYER_TIMER` | `{ playerId, seconds? \| deltaSeconds? }` | Règle ou ajuste le chrono individuel (borné `[5, 86400]`) |
| `SET_PLAYER_STATUS` | `{ playerId, status: 'active'\|'dnf'\|'dope' }` | Réanime/réactive un coureur ou le passe en `DNF` / `DOPÉ` (détecte `RACE_OVER`) |
| `TRIGGER_PUNCTURE` | `{ playerId }` | Force une crevaison (`isPunctured = true`) + ouvre modal Crevaison |
| `CLEAR_PUNCTURE` | `{ playerId }` | Retire le statut crevaison |
| `TRIGGER_RAVITO` | `{ level }` | Déclenche la modal Ravito pour le niveau donné |
| `ADJUST_PIF_PAF` | `{ action: 'start'\|'end_now'\|'add_time'\|'reset', seconds? }` | Lance le Pif Paf, ouvre immédiatement la photo-finish, ajoute du temps ou réinitialise |
| `ANNOUNCEMENT` | `{ message, tone: 'yellow'\|'red'\|'cyan'\|'green' }` | Affiche (ou efface si vide) une bannière d'annonce live en haut de `GameScreen` |
| `FORCE_FINISH` | `{ rankRemaining?: boolean }` | Termine immédiatement la course, classe les coureurs restants par position (ou DNF si `false`) et redirige vers `Podium` (qui sauvegarde les scores) |
| `FORCE_ABORT` | `{}` | Efface la sauvegarde locale, passe `live_races.status = 'abandoned'` et renvoie vers `Home` sans enregistrer de score |

### Les 5 onglets d'administration (`src/screens/admin/`)
1. **`AdminLiveTab.js` (EN DIRECT)** : liste des sessions actives/récentes, télémétrie en direct, commandes globales, diffusion de messages, contrôles par coureur (`+1 LVL`, `-1 LVL`, `+60s`, `-30s`, Crevaison/Réparer, Revivre/DNF/DOPÉ), log des 12 dernières commandes et suppression de session live.
2. **`AdminRacesTab.js` (SCORES & COURSES)** : filtre par étape, aperçu Top 6 général, édition/suppression de course, édition/suppression ligne par ligne de `race_results`, et **création manuelle d'une course officielle** (sélection de profils existants ou coureurs invités, réordonnancement `↑`/`↓`, cycle `finished`/`dnf`/`dope`, calcul auto des points).
3. **`AdminProfilesTab.js` (PROFILS)** : recherche, création/édition/suppression de profil (avec nettoyage de l'avatar dans Storage), **détection heuristique des doublons** (`findDuplicateProfileHints`) et **fusion de profils** (`adminMergeProfiles` transférant les `race_results` sans violer l'index unique `(race_id, profile_id)` et héritant de l'avatar).
4. **`AdminSettingsTab.js` (CONFIGURATION)** :
   - Bannière d'annonce globale (texte ≤ 200 car., couleur, activation) propagée en temps réel sur `HomeScreen` via Realtime.
   - Mode pause / maintenance (bloque le bouton « LANCER UNE COURSE » sur `HomeScreen`).
   - Barème de points (`1..5` + `default`) + bouton **Recalcul rétroactif** (`adminRecalculateAllPoints`) sur tout l'historique `race_results`.
   - Durée globale du Pif Paf (1–60 min, défaut 10 min).
   - Personnalisation par étape (`stage_overrides`) : activer/masquer l'étape, titre personnalisé, multiplicateur de chronos (`0.5x` à `2x`), difficulté affichée, réinitialisation individuelle.
5. **`AdminAuditTab.js` (JOURNAL)** : affiche les 80 dernières actions enregistrées dans `admin_audit_logs` avec badges colorés par `target_type`.

---

## 7. Base de données Supabase (Schéma réel, RLS, Triggers, Realtime & Storage)

- **Référence projet Supabase** : `ucqglcxhelctptcbivfg` (`https://ucqglcxhelctptcbivfg.supabase.co`).
- **Migrations appliquées** (non présentes en `.sql` dans le repo Git — gérées directement sur Supabase) :
  1. `20261231190546_create_profiles_races_and_scoreboard`
  2. `20261231192813_add_admin_control_and_live_races`
  3. `20261231192854_optimize_admin_rls_initplan_and_fk_indexes`

### 7.1 Tables du schéma `public` (RLS activé sur TOUTES les tables)

| Table | Clé primaire | Colonnes principales & Contraintes `CHECK` / `UNIQUE` |
| :--- | :--- | :--- |
| **`profiles`** | `id` (`bigint` identity) | `name` (`text`, trimmed 1–24), `normalized_name` (`text` GENERATED ALWAYS `lower(trim(name))`, UNIQUE), `avatar_url` (`text` nullable, ≤ 500 car., préfixe strict `https://ucqglcxhelctptcbivfg.supabase.co/storage/v1/object/public/avatars/%`), `created_at`, `updated_at` |
| **`races`** | `id` (`bigint` identity) | `client_race_uid` (`text`, 8–80 car., UNIQUE), `stage_id` (`text`, CHECK `IN ('enfer_du_nord','everest','la_soif','mont_ventoux')`), `stage_title` (`text`, 1–60), `duration_seconds` (`int4`, 0–604800), `player_count` (`int2`, 1–14), `completed_at` (`timestamptz`) |
| **`race_results`** | `id` (`bigint` identity) | `race_id` (FK → `races.id`), `profile_id` (nullable FK → `profiles.id`), `player_name` (`text`, 1–24), `avatar_url` (même CHECK préfixe bucket), `rank` (`int2` nullable, 1–14), `status` (`text`, CHECK `IN ('finished','dnf','dope')`), `level_reached` (`int2`, 1–30, défaut 1), `points` (`int2`, 0–100, défaut 0), `created_at`. Index unique partiel : `(race_id, profile_id) WHERE profile_id IS NOT NULL` |
| **`admin_users`** | `user_id` (`uuid` FK → `auth.users.id`) | `label` (`text`, 1–60, défaut `'Admin'`), `created_at` |
| **`live_races`** | `race_uid` (`text`, 8–80) | `stage_id` (CHECK 4 étapes), `stage_title` (1–60), `status` (CHECK `IN ('running','paused','finished','abandoned')`), `global_timer` (0–604800), `player_count` (1–14), `state_json` (`jsonb`, `pg_column_size <= 65536`), `active_announcement` (`text` nullable, ≤ 240), `started_at`, `updated_at` |
| **`live_race_commands`** | `id` (`bigint` identity) | `race_uid` (FK → `live_races.race_uid`), `command_type` (CHECK les 14 types exacts), `payload` (`jsonb`, ≤ 8192 octets), `status` (CHECK `IN ('pending','applied','failed')`, défaut `'pending'`), `result_note` (≤ 240), `created_by` (FK → `auth.users.id`), `created_at`, `applied_at` |
| **`game_settings`** | `id` (`int2`, CHECK `id = 1`, singleton) | `points_by_rank` (`jsonb`), `pif_paf_duration` (`int4`, 60–3600, défaut 600), `global_banner_text` (≤ 200), `global_banner_color` (CHECK `^#[0-9A-Fa-f]{6}$`), `global_banner_active` (`bool`), `maintenance_mode` (`bool`), `maintenance_message` (≤ 240), `stage_overrides` (`jsonb`, ≤ 32768 octets), `updated_at`, `updated_by` (FK → `auth.users.id`) |
| **`admin_audit_logs`** | `id` (`bigint` identity) | `actor_id` (FK → `auth.users.id`), `actor_email` (≤ 120), `action` (1–80), `target_type` (CHECK `IN ('live_race','race','race_result','profile','settings','system')`), `target_id` (≤ 80), `details` (`jsonb`, ≤ 8192 octets), `created_at` |

### 7.2 Triggers & Fonctions PostgreSQL
- `profiles_set_updated_at` (`handle_updated_at()`), `trg_live_races_updated_at` (`touch_updated_at()`), `trg_game_settings_updated_at` (`touch_updated_at()`).
- **`trg_guard_live_race_command_update`** (`guard_live_race_command_update()` avec `SET search_path TO ''`) : empêche toute modification des colonnes immuables (`race_uid`, `command_type`, `payload`, `created_by`, `created_at`) lors de l'acquittement par un client, et renseigne automatiquement `applied_at = now()` au passage en `'applied'` ou `'failed'`.

### 7.3 Matrice des politiques RLS
Condition « Admin » utilisée dans les politiques (optimisée avec `(SELECT auth.jwt())` / `(SELECT auth.uid())` pour l'initPlan PostgreSQL) :
`((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin' OR EXISTS (SELECT 1 FROM admin_users au WHERE au.user_id = (SELECT auth.uid()))`

| Table / Bucket | `SELECT` | `INSERT` | `UPDATE` | `DELETE` |
| :--- | :--- | :--- | :--- | :--- |
| `profiles` | Public (`anon`, `auth`) | Public (nom 1–24) | Public (`id > 0`, nom 1–24) | **Admin uniquement** |
| `races` | Public | Public (4 `stage_id`, 1–14 joueurs) | **Admin uniquement** | **Admin uniquement** |
| `race_results` | Public | Public (status valide, nom 1–24) | **Admin uniquement** | **Admin uniquement** |
| `live_races` | Public | Public (`stage_id`, 1–14, JSON ≤ 64 KB) | Public (`len(race_uid) >= 8`, mêmes checks) | **Admin uniquement** |
| `live_race_commands` | Public | **Admin uniquement** | Public **uniquement si `status = 'pending'` → `'applied'\|'failed'`** (+ trigger immuabilité) | **Admin uniquement** |
| `game_settings` | Public | — (ligne singleton `id = 1`) | **Admin uniquement** (`id = 1`) | — |
| `admin_users` | `authenticated` (uniquement sa propre ligne `user_id = auth.uid()`) | — (via Dashboard/SQL) | — | — |
| `admin_audit_logs` | **Admin uniquement** | **Admin uniquement** | — | — |
| `storage.objects` (`avatars`) | Public | Public (`bucket_id = 'avatars'`) | Public (`bucket_id = 'avatars'`) | **Admin uniquement** |

### 7.4 Realtime & Storage
- **Publication `supabase_realtime`** : `game_settings`, `live_race_commands`, `live_races`, `profiles`, `races`.
- **Bucket Storage `avatars`** : `public = true`, `file_size_limit = 524288` (512 KB), `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp']`.

---

## 8. Design System « Flanders Classics »

Défini dans `src/theme/flandersTheme.js` et implémenté dans `src/components/FlandersUI.js`.

### Palette (`COLORS`)
- **Surfaces sombres broadcast** : `bg: #0A0A0A`, `bgDeep: #050505`, `surface: #131313`, `surfaceElevated: #1A1A1A`, `surfaceMuted: #202020`.
- **Bordures** : `border: #262626`, `borderStrong: #3A3A3A`.
- **Textes** : `white: #FFFFFF`, `ink: #0A0A0A`, `textPrimary: #F5F5F5`, `textSecondary: #A0A0A0`, `textMuted: #686868`.
- **Accents plats signature** :
  - `yellow: #F7E300` (Flanders Yellow — CTA principaux, Enfer du Nord, 1er place)
  - `red: #E30613` (CX Red — Everest, urgences ≤ 30s, Pif Paf, actions destructives)
  - `purple: #8B2D7A` / `purpleBright: #A63A92` (Gravel Purple — Apéro Sprint, DOPÉ, post-arrivée)
  - `orange: #EE6C1E` (Business Orange — Mont Ventoux, crevaisons, 3e place)
  - `cyan: #62D4E3` (Dwars Cyan — infos, profils, tableau des scores, attente Pif Paf)
  - `green: #2ED573` (Validé / en direct / actif)
- **Contraste automatique** : toujours utiliser `getInkForColor(hex)` (retourne `#FFFFFF` sur rouge/violet, `#0A0A0A` sur jaune/cyan/orange/vert).

### Typographies (`FONTS`)
Chargées dynamiquement sur Web via Google Fonts dans `injectWebFlandersStyles()` :
- `display` : **`Archivo`** (titres 800/900 uppercase, corps)
- `pixel` : **`Silkscreen`** (eyebrows, badges de catégories, style rétro-broadcast)
- `mono` : **`JetBrains Mono`** (chronos, dossards, KPIs, métadonnées)

### Silhouettes asymétriques (`SHAPES`)
Signature visuelle constante sur toutes les cartes, boutons et badges : **coins haut-gauche et bas-droite nets (`0px`), coins haut-droite et bas-gauche arrondis** (`cardLg: 20`, `card: 16`, `button: 12`, `tile: 10`, `badge: 6`, `cornerBadge: bottomLeft 14`).

### Composants UI réutilisables (`src/components/FlandersUI.js`)
- `FlandersMonogram` : logo modulaire SVG `L'E / TP`.
- `CobbleRibbon` : ruban damier pavés SVG aux coins arrondis.
- `SectorBadge` : carré icône SVG (`cobble` | `climb` | `finish` | `sprint` | `bolt` | `number`).
- `MetaPill` : pilule rectangulaire bordée fine en monospace.
- `ElevationSparkline` : mini-profil altimétrique SVG avec dégradé et point d'arrivée.
- `BroadcastHeader` : en-tête unifié avec filet vertical coloré, bouton retour, action droite et monogramme en coin.
- `FlandersButton` : bouton CTA asymétrique (`variant: 'solid' | 'outline' | 'ghost'`).

### Responsive & Raccourcis clavier Web
- Breakpoints (`LAYOUT`) : `maxContentWidth: 1080`, `maxRaceWidth: 1280`, `tabletBreakpoint: 720`, `desktopBreakpoint: 1024`.
- Grille de course adaptative (`GameScreen`) : 2–3 colonnes sur mobile, 4 sur tablette (`≥ 720px`), 5 sur desktop (`≥ 1060px`), hauteur de carte calculée dynamiquement (min `94px`, max `148px`).
- Raccourcis clavier (`useKeyboardShortcuts`) :
  - `HomeScreen` : `Entrée` lance une course.
  - `PlayersScreen` : `+` / `N` nouveau coureur, `Entrée` continuer, `Échap` fermer modal.
  - `StageSelectionScreen` : `1`–`4` sélectionner étape, `Entrée` lancer, `Échap` fermer modal.
  - `GameScreen` : `Espace` / `P` pause, `1`–`9` & `0` valider le coureur 1–10, `Échap` fermer modal / quitter.

---

## 9. Sécurité, Confidentialité & PWA

### En-têtes HTTP & CSP (`vercel.json`)
- **CSP stricte** : `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://ucqglcxhelctptcbivfg.supabase.co; connect-src 'self' https://ucqglcxhelctptcbivfg.supabase.co wss://ucqglcxhelctptcbivfg.supabase.co; object-src 'none'; frame-ancestors 'none'; upgrade-insecure-requests`.
- Autres en-têtes : `HSTS` (2 ans + preload), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (seule `camera=(self)` autorisée), `COOP: same-origin`, `CORP: same-origin`.

### Sécurité applicative (`security.js` & `imageSecurity.js`)
- `safeJsonParse` : rejette tout payload > `2.5 MB` et supprime les clés `__proto__`, `constructor`, `prototype`.
- `sanitizePlayerName` : supprime les caractères de contrôle, bidi-spoofing (`U+202A`–`U+202E`, `U+2066`–`U+2069`) et zero-width, limite à `24` caractères.
- `isSafeImageUri` : allowlist stricte (`data:image/(jpeg|jpg|png|webp);base64,...`, `blob:`, `file|content|ph|assets-library://` sans `..`, et URL publique du bucket Supabase `avatars`). Bloque `svg+xml`, `javascript:`, et toute URL externe arbitraire.
- **Traitement d'avatars Web (`imageSecurity.js`)** : accepte max `10 Mo` en entrée (`jpeg/png/webp`), recadre au centre en `256×256` sur un `<canvas>` offscreen et ré-encode en JPEG (qualité `0.78`), **supprimant automatiquement les métadonnées EXIF/GPS** et tout payload polyglotte.
- `sanitizeRaceState` : valide intégralement toute course restaurée contre `STAGES` (clamping de tous les timers, niveaux, classements, ravitos).

### Stockage local (`AsyncStorage`)
| Clé | Fichier | Contenu |
| :--- | :--- | :--- |
| `@letapegame:players:v1` | `storage.js` | Liste des coureurs de la startlist (max 14, sanitisée) |
| `@letapegame:active_race:v1` | `storage.js` | Sauvegarde automatique de la course en cours (toutes les 4s + background/pagehide) |
| `@letapegame:cached_profiles:v1` | `storage.js` | Cache offline des profils Supabase (max 200) |
| `@letapegame:game_settings:v1` | `adminService.js` | Cache offline de `game_settings` |

### PWA (`public/sw.js`, `public/manifest.webmanifest`, `src/utils/pwa.js`)
- Cache `letape-pwa-v1` : stratégie **network-first** sur les navigations (fallback `/index.html`), **cache-first avec refresh en arrière-plan** sur les bundles statiques same-origin.
- Ignore strictement les requêtes non-GET, cross-origin (Supabase) et `/_vercel/*`.
- `usePwaInstall()` gère `beforeinstallprompt` (Chrome/Edge/Android) et affiche un guide d'installation dédié sur Safari iOS/iPadOS.
- `useScreenWakeLock` + `expo-keep-awake` empêchent la mise en veille pendant une course active.

---

## 10. Commandes, Environnement & Tests

### Variables d'environnement (`.env.example`)
Créer un fichier `.env.local` (jamais commité) pour le développement local, et configurer les mêmes variables dans Vercel :
```env
EXPO_PUBLIC_SUPABASE_URL=https://ucqglcxhelctptcbivfg.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<clé publishable Supabase>
```

### Scripts `npm`
| Commande | Action |
| :--- | :--- |
| `npm run web` | Lance le serveur de dev Expo Web |
| `npm start` | Lance Expo (QR code mobile / web) |
| `npm run android` / `npm run ios` | Lance sur émulateur/appareil natif |
| `npm test` | Exécute les **20 tests unitaires** (`node --test tests/*.test.mjs`) |
| `npm run build` | Build de production Web (`npx expo export -p web` → `dist/`) |
| `npm run deploy` | Déploiement historique sur `gh-pages` (la prod principale est sur Vercel) |

### Couverture des tests (`tests/`)
- `tests/gameLogic.test.mjs` (7 tests) : ravito à 2 joueurs + anti double-comptage après vomi, crevaison unique, flux Pif Paf + transfert d'activateur, vomi post-arrivée → `DOPÉ`, `RACE_OVER` sur expiration DNF, détection `areAllEliminated`, `getPositions` et formatters.
- `tests/security.test.mjs` (6 tests) : `safeJsonParse` anti-prototype-pollution & taille, `sanitizePlayerName`, `isSafeImageUri`, `sanitizePlayersList`, `sanitizeRaceState`, `generateSecureId`/`secureRandom`.
- `tests/scoreboardLogic.test.mjs` (4 tests) : `computeResultPoints`, `buildRaceResultRows`, `aggregateLeaderboard` + filtres, allowlist URL avatar Supabase.
- `tests/adminLogic.test.mjs` (3 tests) : `normalizeGameSettings`, `resolveStageConfig` / `resolveStagesList` (non-mutation), `applyAdminRaceCommand` (toutes les commandes clés).

---

## 11. Conventions & Pièges critiques (À connaître absolument avant de coder)

1. **Ajouter ou renommer une étape (`stage_id`) nécessite 3 couches synchronisées** :
   - `src/data/StagesData.js` (`STAGES` et `STAGES_LIST`)
   - `src/utils/gameConfig.js` (`allowedIds` dans `normalizeStageOverrides`)
   - **Base de données Supabase** : contraintes `CHECK` et politiques RLS `with_check` sur `public.races` ET `public.live_races` (actuellement restreintes à `['enfer_du_nord', 'everest', 'la_soif', 'mont_ventoux']`).
2. **Changer de projet Supabase nécessite de mettre à jour l'URL à 3 endroits** :
   - `vercel.json` (`Content-Security-Policy` : `img-src` et `connect-src`)
   - `src/utils/security.js` (fallback dans `isSafeSupabaseAvatarUrl`)
   - Contraintes `CHECK` PostgreSQL sur `public.profiles.avatar_url` et `public.race_results.avatar_url`.
3. **Pureté des modules testés sous Node ESM** :
   - `package.json` ne définit **pas** `"type": "module"` (pour compatibilité Metro/Expo).
   - Les fichiers dans `src/utils/` importés par `tests/*.test.mjs` (`gameLogic.js`, `security.js`, `scoreboardLogic.js`, `gameConfig.js`, `adminRaceCommands.js`, `StagesData.js`) **ne doivent jamais importer** `react-native`, `expo-*` ou `@react-native-async-storage/async-storage`, et doivent conserver les extensions `.js` explicites dans leurs imports relatifs (`import ... from './security.js'`).
4. **Compatibilité Web / React Native (`react-native-web`)** :
   - Ne **jamais** utiliser `Alert.alert()` (non fiable sur Web) → toujours utiliser des `Modal` stylisées Flanders.
   - Toujours passer `useNativeDriver: Platform.OS !== 'web'` aux `Animated.timing/spring` (et `useNativeDriver: false` pour les propriétés de layout `left`/`top`).
   - Respecter la **CSP stricte** de `vercel.json` : pas de `eval`, pas de script inline, pas de `fetch('data:...')` (utiliser `base64ToUint8Array`), pas d'URL image externe hors bucket Supabase.
5. **Ne jamais muter `STAGES` en place** :
   - Toujours passer par `resolveStageConfig(stageKey, STAGES[stageKey], gameSettings)` et `resolveStagesList(STAGES_LIST, gameSettings)` pour appliquer les `stage_overrides` administrateur.
6. **Comportements subtils / points d'attention connus** :
   - **`HomeScreen.js` raccourci `Ctrl+Shift+A`** : `useKeyboardShortcuts.js` ignore par défaut les événements avec `ctrlKey || metaKey || altKey`, donc le raccourci `Ctrl+Shift+A` déclaré dans `HomeScreen.js` est actuellement filtré en amont (l'accès reste assuré par le bouton `⚙ DIRECTION DE COURSE` et l'URL `/admin`).
   - **`clearAllLocalData()` (`storage.js`)** : supprime les 3 clés de `storage.js` mais ne supprime pas `@letapegame:game_settings:v1` (gérée dans `adminService.js`).
   - **Télémétrie live (`serializeCompactLiveState`)** : les photos locales `data:` ne sont volontairement **pas** envoyées dans `live_races.state_json` (seules les URLs Supabase publiques sont incluses) afin de respecter la limite DB de `64 KB` (`pg_column_size(state_json) <= 65536`).
   - **Sécurité / Secrets** : ne jamais exposer de clé `service_role`, ne jamais lire ni commiter `.env.local` ou `recovery-codes.txt`. Le frontend n'utilise que la clé publishable avec RLS.
