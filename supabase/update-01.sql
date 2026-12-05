-- =====================================================================
-- Family app: update 01 (5 Dec 2026)
-- ONLY for a project where you already ran the older schema.sql.
-- A brand-new project doesn't need this: schema.sql already includes it.
-- Paste into Supabase > SQL Editor > New query > Run. Safe to run more than once.
--
-- 1. When a join code moves someone to a new phone, the old phone stops
--    getting their notifications.
-- 2. A household's time zone must be a real one (e.g. Asia/Kuala_Lumpur).
-- =====================================================================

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

create or replace function public.households_check_timezone()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown time zone: %', new.timezone;
  end if;
  return new;
end $$;
drop trigger if exists households_check_timezone on public.households;
create trigger households_check_timezone before insert or update of timezone on public.households
  for each row execute function public.households_check_timezone();
