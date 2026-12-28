DO $migration$
DECLARE
  v_trigger_function record;
  v_definition text;
  v_fixed_definition text;
  v_fixed_count integer := 0;
  v_conflict_pattern text :=
    'ON[[:space:]]+CONFLICT[[:space:]]*[(][[:space:]]*id[[:space:]]*[)][[:space:]]+DO[[:space:]]+NOTHING';
BEGIN
  FOR v_trigger_function IN
    SELECT DISTINCT trigger_function.oid
    FROM pg_trigger AS student_trigger
    JOIN pg_proc AS trigger_function ON trigger_function.oid = student_trigger.tgfoid
    WHERE student_trigger.tgrelid = 'public.student'::regclass
      AND NOT student_trigger.tgisinternal
      AND trigger_function.prosrc ILIKE '%student_status%'
      AND trigger_function.prosrc ~* v_conflict_pattern
  LOOP
    v_definition := pg_get_functiondef(v_trigger_function.oid);
    v_fixed_definition := regexp_replace(
      v_definition,
      v_conflict_pattern,
      'ON CONFLICT (student_id) DO NOTHING',
      'gi'
    );

    IF v_fixed_definition = v_definition THEN
      RAISE EXCEPTION 'Could not correct the student_status trigger conflict target';
    END IF;

    EXECUTE v_fixed_definition;
    v_fixed_count := v_fixed_count + 1;
  END LOOP;

  IF v_fixed_count = 0 THEN
    RAISE NOTICE 'No student_status trigger with the obsolete ON CONFLICT (id) target was found';
  END IF;
END;
$migration$;
