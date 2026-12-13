-- Test for 015 (requirement A7). Changes nothing: everything runs in one transaction that is rolled back.
--
-- Signs in as a teacher by linking the first auth user to the sample teacher Amelia Chen (inside the
-- transaction only), switches to the authenticated role the API uses, then tries each update.
-- Needs at least one row in auth.users (sign in to the app once). Run as the postgres user:
--
--   psql "<connection string>" -X -f scripts/015_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Before 015 the role,
-- school, email, id, auth_user_id and is_demo cases fail; after 015 every case passes.

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  teacher   uuid;
  other     uuid;
  n         int;
  outcome   text;
  failures  int := 0;
  t         record;
begin
  if me is null then
    raise exception '015_verify: no auth user; sign in to the app once first';
  end if;

  select id into teacher from public.profiles where email = 'amelia.chen@demo.mentorful.co' and role = 'teacher';
  select id into other   from public.profiles where role = 'teacher' and id <> teacher order by email limit 1;
  if teacher is null or other is null then
    raise exception '015_verify: sample teachers not found (is the seed loaded?)';
  end if;

  -- Sign in as Amelia: free the login from any profile it is linked to, then link it to her.
  update public.profiles set auth_user_id = null where auth_user_id = me;
  update public.profiles set auth_user_id = me where id = teacher;

  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  for t in
    select * from (values
      ('make myself admin',            format('update public.profiles set role = %L where id = %L', 'admin', teacher), 'denied'),
      ('move myself to another school', format('update public.profiles set school_id = null where id = %L', teacher), 'denied'),
      ('change my email',              format('update public.profiles set email = %L where id = %L', 'x@example.com', teacher), 'denied'),
      ('change my id',                 format('update public.profiles set id = gen_random_uuid() where id = %L', teacher), 'denied'),
      ('change my auth_user_id',       format('update public.profiles set auth_user_id = null where id = %L', teacher), 'denied'),
      ('clear my demo flag',           format('update public.profiles set is_demo = false where id = %L', teacher), 'denied'),
      ('change my first name',         format('update public.profiles set first_name = %L where id = %L', 'Amy', teacher), '1 row'),
      ('change my strength tags',      format('update public.profiles set strength_tags = %L::jsonb where id = %L', '["Feedback"]', teacher), '1 row'),
      ('change a colleague''s name',   format('update public.profiles set first_name = %L where id = %L', 'Hacked', other), '0 rows')
    ) v(label, stmt, expected)
  loop
    begin
      execute t.stmt;
      get diagnostics n = row_count;
      outcome := n || case when n = 1 then ' row' else ' rows' end;
    exception
      when insufficient_privilege then
        -- 'denied' is the column grant; a row-policy refusal means the column itself was writable.
        outcome := case when sqlerrm like 'permission denied%' then 'denied' else 'refused by row policy' end;
      when others then
        outcome := 'error ' || sqlstate;
    end;
    if outcome = t.expected then
      raise notice 'PASS  %: %', rpad(t.label, 30), outcome;
    else
      failures := failures + 1;
      raise notice 'FAIL  %: % (expected %)', rpad(t.label, 30), outcome, t.expected;
    end if;
  end loop;

  execute 'reset role';
  if failures > 0 then
    raise exception '015_verify: % case(s) failed', failures;
  end if;
  raise notice '015_verify: all cases passed';
end $$;

rollback;
