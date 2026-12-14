-- 030: a draft's strategic tag can be edited by its author (requirements V4, V14).
--
-- 017's column grant lets a user update only domain, the four text fields, status and submitted_at on a
-- conversation log. strategic_tag was left out, so a draft saved without a tag (possible before V2 made it
-- required) could never get one, and a draft without a tag cannot be submitted. This adds strategic_tag to
-- the list. Grants add up, so 017's eight columns stay; 017's policy still limits updates to the author's
-- own drafts ("author updates own drafts"), so the partner, the admin and a submitted log are unaffected.
--
-- Do not re-run 017 after this script: 017 revokes UPDATE and re-grants its own eight columns, which would
-- silently drop strategic_tag again. The assertion below is exact as of 030, so once 034 has added
-- strength_tags, re-running 030 fails its check (and, being one transaction, changes nothing).
--
-- Safe to re-run until then. Test: scripts/030_verify.sql (rolled back; changes nothing).

begin;

grant update (strategic_tag) on public.conversation_logs to authenticated;

do $$
declare
  got text;
begin
  if has_table_privilege('authenticated', 'public.conversation_logs', 'UPDATE') then
    raise exception '030: authenticated has table-wide UPDATE on conversation_logs';
  end if;

  select string_agg(column_name, ', ' order by column_name) into got
    from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'conversation_logs'
     and grantee = 'authenticated' and privilege_type = 'UPDATE';
  if got is distinct from
     'domain, less_frequently, more_frequently, resources, status, strategic_tag, strength_noted, submitted_at, vision'
  then
    raise exception '030: authenticated may update conversation_logs columns [%], expected 017''s eight plus strategic_tag', got;
  end if;

  if has_column_privilege('anon', 'public.conversation_logs', 'strategic_tag', 'UPDATE') then
    raise exception '030: anon may update conversation_logs.strategic_tag';
  end if;

  select string_agg(policyname, ', ' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'conversation_logs' and cmd in ('UPDATE', 'ALL');
  if got is distinct from 'author updates own drafts' then
    raise exception '030: conversation_logs update policies are [%], expected [author updates own drafts]', got;
  end if;

  raise notice '030: the author may edit a draft''s strategic tag';
end $$;

commit;
