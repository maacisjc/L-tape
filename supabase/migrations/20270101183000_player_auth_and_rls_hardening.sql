-- ============================================================================
-- Migration : Authentification joueur optionnelle & durcissement RLS
-- ============================================================================
-- Objectifs :
--   1. Ajouter profiles.user_id (uuid nullable, unique partiel) -> auth.users(id).
--   2. Durcir les politiques RLS sur public.profiles (mode hybride) :
--        - Lecture publique inchangée.
--        - Profil vérifié (user_id IS NOT NULL) : UPDATE réservé au propriétaire
--          (auth.uid() = user_id) ou à un admin.
--        - Profil invité (user_id IS NULL) : modifiable par un invité (user_id
--          doit rester NULL) et revendicable par un utilisateur connecté.
--        - Le propriétaire peut dissocier son profil (remettre user_id à NULL).
--   3. Durcir les politiques RLS INSERT sur public.races et public.race_results
--      (fenêtre récente 10 min / 15 min, illimitée pour admin, cohérence
--      status/rank, validation stricte client_race_uid/duration/points) sans
--      casser le mode Invité ni l'idempotence client_race_uid.
--   4. Conserver intactes les contraintes CHECK des 4 étapes et du préfixe
--      avatar_url (Supabase Storage bucket `avatars`).
-- ============================================================================

-- 1. Liaison optionnelle profil <-> compte Auth Supabase
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_user_id_uidx
  ON public.profiles (user_id)
  WHERE user_id IS NOT NULL;

-- 2. Politiques RLS durcies sur public.profiles
--    Note : conserve "Public read profiles" (SELECT) et "Admin delete profiles" (DELETE).
DROP POLICY IF EXISTS "Public insert profiles" ON public.profiles;
DROP POLICY IF EXISTS "Public update profiles" ON public.profiles;
DROP POLICY IF EXISTS "Anon insert guest profiles" ON public.profiles;
DROP POLICY IF EXISTS "Authenticated insert profiles" ON public.profiles;
DROP POLICY IF EXISTS "Anon update guest profiles" ON public.profiles;
DROP POLICY IF EXISTS "Authenticated update profiles" ON public.profiles;

CREATE POLICY "Anon insert guest profiles" ON public.profiles
  FOR INSERT TO anon
  WITH CHECK (
    user_id IS NULL
    AND char_length(TRIM(BOTH FROM name)) >= 1
    AND char_length(TRIM(BOTH FROM name)) <= 24
  );

CREATE POLICY "Authenticated insert profiles" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    char_length(TRIM(BOTH FROM name)) >= 1
    AND char_length(TRIM(BOTH FROM name)) <= 24
    AND (
      user_id IS NULL
      OR user_id = (SELECT auth.uid())
      OR COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
      OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
    )
  );

CREATE POLICY "Anon update guest profiles" ON public.profiles
  FOR UPDATE TO anon
  USING (user_id IS NULL)
  WITH CHECK (
    user_id IS NULL
    AND char_length(TRIM(BOTH FROM name)) >= 1
    AND char_length(TRIM(BOTH FROM name)) <= 24
  );

CREATE POLICY "Authenticated update profiles" ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    user_id IS NULL
    OR user_id = (SELECT auth.uid())
    OR COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    char_length(TRIM(BOTH FROM name)) >= 1
    AND char_length(TRIM(BOTH FROM name)) <= 24
    AND (
      user_id IS NULL
      OR user_id = (SELECT auth.uid())
      OR COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
      OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
    )
  );

-- 3. Politiques RLS durcies sur public.races
--    Note : conserve "Public read races", "Admin update races", "Admin delete races".
DROP POLICY IF EXISTS "Public insert races" ON public.races;

CREATE POLICY "Public insert races" ON public.races
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    stage_id = ANY (ARRAY['enfer_du_nord'::text, 'everest'::text, 'la_soif'::text, 'mont_ventoux'::text])
    AND player_count >= 1
    AND player_count <= 14
    AND char_length(TRIM(BOTH FROM client_race_uid)) >= 8
    AND char_length(TRIM(BOTH FROM client_race_uid)) <= 80
    AND char_length(TRIM(BOTH FROM stage_title)) >= 1
    AND char_length(TRIM(BOTH FROM stage_title)) <= 60
    AND duration_seconds >= 0
    AND duration_seconds <= 604800
    AND (
      (completed_at >= (now() - interval '10 minutes') AND completed_at <= (now() + interval '5 minutes'))
      OR COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
      OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
    )
  );

-- 4. Politiques RLS durcies sur public.race_results
--    Note : conserve "Public read race_results", "Admin update race_results", "Admin delete race_results".
DROP POLICY IF EXISTS "Public insert race_results" ON public.race_results;

CREATE POLICY "Public insert race_results" ON public.race_results
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    status = ANY (ARRAY['finished'::text, 'dnf'::text, 'dope'::text])
    AND char_length(TRIM(BOTH FROM player_name)) >= 1
    AND char_length(TRIM(BOTH FROM player_name)) <= 24
    AND level_reached >= 1
    AND level_reached <= 30
    AND points >= 0
    AND points <= 100
    AND (
      (status = 'finished'::text AND rank IS NOT NULL AND rank >= 1 AND rank <= 14)
      OR (status = ANY (ARRAY['dnf'::text, 'dope'::text]) AND rank IS NULL)
    )
    AND (
      EXISTS (
        SELECT 1
        FROM public.races r
        WHERE r.id = race_id
          AND r.completed_at >= (now() - interval '15 minutes')
      )
      OR COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
      OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
    )
  );
