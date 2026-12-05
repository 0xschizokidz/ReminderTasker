-- =====================================================================
-- Family app: update 04 (6 Dec 2026): shopping list per shop
-- ONLY for a project set up with an older schema.sql (run update-01..03 first).
-- A brand-new project doesn't need this: schema.sql already includes it.
-- Paste into Supabase > SQL Editor > New query > Run. Safe to run more than once.
-- =====================================================================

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
