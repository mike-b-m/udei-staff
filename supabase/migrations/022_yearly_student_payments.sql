ALTER TABLE public.student_payment
  ADD COLUMN IF NOT EXISTS academic_year text,
  ADD COLUMN IF NOT EXISTS year_study bigint,
  ADD COLUMN IF NOT EXISTS amount numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS installment_1 numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS installment_2 numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS installment_3 numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS level bigint,
  ADD COLUMN IF NOT EXISTS v_1 boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS v_2 boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS v_3 boolean NOT NULL DEFAULT false;

ALTER TABLE public.payment_history
  ADD COLUMN IF NOT EXISTS academic_year text;

ALTER TABLE public.student_payment
  ALTER COLUMN payment_history DROP DEFAULT;

ALTER TABLE public.student_payment
  ALTER COLUMN payment_history TYPE jsonb
  USING coalesce(to_jsonb(payment_history), '[]'::jsonb);

ALTER TABLE public.student_payment
  ALTER COLUMN payment_history SET DEFAULT '[]'::jsonb,
  ALTER COLUMN payment_history SET NOT NULL;

DO $$
DECLARE
  v_student_attnum smallint;
  v_constraint record;
  v_index record;
BEGIN
  SELECT attnum
  INTO v_student_attnum
  FROM pg_attribute
  WHERE attrelid = 'public.student_payment'::regclass
    AND attname = 'student_id'
    AND NOT attisdropped;

  FOR v_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.student_payment'::regclass
      AND contype = 'u'
      AND conkey = ARRAY[v_student_attnum]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE public.student_payment DROP CONSTRAINT %I', v_constraint.conname);
  END LOOP;

  FOR v_index IN
    SELECT index_class.relname
    FROM pg_index AS index_info
    JOIN pg_class AS index_class ON index_class.oid = index_info.indexrelid
    WHERE index_info.indrelid = 'public.student_payment'::regclass
      AND index_info.indisunique
      AND NOT index_info.indisprimary
      AND index_info.indnkeyatts = 1
      AND index_info.indkey::smallint[] = ARRAY[v_student_attnum]::smallint[]
      AND index_info.indpred IS NULL
  LOOP
    EXECUTE format('DROP INDEX public.%I', v_index.relname);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_student_installments(
  p_price numeric,
  p_installment_1 numeric,
  p_installment_2 numeric,
  p_installment_3 numeric
)
RETURNS numeric[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_price numeric(12, 2) := greatest(round(coalesce(p_price, 0), 2), 0);
  v_first numeric(12, 2) := greatest(round(coalesce(p_installment_1, 0), 2), 0);
  v_second numeric(12, 2) := greatest(round(coalesce(p_installment_2, 0), 2), 0);
BEGIN
  v_first := least(v_first, v_price);
  v_second := least(v_second, v_price - v_first);
  RETURN ARRAY[v_first, v_second, v_price - v_first - v_second];
END;
$$;

WITH ranked_payments AS (
  SELECT id, student_id, row_number() OVER (PARTITION BY student_id ORDER BY id DESC) AS row_num
  FROM public.student_payment
),
latest_status AS (
  SELECT DISTINCT ON (student_id) student_id, year_study, academic_year
  FROM public.student_status
  ORDER BY student_id, id DESC
)
UPDATE public.student_payment AS payment
SET year_study = coalesce(payment.year_study, payment.level, status.year_study, 1),
    level = coalesce(payment.level, payment.year_study, status.year_study, 1),
    academic_year = coalesce(
      payment.academic_year,
      CASE
        WHEN ranked.row_num = 1 THEN status.academic_year
        ELSE NULL
      END,
      'legacy-payment-' || payment.id::text
    )
FROM ranked_payments AS ranked
LEFT JOIN latest_status AS status ON status.student_id = ranked.student_id
WHERE payment.id = ranked.id;

WITH installment_totals AS (
  SELECT payment.id,
         public.calculate_student_installments(
           payment.price,
           CASE
             WHEN payment.installment_1 + payment.installment_2 + payment.installment_3 > 0
             THEN payment.installment_1
             ELSE coalesce(faculty.v_1, payment.installment_1)
           END,
           CASE
             WHEN payment.installment_1 + payment.installment_2 + payment.installment_3 > 0
             THEN payment.installment_2
             ELSE coalesce(faculty.v_2, payment.installment_2)
           END,
           CASE
             WHEN payment.installment_1 + payment.installment_2 + payment.installment_3 > 0
             THEN payment.installment_3
             ELSE coalesce(faculty.v_3, payment.installment_3)
           END
         ) AS amounts
  FROM public.student_payment AS payment
  LEFT JOIN LATERAL (
    SELECT v_1, v_2, v_3
    FROM public.faculty_price
    WHERE upper(btrim(faculty)) = upper(btrim(payment.faculty))
    ORDER BY id DESC
    LIMIT 1
  ) AS faculty ON true
)
UPDATE public.student_payment AS payment
SET installment_1 = totals.amounts[1],
    installment_2 = totals.amounts[2],
    installment_3 = totals.amounts[3]
FROM installment_totals AS totals
WHERE payment.id = totals.id;

CREATE INDEX IF NOT EXISTS student_payment_student_academic_year_idx
  ON public.student_payment (student_id, academic_year, year_study);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.student_payment'::regclass
      AND conname = 'student_payment_installments_match_price'
  ) THEN
    ALTER TABLE public.student_payment
      ADD CONSTRAINT student_payment_installments_match_price
      CHECK (
        installment_1 >= 0
        AND installment_2 >= 0
        AND installment_3 >= 0
        AND (
          price IS NULL
          OR (
            price >= 0
            AND round(installment_1 + installment_2 + installment_3, 2) = round(price, 2)
          )
        )
      );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_student_installment_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_discount numeric(12, 2);
  v_paid numeric(12, 2);
  v_first numeric(12, 2);
  v_second numeric(12, 2);
  v_third numeric(12, 2);
  v_reduction numeric(12, 2);
  v_amounts numeric[];
  v_default_1 numeric(12, 2);
  v_default_2 numeric(12, 2);
  v_default_3 numeric(12, 2);
BEGIN
  IF coalesce(NEW.installment_1, 0) + coalesce(NEW.installment_2, 0) + coalesce(NEW.installment_3, 0) = 0
    AND coalesce(NEW.price, 0) > 0 THEN
    SELECT v_1, v_2, v_3
    INTO v_default_1, v_default_2, v_default_3
    FROM public.faculty_price
    WHERE upper(btrim(faculty)) = upper(btrim(NEW.faculty))
    ORDER BY id DESC
    LIMIT 1;
  ELSE
    v_default_1 := NEW.installment_1;
    v_default_2 := NEW.installment_2;
    v_default_3 := NEW.installment_3;
  END IF;

  v_amounts := public.calculate_student_installments(
    NEW.price,
    v_default_1,
    v_default_2,
    v_default_3
  );
  NEW.installment_1 := v_amounts[1];
  NEW.installment_2 := v_amounts[2];
  NEW.installment_3 := v_amounts[3];

  v_discount := least(greatest(coalesce(NEW.discount, 0), 0), greatest(coalesce(NEW.price, 0), 0));
  v_first := greatest(coalesce(NEW.installment_1, 0), 0);
  v_second := greatest(coalesce(NEW.installment_2, 0), 0);
  v_third := greatest(coalesce(NEW.installment_3, 0), 0);

  v_reduction := least(v_third, v_discount);
  v_third := v_third - v_reduction;
  v_discount := v_discount - v_reduction;
  v_reduction := least(v_second, v_discount);
  v_second := v_second - v_reduction;
  v_discount := v_discount - v_reduction;
  v_reduction := least(v_first, v_discount);
  v_first := v_first - v_reduction;

  v_paid := greatest(
    coalesce(NEW.price, 0) - coalesce(NEW.discount, 0) - coalesce(NEW.balance, 0),
    0
  );
  NEW.v_1 := v_paid >= v_first;
  NEW.v_2 := v_paid >= v_first + v_second;
  NEW.v_3 := coalesce(NEW.balance, 0) <= 0;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS student_payment_refresh_installments ON public.student_payment;
CREATE TRIGGER student_payment_refresh_installments
BEFORE INSERT OR UPDATE ON public.student_payment
FOR EACH ROW
EXECUTE FUNCTION public.refresh_student_installment_status();

UPDATE public.student_payment SET balance = balance;

CREATE OR REPLACE FUNCTION public.ensure_student_payment_for_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_year bigint := coalesce(NEW.year_study, 1);
  v_academic_year text := coalesce(nullif(btrim(NEW.academic_year), ''), 'legacy-' || NEW.student_id::text || '-' || coalesce(NEW.year_study, 1)::text);
  v_faculty text := NEW.faculty;
  v_payment public.student_payment%ROWTYPE;
  v_price numeric(12, 2);
  v_amounts numeric[];
  v_default_1 numeric(12, 2);
  v_default_2 numeric(12, 2);
  v_default_3 numeric(12, 2);
  v_duration integer;
  v_academic_start integer;
  v_start_year integer;
BEGIN
  IF TG_OP = 'UPDATE'
    AND NEW.year_study IS DISTINCT FROM OLD.year_study
    AND NEW.academic_year IS NOT DISTINCT FROM OLD.academic_year THEN
    SELECT max(duration_years)
    INTO v_duration
    FROM public.faculty_price
    WHERE upper(btrim(faculty)) = upper(btrim(NEW.faculty));

    IF v_duration IS NOT NULL AND v_year > v_duration THEN
      RAISE EXCEPTION 'The selected study year is not available for this faculty'
        USING ERRCODE = '22023';
    END IF;

    IF v_duration IS NOT NULL AND v_year <= v_duration THEN
      v_academic_start := extract(year FROM (now() AT TIME ZONE 'America/Port-au-Prince'))::integer;
      IF extract(month FROM (now() AT TIME ZONE 'America/Port-au-Prince'))::integer < 9 THEN
        v_academic_start := v_academic_start - 1;
      END IF;
      v_start_year := v_academic_start - v_year + 1;
      v_academic_year := v_start_year::text || '-' || (v_start_year + v_duration)::text;
      IF NEW.academic_year IS DISTINCT FROM v_academic_year THEN
        UPDATE public.student_status
        SET academic_year = v_academic_year
        WHERE id = NEW.id;
      END IF;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.student_id::text, 0));

  IF EXISTS (
    SELECT 1
    FROM public.student_payment
    WHERE student_id = NEW.student_id
      AND year_study = v_year
      AND academic_year = v_academic_year
  ) THEN
    RETURN NEW;
  END IF;

  SELECT *
  INTO v_payment
  FROM public.student_payment
  WHERE student_id = NEW.student_id
    AND academic_year IS NULL
  ORDER BY id DESC
  LIMIT 1
  FOR UPDATE;

  SELECT price, v_1, v_2, v_3, duration_years
  INTO v_price, v_default_1, v_default_2, v_default_3, v_duration
  FROM public.faculty_price
  WHERE upper(btrim(faculty)) = upper(btrim(v_faculty))
  ORDER BY id DESC
  LIMIT 1;

  IF v_duration IS NOT NULL AND v_year > v_duration THEN
    RAISE EXCEPTION 'The selected study year is not available for this faculty'
      USING ERRCODE = '22023';
  END IF;

  IF v_payment.id IS NOT NULL THEN
    v_price := CASE WHEN coalesce(v_payment.price, 0) > 0 THEN v_payment.price ELSE v_price END;
    IF v_price IS NULL OR v_price <= 0 THEN
      RAISE EXCEPTION 'No valid tuition price is configured for faculty %', v_faculty
        USING ERRCODE = '22023';
    END IF;

    v_payment.installment_1 := v_default_1;
    v_payment.installment_2 := v_default_2;
    v_payment.installment_3 := v_default_3;
    v_amounts := public.calculate_student_installments(
      v_price,
      v_payment.installment_1,
      v_payment.installment_2,
      v_payment.installment_3
    );

    UPDATE public.student_payment
    SET faculty = v_faculty,
        level = v_year,
        year_study = v_year,
        academic_year = v_academic_year,
        price = v_price,
        balance = CASE
          WHEN coalesce(v_payment.balance, 0) = 0
            AND CASE
              WHEN jsonb_typeof(v_payment.payment_history) = 'array'
              THEN jsonb_array_length(v_payment.payment_history) = 0
              ELSE true
            END
          THEN greatest(v_price - coalesce(v_payment.discount, 0), 0)
          ELSE coalesce(v_payment.balance, v_price)
        END,
        installment_1 = v_amounts[1],
        installment_2 = v_amounts[2],
        installment_3 = v_amounts[3]
    WHERE id = v_payment.id;
    RETURN NEW;
  END IF;

  SELECT *
  INTO v_payment
  FROM public.student_payment
  WHERE student_id = NEW.student_id
  ORDER BY id DESC
  LIMIT 1
  FOR UPDATE;

  IF v_payment.id IS NOT NULL THEN
    v_price := CASE WHEN coalesce(v_payment.price, 0) > 0 THEN v_payment.price ELSE v_price END;
    IF coalesce(v_payment.installment_1, 0) + coalesce(v_payment.installment_2, 0) + coalesce(v_payment.installment_3, 0) > 0 THEN
      v_default_1 := v_payment.installment_1;
      v_default_2 := v_payment.installment_2;
      v_default_3 := v_payment.installment_3;
    END IF;
  END IF;

  IF v_price IS NULL OR v_price <= 0 THEN
    RAISE EXCEPTION 'No valid tuition price is configured for faculty %', v_faculty
      USING ERRCODE = '22023';
  END IF;

  v_amounts := public.calculate_student_installments(v_price, v_default_1, v_default_2, v_default_3);
  INSERT INTO public.student_payment (
    student_id, amount, balance, price, faculty, payment_history, discount,
    level, year_study, academic_year, installment_1, installment_2, installment_3
  )
  VALUES (
    NEW.student_id, 0, v_price, v_price, v_faculty, '[]'::jsonb, 0,
    v_year, v_year, v_academic_year, v_amounts[1], v_amounts[2], v_amounts[3]
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS student_status_ensure_payment_insert ON public.student_status;
CREATE TRIGGER student_status_ensure_payment_insert
AFTER INSERT ON public.student_status
FOR EACH ROW
EXECUTE FUNCTION public.ensure_student_payment_for_status();

DROP TRIGGER IF EXISTS student_status_ensure_payment_year_update ON public.student_status;
CREATE TRIGGER student_status_ensure_payment_year_update
AFTER UPDATE OF year_study, academic_year ON public.student_status
FOR EACH ROW
WHEN (OLD.year_study IS DISTINCT FROM NEW.year_study OR OLD.academic_year IS DISTINCT FROM NEW.academic_year)
EXECUTE FUNCTION public.ensure_student_payment_for_status();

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
  v_standard_price numeric(12, 2);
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
  v_previous_price numeric(12, 2);
  v_allowed_price numeric(12, 2);
  v_role text;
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

  SELECT student.faculty, faculty_price.duration_years, faculty_price.price,
         faculty_price.v_1, faculty_price.v_2, faculty_price.v_3
  INTO v_faculty, v_duration, v_standard_price, v_v1, v_v2, v_v3
  FROM public.student
  LEFT JOIN LATERAL (
    SELECT duration_years, price, v_1, v_2, v_3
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
  v_role := public.get_user_role();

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

  SELECT id
  INTO v_payment_id
  FROM public.student_payment
  WHERE student_id = p_student_id
    AND year_study = p_year_study
    AND academic_year = v_academic_year
  ORDER BY id DESC
  LIMIT 1
  FOR UPDATE;

  IF v_payment_id IS NOT NULL THEN
    IF v_status_id IS NULL THEN
      INSERT INTO public.student_status (student_id, enroll_year, year_study, faculty, academic_year)
      VALUES (p_student_id, CURRENT_DATE, p_year_study, v_faculty, v_academic_year);
    ELSE
      UPDATE public.student_status
      SET year_study = p_year_study, faculty = v_faculty, academic_year = v_academic_year
      WHERE id = v_status_id;
    END IF;
    RETURN v_payment_id;
  END IF;

  SELECT price
  INTO v_previous_price
  FROM public.student_payment
  WHERE student_id = p_student_id
  ORDER BY id DESC
  LIMIT 1;
  v_allowed_price := coalesce(nullif(v_previous_price, 0), v_standard_price);
  IF v_role <> 'admin'
    AND (v_allowed_price IS NULL OR round(p_price, 2) <> round(v_allowed_price, 2)) THEN
    RAISE EXCEPTION 'Only administrators can change a student tuition price'
      USING ERRCODE = '42501';
  END IF;

  IF v_status_id IS NULL THEN
    INSERT INTO public.student_status (student_id, enroll_year, year_study, faculty, academic_year)
    VALUES (p_student_id, CURRENT_DATE, p_year_study, v_faculty, v_academic_year);
  ELSE
    UPDATE public.student_status
    SET year_study = p_year_study, faculty = v_faculty, academic_year = v_academic_year
    WHERE id = v_status_id;
  END IF;

  SELECT *
  INTO v_payment
  FROM public.student_payment
  WHERE student_id = p_student_id
    AND year_study = p_year_study
    AND academic_year = v_academic_year
  ORDER BY id DESC
  LIMIT 1
  FOR UPDATE;

  IF v_payment.id IS NULL THEN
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
  ELSE
    v_amounts := public.calculate_student_installments(
      p_price, v_payment.installment_1, v_payment.installment_2, v_payment.installment_3
    );
    UPDATE public.student_payment
    SET price = p_price,
        balance = p_price,
        discount = 0,
        amount = 0,
        payment_history = '[]'::jsonb,
        installment_1 = v_amounts[1],
        installment_2 = v_amounts[2],
        installment_3 = v_amounts[3]
    WHERE id = v_payment.id
    RETURNING id INTO v_payment_id;
  END IF;

  RETURN v_payment_id;
END;
$$;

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
  IF auth.uid() IS NULL OR coalesce(public.get_user_role(), '') NOT IN ('admin', 'administration', 'editor') THEN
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

CREATE OR REPLACE FUNCTION public.apply_student_payment_discount(
  p_payment_id bigint,
  p_discount numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment public.student_payment%ROWTYPE;
  v_discount numeric(12, 2) := round(coalesce(p_discount, 0), 2);
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.get_user_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'Only administrators can apply tuition discounts'
      USING ERRCODE = '42501';
  END IF;
  IF p_payment_id IS NULL OR v_discount <= 0 THEN
    RAISE EXCEPTION 'A positive discount is required'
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
  IF v_discount > coalesce(v_payment.balance, 0) THEN
    RAISE EXCEPTION 'Discount cannot exceed the current balance'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.student_payment
  SET discount = coalesce(discount, 0) + v_discount,
      balance = coalesce(balance, 0) - v_discount
  WHERE id = p_payment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_student_payment_price(
  p_payment_id bigint,
  p_new_price numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment public.student_payment%ROWTYPE;
  v_price numeric(12, 2) := round(coalesce(p_new_price, 0), 2);
  v_discount numeric(12, 2);
  v_paid numeric(12, 2);
  v_balance numeric(12, 2);
  v_amounts numeric[];
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.get_user_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'Only administrators can modify tuition prices'
      USING ERRCODE = '42501';
  END IF;
  IF p_payment_id IS NULL OR v_price <= 0 THEN
    RAISE EXCEPTION 'A positive tuition price is required'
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

  v_discount := least(coalesce(v_payment.discount, 0), v_price);
  v_paid := greatest(
    coalesce(v_payment.price, 0) - coalesce(v_payment.discount, 0) - coalesce(v_payment.balance, 0),
    0
  );
  IF v_paid + v_discount > v_price THEN
    RAISE EXCEPTION 'The new price cannot be lower than the amount already paid'
      USING ERRCODE = '22023';
  END IF;
  v_balance := v_price - v_discount - v_paid;
  v_amounts := public.calculate_student_installments(
    v_price, v_payment.installment_1, v_payment.installment_2, v_payment.installment_3
  );

  UPDATE public.student_payment
  SET price = v_price,
      discount = v_discount,
      balance = v_balance,
      installment_1 = v_amounts[1],
      installment_2 = v_amounts[2],
      installment_3 = v_amounts[3]
  WHERE id = p_payment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_student_payment_installments(
  p_payment_id bigint,
  p_installment_1 numeric,
  p_installment_2 numeric,
  p_installment_3 numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment public.student_payment%ROWTYPE;
  v_first numeric(12, 2) := round(coalesce(p_installment_1, -1), 2);
  v_second numeric(12, 2) := round(coalesce(p_installment_2, -1), 2);
  v_third numeric(12, 2) := round(coalesce(p_installment_3, -1), 2);
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.get_user_role(), '') NOT IN ('admin', 'administration') THEN
    RAISE EXCEPTION 'Not authorized to modify student installments'
      USING ERRCODE = '42501';
  END IF;
  IF p_payment_id IS NULL OR v_first < 0 OR v_second < 0 OR v_third < 0 THEN
    RAISE EXCEPTION 'Installment amounts must be zero or greater'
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
  IF round(v_first + v_second + v_third, 2) <> round(coalesce(v_payment.price, 0), 2) THEN
    RAISE EXCEPTION 'The three installments must add up exactly to the annual price'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.student_payment
  SET installment_1 = v_first,
      installment_2 = v_second,
      installment_3 = v_third
  WHERE id = p_payment_id;
END;
$$;

REVOKE UPDATE, DELETE ON public.student_payment FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.payment_history FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.calculate_student_installments(numeric, numeric, numeric, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refresh_student_installment_status() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ensure_student_payment_for_status() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.switch_student_payment_year(bigint, integer, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_student_payment(bigint, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_student_payment_discount(bigint, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_student_payment_price(bigint, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_student_payment_installments(bigint, numeric, numeric, numeric) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.switch_student_payment_year(bigint, integer, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_student_payment(bigint, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.apply_student_payment_discount(bigint, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_student_payment_price(bigint, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_student_payment_installments(bigint, numeric, numeric, numeric) TO authenticated;
