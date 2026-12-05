-- =====================================================================
-- Family app: update 03 (5 Dec 2026): table access for the app
-- Needed on Supabase projects created from late 2025 on, which no longer give
-- the API roles read/write access to new tables by default. Without it every
-- request is refused (403) and sign-in looks broken. Safe to run more than once,
-- and harmless on older projects. Run it after update-01 and update-02.
-- Paste into Supabase > SQL Editor > New query > Run.
-- =====================================================================

grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- keep the column limits from schema.sql: members change only names and colours
-- directly, and chore ticks can only be flipped, never edited or deleted.
revoke update on public.members from authenticated;
grant update (display_name, avatar_color) on public.members to authenticated;
revoke update, delete on public.chore_done from authenticated;
grant update (done) on public.chore_done to authenticated;

-- check: each row should show the access listed
select c.relname as table_name,
       has_table_privilege('authenticated', c.oid, 'select') as app_can_read,
       has_table_privilege('service_role', c.oid, 'update') as reminder_job_can_update,
       not has_table_privilege('anon', c.oid, 'select') as signed_out_blocked
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by 1;
