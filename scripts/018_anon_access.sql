-- 018: a visitor who is not signed in reaches only what the public survey needs (requirement P7, widened).
--
-- The anon role is anyone holding the public key, which ships in every page. Before this script it could
-- call every database function, and it held every privilege on every table (select, insert, update,
-- delete, truncate): Supabase's defaults. Row-level security was the only thing in the way, so one rule
-- written without a role list (three existed: on profiles, schools and surveys) was enough to open a table
-- to the public. Nothing was open; this removes the luck.
--
-- After this script, anon can:
--   * read survey_items (the questions; RLS still limits it to active ones),
--   * insert into survey_responses (the answers; the demo rule from 003/004 still checks each row),
--   * execute survey_is_open(), which that rule calls.
-- Nothing else, and functions, tables and sequences created later by postgres in public start closed to it.
--
-- Also:
--   * Every policy that applied to all roles now applies to authenticated only, same condition. Without
--     this, an anon read of surveys or schools would error on my_school_id() instead of returning nothing.
--   * authenticated loses TRUNCATE, REFERENCES and TRIGGER on public tables. Row-level security does not
--     govern TRUNCATE; the API never issues it and nothing in the app needs any of the three.
--   * Signed-in users keep every function they could call before.
--
-- Not covered: objects created by a role other than postgres (Supabase's own roles) follow that role's
-- defaults, which this script cannot change. Run the end-state check below again after adding any.
--
-- Reverting 003/004 later (the pre-pilot gate) means also revoking the two anon grants here.
-- Assert-before-commit, safe to re-run. Test: scripts/018_verify.sql (rolled back; changes nothing).

begin;

-- 1. Functions.
revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated, service_role;
grant  execute on function public.survey_is_open(uuid) to anon;

-- PUBLIC's execute on new functions is a global default, so it is revoked globally, not per schema.
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon;

-- 2. Tables and sequences.
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
grant select on public.survey_items     to anon;
grant insert on public.survey_responses to anon;

alter default privileges for role postgres in schema public revoke all on tables    from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;

revoke truncate, references, trigger on all tables in schema public from authenticated;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;

-- 3. Policies that applied to every role.
do $$
declare p record;
begin
  for p in
    select tablename, policyname from pg_policies
     where schemaname = 'public' and roles @> array['public']::name[]
  loop
    raise notice '018: policy "%" on % now applies to authenticated only', p.policyname, p.tablename;
    execute format('alter policy %I on public.%I to authenticated', p.policyname, p.tablename);
  end loop;
end $$;

-- 4. Assert the end state.
do $$
declare
  got text;
  priv text;
  t record;
  parts text[] := '{}';
begin
  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into got
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE');
  if got is distinct from 'survey_is_open(uuid)' then
    raise exception '018: anon can execute [%], expected [survey_is_open(uuid)]', got;
  end if;

  for t in select c.oid, c.relname from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' order by c.relname
  loop
    foreach priv in array array['USAGE', 'SELECT', 'UPDATE'] loop
      if has_sequence_privilege('anon', t.oid, priv) then parts := parts || (t.relname || ':' || priv); end if;
    end loop;
  end loop;

  for t in select c.oid, c.relname from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
            order by c.relname
  loop
    foreach priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      if has_table_privilege('anon', t.oid, priv) then
        parts := parts || (t.relname || ':' || priv);
      elsif priv in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege('anon', t.oid, priv) then
        parts := parts || (t.relname || ':' || priv || '(columns)');
      end if;
    end loop;
  end loop;
  got := array_to_string(parts, ', ');
  if got is distinct from 'survey_items:SELECT, survey_responses:INSERT' then
    raise exception '018: anon holds [%], expected [survey_items:SELECT, survey_responses:INSERT]', got;
  end if;

  select string_agg(c.relname || ':' || x.priv, ', ') into got
    from pg_class c cross join unnest(array['TRUNCATE', 'REFERENCES', 'TRIGGER']) x(priv)
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and has_table_privilege('authenticated', c.oid, x.priv);
  if got is not null then
    raise exception '018: authenticated still holds %', got;
  end if;

  select string_agg(tablename || '.' || policyname, ', ') into got
    from pg_policies where schemaname = 'public' and roles @> array['public']::name[];
  if got is not null then
    raise exception '018: policies still apply to every role: %', got;
  end if;

  -- The defaults: a new function, table and sequence must start closed to anon.
  create function public._018_probe() returns int language sql as 'select 1';
  create table public._018_probe (x serial);
  if has_function_privilege('anon', 'public._018_probe()', 'EXECUTE')
     or has_table_privilege('anon', 'public._018_probe', 'SELECT')
     or has_sequence_privilege('anon', 'public._018_probe_x_seq', 'USAGE')
     or has_table_privilege('authenticated', 'public._018_probe', 'TRUNCATE') then
    raise exception '018: new objects in public still open to anon (or truncatable by authenticated)';
  end if;
  drop table public._018_probe;
  drop function public._018_probe();

  raise notice '018: anon reaches survey_items (read), survey_responses (insert) and survey_is_open() only';
end $$;

commit;
