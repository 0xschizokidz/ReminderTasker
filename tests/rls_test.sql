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
select public.assert(:'kidcode' ~ '^[A-HJ-NP-Z2-9]{8}$' and :'dadcode' ~ '^[A-HJ-NP-Z2-9]{8}$', 'join codes: 8 letters from the safe alphabet');
select public.assert(:'kidcode' <> :'dadcode', 'join codes differ');
\echo kid code :kidcode
-- tasks
insert into tasks(household_id,title,assignee_id,due_on) values (:'hh','Rubbish',:'kid',current_date) returning id as t1 \gset
insert into tasks(household_id,title,created_by) values (:'hh','Laundry',:'kid') returning id as t2 \gset
select public.assert((select created_by from tasks where id=:'t2') = :'mum'::uuid, 'created_by cannot be faked');
update tasks set status='done' where id=:'t1';
select public.assert((select done_by from tasks where id=:'t1') = :'mum'::uuid and (select done_at from tasks where id=:'t1') is not null, 'done stamped');
update tasks set status='open' where id=:'t1';
select public.assert((select done_at from tasks where id=:'t1') is null, 'undo clears done');
-- reminders: a day, nobody assigned, never ticked
insert into tasks(household_id,title,due_on,is_reminder) values (:'hh','Dentist',current_date+1,true) returning id as r1 \gset
select public.assert((select is_reminder from tasks where id=:'r1'), 'reminder saved');
select public.assert(not (select is_reminder from tasks where id=:'t1'), 'tasks default to not a reminder');
select public.expect_error(format($$insert into tasks(household_id,title,is_reminder) values (%L,'no day',true)$$, :'hh'),'reminder needs a day');
select public.expect_error(format($$insert into tasks(household_id,title,due_on,is_reminder,assignee_id) values (%L,'x',current_date,true,%L)$$, :'hh', :'kid'),'reminder has nobody assigned');
select public.expect_error(format($$update tasks set status='done' where id=%L$$, :'r1'),'reminder cannot be ticked');
delete from tasks where id=:'r1';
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

-- Kids' chores: Mum sets repeating chores; the kid ticks her own only
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
insert into chores(household_id,member_id,title,days) values (:'hh',:'kid','Make bed','{1,2,3,4,5,6,7}') returning id as c1 \gset
insert into chores(household_id,member_id,title,days,due_time) values (:'hh',:'mum','Bins out','{1,4}','19:00') returning id as c2 \gset
select public.assert((select created_by from chores where id=:'c1') = :'mum'::uuid,'chore created_by stamped');
select public.expect_error(format($$insert into chores(household_id,member_id,title,days) values (%L,%L,'x','{8}')$$, :'hh', :'kid'),'day must be 1-7');
select public.expect_error(format($$insert into chores(household_id,member_id,title,days) values (%L,%L,'x','{}')$$, :'hh', :'kid'),'needs at least one day');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false), set_config('request.jwt.claims','{"is_anonymous":true}',false);
set role authenticated;
select public.assert((select count(*) from chores)=2,'kid sees household chores');
select public.expect_error(format($$insert into chores(household_id,member_id,title,days) values (%L,%L,'Skip homework','{1}')$$, :'hh', :'kid'),'kid cannot add chores');
update chores set title='Nothing' where id=:'c1';   -- 0 rows
insert into chore_done(household_id,chore_id,on_date,done_by) values (:'hh',:'c1',current_date,:'mum') returning id as d1 \gset
select public.assert((select done_by from chore_done where id=:'d1') = :'kid'::uuid,'tick done_by cannot be faked');
select public.expect_error(format($$insert into chore_done(household_id,chore_id,on_date) values (%L,%L,current_date)$$, :'hh', :'c1'),'one tick per chore per day');
select public.expect_error(format($$insert into chore_done(household_id,chore_id,on_date) values (%L,%L,current_date)$$, :'hh', :'c2'),'kid cannot tick mums chore');
update chore_done set done=false where id=:'d1';
select public.assert((select done_by from chore_done where id=:'d1') is null,'untick clears done_by');
update chore_done set done=true where id=:'d1';
select public.expect_error(format($$update chore_done set on_date=current_date+1 where id=%L$$, :'d1'),'only done can change');
select public.expect_error(format($$delete from chore_done where id=%L$$, :'d1'),'ticks cannot be deleted');
reset role;
select public.assert((select title from chores where id=:'c1')='Make bed','kid could not rename chore');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
insert into chore_done(household_id,chore_id,on_date) values (:'hh',:'c1',current_date-1);   -- a parent can tick for a kid
select public.assert((select count(*) from chore_done where chore_id=:'c1')=2,'parent ticked kids chore');
update chores set days='{6,7}' where id=:'c2';
select public.assert((select days from chores where id=:'c2')='{6,7}'::smallint[],'parent edits days');
reset role;
-- a stranger sees none of it and can't tick across households
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ee',false);
set role authenticated;
select public.assert((select count(*) from chores)=0 and (select count(*) from chore_done)=0,'stranger sees no chores');
select public.expect_error(format($$insert into chore_done(household_id,chore_id,on_date) values (%L,%L,current_date+3)$$, :'hh2', :'c1'),'tick across households');
select public.expect_error(format($$insert into chores(household_id,member_id,title,days) values (%L,%L,'x','{1}')$$, :'hh2', :'kid'),'chore for member of other household');
reset role;

-- Shops: anyone in the family adds one; parents rename or delete; deleting keeps the items
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
insert into shops(household_id,name) values (:'hh','  Watsons ') returning id as shop1 \gset
select public.assert((select name from shops where id=:'shop1')='Watsons','shop name trimmed');
select public.assert((select created_by from shops where id=:'shop1')=:'mum'::uuid,'shop created_by stamped');
insert into shopping_items(household_id,name,shop_id) values (:'hh','Shampoo',:'shop1') returning id as si1 \gset
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false), set_config('request.jwt.claims','{"is_anonymous":true}',false);
set role authenticated;
select public.assert((select count(*) from shops)=1,'kid sees family shops');
insert into shops(household_id,name) values (:'hh','MR DIY') returning id as shop2 \gset
update shops set name='Kid shop' where id=:'shop1';   -- 0 rows: only parents rename
delete from shops where id=:'shop1';                  -- 0 rows: only parents delete
update shops set position=5 where id=:'shop1';        -- 0 rows: only parents arrange
update households set any_shop_pos=0 where id=:'hh';  -- 0 rows: only parents arrange
reset role;
select public.assert((select name from shops where id=:'shop1')='Watsons','kid could not rename or delete shop');
select public.assert((select position from shops where id=:'shop1') is null and (select any_shop_pos from households where id=:'hh') is null,'kid could not arrange shops');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ee',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
select public.assert((select count(*) from shops)=0,'stranger sees no shops');
select public.expect_error(format($$insert into shopping_items(household_id,name,shop_id) values (%L,'x',%L)$$, :'hh2', :'shop1'),'item cannot use another family''s shop');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
update shops set name='Watsons Mid Valley' where id=:'shop1';
update shops set position=1 where id=:'shop1';
update households set any_shop_pos=0 where id=:'hh';
reset role;
select public.assert((select position from shops where id=:'shop1')=1 and (select any_shop_pos from households where id=:'hh')=0,'parent arranges shops');
select public.expect_error(format($$update shops set position=-1 where id=%L$$, :'shop1'),'position cannot be negative');
set role authenticated;
select public.assert((select name from shops where id=:'shop1')='Watsons Mid Valley','parent renames shop');
delete from shops where id=:'shop1';
select public.assert((select shop_id from shopping_items where id=:'si1') is null,'deleting a shop moves its items to any shop');
select public.assert((select count(*) from shopping_items where id=:'si1')=1,'item kept after shop deleted');
reset role;

-- Up-for-grabs and monthly chores
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
insert into chores(household_id,member_id,title,days) values (:'hh',null,'Wash car','{6}') returning id as cg \gset
insert into chores(household_id,member_id,title,days,repeat,month_week,every_months) values (:'hh',null,'Clean aircond filter','{6}','monthly',1,1) returning id as cm \gset
select public.expect_error(format($$insert into chores(household_id,member_id,title,days,repeat,month_week,every_months) values (%L,null,'x','{1}','monthly',1,4)$$, :'hh'),'every 4 months not allowed');
select public.expect_error(format($$insert into chores(household_id,member_id,title,days,repeat) values (%L,null,'x','{1}','monthly')$$, :'hh'),'monthly needs which week');
select public.expect_error(format($$insert into chores(household_id,member_id,title,days,repeat) values (%L,null,'x','{1}','yearly')$$, :'hh'),'only weekly or monthly');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false), set_config('request.jwt.claims','{"is_anonymous":true}',false);
set role authenticated;
insert into chore_done(household_id,chore_id,on_date,done,claimed_by) values (:'hh',:'cg',current_date,false,:'mum') returning id as gd \gset
select public.assert((select claimed_by from chore_done where id=:'gd')=:'kid'::uuid,'grab is always for yourself');
update chore_done set done=true where id=:'gd';
select public.assert((select done_by from chore_done where id=:'gd')=:'kid'::uuid,'kid ticks an up-for-grabs chore');
update chore_done set claimed_by=:'mum' where id=:'gd';
select public.assert((select claimed_by from chore_done where id=:'gd')=:'kid'::uuid,'cannot hand a grab to someone else');
insert into chore_done(household_id,chore_id,on_date) values (:'hh',:'cm',date_trunc('month', current_date)::date);
select public.assert((select count(*) from chore_done where chore_id=:'cm')=1,'monthly chore ticked once for the month');
select public.expect_error(format($$insert into chore_done(household_id,chore_id,on_date) values (%L,%L,date_trunc('month', current_date)::date)$$, :'hh', :'cm'),'monthly tick only once per month');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ee',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
select public.expect_error(format($$insert into chore_done(household_id,chore_id,on_date) values (%L,%L,current_date+1)$$, :'hh', :'cg'),'stranger cannot grab our chore');
reset role;

-- Stars and privileges
reset role;
select public.star_balance(:'kid') as b0 \gset
select public.assert(:b0 > 0, 'kid starts with stars from earlier ticks');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
insert into privileges(household_id,title,stars) values (:'hh',' Screen time ',3) returning id as pv \gset
insert into privileges(household_id,title,stars) values (:'hh','Sleepover',999) returning id as pbig \gset
insert into privileges(household_id,title,stars,minutes) values (:'hh','Screen hour',1,60) returning id as ptimed \gset
select public.assert((select title from privileges where id=:'pv')='Screen time','reward title trimmed');
insert into star_bonus(household_id,member_id,stars,reason,kind,on_date) values (:'hh',:'kid',2,'Helped Grandma','perfect',current_date) returning id as bn \gset
select public.assert((select kind from star_bonus where id=:'bn')='manual' and (select on_date from star_bonus where id=:'bn') is null,'a parent bonus is always manual');
select public.expect_error(format($$insert into star_bonus(household_id,member_id,stars,reason) values (%L,%L,2,'x')$$, :'hh', :'mum'),'stars are for kids only');
select public.expect_error(format($$insert into star_bonus(household_id,member_id,stars,reason) values (%L,%L,60,'x')$$, :'hh', :'kid'),'bonus at most 50');
-- up for grabs task, grabbed by the kid = 2 stars
insert into tasks(household_id,title) values (:'hh','Sweep porch') returning id as tg \gset
insert into chores(household_id,member_id,title,days,needs_check) values (:'hh',:'kid','Clean room','{1,2,3,4,5,6,7}',true) returning id as cn \gset
-- parent sets a star value: a 5-star task, a 3-star chore
insert into tasks(household_id,title,assignee_id,stars) values (:'hh','Wash the car',:'kid',5) returning id as t5 \gset
insert into chores(household_id,member_id,title,days,stars) values (:'hh',:'kid','Fold laundry','{1,2,3,4,5,6,7}',3) returning id as c3 \gset
select public.expect_error(format($$insert into tasks(household_id,title,stars) values (%L,'x',50)$$, :'hh'),'star value at most 20');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false), set_config('request.jwt.claims','{"is_anonymous":true}',false);
set role authenticated;
select public.assert((select balance from public.star_totals(:'hh') where member_id=:'kid') = :b0 + 2,'bonus counts');
select public.expect_error(format($$insert into privileges(household_id,title,stars) values (%L,'x',1)$$, :'hh'),'kid cannot add rewards');
select public.expect_error(format($$insert into star_bonus(household_id,member_id,stars,reason) values (%L,%L,5,'x')$$, :'hh', :'kid'),'kid cannot give themselves stars');
select public.expect_error(format($$select public.ask_reward(%L)$$, :'pbig'),'not enough stars');
select public.ask_reward(:'pv') as rq \gset
select public.expect_error(format($$select public.ask_reward(%L)$$, :'pv'),'only one request at a time per reward');
select public.assert((select status from star_requests where id=:'rq')='pending' and (select stars from star_requests where id=:'rq')=3,'request saved with its price');
select public.expect_error(format($$select public.decide_reward(%L,true)$$, :'rq'),'kid cannot approve');
select public.expect_error(format($$update star_requests set status='approved' where id=%L$$, :'rq'),'kid cannot edit a request');
select public.expect_error(format($$select public.ask_reward(%L)$$, :'ptimed'),'timed reward needs a start time');
select public.expect_error(format($$select public.ask_reward(%L, now() + interval '30 days')$$, :'ptimed'),'start within 2 weeks');
select public.ask_reward(:'ptimed', now() + interval '1 hour') as rqt \gset
select public.assert((select minutes from star_requests where id=:'rqt')=60 and (select starts_at from star_requests where id=:'rqt') > now(),'timed request keeps start and length');
delete from star_requests where id=:'rqt';
select public.assert(not exists (select 1 from star_requests where id=:'rqt'),'kid cancels own pending request');
update tasks set assignee_id=:'kid' where id=:'tg';
update tasks set status='done' where id=:'tg';
select public.assert((select stars from star_events where source='task' and source_id=:'tg')=2,'grabbed task earns 2');
-- star values: a kid can't set or change them
insert into tasks(household_id,title,assignee_id,stars) values (:'hh','Kid made',:'kid',20) returning id as tk \gset
select public.assert((select stars from tasks where id=:'tk') is null,'kid cannot set a star value');
update tasks set stars=20 where id=:'t5';
select public.assert((select stars from tasks where id=:'t5')=5,'kid cannot change a star value');
update chores set stars=20 where id=:'c3';                       -- parents-only table: changes nothing
select public.assert((select stars from chores where id=:'c3')=3,'chore value unchanged');
update tasks set status='done' where id=:'t5';
select public.assert((select stars from star_events where source='task' and source_id=:'t5')=5,'5-star task earns 5');
insert into chore_done(household_id,chore_id,on_date) values (:'hh',:'c3',current_date) returning id as d3 \gset
select public.assert((select stars from star_events where source='chore' and source_id=:'d3')=3,'3-star chore earns 3');
update chore_done set done=false where id=:'d3';
update tasks set status='open' where id=:'t5';
delete from tasks where id=:'tk';
insert into chore_done(household_id,chore_id,on_date) values (:'hh',:'cn',current_date) returning id as dn \gset
select public.assert((select confirmed_by from chore_done where id=:'dn') is null,'kid tick waits for a parent');
select public.assert(not exists (select 1 from star_events where source='chore' and source_id=:'dn'),'no star until checked');
select public.expect_error(format($$select public.check_chore(%L,true)$$, :'dn'),'kid cannot check their own chore');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
select public.check_chore(:'dn', true);
select public.assert((select confirmed_by from chore_done where id=:'dn')=:'mum'::uuid,'parent checked it');
select public.assert((select stars from star_events where source='chore' and source_id=:'dn')=1,'checked chore earns');
select public.check_chore(:'dn', false);
select public.assert(not (select done from chore_done where id=:'dn') and not exists (select 1 from star_events where source='chore' and source_id=:'dn'),'sent back: unticked, star gone');
select public.decide_reward(:'rq', true);
select public.assert((select balance from public.star_totals(:'hh') where member_id=:'kid') = :b0 + 2 + 2 - 3,'approved reward spends stars');
select public.expect_error(format($$select public.decide_reward(%L,false)$$, :'rq'),'answered once');
select public.undo_reward(:'rq');
select public.assert((select balance from public.star_totals(:'hh') where member_id=:'kid') = :b0 + 2 + 2,'undo gives the stars back');
update tasks set status='open' where id=:'tg';
select public.assert(not exists (select 1 from star_events where source='task' and source_id=:'tg'),'unticking takes the star back');
update tasks set status='done' where id=:'tg';
delete from tasks where id=:'tg';
select public.assert(exists (select 1 from star_events where source='task' and source_id=:'tg'),'deleting a done task keeps the stars');
delete from star_bonus where id=:'bn';
select public.assert((select balance from public.star_totals(:'hh') where member_id=:'kid') = :b0 + 2,'parent removes a mistaken bonus');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ee',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
select public.assert((select count(*) from public.star_totals(:'hh'))=0 and (select count(*) from star_events)=0 and (select count(*) from privileges)=0,'stranger sees no stars');
reset role;

-- Team rewards: Khayla and Fateh share a 7-star reward (Khayla pays the odd star: 4 + 3)
insert into auth.users values ('00000000-0000-0000-0000-0000000000c3');
insert into members(household_id,display_name,role,avatar_color,user_id) values (:'hh','Fateh','child','#8BD3A8','00000000-0000-0000-0000-0000000000c3') returning id as fa \gset
insert into star_bonus(household_id,member_id,stars,reason) values (:'hh',:'fa',5,'Head start');
select public.star_balance(:'kid') as kb \gset
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
insert into privileges(household_id,title,stars,shareable) values (:'hh','Movie night',7,true) returning id as pteam \gset
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false), set_config('request.jwt.claims','{"is_anonymous":true}',false);
set role authenticated;
select public.expect_error(format($$select public.ask_reward(%L, null, array[%L]::uuid[])$$, :'pv', :'fa'),'a reward not marked for teams cannot be shared');
select public.expect_error(format($$select public.ask_reward(%L, null, array[%L]::uuid[])$$, :'pteam', :'mum'),'team up with kids only');
select public.ask_reward(:'pteam', null, array[:'fa']::uuid[]) as tq \gset
select id as fq from star_requests where group_id=(select group_id from star_requests where id=:'tq') and member_id=:'fa' \gset
select public.assert((select stars from star_requests where id=:'tq')=4 and (select status from star_requests where id=:'tq')='pending','asker pays the bigger share');
select public.assert((select stars from star_requests where id=:'fq')=3 and (select status from star_requests where id=:'fq')='invited','partner is invited with the rest');
select public.assert((select invite_notified_at from star_requests where id=:'fq') is null,'invite not yet told');
select public.expect_error(format($$select public.ask_reward(%L, null, array[%L]::uuid[])$$, :'pteam', :'fa'),'no second team ask while one is open');
delete from star_requests where id=:'tq';
select public.assert(exists (select 1 from star_requests where id=:'tq'),'a shared ask is not deleted directly');
select public.expect_error(format($$select public.answer_share(%L,true)$$, :'fq'),'cannot answer for your sibling');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
select public.expect_error(format($$select public.decide_reward(%L,true)$$, :'tq'),'parent waits until the team said yes');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c3',false), set_config('request.jwt.claims','{"is_anonymous":true}',false);
set role authenticated;
select public.answer_share(:'fq', true);
select public.assert((select status from star_requests where id=:'fq')='pending','partner said yes');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
select public.decide_reward(:'tq', true);
select public.assert((select count(*) from star_requests where group_id=(select group_id from star_requests where id=:'tq') and status='approved')=2,'approving approves the whole team');
select public.assert((select balance from public.star_totals(:'hh') where member_id=:'kid') = :kb - 4 and (select balance from public.star_totals(:'hh') where member_id=:'fa') = 2,'each kid pays their share');
select public.undo_reward(:'fq');
select public.assert((select balance from public.star_totals(:'hh') where member_id=:'kid') = :kb and (select balance from public.star_totals(:'hh') where member_id=:'fa') = 5,'undo gives every share back');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c3',false), set_config('request.jwt.claims','{"is_anonymous":true}',false);
set role authenticated;
select public.ask_reward(:'pteam', null, array[:'kid']::uuid[]) as tq2 \gset
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false), set_config('request.jwt.claims','{"is_anonymous":true}',false);
set role authenticated;
select public.answer_share((select id from star_requests where group_id=(select group_id from star_requests where id=:'tq2') and member_id=:'kid'), false);
select public.assert((select count(*) from star_requests where group_id=(select group_id from star_requests where id=:'tq2') and status='declined')=2,'a no calls off the whole team ask');
reset role;

-- Dad signs in by email and joins
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false), set_config('request.jwt.claims','{"is_anonymous":false}',false);
set role authenticated;
select public.redeem_invite(:'dadcode');
select public.assert(public.is_adult(:'hh'),'dad is adult');
select public.assert((select count(*) from push_subscriptions)=0,'dad cannot see kid subs');
select public.assert((select display_name from members where id=:'mum')='Mum','mum not renamed by kid');
delete from members where id=:'mum';  -- allowed now (dad remains)
select public.assert((select count(*) from members where household_id=:'hh')=3,'mum removed (dad, Khayla and Fateh left)');
reset role;
-- cascade delete of household works with the keep-an-adult trigger
delete from households where id=:'hh';
select public.assert((select count(*) from tasks)=0,'cascade');
-- table access: the app and the reminder job can use every table; signed-out visitors can't
select public.assert(bool_and(has_table_privilege('authenticated', c.oid, 'select')), 'app can read every table'),
       public.assert(bool_and(has_table_privilege('service_role', c.oid, 'update')), 'reminder job can update every table'),
       public.assert(not bool_or(has_table_privilege('anon', c.oid, 'select')), 'signed-out visitors read nothing'),
       public.assert(not bool_or(has_table_privilege('authenticated', c.oid, 'truncate')), 'app cannot truncate tables')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r';
\echo ALL RLS TESTS PASSED
