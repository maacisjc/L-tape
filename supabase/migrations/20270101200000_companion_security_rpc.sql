-- ============================================================================
-- Migration : Durcissement sécurité Mode Compagnon (host_token + RPCs)
-- ============================================================================
-- Objectifs :
--   1. Ajouter public.live_races.host_token (nullable, haché SHA-256 à
--      l'insertion/mise à jour via trigger afin qu'aucun client compagnon ne
--      puisse jamais lire le secret en clair ni le réécrire après création).
--   2. Remplacer les policies publiques fragiles :
--        - DROP "Public delete live_companion_claims"
--        - DROP "Clients acknowledge live_companion_actions"
--      (conserve un DELETE admin-only sur live_companion_claims).
--   3. Exposer deux RPC SECURITY DEFINER (SET search_path = '') strictes :
--        - public.release_companion_claim(p_race_uid, p_player_id, p_host_token, p_device_id)
--        - public.ack_companion_action(p_action_id, p_race_uid, p_host_token, p_status, p_result_note)
-- ============================================================================

-- 1. Colonne host_token sur public.live_races
ALTER TABLE public.live_races
  ADD COLUMN IF NOT EXISTS host_token text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'live_races_host_token_check'
      AND conrelid = 'public.live_races'::regclass
  ) THEN
    ALTER TABLE public.live_races
      ADD CONSTRAINT live_races_host_token_check
      CHECK (
        host_token IS NULL
        OR (
          char_length(TRIM(BOTH FROM host_token)) >= 16
          AND char_length(TRIM(BOTH FROM host_token)) <= 128
        )
      );
  END IF;
END $$;

-- 2. Trigger de hachage SHA-256 & immutabilité de live_races.host_token
--    - À l'INSERT : hache le secret brut en 'sha256:<hex>' (jamais stocké en clair).
--    - À l'UPDATE : si NEW.host_token est NULL, conserve OLD.host_token ;
--      si fourni en clair, vérifie que son hash correspond à OLD.host_token
--      (ou l'initialise une seule fois si OLD.host_token était NULL).
CREATE OR REPLACE FUNCTION public.guard_live_race_host_token()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_raw text;
  v_hashed text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.host_token IS NOT NULL THEN
      v_raw := pg_catalog.btrim(NEW.host_token);
      IF v_raw LIKE 'sha256:%' THEN
        RAISE EXCEPTION 'Raw host_token required on insert';
      END IF;
      NEW.host_token := 'sha256:' || pg_catalog.encode(
        pg_catalog.sha256(pg_catalog.convert_to(v_raw, 'UTF8')),
        'hex'
      );
    END IF;
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF NEW.host_token IS NULL THEN
    NEW.host_token := OLD.host_token;
    RETURN NEW;
  END IF;

  v_raw := pg_catalog.btrim(NEW.host_token);

  IF v_raw LIKE 'sha256:%' THEN
    IF OLD.host_token IS NOT NULL AND v_raw IS NOT DISTINCT FROM OLD.host_token THEN
      NEW.host_token := OLD.host_token;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'host_token is immutable once set';
  END IF;

  v_hashed := 'sha256:' || pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_raw, 'UTF8')),
    'hex'
  );

  IF OLD.host_token IS NOT NULL AND OLD.host_token IS DISTINCT FROM v_hashed THEN
    RAISE EXCEPTION 'host_token is immutable once set';
  END IF;

  NEW.host_token := v_hashed;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_live_race_host_token ON public.live_races;
CREATE TRIGGER trg_guard_live_race_host_token
  BEFORE INSERT OR UPDATE ON public.live_races
  FOR EACH ROW EXECUTE FUNCTION public.guard_live_race_host_token();

-- 3. Révocation des policies publiques vulnérables
DROP POLICY IF EXISTS "Public delete live_companion_claims" ON public.live_companion_claims;
DROP POLICY IF EXISTS "Admin delete live_companion_claims" ON public.live_companion_claims;
CREATE POLICY "Admin delete live_companion_claims" ON public.live_companion_claims
  FOR DELETE TO authenticated
  USING (
    COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "Clients acknowledge live_companion_actions" ON public.live_companion_actions;

-- 4. RPC SECURITY DEFINER : release_companion_claim
CREATE OR REPLACE FUNCTION public.release_companion_claim(
  p_race_uid text,
  p_player_id text,
  p_host_token text DEFAULT NULL,
  p_device_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_race_uid text := pg_catalog.btrim(COALESCE(p_race_uid, ''));
  v_player_id text := pg_catalog.btrim(COALESCE(p_player_id, ''));
  v_host_token text := pg_catalog.btrim(COALESCE(p_host_token, ''));
  v_device_id text := pg_catalog.btrim(COALESCE(p_device_id, ''));
  v_hashed text;
  v_is_admin boolean := false;
  v_is_host boolean := false;
  v_is_owner boolean := false;
BEGIN
  IF v_race_uid = '' OR v_player_id = '' THEN
    RAISE EXCEPTION 'Invalid race_uid or player_id' USING ERRCODE = '22023';
  END IF;

  v_is_admin := COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()));

  IF NOT v_is_admin AND pg_catalog.char_length(v_host_token) >= 16 AND v_host_token NOT LIKE 'sha256:%' THEN
    v_hashed := 'sha256:' || pg_catalog.encode(
      pg_catalog.sha256(pg_catalog.convert_to(v_host_token, 'UTF8')),
      'hex'
    );
    SELECT EXISTS (
      SELECT 1
      FROM public.live_races lr
      WHERE lr.race_uid = v_race_uid
        AND lr.host_token IS NOT NULL
        AND lr.host_token = v_hashed
    ) INTO v_is_host;
  END IF;

  IF NOT v_is_admin AND NOT v_is_host AND pg_catalog.char_length(v_device_id) >= 8 THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.live_companion_claims lc
      WHERE lc.race_uid = v_race_uid
        AND lc.player_id = v_player_id
        AND lc.device_id = v_device_id
    ) INTO v_is_owner;
  END IF;

  IF NOT (v_is_admin OR v_is_host OR v_is_owner) THEN
    RAISE EXCEPTION 'Unauthorized to release companion claim' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.live_companion_claims lc
  WHERE lc.race_uid = v_race_uid
    AND lc.player_id = v_player_id;

  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.release_companion_claim(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_companion_claim(text, text, text, text) TO anon, authenticated;

-- 5. RPC SECURITY DEFINER : ack_companion_action
CREATE OR REPLACE FUNCTION public.ack_companion_action(
  p_action_id bigint,
  p_race_uid text,
  p_host_token text,
  p_status text,
  p_result_note text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_race_uid text := pg_catalog.btrim(COALESCE(p_race_uid, ''));
  v_host_token text := pg_catalog.btrim(COALESCE(p_host_token, ''));
  v_hashed text;
  v_is_admin boolean := false;
  v_is_host boolean := false;
BEGIN
  IF p_action_id IS NULL OR v_race_uid = '' THEN
    RAISE EXCEPTION 'Invalid action_id or race_uid' USING ERRCODE = '22023';
  END IF;

  IF p_status NOT IN ('applied', 'rejected') THEN
    RAISE EXCEPTION 'Invalid companion action status' USING ERRCODE = '22023';
  END IF;

  v_is_admin := COALESCE((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'admin'::text, false)
    OR EXISTS (SELECT 1 FROM public.admin_users au WHERE au.user_id = (SELECT auth.uid()));

  IF NOT v_is_admin AND pg_catalog.char_length(v_host_token) >= 16 AND v_host_token NOT LIKE 'sha256:%' THEN
    v_hashed := 'sha256:' || pg_catalog.encode(
      pg_catalog.sha256(pg_catalog.convert_to(v_host_token, 'UTF8')),
      'hex'
    );
    SELECT EXISTS (
      SELECT 1
      FROM public.live_races lr
      WHERE lr.race_uid = v_race_uid
        AND lr.host_token IS NOT NULL
        AND lr.host_token = v_hashed
    ) INTO v_is_host;
  END IF;

  IF NOT (v_is_admin OR v_is_host) THEN
    RAISE EXCEPTION 'Unauthorized to acknowledge companion action' USING ERRCODE = '42501';
  END IF;

  UPDATE public.live_companion_actions lca
  SET status = p_status,
      result_note = CASE
        WHEN p_result_note IS NULL OR pg_catalog.btrim(p_result_note) = '' THEN NULL
        ELSE pg_catalog.left(p_result_note, 240)
      END,
      processed_at = COALESCE(lca.processed_at, now())
  WHERE lca.id = p_action_id
    AND lca.race_uid = v_race_uid
    AND lca.status = 'pending';

  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.ack_companion_action(bigint, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ack_companion_action(bigint, text, text, text, text) TO anon, authenticated;
