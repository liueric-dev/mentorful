-- Test for 034 (requirement V3). Changes nothing: everything runs in one transaction that is rolled back.
--
-- Links the first auth user, inside the transaction only, in turn to the sample teacher Amelia Chen and to
-- her partner in one of her pairings; switches to the authenticated role the API uses; and tries each
-- write. Needs at least one row in auth.users. Run as postgres:
--
--   psql "<connection string>" -X -f scripts/034_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Outcomes:
--   refused   a policy said no      denied   no privilege      check   conversation_logs_strength_tags_check said no
-- Before 034 the column does not exist, so every case errors. After 034 (with 030) every case passes.

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  teacher   uuid;  partner uuid;  school uuid;
  mine      record;
  draft     uuid := gen_random_uuid();
  long40    text := repeat('a', 40);
  long41    text := repeat('a', 41);
  twelve    jsonb := (select jsonb_agg(repeat(chr(97 + i), 40)) from generate_series(0, 11) i);
  thirteen  jsonb := (select jsonb_agg('tag ' || i) from generate_series(1, 13) i);
  who_now   text := '';
  n int;  outcome text;  failures int := 0;  t record;
  upd text;
begin
  if me is null then raise exception '034_verify: no auth user; sign in to the app once first'; end if;

  select id, school_id into teacher, school from public.profiles where email = 'amelia.chen@demo.mentorful.co';
  select * into mine from public.pairings
   where teacher in (host_id, visitor_id) and status = 'approved'
   order by id limit 1;
  partner := case when mine.host_id = teacher then mine.visitor_id else mine.host_id end;
  if teacher is null or mine.id is null then
    raise exception '034_verify: sample data not found (is the seed loaded?)';
  end if;

  upd := 'update public.conversation_logs set strength_tags = %L::jsonb where id = %L';

  for t in
    select * from (values
      (1, 'teacher', 'app: save a draft with tags',
          format($f$insert into public.conversation_logs (id, school_id, cycle_id, pairing_id, host_id, visitor_id,
                      logged_by, domain, strategic_tag, vision, status, submitted_at, is_visit_debrief, strength_tags)
                   values (%L, %L, %L, %L, %L, %L, %L, 'ASSESSMENT', 'AI Adoption', 'with tags', 'draft', null, false,
                      '["Rubric Clarity", "Mastery Checks", "Exit tickets"]')$f$,
                 draft, school, mine.cycle_id, mine.id, mine.host_id, mine.visitor_id, teacher),
          '1 row'),
      (2, 'teacher', 'read them back',
          format($f$select 1 from public.conversation_logs where id = %L
                      and strength_tags = '["Rubric Clarity", "Mastery Checks", "Exit tickets"]'::jsonb$f$, draft),
          '1 row'),
      (3, 'teacher', 'app: edit the tags on my draft',
          format(upd, '["Feedback Efficiency"]', draft), '1 row'),
      (4, 'teacher', 'clear them (null)',
          format($f$update public.conversation_logs set strength_tags = null where id = %L$f$, draft), '1 row'),
      (5, 'teacher', '12 tags of 40 characters',
          format(upd, twelve, draft), '1 row'),
      (6, 'teacher', 'a 40-character tag',
          format(upd, jsonb_build_array(long40), draft), '1 row'),
      (6.5, 'teacher', '40 accented characters (not bytes)',
          format(upd, jsonb_build_array(repeat('é', 40)), draft), '1 row'),
      (7, 'partner', 'partner changes my tags',
          format(upd, '["by partner"]', draft), '0 rows'),
      (8, 'partner', 'partner reads my tags',
          format($f$select 1 from public.conversation_logs where id = %L and strength_tags is not null$f$, draft),
          '1 row'),
      (9, 'teacher', 'an object',
          format(upd, '{"tag": "Rubric Clarity"}', draft), 'check'),
      (10, 'teacher', 'a bare string',
          format(upd, '"Rubric Clarity"', draft), 'check'),
      (11, 'teacher', 'a number in the array',
          format(upd, '["Rubric Clarity", 3]', draft), 'check'),
      (12, 'teacher', 'an empty array',
          format(upd, '[]', draft), 'check'),
      (13, 'teacher', 'an empty string',
          format(upd, '[""]', draft), 'check'),
      (14, 'teacher', 'a 41-character tag',
          format(upd, jsonb_build_array(long41), draft), 'check'),
      (15, 'teacher', '13 tags',
          format(upd, thirteen, draft), 'check'),
      (16, 'teacher', 'app: submit the draft',
          format($f$update public.conversation_logs set status = 'submitted', submitted_at = now() where id = %L$f$, draft),
          '1 row'),
      (17, 'teacher', 'change the tags after submitting',
          format(upd, '["too late"]', draft), '0 rows')
    ) v(ord, who, label, stmt, expected)
    order by ord
  loop
    if t.who <> who_now then
      execute 'reset role';
      update public.profiles set auth_user_id = null where auth_user_id = me;
      update public.profiles set auth_user_id = me
       where id = case t.who when 'teacher' then teacher else partner end;
      perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      who_now := t.who;
    end if;

    begin
      execute t.stmt;
      get diagnostics n = row_count;
      outcome := n || case when n = 1 then ' row' else ' rows' end;
    exception
      when insufficient_privilege then
        outcome := case when sqlerrm like 'permission denied%' then 'denied' else 'refused' end;
      when check_violation then
        outcome := case when sqlerrm like '%conversation_logs_strength_tags_check%' then 'check'
                        else 'other check: ' || sqlerrm end;
      when others then
        outcome := 'error ' || sqlstate || ': ' || sqlerrm;
    end;

    if outcome = t.expected then
      raise notice 'PASS  % %: %', rpad(t.who, 8), rpad(t.label, 36), outcome;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: % (expected %)', rpad(t.who, 8), rpad(t.label, 36), outcome, t.expected;
    end if;
  end loop;

  execute 'reset role';
  if failures > 0 then raise exception '034_verify: % case(s) failed', failures; end if;
  raise notice '034_verify: all cases passed';
end $$;

rollback;
