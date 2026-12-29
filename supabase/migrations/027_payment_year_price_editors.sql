CREATE OR REPLACE FUNCTION public.switch_student_payment_year(
  p_student_id bigint,
  p_year_study integer,
  p_price numeric
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_faculty text;
  v_duration integer;
  v_academic_start integer;
  v_start_year integer;
  v_academic_year text;
  v_status_id bigint;
  v_payment_id bigint;
  v_amounts numeric[];
  v_payment public.student_payment%ROWTYPE;
  v_v1 numeric(12, 2);
  v_v2 numeric(12, 2);
  v_v3 numeric(12, 2);
  v_discount numeric(12, 2);
  v_paid numeric(12, 2);
  v_balance numeric(12, 2);
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.get_user_role(), '') NOT IN ('admin', 'administration') THEN
    RAISE EXCEPTION 'Not authorized to change a student payment year'
      USING ERRCODE = '42501';
  END IF;
  IF p_student_id IS NULL OR p_year_study IS NULL OR p_year_study < 1
    OR p_price IS NULL OR p_price <= 0 THEN
    RAISE EXCEPTION 'A valid student, study year, and price are required'
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_student_id::text, 0));

  SELECT student.faculty, faculty_price.duration_years,
         faculty_price.v_1, faculty_price.v_2, faculty_price.v_3
  INTO v_faculty, v_duration, v_v1, v_v2, v_v3
  FROM public.student
  LEFT JOIN LATERAL (
    SELECT duration_years, v_1, v_2, v_3
    FROM public.faculty_price
    WHERE upper(btrim(faculty)) = upper(btrim(student.faculty))
    ORDER BY id DESC
    LIMIT 1
  ) AS faculty_price ON true
  WHERE student.id = p_student_id;

  IF v_faculty IS NULL THEN
    RAISE EXCEPTION 'Student not found'
      USING ERRCODE = 'P0002';
  END IF;
  IF v_duration IS NULL OR p_year_study > v_duration THEN
    RAISE EXCEPTION 'The selected study year is not available for this faculty'
      USING ERRCODE = '22023';
  END IF;

  v_academic_start := extract(year FROM (now() AT TIME ZONE 'America/Port-au-Prince'))::integer;
  IF extract(month FROM (now() AT TIME ZONE 'America/Port-au-Prince'))::integer < 9 THEN
    v_academic_start := v_academic_start - 1;
  END IF;
  v_start_year := v_academic_start - p_year_study + 1;
  v_academic_year := v_start_year::text || '-' || (v_start_year + v_duration)::text;

  SELECT id
  INTO v_status_id
  FROM public.student_status
  WHERE student_id = p_student_id
  ORDER BY id DESC
  LIMIT 1
  FOR UPDATE;

  SELECT *
  INTO v_payment
  FROM public.student_payment
  WHERE student_id = p_student_id
    AND year_study = p_year_study
    AND academic_year = v_academic_year
  ORDER BY id DESC
  LIMIT 1
  FOR UPDATE;

  IF v_payment.id IS NOT NULL THEN
    IF v_status_id IS NULL THEN
      INSERT INTO public.student_status (student_id, enroll_year, year_study, faculty, academic_year)
      VALUES (p_student_id, CURRENT_DATE, p_year_study, v_faculty, v_academic_year);
    ELSE
      UPDATE public.student_status
      SET year_study = p_year_study, faculty = v_faculty, academic_year = v_academic_year
      WHERE id = v_status_id;
    END IF;

    v_discount := least(coalesce(v_payment.discount, 0), p_price);
    v_paid := greatest(
      coalesce(v_payment.price, 0) - coalesce(v_payment.discount, 0) - coalesce(v_payment.balance, 0),
      0
    );
    IF v_paid + v_discount > p_price THEN
      RAISE EXCEPTION 'The new price cannot be lower than the amount already paid'
        USING ERRCODE = '22023';
    END IF;
    v_balance := p_price - v_discount - v_paid;
    v_amounts := public.calculate_student_installments(
      p_price, v_payment.installment_1, v_payment.installment_2, v_payment.installment_3
    );
    UPDATE public.student_payment
    SET price = p_price,
        discount = v_discount,
        balance = v_balance,
        installment_1 = v_amounts[1],
        installment_2 = v_amounts[2],
        installment_3 = v_amounts[3]
    WHERE id = v_payment.id;

    RETURN v_payment.id;
  END IF;

  IF v_status_id IS NULL THEN
    INSERT INTO public.student_status (student_id, enroll_year, year_study, faculty, academic_year)
    VALUES (p_student_id, CURRENT_DATE, p_year_study, v_faculty, v_academic_year);
  ELSE
    UPDATE public.student_status
    SET year_study = p_year_study, faculty = v_faculty, academic_year = v_academic_year
    WHERE id = v_status_id;
  END IF;

  v_amounts := public.calculate_student_installments(p_price, v_v1, v_v2, v_v3);
  INSERT INTO public.student_payment (
    student_id, amount, balance, price, faculty, payment_history, discount,
    level, year_study, academic_year, installment_1, installment_2, installment_3
  )
  VALUES (
    p_student_id, 0, p_price, p_price, v_faculty, '[]'::jsonb, 0,
    p_year_study, p_year_study, v_academic_year, v_amounts[1], v_amounts[2], v_amounts[3]
  )
  RETURNING id INTO v_payment_id;

  RETURN v_payment_id;
END;
$$;
