-- =====================================================================
-- Family app: update 02 (5 Dec 2026): kids' chores and the weekly timetable
-- ONLY for a project where you already ran an older schema.sql.
-- A brand-new project doesn't need this: schema.sql already includes it.
-- Run update-01.sql first if you haven't. Then paste this into
-- Supabase > SQL Editor > New query > Run. Safe to run more than once.
-- =====================================================================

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
