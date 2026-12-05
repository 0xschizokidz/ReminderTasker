\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-0000000000c1'),('00000000-0000-0000-0000-0000000000ee');
create or replace function public.assert(c boolean, msg text) returns void language plpgsql as $$ begin if not coalesce(c,false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
grant execute on function public.assert to authenticated;
create function public.expect_error(sql text, msg text) returns void language plpgsql as $$
begin begin execute sql; exception when others then raise notice 'ok (blocked: %): %', msg, sqlerrm; return; end; raise exception 'EXPECTED ERROR: %', msg; end $$;
grant execute on function public.expect_error to authenticated;

-- Mum (adult A) creates household
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
select public.create_household('Rahman family','Mum','#FF8A7A') as hh \gset
select public.assert((select count(*) from members)=1,'mum sees herself');
insert into members(household_id, display_name, role, avatar_color) values (:'hh','Dad','adult','#B9A8FF'), (:'hh','Khayla','child','#3DCBA8');
select id as dad from members where display_name='Dad' \gset
select id as kid from members where display_name='Khayla' \gset
select id as mum from members where display_name='Mum' \gset
select public.assert((select managed_by from members where id=:'kid') = :'mum'::uuid, 'kid managed by mum');
select public.create_invite(:'kid') as kidcode \gset
select public.create_invite(:'dad') as dadcode \gset
\echo kid code :kidcode
-- tasks
insert into tasks(household_id,title,assignee_id,due_on) values (:'hh','Rubbish',:'kid',current_date) returning id as t1 \gset
insert into tasks(household_id,title,created_by) values (:'hh','Laundry',:'kid') returning id as t2 \gset
select public.assert((select created_by from tasks where id=:'t2') = :'mum'::uuid, 'created_by cannot be faked');
update tasks set status='done' where id=:'t1';
select public.assert((select done_by from tasks where id=:'t1') = :'mum'::uuid and (select done_at from tasks where id=:'t1') is not null, 'done stamped');
update tasks set status='open' where id=:'t1';
select public.assert((select done_at from tasks where id=:'t1') is null, 'undo clears done');
insert into shopping_items(household_id,name) values (:'hh','Milk') returning id as s1 \gset
update shopping_items set checked=true where id=:'s1';
select public.assert((select checked_by from shopping_items where id=:'s1') = :'mum'::uuid,'checked_by');
select public.expect_error($$update members set role='adult' where display_name='Khayla'$$,'cannot change role directly');
select public.expect_error($$delete from members where display_name='Mum'$$,'last adult with device');
select public.expect_error(format($$update households set timezone='Mars/Olympus' where id=%L$$, :'hh'),'unknown time zone rejected');
update households set timezone='Europe/London' where id=:'hh';
select public.assert((select timezone from households where id=:'hh')='Europe/London','real time zone accepted');
update households set timezone='Asia/Kuala_Lumpur' where id=:'hh';
reset role;

-- Stranger E signs up, creates own household; must not see Mum's
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ee',false);
set role authenticated;
select public.create_household('Other','Eve') as hh2 \gset
select public.assert((select count(*) from tasks)=0,'stranger sees no tasks');
select public.assert((select count(*) from members)=1,'stranger sees only self');
select public.assert((select count(*) from households)=1,'stranger sees only own household');
select public.expect_error(format($$insert into tasks(household_id,title) values (%L,'x')$$, :'hh'),'insert into other household');
select public.expect_error(format($$insert into tasks(household_id,title,assignee_id) values (%L,'x',%L)$$, :'hh2', :'kid'),'assign to member of other household');
update tasks set title='hacked'; -- silently affects 0 rows
select public.expect_error(format($$select public.create_invite(%L)$$, :'kid'),'invite for other household');
reset role;
select public.assert((select count(*) from tasks where title='hacked')=0,'no hack');

-- Kid device: anonymous user joins with code
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false), set_config('request.jwt.claims','{"is_anonymous":true}',false);
set role authenticated;
select public.expect_error($$select public.create_household('x','y')$$,'anon cannot create household');
select public.expect_error(format($$select public.redeem_invite(%L)$$, :'dadcode'),'anon cannot take adult code');
select public.redeem_invite(lower(:'kidcode'));
select public.assert((select count(*) from tasks)=2,'kid sees tasks');
update tasks set status='done' where id=:'t1';
select public.assert((select done_by from tasks where id=:'t1') = :'kid'::uuid,'kid done_by');
delete from tasks where id=:'t2';
select public.assert((select count(*) from tasks where id=:'t2')=1,'kid could not delete mums task');
select public.expect_error($$insert into members(household_id,display_name,role) select household_id,'X','child' from members limit 1$$,'kid cannot add member');
select public.expect_error(format($$select public.redeem_invite(%L)$$, :'kidcode'),'code single use');
update members set display_name='Khay' where id=:'kid';
select public.assert((select display_name from members where id=:'kid')='Khay','self rename');
update members set display_name='Boss' where id=:'mum'; -- 0 rows
select public.save_push_subscription(:'hh','https://push.example/abc','p','a','ua');
select public.assert((select count(*) from push_subscriptions)=1,'kid sees own sub');
-- signing out removes this device's subscription (what the app does on sign-out)
delete from push_subscriptions where endpoint='https://push.example/abc';
select public.assert((select count(*) from push_subscriptions)=0,'kid can remove own sub');
select public.save_push_subscription(:'hh','https://push.example/abc','p','a','ua');
reset role;

-- Kid gets a new phone: Mum makes a new code, the new device redeems it,
-- and the old phone's subscription is dropped so it stops getting her notifications.
insert into auth.users values ('00000000-0000-0000-0000-0000000000c2');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
select public.create_invite(:'kid') as kidcode2 \gset
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false), set_config('request.jwt.claims','{"is_anonymous":true}',false);
set role authenticated;
select public.redeem_invite(:'kidcode2');
reset role;
select public.assert((select count(*) from push_subscriptions where member_id=:'kid')=0,'old phone sub dropped on re-link');
select public.assert((select user_id from members where id=:'kid')='00000000-0000-0000-0000-0000000000c2'::uuid,'kid now on new phone');
-- the same device redeeming a fresh code keeps its subscription
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false);
set role authenticated;
select public.save_push_subscription(:'hh','https://push.example/new','p','a','ua');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
select public.create_invite(:'kid') as kidcode3 \gset
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false), set_config('request.jwt.claims','{"is_anonymous":true}',false);
set role authenticated;
select public.redeem_invite(:'kidcode3');
reset role;
select public.assert((select count(*) from push_subscriptions where member_id=:'kid')=1,'same device keeps sub');

-- Dad signs in by email and joins
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
select public.redeem_invite(:'dadcode');
select public.assert(public.is_adult(:'hh'),'dad is adult');
select public.assert((select count(*) from push_subscriptions)=0,'dad cannot see kid subs');
select public.assert((select display_name from members where id=:'mum')='Mum','mum not renamed by kid');
delete from members where id=:'mum';  -- allowed now (dad remains)
select public.assert((select count(*) from members where household_id=:'hh')=2,'mum removed');
reset role;
-- cascade delete of household works with the keep-an-adult trigger
delete from households where id=:'hh';
select public.assert((select count(*) from tasks)=0,'cascade');
\echo ALL RLS TESTS PASSED
