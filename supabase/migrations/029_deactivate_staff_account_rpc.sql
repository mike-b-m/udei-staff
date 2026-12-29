CREATE OR REPLACE FUNCTION public.deactivate_staff_account(p_profile_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_role text;
  v_target_role text;
  v_disabled_at timestamptz;
  v_active_admin_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to deactivate staff accounts'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('staff-account-deactivation', 0));

  v_actor_role := public.get_user_role();
  IF coalesce(v_actor_role, '') NOT IN ('admin', 'administration') THEN
    RAISE EXCEPTION 'Only administrators can deactivate staff accounts'
      USING ERRCODE = '42501';
  END IF;
  IF p_profile_id IS NULL THEN
    RAISE EXCEPTION 'A staff profile ID is required'
      USING ERRCODE = '22023';
  END IF;
  IF p_profile_id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot deactivate your own account'
      USING ERRCODE = '42501';
  END IF;

  SELECT role, disabled_at
  INTO v_target_role, v_disabled_at
  FROM public.profiles
  WHERE id = p_profile_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff account not found'
      USING ERRCODE = 'P0002';
  END IF;
  IF coalesce(v_target_role, '') NOT IN ('admin', 'editor', 'administration', 'prof') THEN
    RAISE EXCEPTION 'Only staff accounts can be deactivated'
      USING ERRCODE = '22023';
  END IF;
  IF v_disabled_at IS NOT NULL THEN
    RAISE EXCEPTION 'This account is already disabled'
      USING ERRCODE = '23514';
  END IF;

  IF v_target_role = 'admin' THEN
    SELECT count(*)
    INTO v_active_admin_count
    FROM public.profiles
    WHERE role = 'admin'
      AND disabled_at IS NULL;

    IF v_active_admin_count <= 1 THEN
      RAISE EXCEPTION 'The last active administrator cannot be deactivated'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  UPDATE public.profiles
  SET disabled_at = now()
  WHERE id = p_profile_id;
END;
$$;

REVOKE ALL ON FUNCTION public.deactivate_staff_account(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deactivate_staff_account(uuid) TO authenticated;
