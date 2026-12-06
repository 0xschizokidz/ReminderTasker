-- =====================================================================
-- Family app: update 06 (6 Dec 2026): reminders apart from tasks, shop order, more than one person, safer join codes
-- ONLY for a project set up with an older schema.sql (run update-01..05 first).
-- A brand-new project doesn't need this: schema.sql already includes it.
-- Paste into Supabase > SQL Editor > New query > Run. Safe to run more than once.
-- =====================================================================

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

-- ---------- Safer join codes ----------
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

-- check
select (select count(*) from information_schema.columns where table_schema='public' and table_name='tasks' and column_name='is_reminder') as reminder_col,
       (select count(*) from pg_constraint where conname='tasks_reminder_check') as reminder_rule,
       (select count(*) from information_schema.columns where table_schema='public' and table_name='shops' and column_name='position') as shop_order_col,
       (select count(*) from information_schema.columns where table_schema='public' and table_name in ('tasks','chores') and column_name='group_id') as group_cols;
