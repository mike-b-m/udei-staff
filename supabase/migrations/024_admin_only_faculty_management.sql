DROP POLICY IF EXISTS "faculty_price_select_auth" ON public.faculty_price;
DROP POLICY IF EXISTS "faculty_price_modify_admin" ON public.faculty_price;
DROP POLICY IF EXISTS faculty_price_select_authenticated ON public.faculty_price;
DROP POLICY IF EXISTS faculty_price_admin_manage ON public.faculty_price;

CREATE POLICY faculty_price_select_authenticated
  ON public.faculty_price FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL);

CREATE POLICY faculty_price_admin_manage
  ON public.faculty_price FOR ALL TO authenticated
  USING (public.get_user_role() = 'admin')
  WITH CHECK (public.get_user_role() = 'admin');

GRANT SELECT, INSERT, UPDATE, DELETE ON public.faculty_price TO authenticated;
