ALTER TABLE public.services_divers
  ADD COLUMN IF NOT EXISTS price_usd NUMERIC NULL,
  ADD COLUMN IF NOT EXISTS price_htg NUMERIC NULL,
  ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC NULL;

ALTER TABLE public.services_receipt
  ADD COLUMN IF NOT EXISTS amount_usd NUMERIC NULL,
  ADD COLUMN IF NOT EXISTS amount_htg NUMERIC NULL,
  ADD COLUMN IF NOT EXISTS discount_usd NUMERIC NULL,
  ADD COLUMN IF NOT EXISTS discount_htg NUMERIC NULL,
  ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC NULL;

CREATE TABLE IF NOT EXISTS public.services_divers_exchange_rate (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  htg_per_usd NUMERIC NOT NULL CHECK (htg_per_usd > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

UPDATE public.services_divers
SET price_htg = price
WHERE lower(btrim(services)) IN ('graduation', 'coiffe')
  AND price_htg IS NULL
  AND price IS NOT NULL;

INSERT INTO public.services_divers (services, price, price_htg, out_student)
SELECT defaults.services, 0, 0, false
FROM (VALUES ('Graduation'), ('Coiffe')) AS defaults(services)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.services_divers existing
  WHERE lower(btrim(existing.services)) = lower(defaults.services)
);

ALTER TABLE public.services_divers_exchange_rate ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS services_divers_exchange_rate_staff_all ON public.services_divers_exchange_rate;
CREATE POLICY services_divers_exchange_rate_staff_all
  ON public.services_divers_exchange_rate FOR ALL
  USING (public.get_user_role() IN ('admin', 'administration', 'editor'))
  WITH CHECK (public.get_user_role() IN ('admin', 'administration', 'editor'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.services_divers_exchange_rate TO authenticated;
