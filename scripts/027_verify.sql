-- Test for 027 (one-time survey codes, requirement P4). Changes nothing: one transaction, rolled back.
--
-- Fixtures, as postgres and rolled back: a test send key (survey_private.send_key is replaced, so this also runs
-- where the real key is set), surveys with fixed ids 02700000-… (one open and one closed in the demo school, one
-- open in a second school with a teacher of its own), and a demo-school roster row with no email. Signs in as the
-- first login, linked inside the transaction to the sample teacher Amelia Chen or the sample admin Morgan Reyes
-- (as 018_verify does), and calls as anon and as service_role. Needs at least one row in auth.users. Run as
-- postgres:
--
--   psql "<connection string>" -X -f scripts/027_verify.sql
--
-- Checks, each PASS or FAIL, then one error if any failed:
--   issuing: a teacher, a wrong or missing send key, an empty send_key table and another school's survey get
--     42501; the admin with the key gets a token; twice for one person 23505; a closed survey, another school's
--     person or a person with no email 22023; survey_invitations_sent() lists the person for the admin, 42501 for a
--     teacher; withdrawing needs the same rights and kills the old link
--   the link: survey_link_for() gives the same code twice, nothing for a wrong, withdrawn or empty token or a
--     closed survey's
--   submitting: the code stores 26 answers (the survey's school, scored by the database, not synthetic, one
--     respondent); a second use 23505; forged codes (valid nonce, wrong mac; another survey's; malformed; none),
--     25 answers, a retired question, a 7, a string "4" and an array 22023; a closed survey P0001; a direct insert
--     denied for anon and a teacher
--   who reaches what: anon can't issue, withdraw, list or mint; only service_role mints a code; nobody reads a
--     token hash, a code hash or the keys
--   the catalogue: survey_codes_used has exactly survey_id and code_hash (no timestamp), no table stores the token
--   reset_demo() clears the demo school's invitations and used codes, and only those

begin;

-- Runs one statement as a role and returns its first value, '<none>' (no row), 'denied' (no privilege) or
-- 'error SQLSTATE | message'. Temporary: gone with the session.
create function pg_temp.run(who text, stmt text, me uuid, as_profile uuid) returns text
language plpgsql as $$
declare
  v text;
  n int;
begin
  update public.profiles set auth_user_id = null where auth_user_id = me;
  if who in ('teacher', 'admin') then
    update public.profiles set auth_user_id = me where id = as_profile;
    perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  else
    perform set_config('request.jwt.claims', json_build_object('role', who)::text, true);
    execute format('set local role %I', who);
  end if;
  begin
    execute stmt into v;
    get diagnostics n = row_count;
    v := case when n = 0 then '<none>' else coalesce(v, '<null>') end;
  exception
    when insufficient_privilege then
      v := case when sqlerrm like 'permission denied%' then 'denied' else 'error 42501 | ' || sqlerrm end;
    when others then
      v := 'error ' || sqlstate || ' | ' || sqlerrm;
  end;
  execute 'reset role';
  update public.profiles set auth_user_id = null where auth_user_id = me;
  return v;
end $$;

create temporary table _027v (failures int not null default 0);
insert into _027v values (0);

-- PASS when got equals expected, or when expected ends in '*' and got starts with the rest. 'error X' matches
-- 'error X | message'.
create function pg_temp.check_(label text, got text, expected text) returns void
language plpgsql as $$
begin
  if got = expected or split_part(got, ' | ', 1) = expected
     or (right(expected, 1) = '*' and left(got, length(expected) - 1) = left(expected, length(expected) - 1)) then
    raise notice 'PASS  %: %', rpad(label, 58), left(got, 80);
  else
    update _027v set failures = failures + 1;
    raise notice 'FAIL  %: % (expected %)', rpad(label, 58), got, expected;
  end if;
end $$;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  school_x  constant uuid := '02700000-0000-4000-8000-000000000009';
  s_open    constant uuid := '02700000-0000-4000-8000-000000000001';
  s_closed  constant uuid := '02700000-0000-4000-8000-000000000002';
  s_x       constant uuid := '02700000-0000-4000-8000-000000000003';
  person_x  constant uuid := '02700000-0000-4000-8000-000000000011';
  no_email  constant uuid := '02700000-0000-4000-8000-000000000012';
  send_key  constant text := 'verify-send-key-027';
  token3    constant text := repeat('c3', 32);           -- an invitation to the closed survey
  teacher uuid;  admin uuid;  t2 uuid;  t3 uuid;  dead_item uuid;
  token1 text;  token2 text;  link1 text;  link2 text;  code text;  fresh text;
  answers jsonb;  all_items jsonb;  stored record;  result jsonb;  got text;
begin
  if me is null then raise exception '027_verify: no auth user; sign in to the app once first'; end if;
  select id into teacher from public.profiles where email = 'amelia.chen@demo.mentorful.co' and school_id = demo;
  select id into admin   from public.profiles where email = 'admin@demo.mentorful.co' and school_id = demo;
  select id into t2 from public.profiles
   where school_id = demo and role = 'teacher' and id <> teacher and email is not null order by email limit 1;
  select id into t3 from public.profiles
   where school_id = demo and role = 'teacher' and id not in (teacher, t2) and email is not null order by email limit 1;
  select id into dead_item from public.survey_items where active order by position desc limit 1;
  if teacher is null or admin is null or t2 is null or t3 is null or dead_item is null then
    raise exception '027_verify: sample data not found (is the seed loaded?)';
  end if;
  if to_regprocedure('public.submit_survey(uuid,text,jsonb)') is null then
    raise exception '027_verify: submit_survey() is missing (apply 027 first)';
  end if;

  -- Fixtures, as postgres.
  delete from survey_private.send_key;
  insert into survey_private.send_key (key_hash) values (encode(extensions.digest(send_key, 'sha256'), 'hex'));
  insert into public.schools (id, name) values (school_x, '027_verify other school');
  insert into public.profiles (id, school_id, email, first_name, last_name, role)
  values (person_x, school_x, 'x@027.verify', 'X', 'Other', 'teacher'),
         (no_email, demo, null, 'No', 'Email', 'teacher');
  insert into public.surveys (id, school_id, name, status, closes_at, wave) values
    (s_open,   demo,     '027_verify open',   'active', null, 80),
    (s_closed, demo,     '027_verify closed', 'closed', null, 81),
    (s_x,      school_x, '027_verify other',  'active', null, 82);
  select jsonb_object_agg(id::text, 1 + (position % 6)) into answers from public.survey_items where active;

  -- Issuing.
  perform pg_temp.check_('teacher issues a link',
    pg_temp.run('teacher', format('select public.issue_survey_invitation(%L, %L, %L)', s_open, t2, send_key), me, teacher),
    'error 42501');
  perform pg_temp.check_('admin issues with a wrong send key',
    pg_temp.run('admin', format('select public.issue_survey_invitation(%L, %L, %L)', s_open, t2, 'wrong'), me, admin),
    'error 42501');
  perform pg_temp.check_('admin issues with no send key',
    pg_temp.run('admin', format('select public.issue_survey_invitation(%L, %L, null)', s_open, t2), me, admin),
    'error 42501');
  perform pg_temp.check_('admin issues for another school''s survey',
    pg_temp.run('admin', format('select public.issue_survey_invitation(%L, %L, %L)', s_x, person_x, send_key), me, admin),
    'error 42501');
  token1 := pg_temp.run('admin', format('select public.issue_survey_invitation(%L, %L, %L)', s_open, t2, send_key), me, admin);
  perform pg_temp.check_('admin issues with the key: a 64-hex token',
    (token1 ~ '^[0-9a-f]{64}$')::text || case when token1 ~ '^[0-9a-f]{64}$' then '' else ' (' || token1 || ')' end, 'true');
  perform pg_temp.check_('admin issues twice for one person',
    pg_temp.run('admin', format('select public.issue_survey_invitation(%L, %L, %L)', s_open, t2, send_key), me, admin),
    'error 23505');
  perform pg_temp.check_('admin issues for a closed survey',
    pg_temp.run('admin', format('select public.issue_survey_invitation(%L, %L, %L)', s_closed, t3, send_key), me, admin),
    'error 22023');
  perform pg_temp.check_('admin issues for another school''s person',
    pg_temp.run('admin', format('select public.issue_survey_invitation(%L, %L, %L)', s_open, person_x, send_key), me, admin),
    'error 22023');
  perform pg_temp.check_('admin issues for a person with no email',
    pg_temp.run('admin', format('select public.issue_survey_invitation(%L, %L, %L)', s_open, no_email, send_key), me, admin),
    'error 22023');
  delete from survey_private.send_key;
  perform pg_temp.check_('admin issues while no send key is set',
    pg_temp.run('admin', format('select public.issue_survey_invitation(%L, %L, %L)', s_open, t3, send_key), me, admin),
    'error 42501');
  insert into survey_private.send_key (key_hash) values (encode(extensions.digest(send_key, 'sha256'), 'hex'));
  perform pg_temp.check_('admin lists who was sent a link',
    pg_temp.run('admin', format('select string_agg(profile_id::text, %L) from public.survey_invitations_sent(%L)', ',', s_open), me, admin),
    t2::text);
  perform pg_temp.check_('teacher lists who was sent a link',
    pg_temp.run('teacher', format('select count(*) from public.survey_invitations_sent(%L)', s_open), me, teacher),
    'error 42501');
  perform pg_temp.check_('admin lists another school''s survey',
    pg_temp.run('admin', format('select count(*) from public.survey_invitations_sent(%L)', s_x), me, admin),
    'error 42501');

  -- Withdrawing.
  perform pg_temp.check_('teacher withdraws a link',
    pg_temp.run('teacher', format('select public.withdraw_survey_invitation(%L, %L, %L)', s_open, t2, send_key), me, teacher),
    'error 42501');
  perform pg_temp.check_('admin withdraws with a wrong send key',
    pg_temp.run('admin', format('select public.withdraw_survey_invitation(%L, %L, %L)', s_open, t2, 'wrong'), me, admin),
    'error 42501');
  got := pg_temp.run('admin', format('select public.withdraw_survey_invitation(%L, %L, %L)', s_open, t2, send_key), me, admin);
  perform pg_temp.check_('admin withdraws with the key: the invitation is gone',
    coalesce(nullif(got, ''), 'ok') || ' ' || (select count(*) from public.survey_invitations where survey_id = s_open), 'ok 0');
  token2 := pg_temp.run('admin', format('select public.issue_survey_invitation(%L, %L, %L)', s_open, t2, send_key), me, admin);
  perform pg_temp.check_('re-issued after withdrawing: a new token',
    (token2 ~ '^[0-9a-f]{64}$' and token2 <> token1)::text, 'true');

  -- The link, as anon.
  link1 := pg_temp.run('anon', format('select survey_id || %L || code from public.survey_link_for(%L)', ' ', token2), me, null);
  link2 := pg_temp.run('anon', format('select survey_id || %L || code from public.survey_link_for(%L)', ' ', token2), me, null);
  code := split_part(link1, ' ', 2);
  perform pg_temp.check_('anon trades the token for the survey and a code',
    (split_part(link1, ' ', 1) = s_open::text and code ~ '^[0-9a-f]{128}$')::text, 'true');
  perform pg_temp.check_('the same token gives the same code', (link1 = link2)::text, 'true');
  perform pg_temp.check_('a withdrawn token gives nothing',
    pg_temp.run('anon', format('select code from public.survey_link_for(%L)', token1), me, null), '<none>');
  perform pg_temp.check_('a wrong token gives nothing',
    pg_temp.run('anon', format('select code from public.survey_link_for(%L)', repeat('0', 64)), me, null), '<none>');
  perform pg_temp.check_('an empty token gives nothing',
    pg_temp.run('anon', 'select code from public.survey_link_for(null)', me, null), '<none>');
  insert into public.survey_invitations (survey_id, profile_id, token_hash)
  values (s_closed, t3, encode(extensions.digest(token3, 'sha256'), 'hex'));
  perform pg_temp.check_('a closed survey''s token gives nothing',
    pg_temp.run('anon', format('select code from public.survey_link_for(%L)', token3), me, null), '<none>');

  -- Submitting, as anon.
  perform pg_temp.check_('anon submits 26 answers with the code',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, code, answers), me, null), '26');
  select count(*) as n, count(distinct respondent) as respondents,
         count(*) filter (where school_id = demo) as in_school,
         count(*) filter (where synthetic) as synthetic,
         count(*) filter (where r.scored_value = case when i.reverse then i.scale_min + i.scale_max - r.raw_value
                                                      else r.raw_value end) as scored
    into stored
    from public.survey_responses r join public.survey_items i on i.id = r.item_id
   where r.survey_id = s_open;
  perform pg_temp.check_('stored: 26 rows, one respondent, the school, scored, real',
    format('%s/%s/%s/%s/%s', stored.n, stored.respondents, stored.in_school, stored.scored, stored.synthetic),
    '26/1/26/26/0');
  perform pg_temp.check_('the same code again',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, code, answers), me, null), 'error 23505');
  perform pg_temp.check_('a second use says why, without the hash',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, code, answers), me, null),
    'error 23505 | This link has already been used to answer the survey.');
  perform pg_temp.check_('forged: a valid nonce with a wrong mac',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, left(code, 64) || repeat('0', 64), answers), me, null),
    'error 22023');
  fresh := public.demo_survey_code(s_open);
  perform pg_temp.check_('forged: another survey''s code',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_x, fresh, answers), me, null), 'error 22023');
  perform pg_temp.check_('forged: a malformed code',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, 'abc', answers), me, null), 'error 22023');
  perform pg_temp.check_('forged: no code',
    pg_temp.run('anon', format('select public.submit_survey(%L, null, %L)', s_open, answers), me, null), 'error 22023');
  perform pg_temp.check_('25 answers',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, fresh, answers - dead_item::text), me, null),
    'error 22023');
  perform pg_temp.check_('an answer of 7',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, fresh,
                               jsonb_set(answers, array[dead_item::text], '7')), me, null), 'error 22023');
  perform pg_temp.check_('an answer sent as the string "4"',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, fresh,
                               jsonb_set(answers, array[dead_item::text], '"4"')), me, null), 'error 22023');
  perform pg_temp.check_('answers as an array',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, fresh, '[4, 4]'), me, null), 'error 22023');
  all_items := answers;
  update public.survey_items set active = false where id = dead_item;
  perform pg_temp.check_('an answer to a retired question',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, fresh, all_items), me, null), 'error 22023');
  update public.survey_items set active = true where id = dead_item;
  perform pg_temp.check_('a closed survey, with a code valid for it',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_closed, public.demo_survey_code(s_closed), answers), me, null),
    'error P0001');
  perform pg_temp.check_('the unused code still works after the refusals',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, fresh, answers), me, null), '26');
  perform pg_temp.check_('a signed-in teacher submits with a code',
    pg_temp.run('teacher', format('select public.submit_survey(%L, %L, %L)', s_open, public.demo_survey_code(s_open), answers), me, teacher),
    '26');
  perform pg_temp.check_('anon inserts an answer directly',
    pg_temp.run('anon', format($f$with x as (insert into public.survey_responses (survey_id, respondent, item_id, raw_value)
                                  values (%L, gen_random_uuid(), %L, 4) returning 1) select count(*) from x$f$, s_open, dead_item), me, null),
    'denied');
  perform pg_temp.check_('teacher inserts an answer directly',
    pg_temp.run('teacher', format($f$with x as (insert into public.survey_responses (survey_id, respondent, item_id, raw_value)
                                  values (%L, gen_random_uuid(), %L, 4) returning 1) select count(*) from x$f$, s_open, dead_item), me, teacher),
    'denied');

  -- Who reaches what.
  perform pg_temp.check_('anon issues a link',
    pg_temp.run('anon', format('select public.issue_survey_invitation(%L, %L, %L)', s_open, t3, send_key), me, null), 'denied');
  perform pg_temp.check_('anon withdraws a link',
    pg_temp.run('anon', format('select public.withdraw_survey_invitation(%L, %L, %L)', s_open, t2, send_key), me, null), 'denied');
  perform pg_temp.check_('anon lists who was sent a link',
    pg_temp.run('anon', format('select count(*) from public.survey_invitations_sent(%L)', s_open), me, null), 'denied');
  perform pg_temp.check_('anon mints a demo code',
    pg_temp.run('anon', format('select public.demo_survey_code(%L)', s_open), me, null), 'denied');
  perform pg_temp.check_('admin mints a demo code',
    pg_temp.run('admin', format('select public.demo_survey_code(%L)', s_open), me, admin), 'denied');
  fresh := pg_temp.run('service_role', format('select public.demo_survey_code(%L)', s_open), me, null);
  perform pg_temp.check_('service_role mints a demo code, which works',
    (fresh ~ '^[0-9a-f]{128}$')::text || ' ' ||
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', s_open, fresh, answers), me, null), 'true 26');
  perform pg_temp.check_('anon reads token hashes',
    pg_temp.run('anon', 'select token_hash from public.survey_invitations limit 1', me, null), 'denied');
  perform pg_temp.check_('admin reads token hashes',
    pg_temp.run('admin', 'select token_hash from public.survey_invitations limit 1', me, admin), 'denied');
  perform pg_temp.check_('service_role reads token hashes',
    pg_temp.run('service_role', 'select token_hash from public.survey_invitations limit 1', me, null), 'denied');
  perform pg_temp.check_('anon reads used code hashes',
    pg_temp.run('anon', 'select code_hash from public.survey_codes_used limit 1', me, null), 'denied');
  perform pg_temp.check_('teacher reads used code hashes',
    pg_temp.run('teacher', 'select code_hash from public.survey_codes_used limit 1', me, teacher), 'denied');
  perform pg_temp.check_('service_role reads used code hashes',
    pg_temp.run('service_role', 'select code_hash from public.survey_codes_used limit 1', me, null), 'denied');
  perform pg_temp.check_('anon reads the keys',
    pg_temp.run('anon', 'select encode(k_mac, ''hex'') from survey_private.keys', me, null), 'denied');
  perform pg_temp.check_('admin reads the keys',
    pg_temp.run('admin', 'select encode(k_mac, ''hex'') from survey_private.keys', me, admin), 'denied');
  perform pg_temp.check_('service_role reads the keys',
    pg_temp.run('service_role', 'select encode(k_mac, ''hex'') from survey_private.keys', me, null), 'denied');
  perform pg_temp.check_('service_role reads the send key''s hash',
    pg_temp.run('service_role', 'select key_hash from survey_private.send_key', me, null), 'denied');

  -- The catalogue.
  perform pg_temp.check_('survey_codes_used columns (no timestamp)',
    (select string_agg(column_name || ' ' || data_type, ', ' order by ordinal_position)
       from information_schema.columns where table_schema = 'public' and table_name = 'survey_codes_used'),
    'survey_id uuid, code_hash text');
  perform pg_temp.check_('no date or time column, default or trigger on used codes',
    ((select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'survey_codes_used'
         and (data_type ~ '(date|time|interval)' or column_default is not null))
     + (select count(*) from pg_trigger where tgrelid = 'public.survey_codes_used'::regclass and not tgisinternal))::text,
    '0');
  perform pg_temp.check_('no stored column holds a token; its hash is sha256',
    (select count(*) from public.survey_invitations where token_hash in (token1, token2))::text || ' ' ||
    (select count(*) from public.survey_invitations where token_hash = encode(extensions.digest(token2, 'sha256'), 'hex'))::text,
    '0 1');
  perform pg_temp.check_('no answer stores the code or its hash',
    (select count(*) from public.survey_responses r
      where to_jsonb(r)::text ~ left(code, 64)
         or to_jsonb(r)::text ~ encode(extensions.digest(code, 'sha256'), 'hex'))::text,
    '0');

  -- The nightly reset clears the demo school's invitations and used codes, and only those.
  insert into public.survey_invitations (survey_id, profile_id, token_hash)
  values (s_x, person_x, encode(extensions.digest('027_verify other', 'sha256'), 'hex'));
  insert into public.survey_codes_used (survey_id, code_hash)
  values (s_x, encode(extensions.digest('027_verify other code', 'sha256'), 'hex'));
  got := pg_temp.run('service_role', 'select public.reset_demo()::text', me, null);
  result := case when got like '{%' then got::jsonb end;
  perform pg_temp.check_('reset_demo() reports the invitations and used codes',
    coalesce(format('%s invitations, %s used codes',
                    result ->> 'survey_invitations_deleted', result ->> 'survey_codes_used_deleted'), got),
    '2 invitations, 4 used codes');
  perform pg_temp.check_('none left for the demo school; the other school''s kept',
    format('%s/%s/%s/%s',
      (select count(*) from public.survey_invitations i join public.surveys s on s.id = i.survey_id where s.school_id = demo),
      (select count(*) from public.survey_codes_used u join public.surveys s on s.id = u.survey_id where s.school_id = demo),
      (select count(*) from public.survey_invitations where survey_id = s_x),
      (select count(*) from public.survey_codes_used where survey_id = s_x)),
    '0/0/1/1');

  if (select failures from _027v) > 0 then
    raise exception '027_verify: % check(s) failed', (select failures from _027v);
  end if;
  raise notice '027_verify: all checks passed';
end $$;

rollback;
