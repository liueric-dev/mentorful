-- Test for 045 (a teacher with a pending request can't be made a lead; requirement C12). Changes nothing: one
-- transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) and the demo teacher (Priya Shah) by their fixed profile ids, so
-- it needs `npm run demo:setup` (live) or scripts/local-db.sh (local). First, as service_role and inside the
-- rolled-back transaction, it calls reset_demo(), so the demo school is in its seed state. Makes a cycle of its own
-- in the demo school (so no demo pairing is in the way) and picks teachers at run time. Then, through the app's own
-- rules:
--   * the demo teacher requests a pairing hosted by colleague X: making X a lead is refused (22023, the message
--     names X) and so is making the demo teacher one (the other side of the request); roles unchanged;
--   * the lead rejects the request: X can then be made a lead, and back;
--   * a second request, approved by the lead: its host can then be made a lead;
--   * a teacher whose pairings are all approved can be made a lead;
--   * demoting is never blocked, even for a lead left in a pending pairing (set below the function, the state 040's
--     C12 case pins); promoting them again is refused;
--   * 033's refusals still hold: your own role, another school's profile, no such profile, another role, a teacher
--     calling, anon.
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/045_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

-- Runs one statement as a signed-in user (p_sub) or as anon (p_sub null) and returns "ok" (or "n rows" for a write),
-- "denied" (no privilege) or "<sqlstate>: <message>".
create function pg_temp.call_as(p_sub uuid, p_stmt text) returns text language plpgsql as $$
declare
  got text;
  n   int;
begin
  if p_sub is null then
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
  begin
    execute p_stmt;
    get diagnostics n = row_count;
    got := case when p_stmt ~* '^\s*(insert|update)' then n || case when n = 1 then ' row' else ' rows' end
                else 'ok' end;
  exception
    when insufficient_privilege then
      got := case when sqlerrm like 'permission denied%' then 'denied' else sqlstate || ': ' || sqlerrm end;
    when others then
      got := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  return got;
end $$;

create function pg_temp.role_of(p uuid) returns text language sql as $$
  select role from public.profiles where id = p
$$;

create function pg_temp.promote(p uuid, r text) returns text language sql as $$
  select format('select public.set_member_role(%L, %L)', p, r)
$$;

create temp table _045_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  teach_sub uuid := (select auth_user_id from public.profiles where id = priya);
  cyc       uuid := gen_random_uuid();
  school_x  uuid := gen_random_uuid();
  other_p   uuid := gen_random_uuid();
  t         uuid[];
  x uuid;  y uuid;  z uuid;  w uuid;  a uuid;
  req_x     uuid := gen_random_uuid();
  req_y     uuid := gen_random_uuid();
  req_z     uuid := gen_random_uuid();
  name_of   text;
  pending   constant text := ' has a pending pairing request. Approve or reject it first.';
begin
  if lead_sub is null or teach_sub is null then
    raise exception '045_verify: demo accounts not found (is the demo set up?)';
  end if;

  -- 0. The seed state.
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  -- Teachers of the demo school with no login and no pending pairing, picked at run time.
  select array_agg(id order by id) into t
    from (select p.id from public.profiles p
           where p.school_id = demo and p.role = 'teacher' and p.auth_user_id is null and p.id <> priya
             and not exists (select 1 from public.pairings pr
                              where pr.status = 'pending' and p.id in (pr.host_id, pr.visitor_id))
           order by p.id limit 4) s;
  x := t[1];  y := t[2];  z := t[3];  w := t[4];
  -- A teacher with approved pairings and no pending one.
  select p.id into a from public.profiles p
   where p.school_id = demo and p.role = 'teacher' and p.auth_user_id is null and not p.id = any (t)
     and exists (select 1 from public.pairings pr where pr.status = 'approved' and p.id in (pr.host_id, pr.visitor_id))
     and not exists (select 1 from public.pairings pr where pr.status <> 'approved' and p.id in (pr.host_id, pr.visitor_id))
   order by p.id limit 1;
  if w is null or a is null then
    raise exception '045_verify: not enough teachers in the demo school';
  end if;

  insert into public.cycles (id, school_id, name, status) values (cyc, demo, '045_verify cycle', 'active');

  -- 1. The demo teacher asks X to host her; making X, or her, a lead is refused.
  insert into _045_checks (who, label, actual, expected) values
    ('teacher', 'request a pairing hosted by X',
     pg_temp.call_as(teach_sub, format($f$insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id,
       requested_by, status, domain) values (%L, %L, %L, %L, %L, %L, 'pending', 'CLASSROOM')$f$,
       req_x, demo, cyc, x, priya, priya)), '1 row');
  select btrim(concat_ws(' ', first_name, last_name)) into name_of from public.profiles where id = x;
  insert into _045_checks (who, label, actual, expected) values
    ('lead', 'make X (host, pending) a lead', pg_temp.call_as(lead_sub, pg_temp.promote(x, 'admin')),
     '22023: ' || name_of || pending),
    ('lead', '... X is still a teacher', pg_temp.role_of(x), 'teacher'),
    ('lead', 'make X a lead, role spelt " Admin "', pg_temp.call_as(lead_sub, pg_temp.promote(x, ' Admin ')),
     '22023: ' || name_of || pending),
    ('lead', 'make the demo teacher (visitor, pending) a lead', pg_temp.call_as(lead_sub, pg_temp.promote(priya, 'admin')),
     '22023: Priya Shah' || pending),
    ('lead', '... the demo teacher is still a teacher', pg_temp.role_of(priya), 'teacher'),
    ('lead', 'set X to teacher (no change) is not blocked', pg_temp.call_as(lead_sub, pg_temp.promote(x, 'teacher')), 'ok');

  -- 2. Rejected, X can be made a lead, and back.
  insert into _045_checks (who, label, actual, expected) values
    ('lead', 'reject the request',
     pg_temp.call_as(lead_sub, format($f$update public.pairings set status = 'rejected' where id = %L and status = 'pending'$f$, req_x)),
     '1 row'),
    ('lead', 'make X a lead after rejecting', pg_temp.call_as(lead_sub, pg_temp.promote(x, 'admin')), 'ok'),
    ('lead', '... X is a lead', pg_temp.role_of(x), 'admin'),
    ('lead', 'X back to teacher', pg_temp.call_as(lead_sub, pg_temp.promote(x, 'teacher')), 'ok'),
    ('lead', '... X is a teacher', pg_temp.role_of(x), 'teacher');

  -- 3. A second request, approved: its host can be made a lead.
  insert into _045_checks (who, label, actual, expected) values
    ('teacher', 'request a pairing hosted by Y',
     pg_temp.call_as(teach_sub, format($f$insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id,
       requested_by, status, domain) values (%L, %L, %L, %L, %L, %L, 'pending', 'PLANNING')$f$,
       req_y, demo, cyc, y, priya, priya)), '1 row'),
    ('lead', 'approve it',
     pg_temp.call_as(lead_sub, format($f$update public.pairings set status = 'approved', approved_by = %L,
       approved_at = now() where id = %L and status = 'pending'$f$, lead, req_y)), '1 row'),
    ('lead', 'make Y a lead after approving', pg_temp.call_as(lead_sub, pg_temp.promote(y, 'admin')), 'ok'),
    ('lead', '... Y is a lead', pg_temp.role_of(y), 'admin');

  -- 4. A teacher whose pairings are all approved.
  insert into _045_checks (who, label, actual, expected) values
    ('lead', 'make a teacher with approved pairings only a lead', pg_temp.call_as(lead_sub, pg_temp.promote(a, 'admin')), 'ok'),
    ('lead', '... a lead', pg_temp.role_of(a), 'admin');

  -- 5. Demoting is never blocked: Z made a lead below the function while in a pending pairing (040's C12 state).
  insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, requested_by, status, domain)
  values (req_z, demo, cyc, w, z, w, 'pending', 'ASSESSMENT');
  update public.profiles set role = 'admin' where id = z;
  select btrim(concat_ws(' ', first_name, last_name)) into name_of from public.profiles where id = z;
  insert into _045_checks (who, label, actual, expected) values
    ('lead', 'demote a lead in a pending pairing', pg_temp.call_as(lead_sub, pg_temp.promote(z, 'teacher')), 'ok'),
    ('lead', '... a teacher', pg_temp.role_of(z), 'teacher'),
    ('lead', 'and promote again: refused', pg_temp.call_as(lead_sub, pg_temp.promote(z, 'admin')),
     '22023: ' || name_of || pending);

  -- 6. 033's refusals.
  insert into public.schools (id, name) values (school_x, '045_verify other school');
  insert into public.profiles (id, school_id, email, first_name, last_name, role)
  values (other_p, school_x, 'other@045.verify', 'Other', 'School', 'teacher');
  insert into _045_checks (who, label, actual, expected) values
    ('lead',    'your own role', pg_temp.call_as(lead_sub, pg_temp.promote(lead, 'teacher')),
     '42501: You can''t change your own role.'),
    ('lead',    'another school''s profile', pg_temp.call_as(lead_sub, pg_temp.promote(other_p, 'admin')),
     'P0002: That person isn''t on your school''s roster.'),
    ('lead',    'no such profile', pg_temp.call_as(lead_sub, pg_temp.promote(gen_random_uuid(), 'admin')),
     'P0002: That person isn''t on your school''s roster.'),
    ('lead',    'role superadmin', pg_temp.call_as(lead_sub, pg_temp.promote(w, 'superadmin')),
     '22023: The role must be teacher or admin.'),
    ('teacher', 'a teacher changes a role', pg_temp.call_as(teach_sub, pg_temp.promote(w, 'admin')),
     '42501: Only a school lead can change roles.'),
    ('anon',    'anon changes a role', pg_temp.call_as(null, pg_temp.promote(w, 'admin')), 'denied'),
    ('lead',    '... W is still a teacher', pg_temp.role_of(w), 'teacher'),
    ('lead',    '... the other school''s profile is still a teacher', pg_temp.role_of(other_p), 'teacher');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _045_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 50), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 50), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '045_verify: % check(s) failed', failures;
  end if;
  raise notice '045_verify: all checks passed';
end $$;

rollback;
