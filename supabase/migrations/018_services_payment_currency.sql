ALTER TABLE public.services_receipt_payments
  ADD COLUMN IF NOT EXISTS payment_currency TEXT NULL;

ALTER TABLE public.services_receipt_payments
  DROP CONSTRAINT IF EXISTS services_receipt_payments_currency_check;

ALTER TABLE public.services_receipt_payments
  ADD CONSTRAINT services_receipt_payments_currency_check
  CHECK (payment_currency IS NULL OR payment_currency IN ('usd', 'htg'));

CREATE OR REPLACE FUNCTION public.create_services_divers_receipt(
  p_student_id BIGINT,
  p_student_name TEXT,
  p_faculty TEXT,
  p_study_year NUMERIC,
  p_amount NUMERIC,
  p_discount NUMERIC,
  p_amount_usd NUMERIC,
  p_amount_htg NUMERIC,
  p_discount_usd NUMERIC,
  p_discount_htg NUMERIC,
  p_exchange_rate NUMERIC,
  p_service_name TEXT,
  p_initial_payment_usd NUMERIC,
  p_initial_payment_htg NUMERIC,
  p_initial_payment_currency TEXT
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_receipt_id BIGINT;
BEGIN
  IF public.get_user_role() NOT IN ('admin', 'administration', 'editor') THEN
    RAISE EXCEPTION 'Not authorized to create service receipts';
  END IF;
  IF p_initial_payment_currency IS NULL OR p_initial_payment_currency NOT IN ('usd', 'htg') THEN
    RAISE EXCEPTION 'Select the currency received for the initial payment';
  END IF;

  v_receipt_id := public.create_services_divers_receipt(
    p_student_id,
    p_student_name,
    p_faculty,
    p_study_year,
    p_amount,
    p_discount,
    p_amount_usd,
    p_amount_htg,
    p_discount_usd,
    p_discount_htg,
    p_exchange_rate,
    p_service_name,
    p_initial_payment_usd,
    p_initial_payment_htg
  );

  IF COALESCE(p_initial_payment_usd, 0) > 0 OR COALESCE(p_initial_payment_htg, 0) > 0 THEN
    UPDATE public.services_receipt_payments
    SET payment_currency = p_initial_payment_currency
    WHERE id = (
      SELECT id
      FROM public.services_receipt_payments
      WHERE receipt_id = v_receipt_id
      ORDER BY id DESC
      LIMIT 1
    )
    AND receipt_id = v_receipt_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Could not save the initial payment currency';
    END IF;
  END IF;

  RETURN v_receipt_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_services_divers_payment(
  p_receipt_id BIGINT,
  p_amount_usd NUMERIC,
  p_amount_htg NUMERIC,
  p_payment_currency TEXT
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_previous_payment_id BIGINT;
  v_receipt_id BIGINT;
BEGIN
  IF public.get_user_role() NOT IN ('admin', 'administration', 'editor') THEN
    RAISE EXCEPTION 'Not authorized to record service payments';
  END IF;
  IF p_payment_currency IS NULL OR p_payment_currency NOT IN ('usd', 'htg') THEN
    RAISE EXCEPTION 'Select the currency received for this payment';
  END IF;

  SELECT COALESCE(MAX(id), 0)
  INTO v_previous_payment_id
  FROM public.services_receipt_payments
  WHERE receipt_id = p_receipt_id;

  v_receipt_id := public.record_services_divers_payment(
    p_receipt_id,
    p_amount_usd,
    p_amount_htg
  );

  UPDATE public.services_receipt_payments
  SET payment_currency = p_payment_currency
  WHERE id = (
    SELECT id
    FROM public.services_receipt_payments
    WHERE receipt_id = p_receipt_id
      AND id > v_previous_payment_id
    ORDER BY id DESC
    LIMIT 1
  )
  AND receipt_id = p_receipt_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Could not save the payment currency';
  END IF;

  RETURN v_receipt_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_services_divers_receipt(
  BIGINT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
  NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, NUMERIC
) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.record_services_divers_payment(BIGINT, NUMERIC, NUMERIC)
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.create_services_divers_receipt(
  BIGINT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
  NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT
) FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.record_services_divers_payment(BIGINT, NUMERIC, NUMERIC, TEXT)
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_services_divers_receipt(
  BIGINT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
  NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT
) TO authenticated;

GRANT EXECUTE ON FUNCTION public.record_services_divers_payment(BIGINT, NUMERIC, NUMERIC, TEXT)
  TO authenticated;
