-- 034: optional strength tags on a conversation log (requirement V3; task 18).
--
-- Adds conversation_logs.strength_tags jsonb: null, or a JSON array of 1 to 12 strings, each 1 to 40
-- characters. "Nothing chosen" is always null, never an empty array. The app (src/lib/log-content.ts,
-- MAX_STRENGTH_TAGS and MAX_STRENGTH_TAG_LENGTH) applies the same limits, trims, and drops duplicates
-- ignoring case before it writes; the database does not check duplicates. Keep the numbers in step.
--
-- The tags are a preset (the 4 profile strength tags of the log's domain, TAG_TO_DOMAIN in
-- src/lib/domains.ts) plus the teacher's own. Like the rest of the log they are pair-private (011): the
-- admin never reads them.
--
-- Grants: INSERT on conversation_logs is table-wide for authenticated (asserted below), so a new log can
-- carry tags. UPDATE is per column (017, 030); this adds strength_tags so the author can change them on a
-- draft. 017's policy still limits updates to the author's own drafts.
--
-- Does NOT touch reset_demo() (021). This adds a column to a table the reset snapshots (README rule 9), so
-- 021_verify fails (its snapshot no longer has every column) until task 19's 035 redefines the reset and
-- retakes the snapshot. The reset itself still works meanwhile: it lists its columns, deletes every log of
-- the demo school and restores the seed's, whose tags are null.
--
-- Safe to re-run. Test: scripts/034_verify.sql (rolled back; changes nothing).

begin;

alter table public.conversation_logs add column if not exists strength_tags jsonb;

-- Replace any CHECK on the column, found by definition rather than by name.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.conversation_logs'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) like '%strength_tags%'
  loop
    raise notice '034: dropping check %', c.conname;
    execute format('alter table public.conversation_logs drop constraint %I', c.conname);
  end loop;
end $$;

-- 12 tags at most, each 1-40 characters. The CASE makes sure jsonb_array_length only ever sees an array
-- (SQL does not promise to evaluate AND left to right).
alter table public.conversation_logs
  add constraint conversation_logs_strength_tags_check check (
    strength_tags is null
    or case when jsonb_typeof(strength_tags) = 'array' then
          jsonb_array_length(strength_tags) between 1 and 12
          and not jsonb_path_exists(strength_tags, '$[*] ? (@.type() != "string")')
          and not jsonb_path_exists(strength_tags, '$[*] ? (@ == "")')
          and not jsonb_path_exists(strength_tags, '$[*] ? (@ like_regex "^.{41}" flag "s")')
        else false end
  );

grant update (strength_tags) on public.conversation_logs to authenticated;

do $$
declare
  got text;
begin
  select data_type into got from information_schema.columns
   where table_schema = 'public' and table_name = 'conversation_logs' and column_name = 'strength_tags';
  if got is distinct from 'jsonb' then
    raise exception '034: conversation_logs.strength_tags is [%], expected jsonb', got;
  end if;

  select string_agg(conname, ', ') into got from pg_constraint
   where conrelid = 'public.conversation_logs'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%strength_tags%';
  if got is distinct from 'conversation_logs_strength_tags_check' then
    raise exception '034: checks on strength_tags are [%]', got;
  end if;

  if not has_table_privilege('authenticated', 'public.conversation_logs', 'INSERT') then
    raise exception '034: authenticated has no table-wide INSERT on conversation_logs';
  end if;
  if has_table_privilege('authenticated', 'public.conversation_logs', 'UPDATE') then
    raise exception '034: authenticated has table-wide UPDATE on conversation_logs';
  end if;

  select string_agg(column_name, ', ' order by column_name) into got
    from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'conversation_logs'
     and grantee = 'authenticated' and privilege_type = 'UPDATE';
  if got is distinct from
     'domain, less_frequently, more_frequently, resources, status, strategic_tag, strength_noted, strength_tags, submitted_at, vision'
  then
    raise exception '034: authenticated may update conversation_logs columns [%], expected 017''s, 030''s and strength_tags', got;
  end if;

  if has_column_privilege('anon', 'public.conversation_logs', 'strength_tags', 'UPDATE')
     or has_column_privilege('anon', 'public.conversation_logs', 'strength_tags', 'INSERT') then
    raise exception '034: anon may write conversation_logs.strength_tags';
  end if;

  raise notice '034: logs carry optional strength tags; the author may change them on a draft';
end $$;

commit;
