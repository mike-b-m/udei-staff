ALTER TABLE public.faculty_price
  ADD COLUMN IF NOT EXISTS duration_years integer
  CHECK (duration_years BETWEEN 1 AND 20);

CREATE OR REPLACE FUNCTION public.create_student_with_status(
  p_student_data jsonb,
  p_year_study integer,
  p_academic_year text
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_student public.student;
  v_student_id bigint;
  v_last_name text;
  v_first_name text;
  v_faculty text;
  v_duration_years integer;
BEGIN
  IF auth.uid() IS NULL
    OR public.get_user_role() IS NULL
    OR public.get_user_role() NOT IN ('admin', 'administration', 'editor') THEN
    RAISE EXCEPTION 'Not authorized to register students'
      USING ERRCODE = '42501';
  END IF;

  IF p_student_data IS NULL
    OR p_year_study IS NULL
    OR p_year_study < 1
    OR p_academic_year IS NULL
    OR btrim(p_academic_year) = '' THEN
    RAISE EXCEPTION 'A valid study year and academic year are required'
      USING ERRCODE = '22023';
  END IF;

  v_student := jsonb_populate_record(NULL::public.student, p_student_data);
  v_last_name := regexp_replace(btrim(v_student.last_name), '\s+', ' ', 'g');
  v_first_name := regexp_replace(btrim(v_student.first_name), '\s+', ' ', 'g');
  v_faculty := btrim(v_student.faculty);

  IF v_last_name = '' OR v_first_name = '' OR v_faculty = '' THEN
    RAISE EXCEPTION 'A student name and faculty are required'
      USING ERRCODE = '22023';
  END IF;

  SELECT MAX(duration_years)
  INTO v_duration_years
  FROM public.faculty_price
  WHERE upper(btrim(faculty)) = upper(v_faculty);

  IF v_duration_years IS NULL OR p_year_study > v_duration_years THEN
    RAISE EXCEPTION 'The selected study year is not available for this faculty'
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(jsonb_build_array(upper(v_last_name), upper(v_first_name), upper(v_faculty))::text, 0)
  );

  IF EXISTS (
    SELECT 1
    FROM public.student AS existing
    WHERE upper(regexp_replace(btrim(existing.last_name), '\s+', ' ', 'g')) = upper(v_last_name)
      AND upper(regexp_replace(btrim(existing.first_name), '\s+', ' ', 'g')) = upper(v_first_name)
      AND upper(btrim(existing.faculty)) = upper(v_faculty)
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_STUDENT'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.student (
    first_name,
    last_name,
    date_birth,
    place_of_birth,
    nif_cin,
    marital_status,
    adress,
    phone_number,
    email,
    sex,
    faculty,
    academy,
    mother_name,
    mother_birth,
    mother_residence,
    mother_phone,
    mother_profesion,
    father_name,
    father_birth,
    father_residence,
    father_phone,
    father_profesion,
    seen_by,
    student_code,
    photo_url,
    agreement,
    gs
  )
  VALUES (
    v_student.first_name,
    v_student.last_name,
    v_student.date_birth,
    v_student.place_of_birth,
    v_student.nif_cin,
    v_student.marital_status,
    v_student.adress,
    v_student.phone_number,
    v_student.email,
    v_student.sex,
    v_student.faculty,
    p_academic_year,
    v_student.mother_name,
    v_student.mother_birth,
    v_student.mother_residence,
    v_student.mother_phone,
    v_student.mother_profesion,
    v_student.father_name,
    v_student.father_birth,
    v_student.father_residence,
    v_student.father_phone,
    v_student.father_profesion,
    v_student.seen_by,
    v_student.student_code,
    v_student.photo_url,
    v_student.agreement,
    v_student.gs
  )
  RETURNING id INTO v_student_id;

  INSERT INTO public.student_status (
    student_id,
    enroll_year,
    year_study,
    faculty,
    academic_year
  )
  VALUES (
    v_student_id,
    CURRENT_DATE,
    p_year_study,
    v_student.faculty,
    p_academic_year
  )
  ON CONFLICT (student_id) DO UPDATE
  SET enroll_year = EXCLUDED.enroll_year,
      year_study = EXCLUDED.year_study,
      faculty = EXCLUDED.faculty,
      academic_year = EXCLUDED.academic_year;

  RETURN v_student_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_student_with_status(jsonb, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_student_with_status(jsonb, integer, text) TO authenticated;
