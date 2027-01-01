-- ============================================================================
-- Migration : Mode Compagnon QR Code (live_races.join_code, claims & actions)
-- ============================================================================
-- Objectifs :
--   1. Ajouter live_races.join_code (code PIN à 4 chiffres, nullable).
--   2. Créer public.live_companion_claims (exclusivité atomique d'un dossard
--      par appareil, libérable par le Host ou le compagnon avec le bon PIN).
--   3. Créer public.live_companion_actions (file d'actions ADVANCE / VOMI
--      sécurisée par vérification race_uid + join_code + claim existant).
--   4. Ajouter un trigger d'immutabilité sur live_companion_actions.
--   5. Publier live_companion_claims et live_companion_actions en Realtime.
-- ============================================================================

-- 1. Code PIN 4 chiffres sur les courses en direct
ALTER TABLE public.live_races
  ADD COLUMN IF NOT EXISTS join_code text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'live_races_join_code_check'
      AND conrelid = 'public.live_races'::regclass
  ) THEN
    ALTER TABLE public.live_races
      ADD CONSTRAINT live_races_join_code_check
      CHECK (join_code IS NULL OR join_code ~ '^[0-9]{4}$'::text);
  END IF;
END $$;

-- 2. Revendication des dossards par appareil (PK composite = exclusivité atomique)
CREATE TABLE IF NOT EXISTS public.live_companion_claims (
  race_uid text NOT NULL REFERENCES public.live_races(race_uid) ON DELETE CASCADE,
  player_id text NOT NULL,
  device_id text NOT NULL,
  join_code text NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (race_uid, player_id),
  CONSTRAINT live_companion_claims_player_id_check CHECK (
    char_length(TRIM(BOTH FROM player_id)) >= 1
    AND char_length(TRIM(BOTH FROM player_id)) <= 64
  ),
  CONSTRAINT live_companion_claims_device_id_check CHECK (
    char_length(TRIM(BOTH FROM device_id)) >= 8
    AND char_length(TRIM(BOTH FROM device_id)) <= 80
  ),
  CONSTRAINT live_companion_claims_join_code_check CHECK (
    join_code ~ '^[0-9]{4}$'::text
  )
);

CREATE INDEX IF NOT EXISTS idx_live_companion_claims_device
  ON public.live_companion_claims (race_uid, device_id);

ALTER TABLE public.live_companion_claims ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read live_companion_claims" ON public.live_companion_claims;
CREATE POLICY "Public read live_companion_claims" ON public.live_companion_claims
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public insert live_companion_claims" ON public.live_companion_claims;
CREATE POLICY "Public insert live_companion_claims" ON public.live_companion_claims
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.live_races lr
      WHERE lr.race_uid = live_companion_claims.race_uid
        AND lr.join_code IS NOT NULL
        AND lr.join_code = live_companion_claims.join_code
        AND lr.status = ANY (ARRAY['running'::text, 'paused'::text])
    )
  );

DROP POLICY IF EXISTS "Public delete live_companion_claims" ON public.live_companion_claims;
CREATE POLICY "Public delete live_companion_claims" ON public.live_companion_claims
  FOR DELETE TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.live_races lr
      WHERE lr.race_uid = live_companion_claims.race_uid
        AND lr.join_code IS NOT NULL
        AND lr.join_code = live_companion_claims.join_code
    )
    OR COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  );

-- 3. File d'actions envoyées par les téléphones compagnons vers le Host
CREATE TABLE IF NOT EXISTS public.live_companion_actions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  race_uid text NOT NULL REFERENCES public.live_races(race_uid) ON DELETE CASCADE,
  join_code text NOT NULL,
  device_id text NOT NULL,
  player_id text NOT NULL,
  action_type text NOT NULL,
  status text NOT NULL DEFAULT 'pending'::text,
  result_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT live_companion_actions_join_code_check CHECK (
    join_code ~ '^[0-9]{4}$'::text
  ),
  CONSTRAINT live_companion_actions_device_id_check CHECK (
    char_length(TRIM(BOTH FROM device_id)) >= 8
    AND char_length(TRIM(BOTH FROM device_id)) <= 80
  ),
  CONSTRAINT live_companion_actions_player_id_check CHECK (
    char_length(TRIM(BOTH FROM player_id)) >= 1
    AND char_length(TRIM(BOTH FROM player_id)) <= 64
  ),
  CONSTRAINT live_companion_actions_action_type_check CHECK (
    action_type = ANY (ARRAY['ADVANCE'::text, 'VOMI'::text])
  ),
  CONSTRAINT live_companion_actions_status_check CHECK (
    status = ANY (ARRAY['pending'::text, 'applied'::text, 'rejected'::text])
  ),
  CONSTRAINT live_companion_actions_result_note_check CHECK (
    result_note IS NULL OR char_length(result_note) <= 240
  )
);

CREATE INDEX IF NOT EXISTS idx_live_companion_actions_race_status
  ON public.live_companion_actions (race_uid, status, id);

-- Trigger d'immutabilité des métadonnées et horodatage automatique
CREATE OR REPLACE FUNCTION public.guard_live_companion_action_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.race_uid IS DISTINCT FROM OLD.race_uid
     OR NEW.join_code IS DISTINCT FROM OLD.join_code
     OR NEW.device_id IS DISTINCT FROM OLD.device_id
     OR NEW.player_id IS DISTINCT FROM OLD.player_id
     OR NEW.action_type IS DISTINCT FROM OLD.action_type
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Companion action metadata is immutable';
  END IF;

  IF NEW.status IN ('applied', 'rejected') AND OLD.processed_at IS NULL THEN
    NEW.processed_at = now();
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_live_companion_action_update ON public.live_companion_actions;
CREATE TRIGGER trg_guard_live_companion_action_update
  BEFORE UPDATE ON public.live_companion_actions
  FOR EACH ROW EXECUTE FUNCTION public.guard_live_companion_action_update();

ALTER TABLE public.live_companion_actions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read live_companion_actions" ON public.live_companion_actions;
CREATE POLICY "Public read live_companion_actions" ON public.live_companion_actions
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public insert live_companion_actions" ON public.live_companion_actions;
CREATE POLICY "Public insert live_companion_actions" ON public.live_companion_actions
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    action_type = ANY (ARRAY['ADVANCE'::text, 'VOMI'::text])
    AND status = 'pending'::text
    AND EXISTS (
      SELECT 1
      FROM public.live_races lr
      WHERE lr.race_uid = live_companion_actions.race_uid
        AND lr.join_code IS NOT NULL
        AND lr.join_code = live_companion_actions.join_code
        AND lr.status = ANY (ARRAY['running'::text, 'paused'::text])
    )
    AND EXISTS (
      SELECT 1
      FROM public.live_companion_claims lc
      WHERE lc.race_uid = live_companion_actions.race_uid
        AND lc.player_id = live_companion_actions.player_id
        AND lc.device_id = live_companion_actions.device_id
    )
  );

DROP POLICY IF EXISTS "Clients acknowledge live_companion_actions" ON public.live_companion_actions;
CREATE POLICY "Clients acknowledge live_companion_actions" ON public.live_companion_actions
  FOR UPDATE TO anon, authenticated
  USING (status = 'pending'::text)
  WITH CHECK (status = ANY (ARRAY['applied'::text, 'rejected'::text]));

DROP POLICY IF EXISTS "Admin delete live_companion_actions" ON public.live_companion_actions;
CREATE POLICY "Admin delete live_companion_actions" ON public.live_companion_actions
  FOR DELETE TO authenticated
  USING (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  );

-- 4. Publication Realtime
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['live_companion_claims', 'live_companion_actions']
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
