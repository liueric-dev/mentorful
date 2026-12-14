-- 027: one-time survey codes; answers go in through one database function (requirements P4, S10; task 20).
--
-- Before this script anyone with /survey/<id> could insert answers as often as they liked: 003/004 let anon insert
-- into survey_responses directly, and 019 lets any signed-in user do the same. The only "once" was a localStorage
-- flag. The client's rule is one answer per teacher, with nothing linking a teacher to their answers.
--
-- How it works now:
--   * The school lead's send step (task 21) calls issue_survey_invitation(), which makes a random token for one
--     person and one survey, stores only its SHA-256 hash in survey_invitations, and returns the token once, to be
--     emailed as /survey/start#t=<token>. It needs the server's send key (survey_private.send_key holds its hash),
--     so a lead calling it from the browser console can't issue every teacher's token to themselves.
--   * The page trades the token for an anonymous one-time code with survey_link_for(). The code is derived from the
--     token with two keys only the database holds (survey_private.keys):
--         nonce = hex(hmac(token, k_nonce, sha256))
--         mac   = hex(hmac(survey_id || ':' || nonce, k_mac, sha256))
--         code  = nonce || mac                       (128 hex characters; never typed)
--     The same email always gives the same code. The database cannot recompute anyone's code: it holds the token's
--     hash, never the token.
--   * submit_survey() takes the code and the answers: the survey must be open, the code valid for it (its second
--     half is the mac of its first), the answers exactly the active questions with values 1-6. It records the
--     code's hash in survey_codes_used (no timestamp column; a second use is 23505) and inserts the answers with a
--     respondent uuid made here. The answers never store the code.
--   * demo_survey_code() mints a code from a random nonce for the demo's landing page (service_role only); nothing
--     is stored until it is used.
--   * The open insert is retired: every INSERT/ALL policy on survey_responses is dropped (003/004's anon policy and
--     019's signed-in one) and INSERT is revoked from anon and authenticated. anon ends with exactly SELECT on
--     survey_items and EXECUTE on survey_is_open(), survey_link_for() and submit_survey().
--   * Rule 9: reset_demo() is 035's, plus deleting the demo school's surveys' invitations and used codes, and
--     returning both counts. service_role, which runs it (SECURITY INVOKER), gets exactly SELECT (survey_id) and
--     DELETE on the two tables: never token_hash or code_hash.
--
-- Where secrets live: the keys in survey_private.keys (no API role has USAGE on survey_private); the token's hash in
-- survey_invitations; the code's hash in survey_codes_used. No function raises or logs a token or a code, and a
-- second use is re-raised without the key's DETAIL so the hash stays out of the log. survey_link_for() is VOLATILE
-- so the API takes it by POST only: a token never travels in a query string.
--
-- Known and accepted (P15): the used code's hash and the answers are written in one transaction, so they share a
-- transaction id and an order; someone holding the database, its keys and a teacher's email could link them.
--
-- Preflight checks first; asserts its end state. Safe to re-run: the keys are made once and kept, policies are
-- enumerated. Do NOT re-run 018, 019 or 023 after this script (their end-state checks expect the old open insert;
-- they fail and change nothing). After re-running 035 (a new demo snapshot), re-run this script.
-- Test: scripts/027_verify.sql (rolled back; changes nothing).

begin;

-- 0. Preflight, and what this script must not change.
do $$
begin
  if not exists (select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace
                  where e.extname = 'pgcrypto' and n.nspname = 'extensions') then
    raise exception '027: pgcrypto is not installed in schema extensions';
  end if;
  if to_regprocedure('public.survey_is_open(uuid)') is null then
    raise exception '027: survey_is_open() is missing. Apply 023 first.';
  end if;
  if (select string_agg(tgname, ', ' order by tgname) from pg_trigger
       where tgrelid = 'public.survey_responses'::regclass and not tgisinternal)
     is distinct from 'survey_responses_school, survey_responses_score' then
    raise exception '027: survey_responses lacks 026''s and 025''s triggers. Apply 025 and 026 first.';
  end if;
  if to_regclass('demo_baseline.roster') is null
     or (select prosrc from pg_proc where oid = 'public.reset_demo()'::regprocedure) !~ 'demo_baseline\.roster' then
    raise exception '027: reset_demo() is not 035''s. Apply 035 first.';
  end if;
  if (select pg_get_userbyid(relowner) from pg_class where oid = 'public.survey_responses'::regclass) <> current_user
     or (select relforcerowsecurity from pg_class where oid = 'public.survey_responses'::regclass) then
    raise exception '027: survey_responses must be owned by % without FORCE ROW LEVEL SECURITY '
                    '(submit_survey() inserts as its owner)', current_user;
  end if;
end $$;

create temporary table _027_before (what text primary key, val text) on commit drop;

do $$
declare
  t text;
  fp text;
begin
  for t in select table_name from information_schema.tables where table_schema = 'demo_baseline' order by 1 loop
    execute format(
      $q$select %L || ':' || (select string_agg(column_name, ',' order by ordinal_position)
                                 from information_schema.columns
                                where table_schema = 'demo_baseline' and table_name = %L)
              || ':' || count(*) || ':' || coalesce(md5(string_agg(to_jsonb(x)::text, ',' order by to_jsonb(x)::text)), '')
         from demo_baseline.%I x$q$, t, t, t) into fp;
    insert into _027_before values ('snapshot ' || t, fp);
  end loop;
  insert into _027_before values ('snapshot acl', (select nspacl::text from pg_namespace where nspname = 'demo_baseline'));
  insert into _027_before values ('other policies',
    (select string_agg(tablename || '.' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                       coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by tablename, policyname)
       from pg_policies
      where schemaname = 'public'
        and tablename not in ('survey_responses', 'survey_invitations', 'survey_codes_used')));
  insert into _027_before values ('reset_demo', (select prosrc from pg_proc where oid = 'public.reset_demo()'::regprocedure));
end $$;

-- 1. Schema survey_private: the keys. No API role reaches it, and the API doesn't expose it.
create schema if not exists survey_private;
revoke all on schema survey_private from public, anon, authenticated, service_role;

create table if not exists survey_private.keys (
  one     boolean primary key default true check (one),
  k_nonce bytea not null check (octet_length(k_nonce) = 32),
  k_mac   bytea not null check (octet_length(k_mac) = 32)
);
-- Made once; a re-run never changes them (changing them would change every code).
insert into survey_private.keys (k_nonce, k_mac)
select extensions.gen_random_bytes(32), extensions.gen_random_bytes(32)
 where not exists (select 1 from survey_private.keys);

-- The SHA-256 hex of the server's send key (SURVEY_SEND_KEY). Empty until task 21's setup step fills it:
--   insert into survey_private.send_key (key_hash) values (encode(extensions.digest('<key>', 'sha256'), 'hex'));
-- To rotate it, delete the row first. While it is empty every issue_*/withdraw_* call is refused.
create table if not exists survey_private.send_key (
  one      boolean primary key default true check (one),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$')
);

-- 2. The two tables. RLS on with no policies: reached only through the functions below (and service_role's
--    delete in reset_demo()).
create table if not exists public.survey_invitations (
  id         uuid primary key default gen_random_uuid(),
  survey_id  uuid not null references public.surveys (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  unique (survey_id, profile_id)
);

-- No timestamp column, on purpose: nothing records when a code was used.
create table if not exists public.survey_codes_used (
  survey_id uuid not null references public.surveys (id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  primary key (survey_id, code_hash)
);

comment on table public.survey_invitations is
  'One emailed survey link per person and survey (P4). token_hash = sha256 hex of the emailed token; the token itself is never stored. Reached only through 027''s functions.';
comment on table public.survey_codes_used is
  'The sha256 hex of each survey code that has been used, per survey (P4). No timestamp, and the answers never store the code.';

alter table public.survey_invitations enable row level security;
alter table public.survey_codes_used  enable row level security;

do $$
declare p record;
begin
  for p in
    select tablename, policyname from pg_policies
     where schemaname = 'public' and tablename in ('survey_invitations', 'survey_codes_used')
  loop
    raise notice '027: dropping policy "%" on %', p.policyname, p.tablename;
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

revoke all on public.survey_invitations, public.survey_codes_used from public, anon, authenticated, service_role;
-- reset_demo() runs as service_role (SECURITY INVOKER): it deletes by survey, and reads nothing else.
grant select (survey_id), delete on public.survey_invitations, public.survey_codes_used to service_role;

-- 3. The code, privately. Called only from the SECURITY DEFINER functions below (as their owner).
create or replace function survey_private.token_nonce(p_token text)
  returns text
  language sql
  stable
  set search_path = ''
as $$
  select encode(extensions.hmac(convert_to(p_token, 'UTF8'), k.k_nonce, 'sha256'), 'hex')
    from survey_private.keys k;
$$;

create or replace function survey_private.code_for_nonce(p_survey uuid, p_nonce text)
  returns text
  language sql
  stable
  set search_path = ''
as $$
  select p_nonce || encode(extensions.hmac(convert_to(p_survey::text || ':' || p_nonce, 'UTF8'), k.k_mac, 'sha256'), 'hex')
    from survey_private.keys k;
$$;

create or replace function survey_private.code_is_valid(p_survey uuid, p_code text)
  returns boolean
  language sql
  stable
  set search_path = ''
as $$
  select coalesce(p_survey is not null
                  and p_code ~ '^[0-9a-f]{128}$'
                  and survey_private.code_for_nonce(p_survey, left(p_code, 64)) = p_code, false);
$$;

revoke all on all functions in schema survey_private from public, anon, authenticated, service_role;

-- 4. The public functions.

-- Trades an emailed token for the survey and its code. Writes nothing and never reads who is calling. VOLATILE so
-- the API takes it by POST only (PostgREST would serve a STABLE function over GET, token in the query string).
create or replace function public.survey_link_for(p_token text)
  returns table (survey_id uuid, code text)
  language plpgsql
  volatile
  security definer
  set search_path = public, pg_temp
as $$
declare
  v_survey uuid;
begin
  if p_token is null or p_token = '' then
    return;
  end if;

  select i.survey_id into v_survey
    from public.survey_invitations i
   where i.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');

  if v_survey is null or not public.survey_is_open(v_survey) then
    return;
  end if;

  return query
    select v_survey, survey_private.code_for_nonce(v_survey, survey_private.token_nonce(p_token));
end;
$$;

-- Stores one set of answers for a valid, unused code. Returns the number of answers stored.
create or replace function public.submit_survey(p_survey uuid, p_code text, p_answers jsonb)
  returns integer
  language plpgsql
  volatile
  security definer
  set search_path = public, pg_temp
as $$
declare
  n_active  int;
  n_keys    int;
  n_good    int;
  v_resp    uuid := gen_random_uuid();
  n         int;
begin
  if not coalesce(public.survey_is_open(p_survey), false) then
    raise exception 'This survey is closed.' using errcode = 'P0001';
  end if;

  if not survey_private.code_is_valid(p_survey, p_code) then
    raise exception 'This link isn''t valid for this survey.' using errcode = '22023';
  end if;

  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'The answers must be an object of question id to answer.' using errcode = '22023';
  end if;
  select count(*) into n_active from public.survey_items where active;
  select count(*) into n_keys from jsonb_object_keys(p_answers);
  select count(*) into n_good
    from jsonb_each(p_answers) e
    join public.survey_items i on i.id::text = e.key and i.active
   where e.value::text ~ '^[1-6]$';
  if n_keys <> n_active or n_good <> n_active then
    raise exception 'Answer every question once, from 1 to 6.' using errcode = '22023';
  end if;

  -- The code, once. Re-raised without DETAIL, which would carry the hash into the log.
  begin
    insert into public.survey_codes_used (survey_id, code_hash)
    values (p_survey, encode(extensions.digest(p_code, 'sha256'), 'hex'));
  exception when unique_violation then
    raise exception 'This link has already been used to answer the survey.' using errcode = '23505';
  end;

  -- school_id and scored_value are set by 026's and 025's triggers.
  insert into public.survey_responses (survey_id, item_id, respondent, raw_value, synthetic)
  select p_survey, e.key::uuid, v_resp, e.value::text::int, false
    from jsonb_each(p_answers) e;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Issues one person's token for one survey of the caller's school. Needs the server's send key.
create or replace function public.issue_survey_invitation(p_survey uuid, p_profile uuid, p_send_key text)
  returns text
  language plpgsql
  volatile
  security definer
  set search_path = public, pg_temp
as $$
declare
  school uuid;
  token  text;
begin
  if not public.is_school_admin() then
    raise exception 'Only a school lead can send survey links.' using errcode = '42501';
  end if;
  school := public.my_school_id();
  if school is null or not exists (select 1 from public.surveys s where s.id = p_survey and s.school_id = school) then
    raise exception 'Not a survey of your school.' using errcode = '42501';
  end if;
  if not exists (select 1 from survey_private.send_key k
                  where k.key_hash = encode(extensions.digest(coalesce(p_send_key, ''), 'sha256'), 'hex')) then
    raise exception 'Survey links can only be sent by the app''s send step.' using errcode = '42501';
  end if;

  if not public.survey_is_open(p_survey) then
    raise exception 'This survey is closed.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles p
                  where p.id = p_profile and p.school_id = school and coalesce(trim(p.email), '') <> '') then
    raise exception 'That person isn''t on your school''s roster with an email address.' using errcode = '22023';
  end if;
  if exists (select 1 from public.survey_invitations i where i.survey_id = p_survey and i.profile_id = p_profile) then
    raise exception 'That person already has a link for this survey.' using errcode = '23505';
  end if;

  token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.survey_invitations (survey_id, profile_id, token_hash)
  values (p_survey, p_profile, encode(extensions.digest(token, 'sha256'), 'hex'));
  return token;
end;
$$;

-- Deletes one person's invitation (task 21, when the email fails to send). The same 42501 checks as issuing.
create or replace function public.withdraw_survey_invitation(p_survey uuid, p_profile uuid, p_send_key text)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = public, pg_temp
as $$
declare
  school uuid;
begin
  if not public.is_school_admin() then
    raise exception 'Only a school lead can withdraw survey links.' using errcode = '42501';
  end if;
  school := public.my_school_id();
  if school is null or not exists (select 1 from public.surveys s where s.id = p_survey and s.school_id = school) then
    raise exception 'Not a survey of your school.' using errcode = '42501';
  end if;
  if not exists (select 1 from survey_private.send_key k
                  where k.key_hash = encode(extensions.digest(coalesce(p_send_key, ''), 'sha256'), 'hex')) then
    raise exception 'Survey links can only be withdrawn by the app''s send step.' using errcode = '42501';
  end if;

  delete from public.survey_invitations i where i.survey_id = p_survey and i.profile_id = p_profile;
end;
$$;

-- Who has been sent a link: roster information, never a token or hash.
create or replace function public.survey_invitations_sent(p_survey uuid)
  returns table (profile_id uuid)
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  school uuid;
begin
  if not public.is_school_admin() then
    raise exception 'Only a school lead can see who was sent a link.' using errcode = '42501';
  end if;
  school := public.my_school_id();
  if school is null or not exists (select 1 from public.surveys s where s.id = p_survey and s.school_id = school) then
    raise exception 'Not a survey of your school.' using errcode = '42501';
  end if;

  return query
    select i.profile_id from public.survey_invitations i where i.survey_id = p_survey order by i.profile_id;
end;
$$;

-- A sample code for the demo's landing page: a random nonce, nothing stored.
create or replace function public.demo_survey_code(p_survey uuid)
  returns text
  language sql
  volatile
  security definer
  set search_path = public, pg_temp
as $$
  select survey_private.code_for_nonce(p_survey, encode(extensions.gen_random_bytes(32), 'hex'));
$$;

revoke all on function public.survey_link_for(text)                           from public, anon, authenticated, service_role;
revoke all on function public.submit_survey(uuid, text, jsonb)                from public, anon, authenticated, service_role;
revoke all on function public.issue_survey_invitation(uuid, uuid, text)       from public, anon, authenticated, service_role;
revoke all on function public.withdraw_survey_invitation(uuid, uuid, text)    from public, anon, authenticated, service_role;
revoke all on function public.survey_invitations_sent(uuid)                   from public, anon, authenticated, service_role;
revoke all on function public.demo_survey_code(uuid)                          from public, anon, authenticated, service_role;
grant execute on function public.survey_link_for(text)                        to anon, authenticated;
grant execute on function public.submit_survey(uuid, text, jsonb)             to anon, authenticated;
grant execute on function public.issue_survey_invitation(uuid, uuid, text)    to authenticated;
grant execute on function public.withdraw_survey_invitation(uuid, uuid, text) to authenticated;
grant execute on function public.survey_invitations_sent(uuid)                to authenticated;
grant execute on function public.demo_survey_code(uuid)                       to service_role;

comment on function public.survey_link_for(text) is
  'Trades an emailed survey token for (survey_id, code), or nothing if unknown or the survey is closed (P4). Writes nothing.';
comment on function public.submit_survey(uuid, text, jsonb) is
  'Stores one set of answers {item_id: 1..6} for an open survey and a valid, unused code (P4). Returns the number stored.';
comment on function public.issue_survey_invitation(uuid, uuid, text) is
  'A school lead''s send step issues one person''s survey token (returned once; only its hash is stored). Needs the server''s send key (P4).';
comment on function public.withdraw_survey_invitation(uuid, uuid, text) is
  'Deletes one person''s survey invitation, when its email failed to send. Needs the server''s send key (P4).';
comment on function public.survey_invitations_sent(uuid) is
  'Profile ids with a survey link for this survey; school leads of the survey''s school only (P4).';
comment on function public.demo_survey_code(uuid) is
  'A valid survey code from a random nonce, stored nowhere: the demo''s sample link (P4, O8). service_role only.';

-- 5. Retire the open insert: every INSERT/ALL policy on survey_responses, and the privilege.
do $$
declare p record;
begin
  for p in
    select policyname, array_to_string(roles, ',') as roles from pg_policies
     where schemaname = 'public' and tablename = 'survey_responses' and cmd in ('INSERT', 'ALL')
  loop
    raise notice '027: dropping policy "%" (%) on survey_responses', p.policyname, p.roles;
    execute format('drop policy %I on public.survey_responses', p.policyname);
  end loop;
end $$;

revoke insert on public.survey_responses from anon, authenticated;

-- 6. The nightly reset (rule 9): 035's reset_demo(), plus the demo school's survey invitations and used codes.
-- SECURITY INVOKER, as 021's and 035's: it runs as its caller, service_role, which bypasses RLS.
create or replace function public.reset_demo()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  before jsonb;
  n_invites int;
  n_real int;
  n_profiles int;
  n_deleted int;
  n_invitations int;
  n_codes int;
begin
  select jsonb_build_object(
           'cycles',   (select count(*) from public.cycles            where school_id = demo),
           'pairings', (select count(*) from public.pairings          where school_id = demo),
           'logs',     (select count(*) from public.conversation_logs where school_id = demo))
    into before;

  -- Clear the school's cycles, pairings and logs (each delete would cascade on its own; all three are listed
  -- so nothing depends on which cascades exist), and its invites, which point at profiles (invited_by).
  delete from public.conversation_logs where school_id = demo;
  delete from public.pairings          where school_id = demo;
  delete from public.cycles            where school_id = demo;
  delete from public.invites where school_id = demo;
  get diagnostics n_invites = row_count;

  -- Survey links (027): invitations and used codes of the school's surveys. Before the roster rows below, so the
  -- count includes the invitations of rows a visitor added.
  delete from public.survey_invitations i using public.surveys s where s.id = i.survey_id and s.school_id = demo;
  get diagnostics n_invitations = row_count;
  delete from public.survey_codes_used u using public.surveys s where s.id = u.survey_id and s.school_id = demo;
  get diagnostics n_codes = row_count;

  -- Roster rows a visitor added (033's add_to_roster), claimed or not. No auth user is deleted.
  delete from public.profiles p
   where p.school_id = demo
     and not exists (select 1 from demo_baseline.roster r where r.id = p.id);
  get diagnostics n_deleted = row_count;

  -- Rebuild, parents first. Column lists are explicit; 021_verify checks they cover every column.
  insert into public.cycles
    (id, school_id, name, academic_year, starts_at, ends_at, status, created_at, strategic_priority, neon_id)
  select id, school_id, name, academic_year, starts_at, ends_at, status, created_at, strategic_priority, neon_id
    from demo_baseline.cycles;

  insert into public.pairings
    (id, school_id, cycle_id, host_id, visitor_id, status, requested_by, approved_by, approved_at, created_at,
     domain, strategic_tag, neon_id)
  select id, school_id, cycle_id, host_id, visitor_id, status, requested_by, approved_by, approved_at, created_at,
         domain, strategic_tag, neon_id
    from demo_baseline.pairings;

  insert into public.conversation_logs
    (id, school_id, pairing_id, cycle_id, logged_by, domain, concern, strength_noted, more_frequently,
     less_frequently, resources, obstacles, is_visit_debrief, visit_data, created_at, vision, host_id, visitor_id,
     strategic_tag, status, submitted_at, neon_id, strength_tags)
  select id, school_id, pairing_id, cycle_id, logged_by, domain, concern, strength_noted, more_frequently,
         less_frequently, resources, obstacles, is_visit_debrief, visit_data, created_at, vision, host_id, visitor_id,
         strategic_tag, status, submitted_at, neon_id, strength_tags
    from demo_baseline.conversation_logs;

  -- Every roster row's role, names, department and email, where a visitor changed them (set_member_role).
  -- auth_user_id is never written.
  update public.profiles p
     set role = r.role, first_name = r.first_name, last_name = r.last_name, department = r.department,
         email = r.email
    from demo_baseline.roster r
   where p.id = r.id
     and (p.role, p.first_name, p.last_name, p.department, p.email)
         is distinct from (r.role, r.first_name, r.last_name, r.department, r.email);

  -- The demo accounts' own profile edits (021).
  update public.profiles p
     set first_name = b.first_name, last_name = b.last_name, department = b.department,
         years_teaching = b.years_teaching, teaching_style = b.teaching_style, inspiration = b.inspiration,
         strength_tags = b.strength_tags, personality_tags = b.personality_tags,
         onboarding_complete = b.onboarding_complete, updated_at = b.updated_at
    from demo_baseline.profiles b
   where p.id = b.id;
  get diagnostics n_profiles = row_count;

  -- The seed has no real survey answers. Synthetic answers cannot be changed by anyone.
  delete from public.survey_responses where school_id = demo and not synthetic;
  get diagnostics n_real = row_count;

  return jsonb_build_object(
    'before', before,
    'after', jsonb_build_object(
      'cycles',   (select count(*) from public.cycles            where school_id = demo),
      'pairings', (select count(*) from public.pairings          where school_id = demo),
      'logs',     (select count(*) from public.conversation_logs where school_id = demo)),
    'profiles_restored', n_profiles,
    'profiles_deleted', n_deleted,
    'invites_deleted', n_invites,
    'survey_invitations_deleted', n_invitations,
    'survey_codes_used_deleted', n_codes,
    'real_survey_answers_deleted', n_real,
    'at', now());
end;
$fn$;

comment on function public.reset_demo() is
  'Puts the demo school back to its seed state from demo_baseline (M4; 021, widened by 035 to the roster and strength_tags, and by 027 to survey invitations and used codes). service_role only; called nightly by /api/cron/reset-demo.';

revoke all on function public.reset_demo() from public, anon, authenticated;
grant execute on function public.reset_demo() to service_role;

-- The lines 027 adds to 035's reset_demo(), for the end-state check that the rest is 035's exactly. Temporary.
create function pg_temp._027_reset_additions(i int) returns text language sql immutable as $add$
  select (array[$a1$  n_invitations int;
  n_codes int;
$a1$, $a2$
  -- Survey links (027): invitations and used codes of the school's surveys. Before the roster rows below, so the
  -- count includes the invitations of rows a visitor added.
  delete from public.survey_invitations i using public.surveys s where s.id = i.survey_id and s.school_id = demo;
  get diagnostics n_invitations = row_count;
  delete from public.survey_codes_used u using public.surveys s where s.id = u.survey_id and s.school_id = demo;
  get diagnostics n_codes = row_count;
$a2$, $a3$    'survey_invitations_deleted', n_invitations,
    'survey_codes_used_deleted', n_codes,
$a3$])[i];
$add$;
create function pg_temp._027_strip(src text) returns text language sql immutable as $strip$
  select replace(replace(replace(src, pg_temp._027_reset_additions(1), ''), pg_temp._027_reset_additions(2), ''),
                 pg_temp._027_reset_additions(3), '');
$strip$;

-- 7. Assert the end state, or roll back.
do $$
declare
  got  text;
  priv text;
  r    text;
  fn   text;
  t    record;
  f    record;
  fp   text;
  parts text[] := '{}';
  probe_school constant uuid := '02700000-0000-4000-8000-0000000000f0';
  probe_survey constant uuid := '02700000-0000-4000-8000-0000000000f1';
  other_survey constant uuid := '02700000-0000-4000-8000-0000000000f2';
  token constant text := repeat('ab', 32);
  code1 text;  code2 text;  n int;  answers jsonb;
begin
  -- Keys.
  if (select count(*) from survey_private.keys) <> 1
     or (select bool_or(k_nonce = k_mac) from survey_private.keys) then
    raise exception '027: survey_private.keys must hold one row of two different keys';
  end if;
  if (select count(*) from survey_private.send_key) > 1 then
    raise exception '027: survey_private.send_key holds more than one row';
  end if;

  -- Nobody but the owner reaches survey_private.
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if has_schema_privilege(r, 'survey_private', 'USAGE') or has_schema_privilege(r, 'survey_private', 'CREATE') then
      raise exception '027: % has USAGE or CREATE on survey_private', r;
    end if;
    for t in select c.oid, c.relname from pg_class c where c.relnamespace = 'survey_private'::regnamespace and c.relkind = 'r' loop
      foreach priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
        if has_table_privilege(r, t.oid, priv) then
          raise exception '027: % holds % on survey_private.%', r, priv, t.relname;
        end if;
      end loop;
    end loop;
    for t in select p.oid from pg_proc p where p.pronamespace = 'survey_private'::regnamespace loop
      if has_function_privilege(r, t.oid, 'EXECUTE') then
        raise exception '027: % can execute %', r, t.oid::regprocedure;
      end if;
    end loop;
  end loop;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
              where p.pronamespace = 'survey_private'::regnamespace and a.grantee = 0) then
    raise exception '027: PUBLIC can execute a survey_private function';
  end if;

  -- The tables' columns, exactly; no timestamp, no default and no trigger on the used codes.
  select string_agg(column_name || ' ' || data_type || ' ' || is_nullable, ', ' order by ordinal_position) into got
    from information_schema.columns where table_schema = 'public' and table_name = 'survey_codes_used';
  if got is distinct from 'survey_id uuid NO, code_hash text NO' then
    raise exception '027: survey_codes_used columns are [%]', got;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'survey_codes_used' and column_default is not null) then
    raise exception '027: survey_codes_used has a column default';
  end if;
  select string_agg(column_name || ' ' || data_type || ' ' || is_nullable, ', ' order by ordinal_position) into got
    from information_schema.columns where table_schema = 'public' and table_name = 'survey_invitations';
  if got is distinct from
     'id uuid NO, survey_id uuid NO, profile_id uuid NO, token_hash text NO, created_at timestamp with time zone NO' then
    raise exception '027: survey_invitations columns are [%]', got;
  end if;
  if exists (select 1 from pg_trigger
              where tgrelid in ('public.survey_codes_used'::regclass, 'public.survey_invitations'::regclass)
                and not tgisinternal) then
    raise exception '027: a trigger exists on survey_codes_used or survey_invitations';
  end if;
  select string_agg(pg_get_constraintdef(oid), ' | ' order by pg_get_constraintdef(oid)) into got
    from pg_constraint where conrelid = 'public.survey_codes_used'::regclass;
  if got is distinct from
     'CHECK ((code_hash ~ ''^[0-9a-f]{64}$''::text)) | FOREIGN KEY (survey_id) REFERENCES surveys(id) ON DELETE CASCADE | PRIMARY KEY (survey_id, code_hash)' then
    raise exception '027: survey_codes_used constraints are [%]', got;
  end if;
  select string_agg(pg_get_constraintdef(oid), ' | ' order by pg_get_constraintdef(oid)) into got
    from pg_constraint where conrelid = 'public.survey_invitations'::regclass;
  if got is distinct from
     'CHECK ((token_hash ~ ''^[0-9a-f]{64}$''::text)) | FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE | '
     'FOREIGN KEY (survey_id) REFERENCES surveys(id) ON DELETE CASCADE | PRIMARY KEY (id) | UNIQUE (survey_id, profile_id) | '
     'UNIQUE (token_hash)' then
    raise exception '027: survey_invitations constraints are [%]', got;
  end if;

  -- RLS on, no policies; privileges exactly service_role's SELECT (survey_id) and DELETE.
  if exists (select 1 from pg_class
              where oid in ('public.survey_codes_used'::regclass, 'public.survey_invitations'::regclass)
                and (not relrowsecurity or relforcerowsecurity)) then
    raise exception '027: RLS is off (or forced) on survey_codes_used or survey_invitations';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public'
              and tablename in ('survey_codes_used', 'survey_invitations')) then
    raise exception '027: survey_codes_used or survey_invitations has a policy';
  end if;
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    foreach fn in array array['survey_codes_used', 'survey_invitations'] loop
      parts := '{}';
      foreach priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
        if has_table_privilege(r, 'public.' || fn, priv) then
          parts := parts || priv;
        end if;
      end loop;
      for t in select column_name from information_schema.columns where table_schema = 'public' and table_name = fn loop
        foreach priv in array array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] loop
          if not has_table_privilege(r, 'public.' || fn, priv)
             and has_column_privilege(r, 'public.' || fn, t.column_name, priv) then
            parts := parts || (priv || '(' || t.column_name || ')');
          end if;
        end loop;
      end loop;
      got := array_to_string(parts, ',');
      if got is distinct from (case when r = 'service_role' then 'DELETE,SELECT(survey_id)' else '' end) then
        raise exception '027: % holds [%] on %', r, got, fn;
      end if;
    end loop;
  end loop;

  -- The functions: definer with a fixed search_path; EXECUTE exactly as granted; no PUBLIC.
  for f in
    select * from (values
      ('survey_link_for(text)',                     'v', 'anon,authenticated'),
      ('submit_survey(uuid,text,jsonb)',            'v', 'anon,authenticated'),
      ('issue_survey_invitation(uuid,uuid,text)',   'v', 'authenticated'),
      ('withdraw_survey_invitation(uuid,uuid,text)','v', 'authenticated'),
      ('survey_invitations_sent(uuid)',             's', 'authenticated'),
      ('demo_survey_code(uuid)',                    'v', 'service_role')
    ) v(sig, vol, callers)
  loop
    select p.prosecdef, p.proconfig, p.provolatile into t from pg_proc p where p.oid = ('public.' || f.sig)::regprocedure;
    if not t.prosecdef or t.proconfig is distinct from array['search_path=public, pg_temp'] or t.provolatile <> f.vol then
      raise exception '027: % is not security definer with a fixed search_path and volatility %', f.sig, f.vol;
    end if;
    select string_agg(x.r, ',' order by x.r) into got
      from unnest(array['anon', 'authenticated', 'service_role']) x(r)
     where has_function_privilege(x.r, 'public.' || f.sig, 'EXECUTE');
    if got is distinct from f.callers then
      raise exception '027: % is executable by [%], expected [%]', f.sig, got, f.callers;
    end if;
    if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                where p.oid = ('public.' || f.sig)::regprocedure and a.grantee = 0) then
      raise exception '027: % is executable by PUBLIC', f.sig;
    end if;
  end loop;
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) into got
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('survey_link_for', 'submit_survey', 'issue_survey_invitation', 'withdraw_survey_invitation',
                       'survey_invitations_sent', 'demo_survey_code');
  if got is distinct from 'demo_survey_code(uuid), issue_survey_invitation(uuid,uuid,text), submit_survey(uuid,text,jsonb), '
                          'survey_invitations_sent(uuid), survey_link_for(text), withdraw_survey_invitation(uuid,uuid,text)' then
    raise exception '027: unexpected functions or overloads [%]', got;
  end if;
  -- The two functions anon calls never read who is calling.
  if exists (select 1 from pg_proc p
              where p.oid in ('public.survey_link_for(text)'::regprocedure, 'public.submit_survey(uuid,text,jsonb)'::regprocedure)
                and p.prosrc ~* '(auth\.|current_setting|current_user|session_user)') then
    raise exception '027: survey_link_for() or submit_survey() reads who is calling';
  end if;

  -- survey_responses: no insert policy left, and no API role may insert.
  select string_agg(policyname, ', ') into got from pg_policies
   where schemaname = 'public' and tablename = 'survey_responses' and cmd in ('INSERT', 'ALL');
  if got is not null then
    raise exception '027: survey_responses still has insert policies: %', got;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'public.survey_responses', 'INSERT')
       or has_any_column_privilege(r, 'public.survey_responses', 'INSERT') then
      raise exception '027: % may still insert into survey_responses', r;
    end if;
  end loop;

  -- anon reaches exactly what the survey needs (P7, as 018 checks it).
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) into got
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE');
  if got is distinct from 'submit_survey(uuid,text,jsonb), survey_is_open(uuid), survey_link_for(text)' then
    raise exception '027: anon can execute [%], expected [submit_survey(uuid,text,jsonb), survey_is_open(uuid), survey_link_for(text)]', got;
  end if;
  parts := '{}';
  for t in select c.oid, c.relname, c.relkind from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p', 'S')
            order by c.relname
  loop
    if t.relkind = 'S' then
      foreach priv in array array['USAGE', 'SELECT', 'UPDATE'] loop
        if has_sequence_privilege('anon', t.oid, priv) then parts := parts || (t.relname || ':' || priv); end if;
      end loop;
      continue;
    end if;
    foreach priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      if has_table_privilege('anon', t.oid, priv) then
        parts := parts || (t.relname || ':' || priv);
      elsif priv in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege('anon', t.oid, priv) then
        parts := parts || (t.relname || ':' || priv || '(columns)');
      end if;
    end loop;
  end loop;
  got := array_to_string(parts, ', ');
  if got is distinct from 'survey_items:SELECT' then
    raise exception '027: anon holds [%], expected [survey_items:SELECT]', got;
  end if;

  -- reset_demo(): 035's function exactly, plus the 027 lines; the snapshot and other tables' policies untouched.
  select prosecdef, proconfig, prosrc into t from pg_proc where oid = 'public.reset_demo()'::regprocedure;
  if t.prosecdef or t.proconfig is distinct from array['search_path=""'] then
    raise exception '027: reset_demo() must stay SECURITY INVOKER with search_path ''''';
  end if;
  if position(pg_temp._027_reset_additions(1) in t.prosrc) = 0 or position(pg_temp._027_reset_additions(2) in t.prosrc) = 0
     or position(pg_temp._027_reset_additions(3) in t.prosrc) = 0 then
    raise exception '027: reset_demo() lacks the survey invitation and used-code deletes';
  end if;
  if pg_temp._027_strip(t.prosrc) is distinct from pg_temp._027_strip((select val from _027_before where what = 'reset_demo')) then
    raise exception '027: reset_demo() differs from 035''s beyond the survey invitation and used-code deletes';
  end if;
  select string_agg(q.who, ', ') into got
    from unnest(array['anon', 'authenticated']) q(who)
   where has_function_privilege(q.who, 'public.reset_demo()', 'execute');
  if got is not null or not has_function_privilege('service_role', 'public.reset_demo()', 'execute') then
    raise exception '027: reset_demo() must be executable by service_role only (%)', got;
  end if;
  for t in select what, val from _027_before where what like 'snapshot %' and what <> 'snapshot acl' loop
    execute format(
      $q$select %L || ':' || (select string_agg(column_name, ',' order by ordinal_position)
                                 from information_schema.columns
                                where table_schema = 'demo_baseline' and table_name = %L)
              || ':' || count(*) || ':' || coalesce(md5(string_agg(to_jsonb(x)::text, ',' order by to_jsonb(x)::text)), '')
         from demo_baseline.%I x$q$, substr(t.what, 10), substr(t.what, 10), substr(t.what, 10)) into fp;
    if fp is distinct from t.val then
      raise exception '027: demo_baseline.% changed', substr(t.what, 10);
    end if;
  end loop;
  if (select count(*) from information_schema.tables where table_schema = 'demo_baseline')
     <> (select count(*) from _027_before where what like 'snapshot %' and what <> 'snapshot acl')
     or (select nspacl::text from pg_namespace where nspname = 'demo_baseline')
        is distinct from (select val from _027_before where what = 'snapshot acl') then
    raise exception '027: the demo_baseline schema changed';
  end if;
  if (select string_agg(tablename || '.' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                        coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by tablename, policyname)
        from pg_policies
       where schemaname = 'public'
         and tablename not in ('survey_responses', 'survey_invitations', 'survey_codes_used'))
     is distinct from (select val from _027_before where what = 'other policies') then
    raise exception '027: policies on other tables changed';
  end if;

  -- A probe: a token gives the same valid code twice; a tampered code or another survey's is not valid; the code
  -- stores 26 answers once. Undone by raising inside a sub-block.
  select jsonb_object_agg(id::text, 1 + (position % 6)) into answers from public.survey_items where active;
  begin
    insert into public.schools (id, name) values (probe_school, '027 probe school');
    insert into public.surveys (id, school_id, name, status, closes_at) values
      (probe_survey, probe_school, '027 probe', 'active', null),
      (other_survey, probe_school, '027 probe other', 'active', null);
    insert into public.survey_invitations (survey_id, profile_id, token_hash)
    select probe_survey, p.id, encode(extensions.digest(token, 'sha256'), 'hex') from public.profiles p order by p.id limit 1;
    select code into code1 from public.survey_link_for(token);
    select code into code2 from public.survey_link_for(token);
    n := public.submit_survey(probe_survey, code1, answers);
    begin
      perform public.submit_survey(probe_survey, code1, answers);
      got := 'second use stored';
    exception when unique_violation then
      got := 'second use refused';
    end;
    raise exception using errcode = 'P0027', message = '_027_probe',
      detail = concat_ws(',', code1 ~ '^[0-9a-f]{128}$', code1 = code2,
                         survey_private.code_is_valid(probe_survey, code1),
                         survey_private.code_is_valid(probe_survey, left(code1, 127) || case right(code1, 1) when '0' then '1' else '0' end),
                         survey_private.code_is_valid(other_survey, code1),
                         n,
                         (select count(*) from public.survey_responses
                           where survey_id = probe_survey and school_id = probe_school and not synthetic),
                         got);
  exception when sqlstate 'P0027' then
    get stacked diagnostics got = pg_exception_detail;
    if sqlerrm <> '_027_probe' then raise; end if;
  end;
  if got is distinct from 't,t,t,f,f,' || (select count(*) from jsonb_object_keys(answers)) || ',' ||
                          (select count(*) from jsonb_object_keys(answers)) || ',second use refused' then
    raise exception '027: probe gave [%]', got;
  end if;

  raise notice '027: one-time survey codes in place; anon reaches survey_items, survey_is_open(), survey_link_for() '
               'and submit_survey() only; reset_demo() clears the demo''s invitations and used codes';
end $$;

drop function pg_temp._027_strip(text);
drop function pg_temp._027_reset_additions(int);

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
