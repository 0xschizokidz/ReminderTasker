-- =====================================================================
-- Family app: database schema (MVP)
-- Paste the whole file into Supabase > SQL Editor > New query > Run.
-- Safe to run once on a fresh project.
--
-- Every table carries household_id and is protected by row-level security
-- (RLS): a signed-in person only ever sees households they belong to.
-- =====================================================================

-- ---------- Tables ----------

create table public.households (
  id                       uuid primary key default gen_random_uuid(),
  name                     text not null check (char_length(name) between 1 and 60),
  timezone                 text not null default 'Asia/Kuala_Lumpur',
  morning_summary_time     time not null default '07:00',
  morning_summary_enabled  boolean not null default true,
  last_summary_on          date,                       -- set by the reminder job
  common_tasks             text[] not null default array['Rubbish','Laundry','Groceries'],
  created_at               timestamptz not null default now()
);

create table public.members (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  user_id       uuid references auth.users(id) on delete set null,  -- null until their device joins
  display_name  text not null check (char_length(display_name) between 1 and 30),
  role          text not null check (role in ('adult','child')),
  managed_by    uuid,                                   -- the parent who created a child profile
  avatar_color  text not null default '#B9A8FF' check (avatar_color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at    timestamptz not null default now(),
  unique (household_id, user_id),
  unique (id, household_id)                             -- lets other tables check "same household"
);
alter table public.members
  add constraint members_managed_by_fk foreign key (managed_by, household_id)
  references public.members(id, household_id) on delete set null (managed_by);

create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 120),
  notes         text check (char_length(notes) <= 1000),
  assignee_id   uuid,                                   -- null = "Up for grabs"
  created_by    uuid,
  due_on        date,                                   -- null = anytime
  due_time      time,                                   -- optional time of day
  remind_at     timestamptz,                            -- set-time reminder (null = none)
  reminded_at   timestamptz,                            -- set by the reminder job
  status        text not null default 'open' check (status in ('open','done')),
  done_at       timestamptz,
  done_by       uuid,
  recurrence    text,                                   -- reserved for kids' chores (v1.1)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (assignee_id, household_id) references public.members(id, household_id) on delete set null (assignee_id),
  foreign key (created_by,  household_id) references public.members(id, household_id) on delete set null (created_by),
  foreign key (done_by,     household_id) references public.members(id, household_id) on delete set null (done_by)
);
create index tasks_household_idx on public.tasks (household_id, status, due_on);
create index tasks_remind_idx on public.tasks (remind_at) where reminded_at is null and status = 'open';

create table public.shopping_items (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references public.households(id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 80),
  quantity_text  text check (char_length(quantity_text) <= 30),
  checked        boolean not null default false,
  checked_by     uuid,
  checked_at     timestamptz,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (checked_by, household_id) references public.members(id, household_id) on delete set null (checked_by),
  foreign key (created_by, household_id) references public.members(id, household_id) on delete set null (created_by)
);
create index shopping_household_idx on public.shopping_items (household_id);

create table public.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  member_id     uuid not null references public.members(id) on delete cascade,
  endpoint      text not null unique,
  p256dh        text not null,
  auth          text not null,
  user_agent    text,
  created_at    timestamptz not null default now()
);

create table public.invites (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  member_id     uuid not null references public.members(id) on delete cascade,
  code          text not null unique,
  created_by    uuid references public.members(id) on delete set null,
  expires_at    timestamptz not null default now() + interval '7 days',
  used_at       timestamptz,
  created_at    timestamptz not null default now()
);

-- For the iPad family screen later (no UI yet).
create table public.screen_tokens (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  token_hash    text not null unique,
  created_at    timestamptz not null default now(),
  revoked_at    timestamptz
);

-- ---------- Helper functions (used by the security rules) ----------

create or replace function public.my_member_id(hh uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select m.id from public.members m where m.household_id = hh and m.user_id = auth.uid()
$$;

create or replace function public.is_member(hh uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.household_id = hh and m.user_id = auth.uid())
$$;

create or replace function public.is_adult(hh uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m
                 where m.household_id = hh and m.user_id = auth.uid() and m.role = 'adult')
$$;

-- ---------- Triggers: fill in who did what, so clients can't fake it ----------

create or replace function public.tasks_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_member_id(new.household_id);
begin
  if tg_op = 'INSERT' then
    new.created_by := me;
    new.created_at := now();
  else
    new.household_id := old.household_id;              -- tasks never move household
    -- keep stamps; only allow them to be cleared (when that member is removed)
    new.created_by   := case when new.created_by is null then null else old.created_by end;
    new.created_at   := old.created_at;
    if new.remind_at is distinct from old.remind_at then new.reminded_at := null; end if;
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
create trigger tasks_stamp before insert or update on public.tasks
  for each row execute function public.tasks_stamp();

create or replace function public.shopping_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_member_id(new.household_id);
begin
  if tg_op = 'INSERT' then
    new.created_by := me; new.created_at := now();
  else
    new.household_id := old.household_id; new.created_at := old.created_at;
    new.created_by := case when new.created_by is null then null else old.created_by end;
  end if;
  if new.checked and (tg_op = 'INSERT' or not old.checked) then
    new.checked_at := now(); new.checked_by := me;
  elsif not new.checked then
    new.checked_at := null; new.checked_by := null;
  elsif tg_op = 'UPDATE' then
    new.checked_at := old.checked_at;
    new.checked_by := case when new.checked_by is null then null else old.checked_by end;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger shopping_stamp before insert or update on public.shopping_items
  for each row execute function public.shopping_stamp();

create or replace function public.members_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and auth.uid() is not null then
    new.managed_by := case when new.role = 'child' then public.my_member_id(new.household_id) end;
  end if;
  return new;
end $$;
create trigger members_stamp before insert on public.members
  for each row execute function public.members_stamp();

-- A household must always keep at least one adult with a device.
create or replace function public.members_keep_an_adult()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'adult' and old.user_id is not null
     and exists (select 1 from public.households h where h.id = old.household_id)
     and not exists (select 1 from public.members m
                     where m.household_id = old.household_id and m.role = 'adult'
                       and m.user_id is not null and m.id <> old.id) then
    raise exception 'A household needs at least one adult.';
  end if;
  return old;
end $$;
create trigger members_keep_an_adult before delete on public.members
  for each row execute function public.members_keep_an_adult();

-- Only accept real time zone names (e.g. 'Asia/Kuala_Lumpur'), so the reminder job
-- can always work out the household's local time.
create or replace function public.households_check_timezone()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown time zone: %', new.timezone;
  end if;
  return new;
end $$;
create trigger households_check_timezone before insert or update of timezone on public.households
  for each row execute function public.households_check_timezone();

-- ---------- Actions the app calls (RPC) ----------

-- First adult creates the household and becomes its first member.
create or replace function public.create_household(p_name text, p_display_name text, p_color text default '#B9A8FF')
returns uuid language plpgsql security definer set search_path = '' as $$
declare hh uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in with email to create a household.';
  end if;
  insert into public.households (name) values (trim(p_name)) returning id into hh;
  insert into public.members (household_id, user_id, display_name, role, avatar_color)
  values (hh, auth.uid(), trim(p_display_name), 'adult', coalesce(p_color, '#B9A8FF'));
  return hh;
end $$;

-- A parent makes a one-time join code for a member's device (valid 7 days).
-- The letters come from gen_random_uuid() (a secure random source built into Postgres),
-- not random(), which is predictable. 32 letters = 5 bits each, so no letter is favoured.
create or replace function public.create_invite(p_member_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare hh uuid; c text; alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int; b bytea;
begin
  select household_id into hh from public.members where id = p_member_id;
  if hh is null or not public.is_adult(hh) then raise exception 'Only a parent in this household can do that.'; end if;
  delete from public.invites where member_id = p_member_id and used_at is null;   -- one live code per person
  loop
    c := '';
    b := uuid_send(gen_random_uuid());
    -- bytes 0-5 and 10-15 of a random uuid are fully random (6-9 hold its version bits)
    foreach i in array array[0, 1, 2, 3, 4, 5, 10, 11] loop
      c := c || substr(alphabet, 1 + get_byte(b, i) % 32, 1);
    end loop;
    exit when not exists (select 1 from public.invites where code = c);
  end loop;
  insert into public.invites (household_id, member_id, code, created_by)
  values (hh, p_member_id, c, public.my_member_id(hh));
  return c;
end $$;

-- A device (adult signed in by email, or a kid's device signed in anonymously) joins with a code.
create or replace function public.redeem_invite(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare inv public.invites; mem public.members;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  select * into inv from public.invites
   where code = upper(replace(trim(p_code), ' ', '')) and used_at is null and expires_at > now()
   for update;
  if inv.id is null then raise exception 'That code is not valid or has expired. Ask a parent for a new one.'; end if;
  select * into mem from public.members where id = inv.member_id;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) and mem.role = 'adult' then
    raise exception 'Adults join by signing in with email first.';
  end if;
  if exists (select 1 from public.members where household_id = inv.household_id
             and user_id = auth.uid() and id <> mem.id) then
    raise exception 'This device is already in that household as someone else.';
  end if;
  if mem.user_id is distinct from auth.uid() then
    -- a new device replaces the old one: the old phone must stop getting this person's notifications
    delete from public.push_subscriptions where member_id = mem.id;
  end if;
  update public.members set user_id = auth.uid() where id = mem.id;   -- replaces any old device
  update public.invites set used_at = now() where id = inv.id;
  return inv.household_id;
end $$;

-- Save this device's notification subscription for the signed-in member.
create or replace function public.save_push_subscription(p_household uuid, p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_member_id(p_household);
begin
  if me is null then raise exception 'Not a member of this household.'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  insert into public.push_subscriptions (member_id, endpoint, p256dh, auth, user_agent)
  values (me, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300));
end $$;

revoke execute on function public.create_household(text, text, text) from anon, public;
revoke execute on function public.create_invite(uuid) from anon, public;
revoke execute on function public.redeem_invite(text) from anon, public;
revoke execute on function public.save_push_subscription(uuid, text, text, text, text) from anon, public;
grant execute on function public.create_household(text, text, text) to authenticated;
grant execute on function public.create_invite(uuid) to authenticated;
grant execute on function public.redeem_invite(text) to authenticated;
grant execute on function public.save_push_subscription(uuid, text, text, text, text) to authenticated;

-- ---------- Table access for the app ----------
-- Newer Supabase projects no longer give the API roles read/write access to new
-- tables automatically, so grant it here. Row-level security (below) still decides
-- which rows each person can see or change. Signed-out visitors (anon) get nothing.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- ---------- Row-level security ----------

alter table public.households         enable row level security;
alter table public.members            enable row level security;
alter table public.tasks              enable row level security;
alter table public.shopping_items     enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.invites            enable row level security;
alter table public.screen_tokens      enable row level security;   -- no policies yet = no access

create policy "members read household"  on public.households for select to authenticated using (public.is_member(id));
create policy "adults edit household"   on public.households for update to authenticated using (public.is_adult(id)) with check (public.is_adult(id));

create policy "members see members"     on public.members for select to authenticated using (public.is_member(household_id));
create policy "adults add members"      on public.members for insert to authenticated
  with check (public.is_adult(household_id) and user_id is null);
create policy "adults or self edit"     on public.members for update to authenticated
  using (public.is_adult(household_id) or user_id = auth.uid())
  with check (public.is_member(household_id));
create policy "adults remove members"   on public.members for delete to authenticated
  using (public.is_adult(household_id));
-- Only names and colours can be edited directly; roles and device links change through the functions above.
revoke update on public.members from authenticated;
grant update (display_name, avatar_color) on public.members to authenticated;

create policy "members read tasks"      on public.tasks for select to authenticated using (public.is_member(household_id));
create policy "members add tasks"       on public.tasks for insert to authenticated with check (public.is_member(household_id));
create policy "members edit tasks"      on public.tasks for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));
create policy "adult or creator delete" on public.tasks for delete to authenticated
  using (public.is_adult(household_id) or created_by = public.my_member_id(household_id));

create policy "members read shopping"   on public.shopping_items for select to authenticated using (public.is_member(household_id));
create policy "members add shopping"    on public.shopping_items for insert to authenticated with check (public.is_member(household_id));
create policy "members edit shopping"   on public.shopping_items for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));
create policy "members delete shopping" on public.shopping_items for delete to authenticated using (public.is_member(household_id));

create policy "own subscriptions"       on public.push_subscriptions for select to authenticated
  using (exists (select 1 from public.members m where m.id = member_id and m.user_id = auth.uid()));
create policy "remove own subscription" on public.push_subscriptions for delete to authenticated
  using (exists (select 1 from public.members m where m.id = member_id and m.user_id = auth.uid()));

create policy "adults see invites"      on public.invites for select to authenticated using (public.is_adult(household_id));
create policy "adults cancel invites"   on public.invites for delete to authenticated using (public.is_adult(household_id));

-- ---------- Live updates ----------
alter publication supabase_realtime add table public.tasks, public.shopping_items, public.members;

-- ---------- Kids' chores (v1.1): repeating chores and the weekly timetable ----------
-- A chore repeats on chosen weekdays for one person. Each day stands on its own:
-- missing a day never blocks the next one (FR-22). Ticks live in chore_done,
-- one row per chore per day. Parents set chores; a kid ticks their own.

create table if not exists public.chores (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  member_id     uuid not null,                          -- whose chore it is
  title         text not null check (char_length(title) between 1 and 80),
  days          smallint[] not null                     -- 1 = Monday ... 7 = Sunday
                check (cardinality(days) between 1 and 7 and days <@ array[1,2,3,4,5,6,7]::smallint[]),
  due_time      time,                                   -- optional, shown in the timetable
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, household_id),
  foreign key (member_id, household_id)  references public.members(id, household_id) on delete cascade,
  foreign key (created_by, household_id) references public.members(id, household_id) on delete set null (created_by)
);
create index if not exists chores_household_idx on public.chores (household_id);

create table if not exists public.chore_done (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  chore_id      uuid not null,
  on_date       date not null,
  done          boolean not null default true,          -- unticking sets false (keeps live updates simple)
  done_by       uuid,
  done_at       timestamptz,
  updated_at    timestamptz not null default now(),
  unique (chore_id, on_date),
  foreign key (chore_id, household_id) references public.chores(id, household_id) on delete cascade,
  foreign key (done_by, household_id)  references public.members(id, household_id) on delete set null (done_by)
);
create index if not exists chore_done_household_idx on public.chore_done (household_id, on_date);

create or replace function public.chores_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := public.my_member_id(new.household_id);
    new.created_at := now();
  else
    new.household_id := old.household_id;
    new.created_at   := old.created_at;
    new.created_by   := case when new.created_by is null then null else old.created_by end;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists chores_stamp on public.chores;
create trigger chores_stamp before insert or update on public.chores
  for each row execute function public.chores_stamp();

create or replace function public.chore_done_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_member_id(new.household_id);
begin
  if tg_op = 'UPDATE' then
    new.household_id := old.household_id; new.chore_id := old.chore_id; new.on_date := old.on_date;
  end if;
  if new.done and (tg_op = 'INSERT' or not old.done) then
    new.done_by := me; new.done_at := now();
  elsif not new.done then
    new.done_by := null; new.done_at := null;
  else
    new.done_at := old.done_at;
    new.done_by := case when new.done_by is null then null else old.done_by end;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists chore_done_stamp on public.chore_done;
create trigger chore_done_stamp before insert or update on public.chore_done
  for each row execute function public.chore_done_stamp();

-- A parent can tick any chore in their household; anyone else only their own.
create or replace function public.can_tick_chore(p_chore uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chores c where c.id = p_chore
                 and (public.is_adult(c.household_id) or c.member_id = public.my_member_id(c.household_id)))
$$;

-- table access (newer Supabase projects don't grant it automatically); RLS below limits rows
grant select, insert, update, delete on public.chores, public.chore_done to authenticated, service_role;
revoke all on public.chores, public.chore_done from anon;
revoke truncate, references, trigger on public.chores, public.chore_done from authenticated;

alter table public.chores     enable row level security;
alter table public.chore_done enable row level security;

drop policy if exists "members read chores"       on public.chores;
drop policy if exists "adults add chores"         on public.chores;
drop policy if exists "adults edit chores"        on public.chores;
drop policy if exists "adults remove chores"      on public.chores;
drop policy if exists "members read chore ticks"  on public.chore_done;
drop policy if exists "tick allowed chores"       on public.chore_done;
drop policy if exists "untick allowed chores"     on public.chore_done;
create policy "members read chores"       on public.chores for select to authenticated using (public.is_member(household_id));
create policy "adults add chores"         on public.chores for insert to authenticated with check (public.is_adult(household_id));
create policy "adults edit chores"        on public.chores for update to authenticated using (public.is_adult(household_id)) with check (public.is_adult(household_id));
create policy "adults remove chores"      on public.chores for delete to authenticated using (public.is_adult(household_id));
create policy "members read chore ticks"  on public.chore_done for select to authenticated using (public.is_member(household_id));
create policy "tick allowed chores"       on public.chore_done for insert to authenticated with check (public.can_tick_chore(chore_id));
create policy "untick allowed chores"     on public.chore_done for update to authenticated
  using (public.can_tick_chore(chore_id)) with check (public.can_tick_chore(chore_id));
-- Ticks are only ever flipped, never edited or deleted directly.
revoke update, delete on public.chore_done from authenticated;
grant update (done) on public.chore_done to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'chores') then
    alter publication supabase_realtime add table public.chores;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'chore_done') then
    alter publication supabase_realtime add table public.chore_done;
  end if;
end $$;

-- ---------- Shops: a shopping list per shop (Watsons, MR DIY, ...) ----------
-- Each family makes its own shops. An item with no shop is "Any shop".
-- Anyone in the family can add a shop; parents rename or delete them.
-- Deleting a shop keeps its items: they move to "Any shop".

create table if not exists public.shops (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  created_by    uuid,
  created_at    timestamptz not null default now(),
  unique (id, household_id),
  foreign key (created_by, household_id) references public.members(id, household_id) on delete set null (created_by)
);
create index if not exists shops_household_idx on public.shops (household_id);

alter table public.shopping_items add column if not exists shop_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'shopping_items_shop_fk') then
    alter table public.shopping_items add constraint shopping_items_shop_fk
      foreign key (shop_id, household_id) references public.shops(id, household_id) on delete set null (shop_id);
  end if;
end $$;

create or replace function public.shops_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := public.my_member_id(new.household_id);
    new.created_at := now();
  else
    new.household_id := old.household_id;
    new.created_at   := old.created_at;
    new.created_by   := case when new.created_by is null then null else old.created_by end;
  end if;
  new.name := trim(new.name);
  return new;
end $$;
drop trigger if exists shops_stamp on public.shops;
create trigger shops_stamp before insert or update on public.shops
  for each row execute function public.shops_stamp();

-- table access (newer Supabase projects don't grant it automatically); RLS below limits rows
grant select, insert, update, delete on public.shops to authenticated, service_role;
revoke all on public.shops from anon;
revoke truncate, references, trigger on public.shops from authenticated;

alter table public.shops enable row level security;
drop policy if exists "members read shops"   on public.shops;
drop policy if exists "members add shops"    on public.shops;
drop policy if exists "adults rename shops"  on public.shops;
drop policy if exists "adults remove shops"  on public.shops;
create policy "members read shops"  on public.shops for select to authenticated using (public.is_member(household_id));
create policy "members add shops"   on public.shops for insert to authenticated with check (public.is_member(household_id));
create policy "adults rename shops" on public.shops for update to authenticated using (public.is_adult(household_id)) with check (public.is_adult(household_id));
create policy "adults remove shops" on public.shops for delete to authenticated using (public.is_adult(household_id));

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shops') then
    alter publication supabase_realtime add table public.shops;
  end if;
end $$;

-- ---------- Chores, part 2: up-for-grabs chores and monthly chores ----------
-- member_id null = "Anyone (up for grabs)": anyone in the family can grab it for
-- that day (or month) and tick it. claimed_by records who grabbed it.
-- repeat 'monthly' uses month_week (1-4 = 1st-4th week, 5 = last week, 0 = any
-- day that month) with the chosen weekdays, every 1, 2, 3 or 6 months.
-- A monthly chore's tick is stored on the first day of its month.

alter table public.chores alter column member_id drop not null;
alter table public.chores add column if not exists repeat text not null default 'weekly';
alter table public.chores add column if not exists month_week smallint;
alter table public.chores add column if not exists every_months smallint not null default 1;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'chores_repeat_check') then
    alter table public.chores add constraint chores_repeat_check check (
      repeat in ('weekly', 'monthly')
      and (repeat = 'weekly' or (month_week is not null and month_week between 0 and 5))
      and every_months in (1, 2, 3, 6));
  end if;
end $$;

alter table public.chore_done add column if not exists claimed_by uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'chore_done_claimed_by_fk') then
    alter table public.chore_done add constraint chore_done_claimed_by_fk
      foreign key (claimed_by, household_id) references public.members(id, household_id) on delete set null (claimed_by);
  end if;
end $$;

create or replace function public.chore_done_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_member_id(new.household_id);
begin
  if tg_op = 'UPDATE' then
    new.household_id := old.household_id; new.chore_id := old.chore_id; new.on_date := old.on_date;
  end if;
  if new.done and (tg_op = 'INSERT' or not old.done) then
    new.done_by := me; new.done_at := now();
  elsif not new.done then
    new.done_by := null; new.done_at := null;
  else
    new.done_at := old.done_at;
    new.done_by := case when new.done_by is null then null else old.done_by end;
  end if;
  -- grabbing an up-for-grabs chore is only ever for yourself
  if new.claimed_by is not null and (tg_op = 'INSERT' or old.claimed_by is distinct from new.claimed_by) then
    new.claimed_by := me;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- A parent can tick any chore in the household; anyone else their own, or one that's up for grabs.
create or replace function public.can_tick_chore(p_chore uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chores c where c.id = p_chore
                 and (public.is_adult(c.household_id)
                      or c.member_id = public.my_member_id(c.household_id)
                      or (c.member_id is null and public.is_member(c.household_id))))
$$;

-- ticks can be flipped and grabbed, never otherwise edited
revoke update on public.chore_done from authenticated;
grant update (done, claimed_by) on public.chore_done to authenticated;

-- ---------- Upcoming: reminders apart from tasks ----------
-- is_reminder = true: something happening (dentist, school trip, a renewal), not
-- something to do. It has a day, goes to the whole family, is never ticked and
-- drops off once its day has passed. Everything else stays a task.
alter table public.tasks add column if not exists is_reminder boolean not null default false;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tasks_reminder_check') then
    alter table public.tasks add constraint tasks_reminder_check
      check (not is_reminder or (due_on is not null and assignee_id is null and status = 'open'));
  end if;
end $$;

-- ---------- Shopping: the family's own order of shop cards ----------
-- Parents arrange the shop cards; every phone shows the same order. shops.position
-- orders the shops (null = after the arranged ones, oldest first) and
-- households.any_shop_pos is where the "Any shop" card sits (null = after the shops).
alter table public.shops add column if not exists position integer check (position >= 0);
alter table public.households add column if not exists any_shop_pos smallint check (any_shop_pos >= 0);

-- ---------- More than one person on a task or chore ----------
-- Each person gets their own copy (own tick, own reminder); copies made together
-- share a group_id, so the app edits them as one. null = a single task or chore.
alter table public.tasks  add column if not exists group_id uuid;
alter table public.chores add column if not exists group_id uuid;
create index if not exists tasks_group_idx  on public.tasks (group_id)  where group_id is not null;
create index if not exists chores_group_idx on public.chores (group_id) where group_id is not null;
