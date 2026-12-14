-- Privacy rules P1 to P9 and P12 (docs/REQUIREMENTS.md): the checks no numbered verify script makes. Changes
-- nothing: one transaction, rolled back. Run by `npm run test:db -- <port>` after the numbered verify scripts, or
-- by hand:
--
--   psql "<connection string>" -X -f scripts/privacy_verify.sql
--
-- Where each rule is tested (one line per requirement):
--   P1  small groups hidden: conversation logs here (concern_domain_counts); survey aggregate in 023_verify.sql;
--       strategic alignment and every domain's count, zero included, in 044_verify.sql
--   P2  report floor: 023_verify.sql (released at the floor, below-floor above it)
--   P3  leadership reads no private rows: here; also 011's self-test and 022_verify.sql (case 5)
--   P4  one-time survey codes: 027_verify.sql (a code works once, forged codes refused, no timestamp on used codes,
--       issuing needs the send key); here, answers go in only through submit_survey() (anon can't insert directly)
--   P5  results only after the survey closes: 023_verify.sql (open gives counts only; survey_is_open())
--       teachers' released means (school_culture_scan(), 039): 039_verify.sql (open and below-floor not returned)
--   P6  report reads totals only: 022_verify.sql
--   P7  a visitor who is not signed in reaches only the survey: here, 018_verify.sql and 027's end-state check
--   P8  /report gated to the school lead: database half in 022_verify.sql (refusals); the page gate is app only
--       teachers see a released survey's four means only, never SDs, covariance or the deck: 039_verify.sql
--   P9  synthetic answers never mixed in: here (nobody can insert one; submit_survey() stores real ones only); the
--       report's banner is app only
--   P12 a visitor holds nothing beyond the survey, by catalogue: here (every table, view, sequence and function in
--       public and graphql_public, directly or through PUBLIC; no USAGE on survey_private or demo_baseline)
--   P14 completion totals don't give one person away by complement or subtraction: 037_verify.sql (counts with
--       fewer than 5 left out hidden, secondary suppression per measure); 029_verify.sql for the counting rules
--   P17 alignment hides 1-4 aligned and fewer than 5 not aligned; domain counts return every domain, null under 5:
--       044_verify.sql (028_verify.sql for the counting rules)
--
-- Signs in as the first login, linked inside the transaction to the sample admin Morgan Reyes (as 018_verify does),
-- and as anon. Fixtures (an open survey, a cycle with logs) are made as postgres and rolled back. Prints PASS or
-- FAIL per check, tagged with its requirement; ends with one error naming every requirement that failed, or a
-- notice per requirement that passed.

begin;

do $$
declare
  demo     constant uuid := 'a0000000-0000-0000-0000-000000000001';
  me       uuid := (select id from auth.users order by created_at limit 1);
  admin    uuid;  seed_cycle uuid;  item uuid;  host uuid;  visitor uuid;
  survey   uuid := gen_random_uuid();
  p1_cycle uuid := gen_random_uuid();
  p1_pair  uuid := gen_random_uuid();
  who_now  text := '';
  reqs     constant text[] := array['P1', 'P3', 'P7', 'P9', 'P12'];
  checks   jsonb := '{}';
  fails    jsonb := '{}';
  failed   text[] := '{}';
  nrows int;  outcome text;  ok boolean;  r text;  t record;
  answers  jsonb;
  schemas  text[];  expected text[];  reach text[];  reach2 text[];  extra text[];  missing text[];  s text;
  -- P12: every privilege anon holds on the tables, views, sequences and functions of the schemas in $1, as
  -- 'schema.object:PRIVILEGE' (a function as 'schema.name(argtypes):EXECUTE', so a new overload counts on its own).
  -- has_*_privilege counts grants to anon, to PUBLIC and to any role anon inherits from.
  reach_sql constant text := $q$
    select coalesce(array_agg(x order by x), '{}') from (
      select format('%I.%I:%s', n.nspname, c.relname, p.priv)
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']
                          || case when current_setting('server_version_num')::int >= 170000
                                  then array['MAINTAIN'] else '{}'::text[] end) p(priv)
       where n.nspname = any($1) and c.relkind in ('r', 'p', 'v', 'm', 'f')
         and has_table_privilege('anon', c.oid, p.priv)
      union all
      select format('%I.%I:%s(columns)', n.nspname, c.relname, p.priv)
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) p(priv)
       where n.nspname = any($1) and c.relkind in ('r', 'p', 'v', 'm', 'f')
         and not has_table_privilege('anon', c.oid, p.priv)
         and has_any_column_privilege('anon', c.oid, p.priv)
      union all
      select format('%I.%I:%s', n.nspname, c.relname, p.priv)
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        cross join unnest(array['USAGE', 'SELECT', 'UPDATE']) p(priv)
       where n.nspname = any($1) and c.relkind = 'S'
         and has_sequence_privilege('anon', c.oid, p.priv)
      union all
      select format('%I.%I(%s):EXECUTE', n.nspname, f.proname,
                    (select string_agg(format_type(a.t, null), ',' order by a.o)
                       from unnest(f.proargtypes::oid[]) with ordinality a(t, o)))
        from pg_proc f
        join pg_namespace n on n.oid = f.pronamespace
       where n.nspname = any($1)
         and has_function_privilege('anon', f.oid, 'EXECUTE')
    ) r(x)
  $q$;
begin
  if me is null then raise exception 'privacy_verify: no auth user; sign in to the app once first'; end if;

  select id into admin from public.profiles where email = 'admin@demo.mentorful.co' and school_id = demo;
  select id into seed_cycle from public.cycles where school_id = demo order by ends_at desc nulls last limit 1;
  select id into item from public.survey_items where active order by position limit 1;
  select id into host from public.profiles
   where school_id = demo and role = 'teacher' and is_demo order by id limit 1;
  select id into visitor from public.profiles
   where school_id = demo and role = 'teacher' and is_demo and id <> host order by id limit 1;
  if admin is null or seed_cycle is null or item is null or host is null or visitor is null then
    raise exception 'privacy_verify: sample data not found (is the seed loaded?)';
  end if;

  -- Fixtures, as postgres. An open survey of the demo school, so the survey checks don't depend on which of the
  -- school's surveys is open. A cycle with one pairing and logs per domain: CLASSROOM 5 submitted, PLANNING 4,
  -- ASSESSMENT 1, COMMUNICATION 3 drafts (drafts are not counted), CELEBRATIONS none.
  insert into public.surveys (id, school_id, name, status, closes_at)
  values (survey, demo, 'privacy_verify open survey', 'active', null);
  insert into public.cycles (id, school_id, name, status) values (p1_cycle, demo, 'privacy_verify cycle', 'upcoming');
  insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, domain)
  values (p1_pair, demo, p1_cycle, host, visitor, 'approved', 'CLASSROOM');
  insert into public.conversation_logs
    (school_id, pairing_id, cycle_id, logged_by, host_id, visitor_id, domain, vision, status, submitted_at)
  select demo, p1_pair, p1_cycle, host, host, visitor, d.domain::public.concern_domain, 'privacy_verify', d.status,
         case when d.status = 'submitted' then now() end
    from (values ('CLASSROOM', 'submitted', 5), ('PLANNING', 'submitted', 4), ('ASSESSMENT', 'submitted', 1),
                 ('COMMUNICATION', 'draft', 3)) d(domain, status, k),
         generate_series(1, d.k);

  -- Every active question answered, for submit_survey() (027).
  select jsonb_object_agg(id::text, 4) into answers from public.survey_items where active;

  -- P3, P7, P9: one statement per case, as the role named.
  for t in
    select * from (values
      -- P3: leadership reads no private rows.
      (1,  'P3', 'admin', 'read conversation_logs',
           'select 1 from public.conversation_logs',                                  '0 rows'),
      (2,  'P3', 'admin', 'read survey_responses',
           'select 1 from public.survey_responses',                                   '0 rows or denied'),
      -- P9 as a signed-in user: a real answer goes in, a synthetic one does not.
      (3,  'P9', 'admin', 'submit real answers (control)',
           format('select public.submit_survey(%L, %L, %L)', survey, public.demo_survey_code(survey), answers),
                                                                                        '1 row'),
      (4,  'P9', 'admin', 'insert a synthetic answer',
           format($f$insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value, synthetic)
                    values (%L, %L, gen_random_uuid(), %L, 4, true)$f$, survey, demo, item),    'refused or denied'),
      -- P7: a visitor who is not signed in reaches only the survey.
      (10, 'P7', 'anon',  'read profiles',            'select 1 from public.profiles',          'denied'),
      (11, 'P7', 'anon',  'read schools',             'select 1 from public.schools',           'denied'),
      (12, 'P7', 'anon',  'read cycles',              'select 1 from public.cycles',            'denied'),
      (13, 'P7', 'anon',  'read pairings',            'select 1 from public.pairings',          'denied'),
      (14, 'P7', 'anon',  'read conversation_logs',   'select 1 from public.conversation_logs', 'denied'),
      (15, 'P7', 'anon',  'read invites',             'select 1 from public.invites',           'denied'),
      (16, 'P7', 'anon',  'read surveys',             'select 1 from public.surveys',           'denied'),
      (17, 'P7', 'anon',  'call my_school_id()',      'select public.my_school_id()',           'denied'),
      (18, 'P7', 'anon',  'call is_school_admin()',   'select public.is_school_admin()',        'denied'),
      (19, 'P7', 'anon',  'call conversation_log_count()',
           'select public.conversation_log_count(null)',                              'denied'),
      (20, 'P7', 'anon',  'call concern_domain_counts()',
           format('select * from public.concern_domain_counts(%L)', seed_cycle),      'denied'),
      (21, 'P7', 'anon',  'call culture_scan_aggregate()',
           format('select public.culture_scan_aggregate(%L)', survey),                'denied'),
      (22, 'P7', 'anon',  'read survey_items',
           'select 1 from public.survey_items',
           (select count(*) from public.survey_items where active) || ' rows'),
      (23, 'P7', 'anon',  'call survey_is_open()',
           format('select public.survey_is_open(%L)', survey),                        '1 row'),
      (24, 'P7', 'anon',  'call survey_link_for()',
           format('select * from public.survey_link_for(%L)', repeat('0', 64)),       '0 rows'),
      (25, 'P7', 'anon',  'insert an answer directly',
           format($f$insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value, synthetic)
                    values (%L, %L, gen_random_uuid(), %L, 4, false)$f$, survey, demo, item),   'denied'),
      -- P9 as anon.
      (30, 'P9', 'anon',  'submit real answers (control)',
           format('select public.submit_survey(%L, %L, %L)', survey, public.demo_survey_code(survey), answers),
                                                                                        '1 row'),
      (31, 'P9', 'anon',  'insert a synthetic answer',
           format($f$insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value, synthetic)
                    values (%L, %L, gen_random_uuid(), %L, 4, true)$f$, survey, demo, item),    'refused or denied')
    ) v(ord, req, who, label, stmt, expected)
    order by ord
  loop
    if t.who <> who_now then
      execute 'reset role';
      update public.profiles set auth_user_id = null where auth_user_id = me;
      if t.who = 'anon' then
        perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
        execute 'set local role anon';
      else
        update public.profiles set auth_user_id = me where id = admin;
        perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
        execute 'set local role authenticated';
      end if;
      who_now := t.who;
    end if;

    begin
      execute t.stmt;
      get diagnostics nrows = row_count;
      outcome := nrows || case when nrows = 1 then ' row' else ' rows' end;
    exception
      when insufficient_privilege then
        outcome := case when sqlerrm like 'permission denied%' then 'denied' else 'refused' end;
      when others then
        outcome := 'error ' || sqlstate || ': ' || sqlerrm;
    end;

    ok := outcome = t.expected
          or (t.expected = '0 rows or denied'  and outcome in ('0 rows', 'denied'))
          or (t.expected = 'refused or denied' and outcome in ('refused', 'denied'));
    checks := jsonb_set(checks, array[t.req], to_jsonb(coalesce((checks ->> t.req)::int, 0) + 1));
    if ok then
      raise notice 'PASS  %  % %: %', t.req, rpad(t.who, 6), rpad(t.label, 34), outcome;
    else
      fails := jsonb_set(fails, array[t.req], to_jsonb(coalesce((fails ->> t.req)::int, 0) + 1));
      raise notice 'FAIL  %  % %: % (expected %)', t.req, rpad(t.who, 6), rpad(t.label, 34), outcome, t.expected;
    end if;
  end loop;

  -- P9: what submit_survey() stored above (the two controls) is real, never synthetic.
  execute 'reset role';
  checks := jsonb_set(checks, '{P9}', to_jsonb(coalesce((checks ->> 'P9')::int, 0) + 1));
  select count(*) || ' real, ' || count(*) filter (where synthetic) || ' synthetic' into outcome
    from public.survey_responses where survey_id = survey;
  if outcome = 2 * (select count(*) from jsonb_object_keys(answers)) || ' real, 0 synthetic' then
    raise notice 'PASS  P9  postgres  submit_survey() stores real answers only: %', outcome;
  else
    fails := jsonb_set(fails, '{P9}', to_jsonb(coalesce((fails ->> 'P9')::int, 0) + 1));
    raise notice 'FAIL  P9  postgres  submit_survey() stores real answers only: % (expected 52 real, 0 synthetic)', outcome;
  end if;

  -- P1: concern_domain_counts() hides any domain below 5, as the admin of the school.
  execute 'reset role';
  update public.profiles set auth_user_id = null where auth_user_id = me;
  update public.profiles set auth_user_id = me where id = admin;
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  for t in
    select * from (values
      ('a domain with 5 is shown; 4, 1, drafts-only and none are null (044)',
       (select string_agg(domain || '=' || coalesce(n::text, 'null'), ', ' order by domain::text collate "C")
          from public.concern_domain_counts(p1_cycle)),
       'ASSESSMENT=null, CELEBRATIONS=null, CLASSROOM=5, COMMUNICATION=null, PLANNING=null'),
      ('no count below 5 in the seed cycle',
       (select count(*)::text from public.concern_domain_counts(seed_cycle) where n < 5),
       '0')
    ) v(label, actual, expected)
  loop
    checks := jsonb_set(checks, '{P1}', to_jsonb(coalesce((checks ->> 'P1')::int, 0) + 1));
    if t.actual is not distinct from t.expected then
      raise notice 'PASS  P1  admin  %: %', t.label, t.actual;
    else
      fails := jsonb_set(fails, '{P1}', to_jsonb(coalesce((fails ->> 'P1')::int, 0) + 1));
      raise notice 'FAIL  P1  admin  %: got %, expected %', t.label, t.actual, t.expected;
    end if;
  end loop;
  execute 'reset role';

  -- P12: what anon holds, by catalogue, so a new object left open fails here without anyone listing it. Covers
  -- public, graphql_public when it exists, and any schema the API is configured to expose on the authenticator
  -- role (pgrst.db_schemas; not set on live). Run as postgres; has_*_privilege answers for anon.
  schemas := array['public'];
  if to_regnamespace('graphql_public') is not null then schemas := schemas || 'graphql_public'::text; end if;
  for s in
    select btrim(x)
      from pg_db_role_setting d
      cross join unnest(d.setconfig) c(cfg)
      cross join unnest(string_to_array(substr(c.cfg, length('pgrst.db_schemas=') + 1), ',')) x
     where d.setrole = to_regrole('authenticator') and c.cfg like 'pgrst.db_schemas=%'
  loop
    if s <> '' and not s = any(schemas) then schemas := schemas || s; end if;
  end loop;
  raise notice 'P12: schemas covered: %', array_to_string(schemas, ', ');

  -- The expected set after 027: the survey's questions, and the three functions the survey page calls.
  expected := array['public.submit_survey(uuid,text,jsonb):EXECUTE', 'public.survey_is_open(uuid):EXECUTE',
                    'public.survey_items:SELECT', 'public.survey_link_for(text):EXECUTE'];
  -- graphql_public.graphql() is Supabase's own entry point for the GraphQL endpoint, granted to anon by default.
  -- pg_graphql is not installed on live, so it resolves nothing; installed, it would reach only what anon's grants
  -- above allow. Expected only where the schema exists (live; not the local test database).
  if 'graphql_public' = any(schemas) then
    expected := expected || 'graphql_public.graphql(text,text,jsonb,jsonb):EXECUTE'::text;
  end if;

  execute reach_sql into reach using schemas;
  extra   := array(select unnest(reach) except select unnest(expected) order by 1);
  missing := array(select unnest(expected) except select unnest(reach) order by 1);
  checks := jsonb_set(checks, '{P12}', to_jsonb(coalesce((checks ->> 'P12')::int, 0) + 1));
  if cardinality(extra) = 0 and cardinality(missing) = 0 then
    raise notice 'PASS  P12 anon   holds exactly the expected set: %', array_to_string(reach, ', ');
  else
    fails := jsonb_set(fails, '{P12}', to_jsonb(coalesce((fails ->> 'P12')::int, 0) + 1));
    foreach s in array extra loop
      raise notice 'FAIL  P12 anon   holds %, which is not in the expected set', s;
    end loop;
    foreach s in array missing loop
      raise notice 'FAIL  P12 anon   lacks %, which the survey needs', s;
    end loop;
  end if;

  -- P12: no USAGE on the schemas that hold the survey keys (027) and the demo snapshot (021).
  foreach s in array array['survey_private', 'demo_baseline'] loop
    checks := jsonb_set(checks, '{P12}', to_jsonb(coalesce((checks ->> 'P12')::int, 0) + 1));
    if to_regnamespace(s) is null then
      outcome := 'schema missing';
    elsif has_schema_privilege('anon', s, 'USAGE') then
      outcome := 'USAGE';
    else
      outcome := 'no USAGE';
    end if;
    if outcome = 'no USAGE' then
      raise notice 'PASS  P12 anon   schema %: %', rpad(s, 25), outcome;
    else
      fails := jsonb_set(fails, '{P12}', to_jsonb(coalesce((fails ->> 'P12')::int, 0) + 1));
      raise notice 'FAIL  P12 anon   schema %: % (expected no USAGE)', rpad(s, 25), outcome;
    end if;
  end loop;

  -- P12 bites: open a scratch table to anon and a scratch function to PUBLIC, and the check must report exactly
  -- those two, so it cannot pass vacuously. The transaction's rollback removes both; they are dropped here anyway.
  create table public._p12_probe (x int);
  grant select on public._p12_probe to anon;
  create function public._p12_probe_fn() returns int language sql as 'select 1';
  grant execute on function public._p12_probe_fn() to public;
  execute reach_sql into reach2 using schemas;
  drop function public._p12_probe_fn();
  drop table public._p12_probe;
  checks := jsonb_set(checks, '{P12}', to_jsonb(coalesce((checks ->> 'P12')::int, 0) + 1));
  outcome := array_to_string(array(select x from (select unnest(reach2) except select unnest(reach)) d(x) order by x collate "C"), ', ');
  if outcome = 'public._p12_probe:SELECT, public._p12_probe_fn():EXECUTE' then
    raise notice 'PASS  P12 anon   the check reports a grant added to anon and one to PUBLIC: %', outcome;
  else
    fails := jsonb_set(fails, '{P12}', to_jsonb(coalesce((fails ->> 'P12')::int, 0) + 1));
    raise notice 'FAIL  P12 anon   the check missed an added grant: reported [%], expected [%]', outcome,
      'public._p12_probe:SELECT, public._p12_probe_fn():EXECUTE';
  end if;

  foreach r in array reqs loop
    if fails ? r then
      failed := failed || format('%s (%s of %s checks)', r, fails ->> r, checks ->> r);
    end if;
  end loop;
  if cardinality(failed) > 0 then
    raise exception 'privacy_verify: failed: %', array_to_string(failed, ', ');
  end if;
  foreach r in array reqs loop
    raise notice 'privacy_verify: % passed (% checks)', r, checks ->> r;
  end loop;
end $$;

rollback;
