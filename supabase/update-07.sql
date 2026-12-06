-- =====================================================================
-- Family app: update 07 (6 Dec 2026): stars and privileges
-- ONLY for a project set up with an older schema.sql (run update-01..06 first).
-- A brand-new project doesn't need this: schema.sql already includes it.
-- Paste into Supabase > SQL Editor > New query > Run. Safe to run more than once.
-- =====================================================================

-- ---------- Stars and privileges (kids) ----------
-- Kids earn stars: +1 for each chore or task they tick, +2 for a job they grabbed
-- from Up for grabs, +1 bonus for a perfect day (added by the reminder job after
-- midnight). Unticking takes the star back; missing costs nothing. Parents can
-- give bonus stars (never take). Stars are spent on the family's privileges list:
-- a kid asks, a parent approves (stars come off) or says not now; an approval can
-- be undone. A chore can be marked "parent checks this": its tick earns only once
-- a parent confirms it. A reward can have a length (say 1 hour of screen time): the
-- kid picks when it starts when asking; it shows on Today and the kid's phone is told
-- when the time is up.

alter table public.chores     add column if not exists needs_check boolean not null default false;
alter table public.tasks      add column if not exists grabbed boolean not null default false;
alter table public.households add column if not exists last_perfect_on date;
alter table public.chore_done add column if not exists confirmed_by uuid;
alter table public.chore_done add column if not exists confirmed_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'chore_done_confirmed_by_fk') then
    alter table public.chore_done add constraint chore_done_confirmed_by_fk
      foreign key (confirmed_by, household_id) references public.members(id, household_id) on delete set null (confirmed_by);
  end if;
end $$;

-- the privileges list (parents keep it)
create table if not exists public.privileges (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 60),
  stars         integer not null check (stars between 1 and 999),
  minutes       smallint check (minutes between 5 and 600),   -- null = not a timed reward
  created_by    uuid,
  created_at    timestamptz not null default now(),
  unique (id, household_id),
  foreign key (created_by, household_id) references public.members(id, household_id) on delete set null (created_by)
);

-- a kid asking for a privilege (title and price are copied, so editing the list later doesn't change history)
create table if not exists public.star_requests (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  member_id     uuid not null,
  privilege_id  uuid,
  title         text not null,
  stars         integer not null check (stars > 0),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'undone')),
  starts_at     timestamptz,                                  -- timed rewards: when the kid wants to start
  minutes       smallint,                                     --   and for how long (copied from the reward)
  end_notified_at timestamptz,                                -- the reminder job told the kid time's up
  notified_at   timestamptz,
  decided_by    uuid,
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  foreign key (member_id, household_id)    references public.members(id, household_id) on delete cascade,
  foreign key (privilege_id, household_id) references public.privileges(id, household_id) on delete set null (privilege_id),
  foreign key (decided_by, household_id)   references public.members(id, household_id) on delete set null (decided_by)
);
create index if not exists star_requests_hh_idx on public.star_requests (household_id, status);
alter table public.privileges    add column if not exists minutes smallint check (minutes between 5 and 600);
alter table public.star_requests add column if not exists starts_at timestamptz;
alter table public.star_requests add column if not exists minutes smallint;
alter table public.star_requests add column if not exists end_notified_at timestamptz;

-- bonus stars: given by a parent ('manual'), or the perfect-day bonus ('perfect', one per kid per day)
create table if not exists public.star_bonus (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  member_id     uuid not null,
  stars         integer not null check (stars between 1 and 50),
  reason        text not null check (char_length(reason) between 1 and 80),
  kind          text not null default 'manual' check (kind in ('manual', 'perfect')),
  on_date       date,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  foreign key (member_id, household_id)  references public.members(id, household_id) on delete cascade,
  foreign key (created_by, household_id) references public.members(id, household_id) on delete set null (created_by)
);
create unique index if not exists star_bonus_perfect_idx on public.star_bonus (member_id, on_date) where kind = 'perfect';

-- stars earned from ticks: one row per ticked chore-day or task, kept in step by triggers.
-- No foreign key to the tick on purpose: deleting a chore or task later keeps the stars earned.
create table if not exists public.star_events (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  member_id     uuid not null,
  source        text not null check (source in ('chore', 'task')),
  source_id     uuid not null,
  title         text not null,
  stars         integer not null,
  created_at    timestamptz not null default now(),
  unique (source, source_id),
  foreign key (member_id, household_id) references public.members(id, household_id) on delete cascade
);
create index if not exists star_events_member_idx on public.star_events (member_id);

-- ---- stamps ----
create or replace function public.privileges_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := public.my_member_id(new.household_id); new.created_at := now();
  else
    new.household_id := old.household_id; new.created_at := old.created_at;
    new.created_by := case when new.created_by is null then null else old.created_by end;
  end if;
  new.title := trim(new.title);
  return new;
end $$;
drop trigger if exists privileges_stamp on public.privileges;
create trigger privileges_stamp before insert or update on public.privileges
  for each row execute function public.privileges_stamp();

create or replace function public.star_bonus_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_member_id(new.household_id);
begin
  new.created_at := now();
  if me is not null then                 -- a person (not the reminder job): always a parent's manual bonus
    new.created_by := me; new.kind := 'manual'; new.on_date := null;
  end if;
  new.reason := trim(new.reason);
  if not exists (select 1 from public.members m where m.id = new.member_id and m.household_id = new.household_id and m.role = 'child') then
    raise exception 'Stars are for kids.';
  end if;
  return new;
end $$;
drop trigger if exists star_bonus_stamp on public.star_bonus;
create trigger star_bonus_stamp before insert on public.star_bonus
  for each row execute function public.star_bonus_stamp();

-- tasks: remember when a job was grabbed from Up for grabs (worth 2 stars)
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

-- chore ticks: a parent's tick counts as checked; a kid's tick on a "parent checks" chore waits
create or replace function public.chore_done_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_member_id(new.household_id);
begin
  if tg_op = 'UPDATE' then
    new.household_id := old.household_id; new.chore_id := old.chore_id; new.on_date := old.on_date;
  end if;
  if new.done and (tg_op = 'INSERT' or not old.done) then
    new.done_by := me; new.done_at := now();
    if me is not null and public.is_adult(new.household_id) then new.confirmed_by := me; new.confirmed_at := now();
    else new.confirmed_by := null; new.confirmed_at := null; end if;
  elsif not new.done then
    new.done_by := null; new.done_at := null; new.confirmed_by := null; new.confirmed_at := null;
  else
    new.done_at := old.done_at;
    new.done_by := case when new.done_by is null then null else old.done_by end;
    if new.confirmed_by is distinct from old.confirmed_by and new.confirmed_by is not null then
      if not public.is_adult(new.household_id) then new.confirmed_by := old.confirmed_by; new.confirmed_at := old.confirmed_at;
      else new.confirmed_by := me; new.confirmed_at := now(); end if;
    elsif new.confirmed_by is null and old.confirmed_by is not null then
      new.confirmed_at := null;                        -- cleared only when that parent is removed
    else
      new.confirmed_at := old.confirmed_at;
    end if;
  end if;
  -- grabbing an up-for-grabs chore is only ever for yourself
  if new.claimed_by is not null and (tg_op = 'INSERT' or old.claimed_by is distinct from new.claimed_by) then
    new.claimed_by := me;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---- keep star_events in step with ticks (only kids earn) ----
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
    values (new.household_id, owner, 'chore', new.id, c.title, case when c.member_id is null then 2 else 1 end)
    on conflict (source, source_id) do update set member_id = excluded.member_id, stars = excluded.stars, title = excluded.title;
  else
    delete from public.star_events where source = 'chore' and source_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists chore_done_stars on public.chore_done;
create trigger chore_done_stars after insert or update on public.chore_done
  for each row execute function public.chore_done_stars();

create or replace function public.task_stars()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'done' and not new.is_reminder and new.assignee_id is not null
     and exists (select 1 from public.members m where m.id = new.assignee_id and m.role = 'child') then
    insert into public.star_events (household_id, member_id, source, source_id, title, stars)
    values (new.household_id, new.assignee_id, 'task', new.id, new.title, case when new.grabbed then 2 else 1 end)
    on conflict (source, source_id) do update set member_id = excluded.member_id, stars = excluded.stars, title = excluded.title;
  else
    delete from public.star_events where source = 'task' and source_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists task_stars on public.tasks;
create trigger task_stars after insert or update on public.tasks
  for each row execute function public.task_stars();

-- ---- balances ----
create or replace function public.star_balance(p_member uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select (coalesce((select sum(stars) from public.star_events where member_id = p_member), 0)
        + coalesce((select sum(stars) from public.star_bonus  where member_id = p_member), 0)
        - coalesce((select sum(stars) from public.star_requests where member_id = p_member and status = 'approved'), 0))::int
$$;

-- every kid's stars in a household: earned from ticks, bonus, spent, balance
create or replace function public.star_totals(p_household uuid)
returns table (member_id uuid, earned integer, bonus integer, spent integer, balance integer)
language sql stable security definer set search_path = '' as $$
  select m.id,
         coalesce((select sum(e.stars) from public.star_events e where e.member_id = m.id), 0)::int,
         coalesce((select sum(b.stars) from public.star_bonus b where b.member_id = m.id), 0)::int,
         coalesce((select sum(r.stars) from public.star_requests r where r.member_id = m.id and r.status = 'approved'), 0)::int,
         public.star_balance(m.id)
  from public.members m
  where m.household_id = p_household and m.role = 'child' and public.is_member(p_household)
$$;

-- ---- asking, approving, undoing, checking ----
drop function if exists public.ask_reward(uuid);
create or replace function public.ask_reward(p_privilege uuid, p_starts_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.privileges; me uuid; rid uuid;
begin
  select * into p from public.privileges where id = p_privilege;
  if p.id is null then raise exception 'That reward is no longer on the list.'; end if;
  me := public.my_member_id(p.household_id);
  if me is null or not exists (select 1 from public.members where id = me and role = 'child') then
    raise exception 'Only kids can ask for rewards.';
  end if;
  if exists (select 1 from public.star_requests where member_id = me and privilege_id = p.id and status = 'pending') then
    raise exception 'You already asked for that. Waiting for a parent.';
  end if;
  if public.star_balance(me) < p.stars then raise exception 'Not enough stars yet.'; end if;
  if p.minutes is not null then
    if p_starts_at is null then raise exception 'Pick when you want to start.'; end if;
    if p_starts_at < now() - interval '10 minutes' or p_starts_at > now() + interval '14 days' then
      raise exception 'Pick a start time from now up to 2 weeks ahead.';
    end if;
  end if;
  insert into public.star_requests (household_id, member_id, privilege_id, title, stars, starts_at, minutes)
  values (p.household_id, me, p.id, p.title, p.stars,
          case when p.minutes is not null then p_starts_at end, p.minutes) returning id into rid;
  return rid;
end $$;

create or replace function public.decide_reward(p_request uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.star_requests;
begin
  select * into r from public.star_requests where id = p_request for update;
  if r.id is null or not public.is_adult(r.household_id) then raise exception 'Only a parent in this household can do that.'; end if;
  if r.status <> 'pending' then raise exception 'That request was already answered.'; end if;
  if p_approve and public.star_balance(r.member_id) < r.stars then raise exception 'Not enough stars for that any more.'; end if;
  update public.star_requests set status = case when p_approve then 'approved' else 'declined' end,
    decided_by = public.my_member_id(r.household_id), decided_at = now() where id = r.id;
end $$;

create or replace function public.undo_reward(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.star_requests;
begin
  select * into r from public.star_requests where id = p_request for update;
  if r.id is null or not public.is_adult(r.household_id) then raise exception 'Only a parent in this household can do that.'; end if;
  if r.status <> 'approved' then raise exception 'Only an approved reward can be undone.'; end if;
  update public.star_requests set status = 'undone', decided_by = public.my_member_id(r.household_id), decided_at = now() where id = r.id;
end $$;

-- a parent confirms a kid's tick on a "parent checks this" chore, or sends it back (unticks it)
create or replace function public.check_chore(p_tick uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.chore_done;
begin
  select * into d from public.chore_done where id = p_tick;
  if d.id is null or not public.is_adult(d.household_id) then raise exception 'Only a parent in this household can do that.'; end if;
  if p_ok then update public.chore_done set confirmed_by = public.my_member_id(d.household_id) where id = d.id and done;
  else update public.chore_done set done = false where id = d.id; end if;
end $$;

-- ---- access ----
grant select, insert, update, delete on public.privileges to authenticated, service_role;
grant select, delete on public.star_requests to authenticated;
grant select, insert, delete on public.star_bonus to authenticated;
grant select on public.star_events to authenticated;
grant select, insert, update, delete on public.star_requests, public.star_bonus, public.star_events to service_role;
revoke all on public.privileges, public.star_requests, public.star_bonus, public.star_events from anon;
revoke truncate, references, trigger on public.privileges, public.star_requests, public.star_bonus, public.star_events from authenticated;
grant execute on function public.star_totals(uuid), public.ask_reward(uuid, timestamptz), public.decide_reward(uuid, boolean),
  public.undo_reward(uuid), public.check_chore(uuid, boolean) to authenticated;
revoke execute on function public.star_balance(uuid) from public, anon, authenticated;

alter table public.privileges    enable row level security;
alter table public.star_requests enable row level security;
alter table public.star_bonus    enable row level security;
alter table public.star_events   enable row level security;
drop policy if exists "members read privileges"   on public.privileges;
drop policy if exists "adults add privileges"     on public.privileges;
drop policy if exists "adults edit privileges"    on public.privileges;
drop policy if exists "adults remove privileges"  on public.privileges;
drop policy if exists "members read requests"     on public.star_requests;
drop policy if exists "kids cancel own request"   on public.star_requests;
drop policy if exists "members read bonus"        on public.star_bonus;
drop policy if exists "adults give bonus"         on public.star_bonus;
drop policy if exists "adults remove bonus"       on public.star_bonus;
drop policy if exists "members read star events"  on public.star_events;
create policy "members read privileges"  on public.privileges for select to authenticated using (public.is_member(household_id));
create policy "adults add privileges"    on public.privileges for insert to authenticated with check (public.is_adult(household_id));
create policy "adults edit privileges"   on public.privileges for update to authenticated using (public.is_adult(household_id)) with check (public.is_adult(household_id));
create policy "adults remove privileges" on public.privileges for delete to authenticated using (public.is_adult(household_id));
create policy "members read requests"    on public.star_requests for select to authenticated using (public.is_member(household_id));
create policy "kids cancel own request"  on public.star_requests for delete to authenticated
  using (status = 'pending' and member_id = public.my_member_id(household_id));
create policy "members read bonus"       on public.star_bonus for select to authenticated using (public.is_member(household_id));
create policy "adults give bonus"        on public.star_bonus for insert to authenticated with check (public.is_adult(household_id));
create policy "adults remove bonus"      on public.star_bonus for delete to authenticated using (public.is_adult(household_id) and kind = 'manual');
create policy "members read star events" on public.star_events for select to authenticated using (public.is_member(household_id));

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'privileges') then
    alter publication supabase_realtime add table public.privileges, public.star_requests, public.star_bonus, public.star_events;
  end if;
end $$;

-- stars for chores and tasks kids ticked before stars existed (a head start); safe to run again
insert into public.star_events (household_id, member_id, source, source_id, title, stars)
select d.household_id, coalesce(c.member_id, d.claimed_by, d.done_by), 'chore', d.id, c.title, case when c.member_id is null then 2 else 1 end
from public.chore_done d join public.chores c on c.id = d.chore_id
join public.members m on m.id = coalesce(c.member_id, d.claimed_by, d.done_by) and m.role = 'child'
where d.done
on conflict (source, source_id) do nothing;
insert into public.star_events (household_id, member_id, source, source_id, title, stars)
select t.household_id, t.assignee_id, 'task', t.id, t.title, 1
from public.tasks t join public.members m on m.id = t.assignee_id and m.role = 'child'
where t.status = 'done' and not t.is_reminder
on conflict (source, source_id) do nothing;

-- check
select (select count(*) from information_schema.tables where table_schema='public' and table_name in ('privileges','star_requests','star_bonus','star_events')) as star_tables,
       (select count(*) from information_schema.columns where table_schema='public' and table_name='chores' and column_name='needs_check') as check_col,
       (select count(*) from pg_proc where proname in ('star_totals','ask_reward','decide_reward','undo_reward','check_chore')) as star_functions,
       (select count(*) from public.star_events) as stars_from_past_ticks;
