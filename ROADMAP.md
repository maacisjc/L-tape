# ROADMAP.md — Chantiers mis de côté pour plus tard

Ce document recense les évolutions identifiées pour **L'Étape** (`LetapeGame`) qui sont volontairement reportées hors du périmètre actuel. Aucune implémentation applicative n'est incluse dans ce lot.

---

## 1. Mini-jeux de Ravito (mis en sourdine)
- **Décision actuelle** : mettre en sourdine les mini-jeux de ravito via un futur flag de configuration **`ravito_enabled: false`** (à intégrer dans `game_settings` / `src/utils/gameConfig.js`).
- **Contexte** : les ravitos actuels déclenchent une pause proposant des mini-jeux informatifs sans impact mécanique direct sur la course (Ding Ding, Viking, Grenouille, Autre).
- **Objectif futur** :
  - Piloter l'activation/désactivation depuis la console d'administration (`AdminSettingsTab.js`) sans casser l'existant.
  - Concevoir des mini-jeux de ravito avec un **véritable impact mécanique** sur la course (ex. bonus/malus de temps, immunité ou déclenchement de crevaison, récupération, modification de position).

## 2. Mode Tactique (variante avancée)
- **Décision actuelle** : conserver le **mode Festif** comme expérience par défaut unique pour garder une prise en main immédiate.
- **Objectif futur** : concevoir une variante avancée **Mode Tactique** clairement séparée du mode Festif (paramètres de course, gestion de l'effort/énergie, décisions stratégiques ou pénalités différenciées), sans alourdir ni complexifier le flux principal.

## 3. Mode Compagnon QR Code (multi-joueurs sur 1 téléphone inclus)
- **Décision actuelle** : la course repose sur un écran maître unique (`GameScreen.js`) synchronisé optionnellement avec la console `/admin` via `live_races` et `live_race_commands`.
- **Objectif futur** :
  - Permettre aux coureurs de rejoindre une course via un **QR Code** (vue compagnon dédiée sur leur propre téléphone pour suivre leur classement, leur chrono, leurs événements ou valider leurs actions).
  - Continuer à supporter nativement le cas où **plusieurs joueurs partagent un seul téléphone** (mode local / hybride).

## 4. Sécurisation des profils et du classement Supabase
- **Contexte actuel** : afin de permettre un usage immédiat sans friction ni compte joueur, plusieurs politiques RLS sur Supabase autorisent aujourd'hui les opérations publiques (`INSERT`/`UPDATE` sur `profiles`, `INSERT` sur `races` et `race_results`, `INSERT`/`UPDATE` sur `live_races`, `INSERT`/`UPDATE` dans le bucket Storage `avatars`).
- **Objectif futur** :
  - Durcir la sécurité des profils joueurs, des avatars et de l'enregistrement du classement (prévention de l'usurpation de profil, du spam de résultats, de l'altération d'avatars existants et des soumissions non autorisées).
  - Étudier des mécanismes adaptés à l'expérience de soirée (authentification légère / sessions anonymes Supabase, jetons de course signés ou Edge Functions de validation côté serveur, politiques RLS plus restrictives).
