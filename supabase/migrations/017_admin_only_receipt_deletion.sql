DROP POLICY IF EXISTS services_receipt_staff_all ON public.services_receipt;
DROP POLICY IF EXISTS services_receipt_staff_select ON public.services_receipt;
DROP POLICY IF EXISTS services_receipt_staff_insert ON public.services_receipt;
DROP POLICY IF EXISTS services_receipt_staff_update ON public.services_receipt;
DROP POLICY IF EXISTS services_receipt_admin_delete ON public.services_receipt;

CREATE POLICY services_receipt_staff_select
  ON public.services_receipt FOR SELECT TO authenticated
  USING (public.get_user_role() IN ('admin', 'administration', 'editor'));

CREATE POLICY services_receipt_staff_insert
  ON public.services_receipt FOR INSERT TO authenticated
  WITH CHECK (public.get_user_role() IN ('admin', 'administration', 'editor'));

CREATE POLICY services_receipt_staff_update
  ON public.services_receipt FOR UPDATE TO authenticated
  USING (public.get_user_role() IN ('admin', 'administration', 'editor'))
  WITH CHECK (public.get_user_role() IN ('admin', 'administration', 'editor'));

CREATE POLICY services_receipt_admin_delete
  ON public.services_receipt FOR DELETE TO authenticated
  USING (public.get_user_role() = 'admin');

DROP POLICY IF EXISTS reprise_receipt_staff_all ON public.reprise_receipt;
DROP POLICY IF EXISTS reprise_receipt_staff_select ON public.reprise_receipt;
DROP POLICY IF EXISTS reprise_receipt_staff_insert ON public.reprise_receipt;
DROP POLICY IF EXISTS reprise_receipt_staff_update ON public.reprise_receipt;
DROP POLICY IF EXISTS reprise_receipt_admin_delete ON public.reprise_receipt;

CREATE POLICY reprise_receipt_staff_select
  ON public.reprise_receipt FOR SELECT TO authenticated
  USING (public.get_user_role() IN ('admin', 'administration', 'editor'));

CREATE POLICY reprise_receipt_staff_insert
  ON public.reprise_receipt FOR INSERT TO authenticated
  WITH CHECK (public.get_user_role() IN ('admin', 'administration', 'editor'));

CREATE POLICY reprise_receipt_staff_update
  ON public.reprise_receipt FOR UPDATE TO authenticated
  USING (public.get_user_role() IN ('admin', 'administration', 'editor'))
  WITH CHECK (public.get_user_role() IN ('admin', 'administration', 'editor'));

CREATE POLICY reprise_receipt_admin_delete
  ON public.reprise_receipt FOR DELETE TO authenticated
  USING (public.get_user_role() = 'admin');
