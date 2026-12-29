ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS disabled_at timestamptz,
  ADD COLUMN IF NOT EXISTS auth_deleted_at timestamptz;

CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = auth.uid()
    AND disabled_at IS NULL
    AND auth_deleted_at IS NULL
$$;

CREATE TABLE IF NOT EXISTS public.account_identities (
  id uuid PRIMARY KEY,
  full_name text,
  email text,
  phone text,
  role text,
  deleted_at timestamptz
);

INSERT INTO public.account_identities (id, full_name, email, phone, role)
SELECT
  auth_user.id,
  coalesce(to_jsonb(profile)->>'full_name', auth_user.raw_user_meta_data->>'full_name'),
  coalesce(to_jsonb(profile)->>'email', auth_user.email),
  coalesce(to_jsonb(profile)->>'phone', auth_user.phone),
  coalesce(to_jsonb(profile)->>'role', auth_user.raw_user_meta_data->>'role')
FROM auth.users AS auth_user
LEFT JOIN public.profiles AS profile ON profile.id = auth_user.id
ON CONFLICT (id) DO UPDATE
SET full_name = excluded.full_name,
    email = excluded.email,
    phone = excluded.phone,
    role = excluded.role;

CREATE TABLE IF NOT EXISTS public.deleted_accounts (
  user_id uuid PRIMARY KEY,
  full_name text,
  email text,
  phone text,
  role text,
  profile_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  user_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  app_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  auth_created_at timestamptz,
  last_sign_in_at timestamptz,
  deleted_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.account_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deleted_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.account_identities FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.deleted_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.deleted_accounts TO authenticated;

DROP POLICY IF EXISTS deleted_accounts_read_admin ON public.deleted_accounts;
CREATE POLICY deleted_accounts_read_admin
  ON public.deleted_accounts FOR SELECT
  USING (public.get_user_role() IN ('admin', 'administration'));

CREATE OR REPLACE FUNCTION public.sync_account_identity_from_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile jsonb := to_jsonb(NEW);
BEGIN
  INSERT INTO public.account_identities (id, full_name, email, phone, role)
  VALUES (
    NEW.id,
    v_profile->>'full_name',
    v_profile->>'email',
    v_profile->>'phone',
    v_profile->>'role'
  )
  ON CONFLICT (id) DO UPDATE
  SET full_name = excluded.full_name,
      email = excluded.email,
      phone = excluded.phone,
      role = excluded.role
  WHERE public.account_identities.deleted_at IS NULL;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_sync_account_identity ON public.profiles;
CREATE TRIGGER profiles_sync_account_identity
BEFORE INSERT OR UPDATE OF full_name, email, phone, role
ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.sync_account_identity_from_profile();

DO $$
DECLARE
  v_foreign_key record;
  v_new_definition text;
BEGIN
  FOR v_foreign_key IN
    SELECT
      constraint_info.conrelid,
      constraint_info.conname,
      pg_get_constraintdef(constraint_info.oid) AS definition
    FROM pg_constraint AS constraint_info
    JOIN pg_namespace AS table_schema
      ON table_schema.oid = constraint_info.connamespace
    WHERE constraint_info.contype = 'f'
      AND constraint_info.confrelid = 'auth.users'::regclass
      AND table_schema.nspname NOT IN ('auth', 'pg_catalog', 'information_schema')
  LOOP
    v_new_definition := replace(
      v_foreign_key.definition,
      'REFERENCES auth.users',
      'REFERENCES public.account_identities'
    );
    IF v_new_definition = v_foreign_key.definition THEN
      RAISE EXCEPTION 'Unable to preserve foreign key % on relation %',
        v_foreign_key.conname, v_foreign_key.conrelid::regclass;
    END IF;

    EXECUTE format(
      'ALTER TABLE %s DROP CONSTRAINT %I',
      v_foreign_key.conrelid::regclass,
      v_foreign_key.conname
    );
    EXECUTE format(
      'ALTER TABLE %s ADD CONSTRAINT %I %s',
      v_foreign_key.conrelid::regclass,
      v_foreign_key.conname,
      v_new_definition
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.archive_auth_user_before_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile_snapshot jsonb;
  v_deleted_at timestamptz := now();
  v_full_name text;
  v_email text;
  v_phone text;
  v_role text;
BEGIN
  SELECT to_jsonb(profile)
  INTO v_profile_snapshot
  FROM public.profiles AS profile
  WHERE profile.id = OLD.id
  FOR UPDATE;

  v_profile_snapshot := coalesce(v_profile_snapshot, '{}'::jsonb);
  v_full_name := coalesce(v_profile_snapshot->>'full_name', OLD.raw_user_meta_data->>'full_name');
  v_email := coalesce(v_profile_snapshot->>'email', OLD.email);
  v_phone := coalesce(v_profile_snapshot->>'phone', OLD.phone);
  v_role := coalesce(v_profile_snapshot->>'role', OLD.raw_user_meta_data->>'role');

  INSERT INTO public.deleted_accounts (
    user_id, full_name, email, phone, role, profile_snapshot,
    user_metadata, app_metadata, auth_created_at, last_sign_in_at, deleted_at
  )
  VALUES (
    OLD.id, v_full_name, v_email, v_phone, v_role, v_profile_snapshot,
    coalesce(OLD.raw_user_meta_data, '{}'::jsonb),
    coalesce(OLD.raw_app_meta_data, '{}'::jsonb),
    OLD.created_at, OLD.last_sign_in_at, v_deleted_at
  )
  ON CONFLICT (user_id) DO UPDATE
  SET full_name = excluded.full_name,
      email = excluded.email,
      phone = excluded.phone,
      role = excluded.role,
      profile_snapshot = excluded.profile_snapshot,
      user_metadata = excluded.user_metadata,
      app_metadata = excluded.app_metadata,
      auth_created_at = excluded.auth_created_at,
      last_sign_in_at = excluded.last_sign_in_at,
      deleted_at = excluded.deleted_at;

  UPDATE public.account_identities
  SET full_name = v_full_name,
      email = v_email,
      phone = v_phone,
      role = v_role,
      deleted_at = v_deleted_at
  WHERE id = OLD.id;

  UPDATE public.profiles
  SET disabled_at = coalesce(disabled_at, v_deleted_at),
      auth_deleted_at = v_deleted_at
  WHERE id = OLD.id;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS archive_auth_user_before_delete ON auth.users;
CREATE TRIGGER archive_auth_user_before_delete
BEFORE DELETE ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.archive_auth_user_before_delete();

REVOKE ALL ON FUNCTION public.sync_account_identity_from_profile() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.archive_auth_user_before_delete() FROM PUBLIC, anon, authenticated;
