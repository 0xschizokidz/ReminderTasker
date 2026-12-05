-- =====================================================================
-- Family app: update 05 (6 Dec 2026): up-for-grabs and monthly chores
-- ONLY for a project set up with an older schema.sql (run update-01..04 first).
-- A brand-new project doesn't need this: schema.sql already includes it.
-- Paste into Supabase > SQL Editor > New query > Run. Safe to run more than once.
-- =====================================================================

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
