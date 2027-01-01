-- ============================================================================
-- Baseline du schéma Supabase existant — L'Étape (LetapeGame)
-- ============================================================================
-- Reflète fidèlement les 3 migrations déjà appliquées en production :
--   1. 20261231190546_create_profiles_races_and_scoreboard
--   2. 20261231192813_add_admin_control_and_live_races
--   3. 20261231192854_optimize_admin_rls_initplan_and_fk_indexes
--
-- IMPORTANT : ce fichier est un baseline idempotent destiné au versioning Git
-- et à la reconstruction d'un environnement neuf. NE PAS le ré-exécuter sur la
-- base de production existante (appliquer uniquement les migrations ultérieures).
-- ============================================================================

-- 1. Fonctions de trigger
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_live_race_command_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.race_uid IS DISTINCT FROM OLD.race_uid
     OR NEW.command_type IS DISTINCT FROM OLD.command_type
     OR NEW.payload IS DISTINCT FROM OLD.payload
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Command metadata is immutable';
  END IF;

  IF NEW.status IN ('applied', 'failed') AND OLD.applied_at IS NULL THEN
    NEW.applied_at = now();
  END IF;

  RETURN NEW;
END;
$function$;

-- 2. Tables du schéma public
CREATE TABLE IF NOT EXISTS public.profiles (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  normalized_name text GENERATED ALWAYS AS (lower(TRIM(BOTH FROM name))) STORED NOT NULL,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_name_check CHECK (
    char_length(TRIM(BOTH FROM name)) >= 1
    AND char_length(TRIM(BOTH FROM name)) <= 24
  ),
  CONSTRAINT profiles_avatar_url_check CHECK (
    avatar_url IS NULL
    OR (
      char_length(avatar_url) <= 500
      AND avatar_url LIKE 'https://ucqglcxhelctptcbivfg.supabase.co/storage/v1/object/public/avatars/%'
    )
  )
);

CREATE TABLE IF NOT EXISTS public.races (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_race_uid text NOT NULL,
  stage_id text NOT NULL,
  stage_title text NOT NULL,
  duration_seconds integer NOT NULL,
  player_count smallint NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT races_client_race_uid_key UNIQUE (client_race_uid),
  CONSTRAINT races_client_race_uid_check CHECK (
    char_length(TRIM(BOTH FROM client_race_uid)) >= 8
    AND char_length(TRIM(BOTH FROM client_race_uid)) <= 80
  ),
  CONSTRAINT races_duration_seconds_check CHECK (
    duration_seconds >= 0 AND duration_seconds <= 604800
  ),
  CONSTRAINT races_player_count_check CHECK (
    player_count >= 1 AND player_count <= 14
  ),
  CONSTRAINT races_stage_id_check CHECK (
    stage_id = ANY (ARRAY['enfer_du_nord'::text, 'everest'::text, 'la_soif'::text, 'mont_ventoux'::text])
  ),
  CONSTRAINT races_stage_title_check CHECK (
    char_length(TRIM(BOTH FROM stage_title)) >= 1
    AND char_length(TRIM(BOTH FROM stage_title)) <= 60
  )
);

CREATE TABLE IF NOT EXISTS public.race_results (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  race_id bigint NOT NULL REFERENCES public.races(id) ON DELETE CASCADE,
  profile_id bigint REFERENCES public.profiles(id) ON DELETE SET NULL,
  player_name text NOT NULL,
  avatar_url text,
  rank smallint,
  status text NOT NULL,
  level_reached smallint NOT NULL DEFAULT 1,
  points smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT race_results_avatar_url_check CHECK (
    avatar_url IS NULL
    OR (
      char_length(avatar_url) <= 500
      AND avatar_url LIKE 'https://ucqglcxhelctptcbivfg.supabase.co/storage/v1/object/public/avatars/%'
    )
  ),
  CONSTRAINT race_results_level_reached_check CHECK (
    level_reached >= 1 AND level_reached <= 30
  ),
  CONSTRAINT race_results_player_name_check CHECK (
    char_length(TRIM(BOTH FROM player_name)) >= 1
    AND char_length(TRIM(BOTH FROM player_name)) <= 24
  ),
  CONSTRAINT race_results_points_check CHECK (
    points >= 0 AND points <= 100
  ),
  CONSTRAINT race_results_rank_check CHECK (
    rank IS NULL OR (rank >= 1 AND rank <= 14)
  ),
  CONSTRAINT race_results_status_check CHECK (
    status = ANY (ARRAY['finished'::text, 'dnf'::text, 'dope'::text])
  )
);

CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Admin'::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admin_users_label_check CHECK (
    char_length(TRIM(BOTH FROM label)) >= 1
    AND char_length(TRIM(BOTH FROM label)) <= 60
  )
);

CREATE TABLE IF NOT EXISTS public.live_races (
  race_uid text PRIMARY KEY,
  stage_id text NOT NULL,
  stage_title text NOT NULL,
  status text NOT NULL DEFAULT 'running'::text,
  global_timer integer NOT NULL DEFAULT 0,
  player_count smallint NOT NULL DEFAULT 1,
  state_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  active_announcement text,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT live_races_active_announcement_check CHECK (
    active_announcement IS NULL OR char_length(active_announcement) <= 240
  ),
  CONSTRAINT live_races_global_timer_check CHECK (
    global_timer >= 0 AND global_timer <= 604800
  ),
  CONSTRAINT live_races_player_count_check CHECK (
    player_count >= 1 AND player_count <= 14
  ),
  CONSTRAINT live_races_race_uid_check CHECK (
    char_length(TRIM(BOTH FROM race_uid)) >= 8
    AND char_length(TRIM(BOTH FROM race_uid)) <= 80
  ),
  CONSTRAINT live_races_stage_id_check CHECK (
    stage_id = ANY (ARRAY['enfer_du_nord'::text, 'everest'::text, 'la_soif'::text, 'mont_ventoux'::text])
  ),
  CONSTRAINT live_races_stage_title_check CHECK (
    char_length(TRIM(BOTH FROM stage_title)) >= 1
    AND char_length(TRIM(BOTH FROM stage_title)) <= 60
  ),
  CONSTRAINT live_races_state_json_check CHECK (
    pg_column_size(state_json) <= 65536
  ),
  CONSTRAINT live_races_status_check CHECK (
    status = ANY (ARRAY['running'::text, 'paused'::text, 'finished'::text, 'abandoned'::text])
  )
);

CREATE TABLE IF NOT EXISTS public.live_race_commands (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  race_uid text NOT NULL REFERENCES public.live_races(race_uid) ON DELETE CASCADE,
  command_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'::text,
  result_note text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  applied_at timestamptz,
  CONSTRAINT live_race_commands_command_type_check CHECK (
    command_type = ANY (ARRAY[
      'PAUSE'::text,
      'RESUME'::text,
      'ADVANCE_PLAYER'::text,
      'REWIND_PLAYER'::text,
      'SET_PLAYER_LEVEL'::text,
      'ADJUST_PLAYER_TIMER'::text,
      'SET_PLAYER_STATUS'::text,
      'TRIGGER_PUNCTURE'::text,
      'CLEAR_PUNCTURE'::text,
      'TRIGGER_RAVITO'::text,
      'ADJUST_PIF_PAF'::text,
      'ANNOUNCEMENT'::text,
      'FORCE_FINISH'::text,
      'FORCE_ABORT'::text
    ])
  ),
  CONSTRAINT live_race_commands_payload_check CHECK (
    pg_column_size(payload) <= 8192
  ),
  CONSTRAINT live_race_commands_result_note_check CHECK (
    result_note IS NULL OR char_length(result_note) <= 240
  ),
  CONSTRAINT live_race_commands_status_check CHECK (
    status = ANY (ARRAY['pending'::text, 'applied'::text, 'failed'::text])
  )
);

CREATE TABLE IF NOT EXISTS public.game_settings (
  id smallint PRIMARY KEY DEFAULT 1,
  points_by_rank jsonb NOT NULL DEFAULT '{"1": 10, "2": 6, "3": 4, "4": 3, "5": 2, "default": 1}'::jsonb,
  pif_paf_duration integer NOT NULL DEFAULT 600,
  global_banner_text text,
  global_banner_color text NOT NULL DEFAULT '#F7E300'::text,
  global_banner_active boolean NOT NULL DEFAULT false,
  maintenance_mode boolean NOT NULL DEFAULT false,
  maintenance_message text,
  stage_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT game_settings_global_banner_color_check CHECK (
    global_banner_color ~ '^#[0-9A-Fa-f]{6}$'::text
  ),
  CONSTRAINT game_settings_global_banner_text_check CHECK (
    global_banner_text IS NULL OR char_length(global_banner_text) <= 200
  ),
  CONSTRAINT game_settings_id_check CHECK (id = 1),
  CONSTRAINT game_settings_maintenance_message_check CHECK (
    maintenance_message IS NULL OR char_length(maintenance_message) <= 240
  ),
  CONSTRAINT game_settings_pif_paf_duration_check CHECK (
    pif_paf_duration >= 60 AND pif_paf_duration <= 3600
  ),
  CONSTRAINT game_settings_stage_overrides_check CHECK (
    pg_column_size(stage_overrides) <= 32768
  )
);

INSERT INTO public.game_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email text,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admin_audit_logs_action_check CHECK (
    char_length(TRIM(BOTH FROM action)) >= 1
    AND char_length(TRIM(BOTH FROM action)) <= 80
  ),
  CONSTRAINT admin_audit_logs_actor_email_check CHECK (
    actor_email IS NULL OR char_length(actor_email) <= 120
  ),
  CONSTRAINT admin_audit_logs_details_check CHECK (
    pg_column_size(details) <= 8192
  ),
  CONSTRAINT admin_audit_logs_target_id_check CHECK (
    target_id IS NULL OR char_length(target_id) <= 80
  ),
  CONSTRAINT admin_audit_logs_target_type_check CHECK (
    target_type = ANY (ARRAY['live_race'::text, 'race'::text, 'race_result'::text, 'profile'::text, 'settings'::text, 'system'::text])
  )
);

-- 3. Index
CREATE UNIQUE INDEX IF NOT EXISTS profiles_normalized_name_uidx ON public.profiles USING btree (normalized_name);
CREATE INDEX IF NOT EXISTS profiles_updated_at_idx ON public.profiles USING btree (updated_at DESC);

CREATE INDEX IF NOT EXISTS races_completed_at_idx ON public.races USING btree (completed_at DESC);
CREATE INDEX IF NOT EXISTS races_stage_id_completed_at_idx ON public.races USING btree (stage_id, completed_at DESC);

CREATE INDEX IF NOT EXISTS race_results_profile_id_idx ON public.race_results USING btree (profile_id);
CREATE INDEX IF NOT EXISTS race_results_race_id_idx ON public.race_results USING btree (race_id);
CREATE UNIQUE INDEX IF NOT EXISTS race_results_race_profile_uidx
  ON public.race_results USING btree (race_id, profile_id)
  WHERE profile_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_live_races_status_updated ON public.live_races USING btree (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_race_commands_created_by ON public.live_race_commands USING btree (created_by);
CREATE INDEX IF NOT EXISTS idx_live_race_commands_race_status ON public.live_race_commands USING btree (race_uid, status, id);
CREATE INDEX IF NOT EXISTS idx_game_settings_updated_by ON public.game_settings USING btree (updated_by);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_actor_id ON public.admin_audit_logs USING btree (actor_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON public.admin_audit_logs USING btree (created_at DESC);

-- 4. Triggers
DROP TRIGGER IF EXISTS profiles_set_updated_at ON public.profiles;
CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_live_races_updated_at ON public.live_races;
CREATE TRIGGER trg_live_races_updated_at
  BEFORE UPDATE ON public.live_races
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_game_settings_updated_at ON public.game_settings;
CREATE TRIGGER trg_game_settings_updated_at
  BEFORE UPDATE ON public.game_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_guard_live_race_command_update ON public.live_race_commands;
CREATE TRIGGER trg_guard_live_race_command_update
  BEFORE UPDATE ON public.live_race_commands
  FOR EACH ROW EXECUTE FUNCTION public.guard_live_race_command_update();

-- 5. Activation RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.races ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.race_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_races ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_race_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- 6. Politiques RLS du baseline
-- profiles
DROP POLICY IF EXISTS "Public read profiles" ON public.profiles;
CREATE POLICY "Public read profiles" ON public.profiles
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public insert profiles" ON public.profiles;
CREATE POLICY "Public insert profiles" ON public.profiles
  FOR INSERT TO anon, authenticated
  WITH CHECK (char_length(TRIM(BOTH FROM name)) >= 1 AND char_length(TRIM(BOTH FROM name)) <= 24);

DROP POLICY IF EXISTS "Public update profiles" ON public.profiles;
CREATE POLICY "Public update profiles" ON public.profiles
  FOR UPDATE TO anon, authenticated
  USING (id > 0)
  WITH CHECK (char_length(TRIM(BOTH FROM name)) >= 1 AND char_length(TRIM(BOTH FROM name)) <= 24);

DROP POLICY IF EXISTS "Admin delete profiles" ON public.profiles;
CREATE POLICY "Admin delete profiles" ON public.profiles
  FOR DELETE TO authenticated
  USING (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  );

-- races
DROP POLICY IF EXISTS "Public read races" ON public.races;
CREATE POLICY "Public read races" ON public.races
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public insert races" ON public.races;
CREATE POLICY "Public insert races" ON public.races
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    stage_id = ANY (ARRAY['enfer_du_nord'::text, 'everest'::text, 'la_soif'::text, 'mont_ventoux'::text])
    AND player_count >= 1 AND player_count <= 14
  );

DROP POLICY IF EXISTS "Admin update races" ON public.races;
CREATE POLICY "Admin update races" ON public.races
  FOR UPDATE TO authenticated
  USING (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    stage_id = ANY (ARRAY['enfer_du_nord'::text, 'everest'::text, 'la_soif'::text, 'mont_ventoux'::text])
    AND player_count >= 1 AND player_count <= 14
    AND (
      COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
      OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Admin delete races" ON public.races;
CREATE POLICY "Admin delete races" ON public.races
  FOR DELETE TO authenticated
  USING (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  );

-- race_results
DROP POLICY IF EXISTS "Public read race_results" ON public.race_results;
CREATE POLICY "Public read race_results" ON public.race_results
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public insert race_results" ON public.race_results;
CREATE POLICY "Public insert race_results" ON public.race_results
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    status = ANY (ARRAY['finished'::text, 'dnf'::text, 'dope'::text])
    AND char_length(TRIM(BOTH FROM player_name)) >= 1
    AND char_length(TRIM(BOTH FROM player_name)) <= 24
  );

DROP POLICY IF EXISTS "Admin update race_results" ON public.race_results;
CREATE POLICY "Admin update race_results" ON public.race_results
  FOR UPDATE TO authenticated
  USING (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    status = ANY (ARRAY['finished'::text, 'dnf'::text, 'dope'::text])
    AND char_length(TRIM(BOTH FROM player_name)) >= 1
    AND char_length(TRIM(BOTH FROM player_name)) <= 24
    AND (
      COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
      OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Admin delete race_results" ON public.race_results;
CREATE POLICY "Admin delete race_results" ON public.race_results
  FOR DELETE TO authenticated
  USING (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  );

-- admin_users
DROP POLICY IF EXISTS "Users read own admin membership" ON public.admin_users;
CREATE POLICY "Users read own admin membership" ON public.admin_users
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- live_races
DROP POLICY IF EXISTS "Public read live_races" ON public.live_races;
CREATE POLICY "Public read live_races" ON public.live_races
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public insert live_races" ON public.live_races;
CREATE POLICY "Public insert live_races" ON public.live_races
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    stage_id = ANY (ARRAY['enfer_du_nord'::text, 'everest'::text, 'la_soif'::text, 'mont_ventoux'::text])
    AND player_count >= 1 AND player_count <= 14
    AND pg_column_size(state_json) <= 65536
  );

DROP POLICY IF EXISTS "Public update live_races" ON public.live_races;
CREATE POLICY "Public update live_races" ON public.live_races
  FOR UPDATE TO anon, authenticated
  USING (char_length(race_uid) >= 8)
  WITH CHECK (
    stage_id = ANY (ARRAY['enfer_du_nord'::text, 'everest'::text, 'la_soif'::text, 'mont_ventoux'::text])
    AND player_count >= 1 AND player_count <= 14
    AND pg_column_size(state_json) <= 65536
  );

DROP POLICY IF EXISTS "Admin delete live_races" ON public.live_races;
CREATE POLICY "Admin delete live_races" ON public.live_races
  FOR DELETE TO authenticated
  USING (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  );

-- live_race_commands
DROP POLICY IF EXISTS "Public read live_race_commands" ON public.live_race_commands;
CREATE POLICY "Public read live_race_commands" ON public.live_race_commands
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Admin insert live_race_commands" ON public.live_race_commands;
CREATE POLICY "Admin insert live_race_commands" ON public.live_race_commands
  FOR INSERT TO authenticated
  WITH CHECK (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "Clients acknowledge live_race_commands" ON public.live_race_commands;
CREATE POLICY "Clients acknowledge live_race_commands" ON public.live_race_commands
  FOR UPDATE TO anon, authenticated
  USING (status = 'pending'::text)
  WITH CHECK (status = ANY (ARRAY['applied'::text, 'failed'::text]));

DROP POLICY IF EXISTS "Admin delete live_race_commands" ON public.live_race_commands;
CREATE POLICY "Admin delete live_race_commands" ON public.live_race_commands
  FOR DELETE TO authenticated
  USING (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  );

-- game_settings
DROP POLICY IF EXISTS "Public read game_settings" ON public.game_settings;
CREATE POLICY "Public read game_settings" ON public.game_settings
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Admin update game_settings" ON public.game_settings;
CREATE POLICY "Admin update game_settings" ON public.game_settings
  FOR UPDATE TO authenticated
  USING (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    id = 1
    AND (
      COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
      OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
    )
  );

-- admin_audit_logs
DROP POLICY IF EXISTS "Admin read audit_logs" ON public.admin_audit_logs;
CREATE POLICY "Admin read audit_logs" ON public.admin_audit_logs
  FOR SELECT TO authenticated
  USING (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "Admin insert audit_logs" ON public.admin_audit_logs;
CREATE POLICY "Admin insert audit_logs" ON public.admin_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  );

-- 7. Bucket Storage avatars + politiques
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  524288,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read avatars" ON storage.objects;
CREATE POLICY "Public read avatars" ON storage.objects
  FOR SELECT TO anon, authenticated USING (bucket_id = 'avatars'::text);

DROP POLICY IF EXISTS "Public upload avatars" ON storage.objects;
CREATE POLICY "Public upload avatars" ON storage.objects
  FOR INSERT TO anon, authenticated WITH CHECK (bucket_id = 'avatars'::text);

DROP POLICY IF EXISTS "Public update avatars" ON storage.objects;
CREATE POLICY "Public update avatars" ON storage.objects
  FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'avatars'::text)
  WITH CHECK (bucket_id = 'avatars'::text);

DROP POLICY IF EXISTS "Admin delete avatars" ON storage.objects;
CREATE POLICY "Admin delete avatars" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'::text
    AND (
      COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
      OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
    )
  );

-- 8. Publication Realtime
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['game_settings', 'live_race_commands', 'live_races', 'profiles', 'races']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;
