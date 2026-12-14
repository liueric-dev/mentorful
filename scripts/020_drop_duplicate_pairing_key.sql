-- 020: drop the duplicate "no repeat pairing" constraint (requirement C4).
--
-- pairings carried the same rule twice: UNIQUE (cycle_id, host_id, visitor_id), once as
-- pairings_cycle_host_visitor_key and once as pairings_cycle_id_teacher_a_teacher_b_key, a name left
-- over from before 007 renamed teacher_a/teacher_b to host_id/visitor_id. Two identical unique
-- indexes cost a second index write on every insert and say nothing extra.
--
-- Chosen by definition, not by name (the lesson from 007): every unique constraint on pairings
-- whose definition is exactly UNIQUE (cycle_id, host_id, visitor_id) is found, the one named
-- pairings_cycle_host_visitor_key is kept (or, failing that, the first by name), and the others are
-- dropped. The end state is asserted. Safe to re-run. Changes no rows.

begin;

do $$
declare
  keep text;
  c record;
  got text;
begin
  select conname into keep
    from pg_constraint
   where conrelid = 'public.pairings'::regclass and contype = 'u'
     and pg_get_constraintdef(oid) = 'UNIQUE (cycle_id, host_id, visitor_id)'
   order by (conname = 'pairings_cycle_host_visitor_key') desc, conname
   limit 1;
  if keep is null then
    raise exception '020: no UNIQUE (cycle_id, host_id, visitor_id) on pairings; nothing to keep';
  end if;

  for c in
    select conname from pg_constraint
     where conrelid = 'public.pairings'::regclass and contype = 'u'
       and pg_get_constraintdef(oid) = 'UNIQUE (cycle_id, host_id, visitor_id)'
       and conname <> keep
  loop
    raise notice '020: dropping duplicate %', c.conname;
    execute format('alter table public.pairings drop constraint %I', c.conname);
  end loop;

  select string_agg(conname, ', ') into got
    from pg_constraint
   where conrelid = 'public.pairings'::regclass and contype = 'u'
     and pg_get_constraintdef(oid) = 'UNIQUE (cycle_id, host_id, visitor_id)';
  if got is distinct from keep then
    raise exception '020: expected exactly [%], found [%]', keep, got;
  end if;

  raise notice '020: one UNIQUE (cycle_id, host_id, visitor_id) on pairings: %', keep;
end $$;

commit;
