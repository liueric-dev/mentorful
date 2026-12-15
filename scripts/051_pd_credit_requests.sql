-- 051: a teacher sends an ended cycle's hours to the school lead, who approves or returns them (requirements H7,
-- P19; D4 loosened; task 48).
--
-- The teacher asks; nothing is sent when a record is submitted. A request is a frozen copy of what was sent, made
-- once: for each record, the role, the partner, the visit's and debrief's date and times, and the minutes (H5,
-- each record rounded to whole minutes). Never what either person wrote, the domain or any tag. Records with 0
-- minutes are left out, so a record without times is not disclosed. The lead sees only requests that were sent
-- (D4 loosened), and the partner is named without asking them (P19, accepted).
--
--   * public.pd_credit_requests: one row per request. status sent / approved / returned; the cycle's name and
--     school year, the teacher's name and department, the minutes and the records, frozen at sending; the
--     decision (who, their name, when, and a note exactly when returned). At most one sent request per teacher
--     and cycle. cycle_id is ON DELETE RESTRICT: deleting a cycle can't quietly remove an approved request.
--     RLS on and FORCE; "teacher reads own requests" and "lead reads school's requests" (authenticated), no write
--     policy: writes go only through the three functions below. authenticated SELECT; service_role SELECT,
--     INSERT (the reset puts the demo's back) and DELETE; anon nothing.
--   * public.pd_credit_records(teacher, cycle, new_only): the records a send would freeze, as a jsonb array
--     ordered by visit date, then debrief date (nulls last), then log id. The teacher's submitted records of the
--     cycle (host or visitor of an approved pairing), minutes by H5 from activity_times (as
--     professional_learning_totals(), 043/048), rounded per record; those over 0; with new_only, none already in
--     one of the teacher's sent or approved requests. Nobody but its owner may execute it.
--   * Functions, all SECURITY DEFINER, search_path '', authenticated only, no overloads:
--       send_pd_credit_request(cycle) -> uuid: 42501 unless the caller has a profile in the cycle's school (a
--         missing cycle: the same); 22023 "<Cycle> hasn't ended yet." unless its ends_at is before current_date
--         (or, with no end date, its status is complete; C13); an advisory lock per teacher; 23505 while the
--         caller has a sent request for the cycle (checked before the records, so a resend is refused as a
--         duplicate, not as "no new hours"); 22023 "There are no new hours to send for <Cycle>." when nothing is
--         left; else inserts the request with the frozen names and returns its id.
--       withdraw_pd_credit_request(request): 42501 unless the caller's own; 22023 unless sent; deletes it.
--       decide_pd_credit_request(request, decision, note default null): 42501 unless is_school_admin() and the
--         request is of my_school_id(); 42501 "You can't decide your own request."; 22023 unless sent; 22023 for
--         a decision other than approve / return; 22023 for a return without a note (trimmed, 1-500) or an
--         approval with one. Sets status, decided_by, decided_by_name, decided_at = now() and note.
--
-- The demo (rule 9): demo_baseline.pd_credit_requests (same columns, service_role SELECT only) and three requests
-- in public and the snapshot, records built by pd_credit_records():
--   ...0051-...0001  Priya Shah, Fall 2024, approved by Morgan Reyes: sent 2025-01-06 16:00 UTC, decided
--                    2025-01-08 15:00 UTC; 65 minutes, 1 record (visited Hannah King).
--   ...0051-...0002  Grace Clark, Fall 2025, sent 2025-12-21 16:00 UTC; 150 minutes, 3 records (visited Owen Perez
--                    70, hosted Priya Shah 35, hosted Wyatt Lewis 45).
--   ...0051-...0003  Liam Rivera, Fall 2025, sent 2025-12-21 17:00 UTC; 140 minutes, 2 records (hosted Mia Kim 40,
--                    visited Ava Patel 100).
-- reset_demo() is redefined as 043's exactly (asserted by the hash of its source with this script's four
-- fragments taken out) plus: count and delete the demo school's requests before its cycles are deleted (the
-- cycle foreign key is RESTRICT), then put demo_baseline.pd_credit_requests back after the records and their
-- times are restored, and return pd_requests_deleted (the deleted rows not in the baseline, or changed from it).
--
-- Preflight: the demo school at its seed state after 046 and 050 (3 / 78 / 77, all submitted, all pairings
-- approved, 59 profiles, 57 teachers, the two seed admins, public equal to the snapshot, 77 times, 050's
-- submission dates); reset_demo()'s source, with this script's fragments taken out, hashing to 043's
-- (e1408ffd4c07f9f112a961d5663fc3da, read from a throwaway database built from the scripts; compare live's
-- before applying); and either no request of the demo school in public or the snapshot, or exactly the three in
-- both (then nothing is written). Apply on live right after a reset_demo(). After this script, do not re-run 043
-- (its own check fails and changes nothing). Asserts its end state; safe to re-run; ends with a schema cache
-- reload. Test: scripts/051_verify.sql (rolled back).

begin;

-- The fragments this script adds to 043's reset_demo(), and 043's source with them taken out. Temporary.
create function pg_temp._051_fragments() returns text[] language sql immutable as $add$
  select array[
$a$  n_pd int;
$a$,
$a$  -- PD credit requests (051): counted (those not in the snapshot, or changed from it) and deleted before the
  -- cycles, which they reference ON DELETE RESTRICT. The snapshot's are put back after the records below.
  select count(*) into n_pd
    from public.pd_credit_requests q
   where q.school_id = demo
     and not exists (select 1 from demo_baseline.pd_credit_requests b where to_jsonb(b) = to_jsonb(q));
  delete from public.pd_credit_requests where school_id = demo;

$a$,
$a$  -- PD credit requests (051): the snapshot's, put back once their cycles, teachers and records are.
  insert into public.pd_credit_requests
    (id, school_id, cycle_id, teacher_id, status, sent_at, cycle_name, academic_year, teacher_name, department,
     minutes, records, decided_by, decided_by_name, decided_at, note)
  select id, school_id, cycle_id, teacher_id, status, sent_at, cycle_name, academic_year, teacher_name, department,
         minutes, records, decided_by, decided_by_name, decided_at, note
    from demo_baseline.pd_credit_requests;

$a$,
$a$    'pd_requests_deleted', n_pd,
$a$];
$add$;
create function pg_temp._051_strip(src text) returns text language plpgsql immutable as $f$
declare f text;
begin
  foreach f in array pg_temp._051_fragments() loop
    src := replace(src, f, '');
  end loop;
  return src;
end $f$;
-- md5 of 043's reset_demo() source (scripts/043_activity_times.sql, section 4), read from a throwaway database
-- built from the scripts (scripts/local-db.sh). Live's must match before this script is applied.
create function pg_temp._051_reset_043_md5() returns text language sql immutable as $f$
  select 'e1408ffd4c07f9f112a961d5663fc3da'::text;
$f$;

-- 0. Preflight.
do $$
declare
  demo    constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fall25  constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  lead    constant uuid := 'd3300000-0000-4000-8000-000000000001';
  morgan  constant uuid := 'debf36dc-b98d-4d38-876b-6238af9eaf24';
  got text;  want text;  diff int;  n int;
begin
  if to_regclass('demo_baseline.roster') is null or to_regclass('demo_baseline.activity_times') is null
     or to_regclass('demo_baseline.surveys') is null or to_regprocedure('public.reset_demo()') is null then
    raise exception '051: demo_baseline or reset_demo() is missing. Apply 043 and 046 first.';
  end if;
  if md5(pg_temp._051_strip((select prosrc from pg_proc where oid = 'public.reset_demo()'::regprocedure)))
     is distinct from pg_temp._051_reset_043_md5() then
    raise exception '051: reset_demo() is not 043''s (nor 043''s plus this script''s fragments). Compare it with 043.';
  end if;
  if to_regprocedure('public.is_school_admin()') is null or to_regprocedure('public.my_school_id()') is null
     or to_regprocedure('public.my_profile_id()') is null then
    raise exception '051: is_school_admin(), my_school_id() or my_profile_id() is missing.';
  end if;

  select format('%s / %s / %s / %s / %s / %s / %s',
           (select count(*) from public.cycles where school_id = demo),
           (select count(*) from public.pairings where school_id = demo),
           (select count(*) from public.conversation_logs where school_id = demo),
           (select count(*) from public.conversation_logs where school_id = demo and status <> 'submitted'),
           (select count(*) from public.pairings where school_id = demo and status <> 'approved'),
           (select count(*) from public.profiles where school_id = demo),
           (select count(*) from public.profiles where school_id = demo and role = 'teacher'))
    into got;
  if got is distinct from '3 / 78 / 77 / 0 / 0 / 59 / 57' then
    raise exception '051: the demo school reads cycles / pairings / records / drafts / pairings not approved / '
                    'profiles / teachers = %, expected 3 / 78 / 77 / 0 / 0 / 59 / 57. Call reset_demo() first.', got;
  end if;

  select string_agg(id::text, ',' order by id::text collate "C") into got
    from public.profiles where school_id = demo and role = 'admin';
  select string_agg(id::text, ',' order by id::text collate "C") into want
    from public.profiles where id in (lead, morgan);
  if got is distinct from want or want is null then
    raise exception '051: the demo school''s admins are [%], expected Morgan Reyes and Imani Ellis. '
                    'Call reset_demo() first.', got;
  end if;

  select count(*) into diff from (
    (select to_jsonb(c) from public.cycles c where school_id = demo except select to_jsonb(b) from demo_baseline.cycles b)
    union all
    (select to_jsonb(b) from demo_baseline.cycles b except select to_jsonb(c) from public.cycles c where school_id = demo)
    union all
    (select to_jsonb(p) from public.pairings p where school_id = demo except select to_jsonb(b) from demo_baseline.pairings b)
    union all
    (select to_jsonb(b) from demo_baseline.pairings b except select to_jsonb(p) from public.pairings p where school_id = demo)
    union all
    (select to_jsonb(l) from public.conversation_logs l where school_id = demo
     except select to_jsonb(b) from demo_baseline.conversation_logs b)
    union all
    (select to_jsonb(b) from demo_baseline.conversation_logs b
     except select to_jsonb(l) from public.conversation_logs l where school_id = demo)
    union all
    (select to_jsonb(r) from (select id, role, first_name, last_name, department, email
                                from public.profiles where school_id = demo) r
     except select to_jsonb(b) from demo_baseline.roster b)
    union all
    (select to_jsonb(b) from demo_baseline.roster b
     except select to_jsonb(r) from (select id, role, first_name, last_name, department, email
                                       from public.profiles where school_id = demo) r)
    union all
    (select to_jsonb(t) from public.activity_times t join public.conversation_logs l on l.id = t.log_id
      where l.school_id = demo
     except select to_jsonb(b) from demo_baseline.activity_times b)
    union all
    (select to_jsonb(b) from demo_baseline.activity_times b
     except select to_jsonb(t) from public.activity_times t)) x;
  if diff > 0 or (select count(*) from demo_baseline.activity_times) <> 77 then
    raise exception '051: cycles, pairings, records, the roster or the times differ from the snapshot (% rows). '
                    'Call reset_demo() first.', diff;
  end if;

  -- 050's submission dates: no Fall 2025 record still carries the seed's 2026 import date, in either place.
  select (select count(*) from public.conversation_logs
           where cycle_id = fall25 and school_id = demo and submitted_at >= '2026-01-01')
       + (select count(*) from demo_baseline.conversation_logs where cycle_id = fall25 and submitted_at >= '2026-01-01')
    into n;
  if n > 0 then
    raise exception '051: % Fall 2025 records still carry 2026 submission dates. Apply 050 first.', n;
  end if;
end $$;

-- 1. The requests.
create table if not exists public.pd_credit_requests (
  id              uuid primary key default gen_random_uuid(),
  school_id       uuid not null references public.schools (id),
  cycle_id        uuid not null references public.cycles (id) on delete restrict,
  teacher_id      uuid not null references public.profiles (id) on delete cascade,
  status          text not null default 'sent',
  sent_at         timestamptz not null default now(),
  cycle_name      text not null,
  academic_year   text,
  teacher_name    text not null,
  department      text,
  minutes         integer not null,
  records         jsonb not null,
  decided_by      uuid references public.profiles (id) on delete set null,
  decided_by_name text,
  decided_at      timestamptz,
  note            text,
  constraint pd_credit_requests_status_check check (status in ('sent', 'approved', 'returned')),
  constraint pd_credit_requests_minutes_check check (minutes > 0),
  constraint pd_credit_requests_records_check check (jsonb_typeof(records) = 'array' and jsonb_array_length(records) > 0),
  constraint pd_credit_requests_decision_check check (
    (status = 'sent' and decided_by is null and decided_by_name is null and decided_at is null)
    or (status <> 'sent' and decided_by_name is not null and decided_at is not null)),
  constraint pd_credit_requests_note_check check (
    ((status = 'returned') = (note is not null))
    and (note is null or (char_length(note) between 1 and 500 and note = btrim(note, E' \t\n\r\f'))))
);

create unique index if not exists pd_credit_requests_one_sent
  on public.pd_credit_requests (teacher_id, cycle_id) where status = 'sent';
create index if not exists pd_credit_requests_school on public.pd_credit_requests (school_id);

comment on table public.pd_credit_requests is
  'A teacher''s request to the school lead to confirm a finished cycle''s hours (H7; 051): a frozen copy of what '
  'was sent (role, partner, dates, times, minutes; never text, domain or tags). Read by the teacher and their '
  'school''s leads; written only through send_, withdraw_ and decide_pd_credit_request().';

alter table public.pd_credit_requests enable row level security;
alter table public.pd_credit_requests force  row level security;

-- Every policy on the table, whatever it is called, then exactly these two.
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'pd_credit_requests' loop
    raise notice '051: dropping policy "%"', p.policyname;
    execute format('drop policy %I on public.pd_credit_requests', p.policyname);
  end loop;
end $$;

create policy "teacher reads own requests" on public.pd_credit_requests
  for select to authenticated
  using (teacher_id = public.my_profile_id());

create policy "lead reads school's requests" on public.pd_credit_requests
  for select to authenticated
  using (public.is_school_admin() and school_id = public.my_school_id());

revoke all on public.pd_credit_requests from public, anon, authenticated, service_role;
grant select on public.pd_credit_requests to authenticated;
grant select, insert, delete on public.pd_credit_requests to service_role;

-- 2. The records a send freezes (private: called by the functions below and by this script).
create or replace function public.pd_credit_records(p_teacher uuid, p_cycle uuid, p_new_only boolean)
  returns jsonb
  language sql
  stable
  security invoker
  set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'log_id', r.log_id, 'role', r.role, 'partner_id', r.partner_id, 'partner_name', r.partner_name,
           'visit_date', r.visit_date::text, 'visit_start', r.visit_start::text, 'visit_end', r.visit_end::text,
           'debrief_date', r.debrief_date::text, 'debrief_start', r.debrief_start::text,
           'debrief_end', r.debrief_end::text, 'minutes', r.minutes)
         order by r.visit_date nulls last, r.debrief_date nulls last, r.log_id::text collate "C"), '[]'::jsonb)
    from (
      select l.id as log_id,
             case when l.visitor_id = p_teacher then 'visited' else 'hosted' end as role,
             case when l.visitor_id = p_teacher then l.host_id else l.visitor_id end as partner_id,
             coalesce(nullif(btrim(coalesce(pp.first_name, '') || ' ' || coalesce(pp.last_name, '')), ''),
                      'A colleague') as partner_name,
             t.visit_date, t.visit_start, t.visit_end, t.debrief_date, t.debrief_start, t.debrief_end,
             -- H5: the visitor gets the visit and the debrief, the host the debrief only; whole minutes per record.
             round(case when l.visitor_id = p_teacher
                          then coalesce(extract(epoch from t.visit_end - t.visit_start) / 60, 0) else 0 end
                   + coalesce(extract(epoch from t.debrief_end - t.debrief_start) / 60, 0))::int as minutes
        from public.conversation_logs l
        join public.pairings p on p.id = l.pairing_id and p.status = 'approved'
        join public.activity_times t on t.log_id = l.id
        left join public.profiles pp
          on pp.id = case when l.visitor_id = p_teacher then l.host_id else l.visitor_id end
       where l.cycle_id = p_cycle and l.status = 'submitted' and p_teacher in (l.host_id, l.visitor_id)
         and (t.visit_date is not null or t.debrief_date is not null)
         and not (p_new_only and exists (
               select 1 from public.pd_credit_requests q, jsonb_array_elements(q.records) e
                where q.teacher_id = p_teacher and q.status in ('sent', 'approved')
                  and e ->> 'log_id' = l.id::text))
    ) r
   where r.minutes > 0;
$$;

revoke all on function public.pd_credit_records(uuid, uuid, boolean) from public, anon, authenticated, service_role;

comment on function public.pd_credit_records(uuid, uuid, boolean) is
  'The records a PD credit request freezes (H7; 051): the teacher''s submitted records of the cycle with minutes '
  'over 0 by H5 (whole minutes per record); with p_new_only, none already in a sent or approved request. '
  'Private: nobody but its owner may execute it.';

-- 3. The three functions.
create or replace function public.send_pd_credit_request(p_cycle uuid)
  returns uuid
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  me    uuid := public.my_profile_id();
  p     record;
  c     record;
  recs  jsonb;
  total int;
  new_id uuid;
begin
  select id, school_id, first_name, last_name, department into p from public.profiles where id = me;
  select id, school_id, name, academic_year, ends_at, status into c from public.cycles where id = p_cycle;
  if me is null or p.id is null or c.id is null or p.school_id is distinct from c.school_id then
    raise exception 'You can only send hours for a cycle of your own school.' using errcode = '42501';
  end if;
  -- C13: ended when its end date is before today; with no end date, when its status is complete.
  if not coalesce(case when c.ends_at is not null then c.ends_at < current_date else c.status = 'complete' end,
                  false) then
    raise exception '% hasn''t ended yet.', c.name using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('pd_credit_request:' || me::text, 0));

  if exists (select 1 from public.pd_credit_requests
              where teacher_id = me and cycle_id = p_cycle and status = 'sent') then
    raise exception 'You already sent % to your school lead. Withdraw that request to send again.', c.name
      using errcode = '23505';
  end if;

  recs := public.pd_credit_records(me, p_cycle, true);
  if jsonb_array_length(recs) = 0 then
    raise exception 'There are no new hours to send for %.', c.name using errcode = '22023';
  end if;
  select sum((e ->> 'minutes')::int) into total from jsonb_array_elements(recs) e;

  insert into public.pd_credit_requests
    (school_id, cycle_id, teacher_id, status, cycle_name, academic_year, teacher_name, department, minutes, records)
  values (c.school_id, c.id, me, 'sent', c.name, c.academic_year,
          coalesce(nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), 'A teacher'),
          p.department, total, recs)
  returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.withdraw_pd_credit_request(p_request uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  me uuid := public.my_profile_id();
  r  record;
begin
  select id, teacher_id, status into r from public.pd_credit_requests where id = p_request for update;
  if me is null or r.id is null or r.teacher_id is distinct from me then
    raise exception 'That request isn''t yours.' using errcode = '42501';
  end if;
  if r.status <> 'sent' then
    raise exception 'That request has already been decided, so it can''t be withdrawn.' using errcode = '22023';
  end if;
  delete from public.pd_credit_requests where id = p_request;
end;
$$;

create or replace function public.decide_pd_credit_request(p_request uuid, p_decision text, p_note text default null)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  me     uuid := public.my_profile_id();
  r      record;
  v_who  text;
  v_note text := nullif(btrim(p_note, E' \t\n\r\f'), '');   -- spaces, tabs, line breaks
begin
  if not public.is_school_admin() then
    raise exception 'Only your school''s lead can decide PD credit requests.' using errcode = '42501';
  end if;
  select id, school_id, teacher_id, status into r from public.pd_credit_requests where id = p_request for update;
  if r.id is null or r.school_id is distinct from public.my_school_id() then
    raise exception 'That request isn''t one of your school''s.' using errcode = '42501';
  end if;
  if r.teacher_id = me then
    raise exception 'You can''t decide your own request.' using errcode = '42501';
  end if;
  if r.status <> 'sent' then
    raise exception 'That request has already been decided.' using errcode = '22023';
  end if;
  if p_decision is null or p_decision not in ('approve', 'return') then
    raise exception 'Choose approve or return.' using errcode = '22023';
  end if;
  if p_decision = 'return' and v_note is null then
    raise exception 'A return needs a note saying what''s needed.' using errcode = '22023';
  end if;
  if p_decision = 'return' and char_length(v_note) > 500 then
    raise exception 'The note can be at most 500 characters.' using errcode = '22023';
  end if;
  if p_decision = 'approve' and v_note is not null then
    raise exception 'An approval takes no note.' using errcode = '22023';
  end if;

  select coalesce(nullif(btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), ''), 'Your school lead')
    into v_who from public.profiles where id = me;
  update public.pd_credit_requests
     set status = case when p_decision = 'approve' then 'approved' else 'returned' end,
         decided_by = me, decided_by_name = v_who, decided_at = now(),
         note = case when p_decision = 'return' then v_note end
   where id = p_request;
end;
$$;

revoke all on function public.send_pd_credit_request(uuid) from public, anon, authenticated, service_role;
revoke all on function public.withdraw_pd_credit_request(uuid) from public, anon, authenticated, service_role;
revoke all on function public.decide_pd_credit_request(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.send_pd_credit_request(uuid) to authenticated;
grant execute on function public.withdraw_pd_credit_request(uuid) to authenticated;
grant execute on function public.decide_pd_credit_request(uuid, text, text) to authenticated;

comment on function public.send_pd_credit_request(uuid) is
  'A teacher sends an ended cycle''s hours to the school lead (H7; 051): every submitted record of theirs in the '
  'cycle with minutes, not already in a sent or approved request, frozen. Returns the request''s id.';
comment on function public.withdraw_pd_credit_request(uuid) is
  'A teacher withdraws (deletes) their own request while it is sent (H7; 051).';
comment on function public.decide_pd_credit_request(uuid, text, text) is
  'A lead of the request''s school approves it, or returns it with a note (1-500 characters once spaces, tabs and '
  'line breaks are trimmed) (H7; 051).';

-- 4. The demo's requests: computed by pd_credit_records(), then written to public and the snapshot (or nothing,
--    if they are already in both).
create table if not exists demo_baseline.pd_credit_requests (like public.pd_credit_requests);
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'demo_baseline.pd_credit_requests'::regclass and contype = 'p') then
    alter table demo_baseline.pd_credit_requests add primary key (id);
  end if;
end $$;
revoke all on demo_baseline.pd_credit_requests from public, anon, authenticated, service_role;
grant select on demo_baseline.pd_credit_requests to service_role;

create temporary table _051_rows on commit drop as
with spec (id, teacher, cycle, sent, decided) as (values
  ('d3300000-0051-4000-8000-000000000001'::uuid, 'd3300000-0000-4000-8000-000000000002'::uuid,
   'd3300000-0041-4000-8000-000000000001'::uuid, timestamptz '2025-01-06 16:00:00+00', timestamptz '2025-01-08 15:00:00+00'),
  ('d3300000-0051-4000-8000-000000000002'::uuid, '580d4475-12d0-5e91-9c65-2a622a314b71'::uuid,
   '16ddcc27-4ccf-5879-8ede-2d13f22376a1'::uuid, timestamptz '2025-12-21 16:00:00+00', null),
  ('d3300000-0051-4000-8000-000000000003'::uuid, 'ec258a02-f6a6-581e-a3d0-c6e5fbbea5cc'::uuid,
   '16ddcc27-4ccf-5879-8ede-2d13f22376a1'::uuid, timestamptz '2025-12-21 17:00:00+00', null)),
built as (
  select s.*, public.pd_credit_records(s.teacher, s.cycle, false) as recs from spec s
)
select b.id, c.school_id, c.id as cycle_id, b.teacher as teacher_id,
       case when b.decided is null then 'sent' else 'approved' end as status,
       b.sent as sent_at, c.name as cycle_name, c.academic_year,
       btrim(t.first_name || ' ' || t.last_name) as teacher_name, t.department,
       (select sum((e ->> 'minutes')::int) from jsonb_array_elements(b.recs) e)::int as minutes,
       b.recs as records,
       case when b.decided is null then null else m.id end as decided_by,
       case when b.decided is null then null else btrim(m.first_name || ' ' || m.last_name) end as decided_by_name,
       b.decided as decided_at,
       null::text as note
  from built b
  join public.cycles c on c.id = b.cycle
  join public.profiles t on t.id = b.teacher
  cross join (select id, first_name, last_name from public.profiles
               where id = 'debf36dc-b98d-4d38-876b-6238af9eaf24') m;

do $$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  n_public int;  n_snapshot int;  diff int;
begin
  if (select count(*) from _051_rows) <> 3 or exists (select 1 from _051_rows where minutes is null) then
    raise exception '051: the demo requests could not be built (% rows; Morgan Reyes, the teachers or the '
                    'cycles missing, or a teacher with no minutes)', (select count(*) from _051_rows);
  end if;

  select count(*) into n_public from public.pd_credit_requests where school_id = demo;
  select count(*) into n_snapshot from demo_baseline.pd_credit_requests;

  if n_public = 0 and n_snapshot = 0 then
    insert into public.pd_credit_requests select * from _051_rows;
    insert into demo_baseline.pd_credit_requests select * from _051_rows;
    raise notice '051: wrote the demo''s 3 requests to public and demo_baseline';
    return;
  end if;

  select count(*) into diff from (
    (select to_jsonb(q) from public.pd_credit_requests q where school_id = demo
     except select to_jsonb(x) from _051_rows x)
    union all
    (select to_jsonb(x) from _051_rows x
     except select to_jsonb(q) from public.pd_credit_requests q where school_id = demo)
    union all
    (select to_jsonb(b) from demo_baseline.pd_credit_requests b except select to_jsonb(x) from _051_rows x)
    union all
    (select to_jsonb(x) from _051_rows x except select to_jsonb(b) from demo_baseline.pd_credit_requests b)) d;
  if diff > 0 then
    raise exception '051: the demo school has % and the snapshot % requests, not the 3 in both (% rows differ). '
                    'Call reset_demo() first.', n_public, n_snapshot, diff;
  end if;
  raise notice '051: the demo''s requests are already in public and demo_baseline; nothing written';
end $$;

-- 5. The nightly reset: 043's reset_demo() exactly, plus the PD credit requests (rule 9): counted and deleted
--    before the cycles (the cycle foreign key is RESTRICT), the snapshot's put back after the records.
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
  n_surveys int;
  n_pd int;
begin
  select jsonb_build_object(
           'cycles',   (select count(*) from public.cycles            where school_id = demo),
           'pairings', (select count(*) from public.pairings          where school_id = demo),
           'logs',     (select count(*) from public.conversation_logs where school_id = demo))
    into before;

  -- PD credit requests (051): counted (those not in the snapshot, or changed from it) and deleted before the
  -- cycles, which they reference ON DELETE RESTRICT. The snapshot's are put back after the records below.
  select count(*) into n_pd
    from public.pd_credit_requests q
   where q.school_id = demo
     and not exists (select 1 from demo_baseline.pd_credit_requests b where to_jsonb(b) = to_jsonb(q));
  delete from public.pd_credit_requests where school_id = demo;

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

  -- Activity times (043): the snapshot's, put back after the records they belong to. Deleting the school's
  -- records above has already removed every time of the school (on delete cascade).
  insert into public.activity_times
    (log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end)
  select log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end
    from demo_baseline.activity_times;

  -- PD credit requests (051): the snapshot's, put back once their cycles, teachers and records are.
  insert into public.pd_credit_requests
    (id, school_id, cycle_id, teacher_id, status, sent_at, cycle_name, academic_year, teacher_name, department,
     minutes, records, decided_by, decided_by_name, decided_at, note)
  select id, school_id, cycle_id, teacher_id, status, sent_at, cycle_name, academic_year, teacher_name, department,
         minutes, records, decided_by, decided_by_name, decided_at, note
    from demo_baseline.pd_credit_requests;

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

  -- Surveys a visitor launched (038's launch_survey()): every survey of the school not in demo_baseline.surveys,
  -- with its answers, invitations and used codes deleted first, explicitly (the deletes above have already
  -- cleared most of them). Then every snapshot survey's wave, status, close date and name put back.
  delete from public.survey_responses r using public.surveys s
   where s.id = r.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.survey_invitations i using public.surveys s
   where s.id = i.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.survey_codes_used u using public.surveys s
   where s.id = u.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.surveys s
   where s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  get diagnostics n_surveys = row_count;
  update public.surveys s
     set wave = b.wave, status = b.status, closes_at = b.closes_at, name = b.name
    from demo_baseline.surveys b
   where s.id = b.id
     and (s.wave, s.status, s.closes_at, s.name) is distinct from (b.wave, b.status, b.closes_at, b.name);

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
    'surveys_deleted', n_surveys,
    'pd_requests_deleted', n_pd,
    'real_survey_answers_deleted', n_real,
    'at', now());
end;
$fn$;

comment on function public.reset_demo() is
  'Puts the demo school back to its seed state from demo_baseline (M4; 021, widened by 035 to the roster and strength_tags, by 027 to survey invitations and used codes, by 038 to surveys a visitor launched, by 043 to activity times, and by 051 to PD credit requests). service_role only; called nightly by /api/cron/reset-demo.';

revoke all on function public.reset_demo() from public, anon, authenticated;
grant execute on function public.reset_demo() to service_role;

-- 6. Assert the end state, or roll back.
do $$
declare
  demo   constant uuid := 'a0000000-0000-0000-0000-000000000001';
  priya_req constant uuid := 'd3300000-0051-4000-8000-000000000001';
  grace_req constant uuid := 'd3300000-0051-4000-8000-000000000002';
  fns    constant text[] := array['public.send_pd_credit_request(uuid)', 'public.withdraw_pd_credit_request(uuid)',
                                  'public.decide_pd_credit_request(uuid,text,text)'];
  f      text;
  got    text;  want text;  diff int;  pr record;  r text;  c record;
begin
  -- The table: these columns, RLS on and forced, exactly the two read policies.
  select string_agg(column_name || ' ' || data_type, ', ' order by ordinal_position) into got
    from information_schema.columns where table_schema = 'public' and table_name = 'pd_credit_requests';
  want := 'id uuid, school_id uuid, cycle_id uuid, teacher_id uuid, status text, sent_at timestamp with time zone, '
          'cycle_name text, academic_year text, teacher_name text, department text, minutes integer, records jsonb, '
          'decided_by uuid, decided_by_name text, decided_at timestamp with time zone, note text';
  if got is distinct from want then raise exception '051: pd_credit_requests columns are [%]', got; end if;
  select string_agg(column_name || ' ' || data_type, ', ' order by ordinal_position) into got
    from information_schema.columns where table_schema = 'demo_baseline' and table_name = 'pd_credit_requests';
  if got is distinct from want then raise exception '051: demo_baseline.pd_credit_requests columns are [%]', got; end if;

  if not (select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.pd_credit_requests'::regclass) then
    raise exception '051: pd_credit_requests must have RLS enabled and forced';
  end if;
  select string_agg(format('%s|%s|%s', policyname, cmd, array_to_string(roles, ',')), '; ' order by policyname collate "C")
    into got from pg_policies where schemaname = 'public' and tablename = 'pd_credit_requests';
  if got is distinct from 'lead reads school''s requests|SELECT|authenticated; '
                          'teacher reads own requests|SELECT|authenticated' then
    raise exception '051: pd_credit_requests policies are [%]', got;
  end if;

  -- The cycle foreign key restricts, the teacher's cascades, the decider's sets null.
  select string_agg(format('%s:%s', a.attname, k.confdeltype), ',' order by a.attname collate "C") into got
    from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
   where k.conrelid = 'public.pd_credit_requests'::regclass and k.contype = 'f';
  if got is distinct from 'cycle_id:r,decided_by:n,school_id:a,teacher_id:c' then
    raise exception '051: pd_credit_requests foreign keys are [%]', got;
  end if;

  -- Privileges: anon nothing; authenticated SELECT; service_role SELECT, INSERT, DELETE; nobody through PUBLIC.
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    select string_agg(p, ',' order by p collate "C") into got
      from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege(r, 'public.pd_credit_requests', p);
    want := case r when 'anon' then null when 'authenticated' then 'SELECT' else 'DELETE,INSERT,SELECT' end;
    if got is distinct from want then
      raise exception '051: % holds [%] on pd_credit_requests, expected [%]', r, got, want;
    end if;
    select string_agg(p, ',' order by p collate "C") into got
      from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege(r, 'demo_baseline.pd_credit_requests', p);
    if got is distinct from (case when r = 'service_role' then 'SELECT' end) then
      raise exception '051: % holds [%] on demo_baseline.pd_credit_requests', r, got;
    end if;
    foreach f in array array['INSERT', 'UPDATE'] loop
      if r <> 'service_role' and has_any_column_privilege(r, 'public.pd_credit_requests', f) then
        raise exception '051: % holds column % on pd_credit_requests', r, f;
      end if;
    end loop;
  end loop;
  if exists (select 1 from pg_class k, aclexplode(k.relacl) a
              where k.oid in ('public.pd_credit_requests'::regclass, 'demo_baseline.pd_credit_requests'::regclass)
                and a.grantee = 0) then
    raise exception '051: PUBLIC holds something on pd_credit_requests';
  end if;

  -- The CHECKs and the one-sent index, by behaviour (each refused statement rolls back on its own).
  for c in select * from (values
      ('an unknown status', format('update public.pd_credit_requests set status = ''pending'' where id = %L', grace_req)),
      ('approved with no decision', format('update public.pd_credit_requests set status = ''approved'' where id = %L', grace_req)),
      ('sent with a decision', format('update public.pd_credit_requests set decided_at = now(), decided_by_name = ''X'' where id = %L', grace_req)),
      ('0 minutes', format('update public.pd_credit_requests set minutes = 0 where id = %L', grace_req)),
      ('no records', format('update public.pd_credit_requests set records = ''[]'' where id = %L', grace_req)),
      ('records not an array', format('update public.pd_credit_requests set records = ''{}'' where id = %L', grace_req)),
      ('a note on a sent request', format('update public.pd_credit_requests set note = ''x'' where id = %L', grace_req)),
      ('returned with no note', format('update public.pd_credit_requests set status = ''returned'' where id = %L', priya_req)),
      ('returned with a 501-character note', format('update public.pd_credit_requests set status = ''returned'', note = repeat(''x'', 501) where id = %L', priya_req)),
      ('returned with an untrimmed note', format('update public.pd_credit_requests set status = ''returned'', note = '' x'' where id = %L', priya_req)),
      ('returned with a note ending in a line break', format('update public.pd_credit_requests set status = ''returned'', note = E''x\n'' where id = %L', priya_req)),
      ('approved with a note', format('update public.pd_credit_requests set note = ''x'' where id = %L', priya_req))
    ) x(label, stmt) loop
    begin
      execute c.stmt;
      raise exception '051: pd_credit_requests accepted %', c.label;
    exception when check_violation then
      null;
    end;
  end loop;
  begin
    insert into public.pd_credit_requests
      (school_id, cycle_id, teacher_id, cycle_name, teacher_name, minutes, records)
    select school_id, cycle_id, teacher_id, cycle_name, teacher_name, minutes, records
      from public.pd_credit_requests where id = grace_req;
    raise exception '051: a second sent request for one teacher and cycle was accepted';
  exception when unique_violation then
    null;
  end;
  begin
    update public.pd_credit_requests
       set status = 'returned', note = 'A second visit, please.' where id = priya_req;
    raise exception using errcode = 'P0051', message = 'accepted';
  exception when sqlstate 'P0051' then
    null;
  end;

  -- The functions: definer, volatile, empty search_path, EXECUTE for authenticated only, one of each; the helper
  -- executable by nobody but its owner. Their owner must bypass RLS (the table forces it).
  foreach f in array fns loop
    select p.prosecdef, p.provolatile, p.proconfig, r2.rolsuper or r2.rolbypassrls as bypass into pr
      from pg_proc p join pg_roles r2 on r2.oid = p.proowner where p.oid = f::regprocedure;
    if not pr.prosecdef or pr.provolatile <> 'v' or pr.proconfig is distinct from array['search_path=""'] then
      raise exception '051: % is not a volatile security definer with search_path ''''', f;
    end if;
    if not pr.bypass then
      raise exception '051: %''s owner neither is a superuser nor bypasses RLS', f;
    end if;
    select string_agg(x.r, ',' order by x.r collate "C") into got
      from unnest(array['anon', 'authenticated', 'service_role']) x(r)
     where has_function_privilege(x.r, f::regprocedure, 'EXECUTE');
    if got is distinct from 'authenticated'
       or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = f::regprocedure and a.grantee = 0) then
      raise exception '051: % is executable by [%] (or PUBLIC), expected [authenticated]', f, got;
    end if;
  end loop;
  select string_agg(proname || '/' || n, ', ' order by proname collate "C") into got from (
    select proname, count(*) n from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname in ('send_pd_credit_request', 'withdraw_pd_credit_request', 'decide_pd_credit_request',
                       'pd_credit_records')
     group by proname) x;
  if got is distinct from 'decide_pd_credit_request/1, pd_credit_records/1, send_pd_credit_request/1, '
                          'withdraw_pd_credit_request/1' then
    raise exception '051: overloads: [%]', got;
  end if;
  if exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) x(r)
              where has_function_privilege(x.r, 'public.pd_credit_records(uuid,uuid,boolean)', 'EXECUTE'))
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                 where p.oid = 'public.pd_credit_records(uuid,uuid,boolean)'::regprocedure and a.grantee = 0) then
    raise exception '051: pd_credit_records() is executable by an API role or PUBLIC';
  end if;
  begin
    perform public.decide_pd_credit_request(grace_req, 'approve');
    raise exception '051: decide_pd_credit_request answered a caller who is not a lead';
  exception when insufficient_privilege then
    null;
  end;

  -- The demo's three requests: in both places, equal; minutes and records as listed in the header.
  select count(*) into diff from (
    (select to_jsonb(q) from public.pd_credit_requests q where school_id = demo
     except select to_jsonb(b) from demo_baseline.pd_credit_requests b)
    union all
    (select to_jsonb(b) from demo_baseline.pd_credit_requests b
     except select to_jsonb(q) from public.pd_credit_requests q)) x;
  if diff > 0 or (select count(*) from demo_baseline.pd_credit_requests) <> 3 then
    raise exception '051: demo_baseline.pd_credit_requests is not the 3 requests, equal to public (% differ)', diff;
  end if;
  select string_agg(format('%s %s %s %s %s [%s]', teacher_name, cycle_name, status, minutes,
                           coalesce(decided_by_name, '-'),
                           (select string_agg(format('%s %s %s', v ->> 'role', v ->> 'partner_name', v ->> 'minutes'),
                                              ', ' order by ord)
                              from jsonb_array_elements(records) with ordinality e(v, ord))),
                    '; ' order by id::text collate "C")
    into got from demo_baseline.pd_credit_requests;
  want := 'Priya Shah Fall 2024 approved 65 Morgan Reyes [visited Hannah King 65]; '
          'Grace Clark Fall 2025 sent 150 - [visited Owen Perez 70, hosted Priya Shah 35, hosted Wyatt Lewis 45]; '
          'Liam Rivera Fall 2025 sent 140 - [hosted Mia Kim 40, visited Ava Patel 100]';
  if got is distinct from want then
    raise exception '051: the demo requests read [%], expected [%]', got, want;
  end if;

  -- reset_demo(): 043's exactly, plus this script's fragments.
  select prosecdef, proconfig, prosrc into pr from pg_proc where oid = 'public.reset_demo()'::regprocedure;
  if pr.prosecdef or pr.proconfig is distinct from array['search_path=""'] then
    raise exception '051: reset_demo() must stay SECURITY INVOKER with search_path ''''';
  end if;
  foreach f in array pg_temp._051_fragments() loop
    if position(f in pr.prosrc) = 0 then
      raise exception '051: reset_demo() lacks the fragment [%]', f;
    end if;
  end loop;
  if md5(pg_temp._051_strip(pr.prosrc)) is distinct from pg_temp._051_reset_043_md5() then
    raise exception '051: reset_demo() differs from 043''s beyond the PD credit fragments';
  end if;
  select string_agg(q.who, ', ' order by q.who collate "C") into got
    from unnest(array['anon', 'authenticated']) q(who)
   where has_function_privilege(q.who, 'public.reset_demo()', 'execute');
  if got is not null or not has_function_privilege('service_role', 'public.reset_demo()', 'execute') then
    raise exception '051: reset_demo() must be executable by service_role only (%)', got;
  end if;

  raise notice '051: pd_credit_requests in place (teacher and lead read; written through the three functions); '
               'the demo''s 3 requests in public and demo_baseline; reset_demo() puts them back (md5 %)',
               md5(pr.prosrc);
end $$;

drop function pg_temp._051_reset_043_md5();
drop function pg_temp._051_strip(text);
drop function pg_temp._051_fragments();

commit;

-- PostgREST serves functions and tables from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
