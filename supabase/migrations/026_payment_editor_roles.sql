CREATE OR REPLACE FUNCTION public.record_student_payment(
  p_payment_id bigint,
  p_amount numeric,
  p_method text
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment public.student_payment%ROWTYPE;
  v_amount numeric(12, 2) := round(coalesce(p_amount, 0), 2);
  v_balance numeric(12, 2);
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.get_user_role(), '') NOT IN ('admin', 'administration') THEN
    RAISE EXCEPTION 'Not authorized to record payments'
      USING ERRCODE = '42501';
  END IF;
  IF p_payment_id IS NULL OR v_amount <= 0 OR nullif(btrim(p_method), '') IS NULL THEN
    RAISE EXCEPTION 'A valid payment amount and method are required'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_payment
  FROM public.student_payment
  WHERE id = p_payment_id
  FOR UPDATE;
  IF v_payment.id IS NULL THEN
    RAISE EXCEPTION 'Payment record not found'
      USING ERRCODE = 'P0002';
  END IF;
  IF v_amount > coalesce(v_payment.balance, 0) THEN
    RAISE EXCEPTION 'Payment amount exceeds the current balance'
      USING ERRCODE = '22023';
  END IF;

  v_balance := round(coalesce(v_payment.balance, 0) - v_amount, 2);
  UPDATE public.student_payment
  SET balance = v_balance,
      payment_history = coalesce(payment_history, '[]'::jsonb) || jsonb_build_array(
        jsonb_build_object(
          'date', now(),
          'amount', v_amount,
          'balance', v_balance,
          'method', btrim(p_method)
        )
      )
  WHERE id = p_payment_id;

  INSERT INTO public.payment_history (
    student_id, level, academic_year, amount, balance, method
  )
  VALUES (
    v_payment.student_id,
    coalesce(v_payment.year_study, v_payment.level),
    v_payment.academic_year,
    v_amount,
    v_balance,
    btrim(p_method)
  );

  RETURN v_balance;
END;
$$;
