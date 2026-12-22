ALTER TABLE public.services_receipt
  ADD COLUMN IF NOT EXISTS student_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS service_name TEXT NULL;

ALTER TABLE public.services_divers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services_receipt ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS services_divers_staff_all ON public.services_divers;
CREATE POLICY services_divers_staff_all
  ON public.services_divers FOR ALL
  USING (public.get_user_role() IN ('admin', 'administration', 'editor'))
  WITH CHECK (public.get_user_role() IN ('admin', 'administration', 'editor'));

DROP POLICY IF EXISTS services_receipt_staff_all ON public.services_receipt;
CREATE POLICY services_receipt_staff_all
  ON public.services_receipt FOR ALL
  USING (public.get_user_role() IN ('admin', 'administration', 'editor'))
  WITH CHECK (public.get_user_role() IN ('admin', 'administration', 'editor'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.services_divers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.services_receipt TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.services_divers_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.services_receipt_id_seq TO authenticated;

INSERT INTO public.services_divers (services, price, out_student)
SELECT defaults.services, defaults.price, false
FROM (VALUES
  ('Stage', 100),
  ('Attestation', 100),
  ('Relever note', 100),
  ('Immatriculation', 1000),
  ('Pratique', 100)
) AS defaults(services, price)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.services_divers existing
  WHERE lower(btrim(existing.services)) = lower(defaults.services)
);
