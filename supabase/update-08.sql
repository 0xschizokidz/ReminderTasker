-- =====================================================================
-- Family app: update 08 (9 Dec 2026): star value per job, and team rewards
-- ONLY for a project set up with an older schema.sql (run update-01..07 first).
-- A brand-new project doesn't need this: schema.sql already includes it.
-- Paste into Supabase > SQL Editor > New query > Run. Safe to run more than once.
-- =====================================================================

-- ---------- Star value per task and chore (parents only) ----------
-- A parent can say a job is worth, say, 5 stars. Empty = the usual: 1 star, or 2 for
-- an up-for-grabs job. Only a parent can set or change it: if a kid adds or edits a
-- task, the value is quietly kept as it was (chores are parent-only already).

alter table public.tasks  add column if not exists stars smallint check (stars between 1 and 20);
alter table public.chores add column if not exists stars smallint check (stars between 1 and 20);

create or replace function public.tasks_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_member_id(new.household_id);
begin
  if tg_op = 'INSERT' then
    new.created_by := me;
    new.created_at := now();
    new.grabbed := false;
  else
    new.household_id := old.household_id;              -- tasks never move household
    -- keep stamps; only allow them to be cleared (when that member is removed)
    new.created_by   := case when new.created_by is null then null else old.created_by end;
    new.created_at   := old.created_at;
    if new.remind_at is distinct from old.remind_at then new.reminded_at := null; end if;
    if new.assignee_id is distinct from old.assignee_id then
      new.grabbed := old.assignee_id is null and new.assignee_id is not null and new.assignee_id = me;
    else
      new.grabbed := old.grabbed;
    end if;
  end if;
  -- only a parent sets a task's star value (the reminder job, with no member, may too)
  if me is not null and not public.is_adult(new.household_id) then
    new.stars := case when tg_op = 'INSERT' then null else old.stars end;
  end if;
  if new.is_reminder then new.stars := null; end if;
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    new.done_at := now(); new.done_by := me;
  elsif new.status = 'open' then
    new.done_at := null; new.done_by := null;
  elsif tg_op = 'UPDATE' then
    new.done_at := old.done_at;
    new.done_by := case when new.done_by is null then null else old.done_by end;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- a ticked chore earns its set value, else 1 (2 if it was up for grabs)
create or replace function public.chore_done_stars()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.chores; owner uuid; ok boolean;
begin
  select * into c from public.chores where id = new.chore_id;
  if c.id is null then return null; end if;
  owner := coalesce(c.member_id, new.claimed_by, new.done_by);
  ok := new.done and (not c.needs_check or new.confirmed_by is not null)
        and exists (select 1 from public.members m where m.id = owner and m.role = 'child');
  if ok then
    insert into public.star_events (household_id, member_id, source, source_id, title, stars)
    values (new.household_id, owner, 'chore', new.id, c.title, coalesce(c.stars, case when c.member_id is null then 2 else 1 end))
    on conflict (source, source_id) do update set member_id = excluded.member_id, stars = excluded.stars, title = excluded.title;
  else
    delete from public.star_events where source = 'chore' and source_id = new.id;
  end if;
  return null;
end $$;

-- a done task earns its set value, else 1 (2 if it was grabbed)
create or replace function public.task_stars()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'done' and not new.is_reminder and new.assignee_id is not null
     and exists (select 1 from public.members m where m.id = new.assignee_id and m.role = 'child') then
    insert into public.star_events (household_id, member_id, source, source_id, title, stars)
    values (new.household_id, new.assignee_id, 'task', new.id, new.title, coalesce(new.stars, case when new.grabbed then 2 else 1 end))
    on conflict (source, source_id) do update set member_id = excluded.member_id, stars = excluded.stars, title = excluded.title;
  else
    delete from public.star_events where source = 'task' and source_id = new.id;
  end if;
  return null;
end $$;

-- ---------- Team rewards: kids share the cost of a reward ----------
-- A parent marks a reward "kids can team up". A kid asks and picks brothers/sisters to
-- share with; the price is split (the asker pays any odd star). Each partner gets a
-- "Team up?" notification (owner's call, 9 Dec 2026) and says yes
-- (their share is checked) or no (the whole ask is called off). A parent sees it once
-- everyone said yes, and approves or says not now for the whole team at once.
-- One star_requests row per kid, joined by group_id; partners start as 'invited'.

alter table public.privileges    add column if not exists shareable boolean not null default false;
alter table public.star_requests add column if not exists group_id uuid;
alter table public.star_requests add column if not exists invite_notified_at timestamptz;   -- the reminder job told an invited kid
create index if not exists star_requests_group_idx on public.star_requests (group_id) where group_id is not null;
alter table public.star_requests drop constraint if exists star_requests_status_check;
alter table public.star_requests add constraint star_requests_status_check
  check (status in ('invited', 'pending', 'approved', 'declined', 'undone'));

drop function if exists public.ask_reward(uuid, timestamptz);
create or replace function public.ask_reward(p_privilege uuid, p_starts_at timestamptz default null, p_with uuid[] default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.privileges; me uuid; rid uuid; gid uuid; others uuid[]; n integer; share integer; mine integer; k uuid;
begin
  select * into p from public.privileges where id = p_privilege;
  if p.id is null then raise exception 'That reward is no longer on the list.'; end if;
  me := public.my_member_id(p.household_id);
  if me is null or not exists (select 1 from public.members where id = me and role = 'child') then
    raise exception 'Only kids can ask for rewards.';
  end if;
  others := array(select distinct x from unnest(coalesce(p_with, '{}'::uuid[])) x where x is distinct from me);
  n := 1 + cardinality(others);
  if n > 1 then
    if not p.shareable then raise exception 'That reward can''t be shared.'; end if;
    if exists (select 1 from unnest(others) x where not exists (
         select 1 from public.members m where m.id = x and m.household_id = p.household_id and m.role = 'child')) then
      raise exception 'You can only team up with the other kids in your family.';
    end if;
    if p.stars < n then raise exception 'That reward is too small to split.'; end if;
  end if;
  if exists (select 1 from public.star_requests where member_id = any (others || me) and privilege_id = p.id and status in ('pending', 'invited')) then
    raise exception 'Someone already asked for that. Wait until it''s answered.';
  end if;
  share := p.stars / n;
  mine := p.stars - share * (n - 1);
  if public.star_balance(me) < mine then raise exception 'Not enough stars yet.'; end if;
  if p.minutes is not null then
    if p_starts_at is null then raise exception 'Pick when you want to start.'; end if;
    if p_starts_at < now() - interval '10 minutes' or p_starts_at > now() + interval '14 days' then
      raise exception 'Pick a start time from now up to 2 weeks ahead.';
    end if;
  end if;
  if n > 1 then gid := gen_random_uuid(); end if;
  insert into public.star_requests (household_id, member_id, privilege_id, title, stars, starts_at, minutes, group_id, status)
  values (p.household_id, me, p.id, p.title, mine, case when p.minutes is not null then p_starts_at end, p.minutes, gid, 'pending')
  returning id into rid;
  foreach k in array others loop
    insert into public.star_requests (household_id, member_id, privilege_id, title, stars, starts_at, minutes, group_id, status)
    values (p.household_id, k, p.id, p.title, share, case when p.minutes is not null then p_starts_at end, p.minutes, gid, 'invited');
  end loop;
  return rid;
end $$;

-- a kid answers a team-up: yes (their share must be there) or no (calls the whole ask off)
create or replace function public.answer_share(p_request uuid, p_yes boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.star_requests;
begin
  select * into r from public.star_requests where id = p_request for update;
  if r.id is null or r.member_id is distinct from public.my_member_id(r.household_id) then raise exception 'That isn''t yours to answer.'; end if;
  if r.group_id is null then raise exception 'That reward isn''t shared.'; end if;
  perform 1 from public.star_requests where group_id = r.group_id for update;
  if p_yes then
    if r.status <> 'invited' then raise exception 'You already answered that.'; end if;
    if public.star_balance(r.member_id) < r.stars then raise exception 'Not enough stars for your share yet.'; end if;
    update public.star_requests set status = 'pending' where id = r.id;
  else
    if r.status not in ('invited', 'pending') then raise exception 'That was already answered.'; end if;
    update public.star_requests set status = 'declined', decided_by = null, decided_at = now()
    where group_id = r.group_id and status in ('invited', 'pending');
  end if;
end $$;

create or replace function public.decide_reward(p_request uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.star_requests;
begin
  select * into r from public.star_requests where id = p_request for update;
  if r.id is null or not public.is_adult(r.household_id) then raise exception 'Only a parent in this household can do that.'; end if;
  if r.group_id is not null then
    perform 1 from public.star_requests where group_id = r.group_id for update;
    if exists (select 1 from public.star_requests where group_id = r.group_id and status = 'invited') then
      raise exception 'Still waiting for everyone on the team to say yes.';
    end if;
  end if;
  if r.status <> 'pending' then raise exception 'That request was already answered.'; end if;
  if p_approve and exists (select 1 from public.star_requests q where (q.id = r.id or q.group_id = r.group_id) and q.status = 'pending'
                           and public.star_balance(q.member_id) < q.stars) then
    raise exception 'Not enough stars for that any more.';
  end if;
  update public.star_requests set status = case when p_approve then 'approved' else 'declined' end,
    decided_by = public.my_member_id(r.household_id), decided_at = now()
  where (id = r.id or group_id = r.group_id) and status = 'pending';
end $$;

create or replace function public.undo_reward(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.star_requests;
begin
  select * into r from public.star_requests where id = p_request for update;
  if r.id is null or not public.is_adult(r.household_id) then raise exception 'Only a parent in this household can do that.'; end if;
  if r.status <> 'approved' then raise exception 'Only an approved reward can be undone.'; end if;
  update public.star_requests set status = 'undone', decided_by = public.my_member_id(r.household_id), decided_at = now()
  where (id = r.id or group_id = r.group_id) and status = 'approved';
end $$;

grant execute on function public.ask_reward(uuid, timestamptz, uuid[]), public.answer_share(uuid, boolean) to authenticated;
-- a kid can call off their own ask only when it isn't shared (shared ones go through answer_share)
drop policy if exists "kids cancel own request" on public.star_requests;
create policy "kids cancel own request" on public.star_requests for delete to authenticated
  using (status = 'pending' and group_id is null and member_id = public.my_member_id(household_id));

-- check
select (select count(*) from information_schema.columns where table_schema='public' and column_name='stars'
          and table_name in ('tasks','chores')) as star_value_cols,
       (select count(*) from information_schema.columns where table_schema='public' and column_name in ('shareable','group_id','invite_notified_at')
          and table_name in ('privileges','star_requests')) as team_cols,
       (select count(*) from pg_proc where proname = 'answer_share') as team_function;
