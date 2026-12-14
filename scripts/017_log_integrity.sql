-- 017: a conversation log's people match its pairing, and only its author edits a draft (requirements V8, V9).
--
-- V8. "pair writes own logs" checked that you are the host or visitor, the writer, and that the log is a
--     draft. It did not check that pairing_id is a pairing of those two people. So a teacher could save a
--     draft naming any colleague as the other person, submit it, and put a conversation that never happened
--     in that colleague's journal (and in the admin's count). Confirmed on a local copy before this script.
--
--     Fixed with a constraint rather than a policy: the single-column foreign key on pairing_id is replaced
--     by one over (pairing_id, host_id, visitor_id, school_id, cycle_id) -> the same five columns of the
--     pairing, MATCH FULL (all five set, or none). A log whose people, school or cycle differ from its
--     pairing cannot be stored by anyone, including the service key. It keeps ON DELETE CASCADE, as the old
--     key had. Side effect, intended: a pairing's people, school or cycle can no longer be changed once it
--     has logs.
--
--     The insert policy also requires the pairing to be approved. Without that, a teacher could request a
--     pending pairing with anyone (allowed by 016, for C3) and log a conversation against it.
--
-- V9. "pair updates own drafts" let either person change anything on a draft as long as they were still in
--     it afterwards: the other person, the pairing, the school, the cycle, logged_by, or text the other
--     person wrote. Decided Dec 2026: only the author edits a draft. Two parts:
--       * the update policy is now the author's, and only while the log is a draft;
--       * a column grant (as in 015) lets a user change only what the app writes: domain, the four text
--         fields, status and submitted_at. People, pairing, school, cycle and author are locked, and so is
--         any column added later until it is granted here.
--     Both people still READ the log ("pair reads own logs", unchanged).
--
-- Enumerate, replace, assert: every insert/update policy on conversation_logs is dropped and the intended
-- set recreated, and the end state is checked before commit. Safe to re-run. The app needs no change.
-- Test: scripts/017_verify.sql (rolled back; changes nothing).

begin;

-- 1. Drop every foreign key from conversation_logs to pairings, whatever it is called (first, so the key
--    below can be replaced on a re-run).
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.conversation_logs'::regclass and contype = 'f'
       and confrelid = 'public.pairings'::regclass
  loop
    raise notice '017: dropping foreign key %', c.conname;
    execute format('alter table public.conversation_logs drop constraint %I', c.conname);
  end loop;
end $$;

-- 2. The pairing's five columns, as a key the log can reference. id alone is already unique, so this
--    adds only an index.
alter table public.pairings drop constraint if exists pairings_log_identity_key;
alter table public.pairings
  add constraint pairings_log_identity_key unique (id, host_id, visitor_id, school_id, cycle_id);

alter table public.conversation_logs
  add constraint conversation_logs_pairing_match_fkey
  foreign key (pairing_id, host_id, visitor_id, school_id, cycle_id)
  references public.pairings (id, host_id, visitor_id, school_id, cycle_id)
  match full
  on delete cascade;

-- 3. Replace every insert/update policy.
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
     where schemaname = 'public' and tablename = 'conversation_logs' and cmd in ('INSERT', 'UPDATE', 'ALL')
  loop
    raise notice '017: dropping policy "%"', p.policyname;
    execute format('drop policy %I on public.conversation_logs', p.policyname);
  end loop;
end $$;

create policy "pair writes own logs" on public.conversation_logs
  for insert to authenticated
  with check (
        logged_by = public.my_profile_id()
    and (host_id = public.my_profile_id() or visitor_id = public.my_profile_id())
    and status = 'draft'
    and exists (select 1 from public.pairings p where p.id = pairing_id and p.status = 'approved')
  );

create policy "author updates own drafts" on public.conversation_logs
  for update to authenticated
  using      (logged_by = public.my_profile_id() and status = 'draft')
  with check (logged_by = public.my_profile_id());

-- 4. Which columns an update may touch. Revoking the table-wide privilege also revokes every column
--    privilege, so the grant below is the complete list.
revoke update on table public.conversation_logs from anon, authenticated;
grant update (domain, vision, strength_noted, more_frequently, less_frequently, resources, status, submitted_at)
  on public.conversation_logs to authenticated;

-- 5. Assert the end state.
do $$
declare
  got text;
begin
  select string_agg(policyname, ', ' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'conversation_logs' and cmd in ('INSERT', 'ALL');
  if got is distinct from 'pair writes own logs' then
    raise exception '017: conversation_logs insert policies are [%], expected [pair writes own logs]', got;
  end if;

  select string_agg(policyname, ', ' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'conversation_logs' and cmd in ('UPDATE', 'ALL');
  if got is distinct from 'author updates own drafts' then
    raise exception '017: conversation_logs update policies are [%], expected [author updates own drafts]', got;
  end if;

  select string_agg(pg_get_constraintdef(oid), ' / ') into got
    from pg_constraint
   where conrelid = 'public.conversation_logs'::regclass and contype = 'f'
     and confrelid = 'public.pairings'::regclass;
  -- (public. appears or not depending on search_path)
  if got is null or got !~
     '^FOREIGN KEY \(pairing_id, host_id, visitor_id, school_id, cycle_id\) REFERENCES (public\.)?pairings\(id, host_id, visitor_id, school_id, cycle_id\) MATCH FULL ON DELETE CASCADE$'
  then
    raise exception '017: foreign keys from conversation_logs to pairings are [%]', got;
  end if;

  if has_table_privilege('authenticated', 'public.conversation_logs', 'UPDATE') then
    raise exception '017: authenticated still has table-wide UPDATE on conversation_logs';
  end if;

  select string_agg(column_name, ', ' order by column_name) into got
    from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'conversation_logs'
     and grantee = 'authenticated' and privilege_type = 'UPDATE';
  if got is distinct from 'domain, less_frequently, more_frequently, resources, status, strength_noted, submitted_at, vision' then
    raise exception '017: authenticated may update conversation_logs columns [%]', got;
  end if;

  raise notice '017: logs must match their approved pairing; only the author edits a draft, and only its content';
end $$;

commit;
