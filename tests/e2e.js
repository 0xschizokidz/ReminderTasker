const { chromium } = require('playwright');
const fs = require('fs');
const MOCK = fs.readFileSync(__dirname + '/mock-supabase.js', 'utf8');
const URL = process.env.APP_URL || 'http://localhost:8766/';  // serve tests/webtest (copy of web/ with test config)
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ body: MOCK, contentType: 'application/javascript' }));
  await ctx.route('https://fonts.googleapis.com/**', r => r.fulfill({ body: '', contentType: 'text/css' }));
  const errs = [];
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push('p1 ' + e.message));
  await p.goto(URL); await sleep(500);
  await p.screenshot({ path: 'shot-0-signin.png' });
  await p.click('text=Sign in with email');
  await p.fill('input[name=email]', 'izzah@example.com'); await p.click('text=Email me a code'); await sleep(200);
  await p.fill('input[name=code]', '000000'); await p.click('button:has-text("Sign in")'); await sleep(200);
  console.log('wrong code toast:', await p.textContent('#toast'));
  await p.fill('input[name=code]', '123456'); await p.click('button:has-text("Sign in")'); await sleep(400);
  await p.fill('input[name=hh]', 'Rahman family'); await p.fill('input[name=me]', 'Mum'); await p.click('button:has-text("Create")'); await sleep(500);
  console.log('header:', await p.textContent('h1'));
  // add tasks
  await p.click('button[data-act=quick][data-title=Rubbish]'); await sleep(200);
  await p.fill('#add-task', 'Call the plumber'); await p.press('#add-task', 'Enter'); await sleep(200);
  console.log('add box cleared:', JSON.stringify(await p.inputValue('#add-task')));
  await p.click('button[data-act=for]:has-text("Mum")');
  await p.fill('#add-task', 'Pay electricity bill'); await p.click('form[data-form=add-task] button:has-text("Add")'); await sleep(300);
  console.log('grabs:', await p.$$eval('.card.grab .t', e => e.map(x => x.textContent)));
  await p.click('.card.grab:has-text("Rubbish") button:has-text("Grab it")'); await sleep(300);
  await p.click('.card:has-text("Rubbish") .chk'); await sleep(300);
  console.log('progress:', await p.textContent('.progress'));
  // edit task: set tomorrow + time
  await p.click('.card.grab:has-text("Call the plumber") .body'); await sleep(200);
  await p.click('button[data-act=set-day]:has-text("Tomorrow")'); await p.fill('input[name=due_time]', '10:00');
  await p.screenshot({ path: 'shot-3-edit.png' });
  await p.click('form[data-form=task] button:has-text("Save")'); await sleep(300);
  console.log('coming up:', await p.textContent('button[data-tab=upcoming].link'));
  await sleep(500);
  const db = await p.evaluate(() => JSON.parse(localStorage.getItem('mockdb')));
  const pl = db.tasks.find(t => t.title === 'Call the plumber');
  console.log('server plumber:', pl.due_on, pl.due_time, pl.remind_at ? 'remind set' : 'no remind');
  await p.screenshot({ path: 'shot-1-today.png' });

  // Upcoming tab: list, add with "1 day before", and a reminder time that has already passed
  await p.click('button[data-tab=upcoming].link'); await sleep(200);
  console.log('upcoming groups:', await p.$$eval('h2', e => e.map(x => x.textContent)));
  console.log('upcoming plumber meta:', await p.textContent('.card:has-text("Call the plumber") .m'));
  await p.click('button[data-act=new-task]'); await sleep(200);
  console.log('new form default remind:', await p.inputValue('form[data-form=new-task] select[name=remind]'));
  await p.fill('form[data-form=new-task] input[name=title]', 'Dentist for Khayla');
  await p.click('form[data-form=new-task] button[data-act=set-day]:has-text("In a week")');
  await p.fill('form[data-form=new-task] input[name=due_time]', '15:30');
  await p.screenshot({ path: 'shot-5-new-upcoming.png' });
  await p.click('form[data-form=new-task] button:has-text("Add")'); await sleep(300);
  console.log('toast:', await p.textContent('#toast'));
  await p.click('button[data-act=new-task]'); await sleep(200);
  await p.fill('form[data-form=new-task] input[name=title]', 'Return library books');
  await p.selectOption('form[data-form=new-task] select[name=remind]', '10080');
  await p.click('form[data-form=new-task] button:has-text("Add")'); await sleep(300);
  console.log('past toast:', await p.textContent('#toast'));
  await sleep(400);
  const db2 = await p.evaluate(() => JSON.parse(localStorage.getItem('mockdb')));
  const den = db2.tasks.find(t => t.title === 'Dentist for Khayla');
  const lib = db2.tasks.find(t => t.title === 'Return library books');
  const want = new Date(new Date(den.due_on + 'T15:30') - 864e5).toISOString();
  console.log('dentist remind 1 day before:', den.remind_at === want, '| library remind:', lib.remind_at);
  console.log('upcoming cards:', await p.$$eval('.card .t', e => e.map(x => x.textContent)));
  await p.click('.card:has-text("Call the plumber") .body'); await sleep(200);
  console.log('edit plumber remind choice:', await p.inputValue('form[data-form=task] select[name=remind]'));
  await p.click('.sheet button:has-text("Close")');
  await p.screenshot({ path: 'shot-6-upcoming.png', fullPage: true });

  // second phone (same account) for live updates
  const p2 = await ctx.newPage(); p2.on('pageerror', e => errs.push('p2 ' + e.message));
  await p2.goto(URL); await sleep(700);
  await p.click('button[data-tab=shopping]'); await p2.click('button[data-tab=shopping]');
  await p.fill('#add-item', 'Milk x2'); await p.press('#add-item', 'Enter'); await sleep(150);
  for (const it of ['Eggs', 'Rice 5kg', 'Bananas']) { await p.fill('#add-item', it); await p.press('#add-item', 'Enter'); await sleep(150); }
  await sleep(400);
  console.log('phone 2 sees:', await p2.$$eval('.card .t', e => e.map(x => x.textContent)));
  await p2.click('.card:has-text("Eggs") .chk'); await sleep(400);
  console.log('phone 1 trolley:', await p.textContent('.m b'));
  // offline on phone 1
  await ctx.setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline')));
  await p.click('.card:has-text("Milk") .chk'); await sleep(300);
  console.log('offline banner:', await p.textContent('.banner'));
  await p.screenshot({ path: 'shot-2-shopping-offline.png' });
  await ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1200);
  console.log('after reconnect, phone 2 trolley:', await p2.textContent('.m b'), '| outbox:', await p.evaluate(() => localStorage.getItem('fam.outbox')));
  await p.screenshot({ path: 'shot-2b-shopping.png' });

  // Family: add kid, get code
  await p.click('button[data-tab=family]'); await sleep(200);
  await p.click('text=+ Add a person'); await p.fill('form[data-form=member] input[name=name]', 'Khayla');
  await p.click('.swatch >> nth=2'); await p.click('form[data-form=member] button:has-text("Add")'); await sleep(400);
  await p.click('.card:has-text("Khayla") button:has-text("Join code")'); await sleep(300);
  console.log('code sheet:', (await p.textContent('.sheet')).slice(0, 80));
  await p.click('.sheet button:has-text("Close")');
  await p.screenshot({ path: 'shot-4-family.png', fullPage: true });
  // Chores: Mum sets two repeating chores for Khayla
  const todayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()];
  await p.click('button[data-tab=chores]'); await sleep(200);
  await p.click('button[data-act=chores-for]:has-text("Khayla")'); await sleep(100);
  console.log('chores empty state:', await p.textContent('.empty'));
  await p.click('button[data-act=new-chore]'); await sleep(200);
  await p.fill('form[data-form=chore] input[name=title]', 'Make bed');
  await p.click('form[data-form=chore] button:has-text("Add")'); await sleep(300);
  await p.click('button[data-act=new-chore]'); await sleep(200);
  await p.fill('form[data-form=chore] input[name=title]', 'Piano practice');
  await p.click(`form[data-form=chore] button[data-act=chore-day]:has-text("${todayName}")`); await sleep(100);  // every day except today
  console.log('kept title after day toggle:', await p.inputValue('form[data-form=chore] input[name=title]'));
  await p.fill('form[data-form=chore] input[name=due_time]', '17:00');
  await p.click('form[data-form=chore] button:has-text("Add")'); await sleep(300);
  console.log('timetable rows:', await p.$$eval('.tt td.name', e => e.map(x => x.textContent)));
  console.log('today column:', await p.$$eval('.tt td.today', e => e.map(x => x.querySelector('button') ? 'tick' : x.textContent.trim() || 'blank')));
  await p.click('.tt tr:has-text("Piano practice") td.name'); await sleep(200);
  console.log('edit sheet days on:', await p.$$eval('form[data-form=chore] button[data-act=chore-day].sel', e => e.length));
  await p.click('.sheet button:has-text("Close")');
  await p.screenshot({ path: 'shot-7-chores-parent.png', fullPage: true });
  await p.click('button[data-tab=family]'); await sleep(200);
  // Kid joins on page 2 after sign out of p1 (same storage): simulate new device
  await p2.close();
  await p.click('button[data-act=sign-out]'); await sleep(400);
  await p.click('text=I have a join code'); await p.fill('input[name=code]', 'kids 2345'); await p.click('button:has-text("Join")'); await sleep(900);
  console.log('kid header:', await p.textContent('h1'));
  console.log('kid sees tasks:', await p.$$eval('.card .t', e => e.map(x => x.textContent)));
  await p.click('button[data-tab=family]'); await sleep(200);
  console.log('kid sees add-person button:', !!(await p.$('text=+ Add a person')), '| summary form:', !!(await p.$('form[data-form=summary]')));
  // Kid: today's chores on Today, tick one, timetable is read-only for editing
  await p.click('button[data-tab=today]'); await sleep(200);
  console.log('kid chores today:', await p.$$eval('h2:has-text("Chores today") + .stack .t', e => e.map(x => x.textContent)));
  console.log('kid ring before:', await p.getAttribute('.ring', 'aria-label'));
  await p.click('.card:has-text("Make bed") .chk'); await sleep(300);
  console.log('kid ring after:', await p.getAttribute('.ring', 'aria-label'), '|', await p.textContent('.head2'));
  await p.click('button[data-tab=chores]'); await sleep(200);
  console.log('kid chores tab: add button', !!(await p.$('button[data-act=new-chore]')), '| editable names', (await p.$$('.tt td.name[data-act]')).length,
    '| streak:', await p.textContent('.head .pill').catch(() => 'none'));
  const db3 = await p.evaluate(() => JSON.parse(localStorage.getItem('mockdb')));
  const kidId = db3.members.find(m => m.display_name === 'Khayla').id;
  console.log('tick saved by kid:', db3.chore_done.length === 1 && db3.chore_done[0].done_by === kidId);
  await p.screenshot({ path: 'shot-8-chores-kid.png', fullPage: true });
  // Themes: a kid picks their own; it applies at once and only on this phone
  await p.click('button[data-tab=family]'); await sleep(200);
  await p.click('button[data-act=theme][data-v=kawaii]'); await sleep(200);
  console.log('kid theme:', await p.evaluate(() => document.documentElement.dataset.theme), '| picker shows', (await p.$$('button[data-act=theme]')).length, 'themes');
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e => { console.error('TEST FAILED', e); process.exit(1); });
