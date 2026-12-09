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
  console.log('upcoming reminders empty:', await p.textContent('.empty'));
  await p.click('button[data-act=up-tab][data-v=tasks]'); await sleep(200);
  console.log('upcoming groups:', await p.$$eval('h2', e => e.map(x => x.textContent)));
  console.log('upcoming plumber meta:', await p.textContent('.card:has-text("Call the plumber") .m'));
  await p.click('button[data-act=new-task]'); await sleep(200);
  console.log('parent sees Stars on a task:', !!(await p.$('form[data-form=new-task] button[data-act=pick-stars]')));
  console.log('new form default remind:', await p.inputValue('form[data-form=new-task] select[name=remind]'));
  console.log('on Tasks, new sheet is a task with Who:', await p.textContent('.sheet h3'), !!(await p.$('form[data-form=new-task] button[data-act=pick-person]')));
  await p.fill('form[data-form=new-task] input[name=title]', 'Dentist for Khayla');
  await p.click('button[data-act=task-kind][data-v=reminder]'); await sleep(150);
  console.log('switched to reminder:', await p.textContent('.sheet h3'), '| Who shown:', !!(await p.$('form[data-form=new-task] button[data-act=pick-person]')),
    '| title kept:', await p.inputValue('form[data-form=new-task] input[name=title]'));
  await p.click('form[data-form=new-task] button[data-act=set-day]:has-text("In a week")');
  await p.fill('form[data-form=new-task] input[name=due_time]', '15:30');
  await p.screenshot({ path: 'shot-5-new-upcoming.png' });
  await p.click('form[data-form=new-task] button:has-text("Add")'); await sleep(300);
  console.log('toast:', await p.textContent('#toast'));
  console.log('now on reminders:', await p.textContent('.seg button.on'), '| cards:', await p.$$eval('.card .t', e => e.map(x => x.textContent)),
    '| tick on reminder:', !!(await p.$('.card.reminder .chk')));
  await p.click('button[data-act=up-tab][data-v=tasks]'); await sleep(200);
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
  console.log('is_reminder dentist/library:', den.is_reminder, lib.is_reminder, '| dentist assignee:', den.assignee_id);
  console.log('upcoming cards:', await p.$$eval('.card .t', e => e.map(x => x.textContent)));
  await p.click('.card:has-text("Call the plumber") .body'); await sleep(200);
  console.log('edit plumber remind choice:', await p.inputValue('form[data-form=task] select[name=remind]'));
  await p.click('.sheet button:has-text("Close")');
  await p.screenshot({ path: 'shot-6-upcoming.png', fullPage: true });
  // a reminder for today shows under "Happening today" with no tick, and isn't counted as a task
  await p.click('button[data-act=up-tab][data-v=reminders]'); await sleep(150);
  await p.click('button[data-act=new-task]'); await sleep(150);
  await p.fill('form[data-form=new-task] input[name=title]', 'School trip');
  await p.evaluate(() => { document.getElementById('due-date').min = ''; });
  await p.click('form[data-form=new-task] button[data-act=set-day]:has-text("Tomorrow")');
  await p.click('form[data-form=new-task] button:has-text("Add")'); await sleep(300);
  await p.click('.card.reminder:has-text("School trip") .body'); await sleep(150);
  console.log('edit reminder sheet:', await p.textContent('.sheet h3'), '| Mark done shown:', !!(await p.$('.sheet button:has-text("Mark done")')));
  await p.click('.sheet button[data-act=set-day]:has-text("Today")');
  await p.click('form[data-form=task] button:has-text("Save")'); await sleep(300);
  await p.click('button[data-tab=today]'); await sleep(200);
  console.log('today headings:', await p.$$eval('h2', e => e.map(x => x.textContent)));
  console.log('happening today:', await p.$$eval('.card.reminder .t', e => e.map(x => x.textContent)), '| progress:', await p.textContent('.progress .head2'));
  await p.screenshot({ path: 'shot-6b-today-reminder.png', fullPage: true });
  // turn the reminder back into a task: Who comes back
  await p.click('.card.reminder:has-text("School trip") .body'); await sleep(150);
  await p.click('button[data-act=task-kind][data-v=task]'); await sleep(150);
  console.log('back to task, Who shown:', !!(await p.$('form[data-form=task] button[data-act=pick-person]')));
  await p.click('.sheet button:has-text("Close")');

  // second phone (same account) for live updates
  const p2 = await ctx.newPage(); p2.on('pageerror', e => errs.push('p2 ' + e.message));
  await p2.goto(URL); await sleep(700);
  await p.click('button[data-tab=shopping]'); await p2.click('button[data-tab=shopping]');
  // items with no shop go to "Any shop"
  await p.fill('#add-item', 'Milk x2'); await p.press('#add-item', 'Enter'); await sleep(150);
  for (const it of ['Eggs', 'Rice 5kg', 'Bananas']) { await p.fill('#add-item', it); await p.press('#add-item', 'Enter'); await sleep(150); }
  await sleep(400);
  console.log('phone 2 sees:', await p2.$$eval('.irow .inm', e => e.map(x => x.textContent)));
  await p2.click('.irow:has-text("Eggs") .itick'); await sleep(400);
  console.log('phone 1 trolley:', await p.textContent('.shopcard.any .sinfo .small'));
  // offline on phone 1
  await ctx.setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline')));
  await p.click('.irow:has-text("Milk") .itick'); await sleep(300);
  console.log('offline banner:', await p.textContent('.banner'));
  await p.screenshot({ path: 'shot-2-shopping-offline.png' });
  // signing out with an unsaved change asks first
  await p.click('button[data-tab=family]'); await sleep(150);
  await p.click('button[data-act=sign-out]'); await sleep(200);
  console.log('offline sign-out:', await p.textContent('button[data-act=sign-out]'), '| still signed in:', !!(await p.$('nav')), '| toast:', await p.textContent('#toast'));
  await p.click('button[data-tab=shopping]'); await sleep(150);
  await ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1200);
  console.log('after reconnect, phone 2 trolley:', await p2.textContent('.shopcard.any .sinfo .small'), '| outbox:', await p.evaluate(() => localStorage.getItem('fam.outbox')));
  await p.screenshot({ path: 'shot-2b-shopping.png' });

  // Shops: make Watsons, add to it, tick the whole shop off, move an item there, clear
  await p.click('button[data-act=new-shop]'); await sleep(200);
  await p.click('form[data-form=shop] button[data-act=shop-suggest]:has-text("Watsons")');
  await p.click('form[data-form=shop] button:has-text("Add shop")'); await sleep(300);
  console.log('add box after new shop:', await p.getAttribute('#add-item', 'placeholder'));
  for (const it of ['Shampoo', 'Vitamin C']) { await p.fill('#add-item', it); await p.press('#add-item', 'Enter'); await sleep(150); }
  await sleep(400);
  console.log('shop cards:', await p.$$eval('.shopcard .sname', e => e.map(x => x.firstChild.textContent.trim())));
  console.log('phone 2 Watsons items:', await p2.$$eval('.shopcard:has-text("Watsons") .inm', e => e.map(x => x.textContent)));
  await p.click('.shopcard:has-text("Watsons") .bigtick'); await sleep(400);
  console.log('Watsons after shop tick:', (await p.textContent('.shopcard.done:has-text("Watsons")')).replace(/\s+/g, ' ').trim(),
    '| phone 2 done cards:', await p2.$$eval('.shopcard.done .sname', e => e.map(x => x.firstChild.textContent.trim())));
  await p.click('.irow:has-text("Bananas") .ibody'); await sleep(200);
  await p.selectOption('form[data-form=item] select[name=shop]', { label: 'Watsons' });
  await p.click('form[data-form=item] button:has-text("Save")'); await sleep(300);
  console.log('Watsons after moving Bananas:', await p.textContent('.shopcard:has-text("Watsons") .sinfo .small'));
  await p.click('.shopcard:has-text("Watsons") button[data-act=clear-shop]'); await sleep(300);
  console.log('Watsons after clear:', await p.$$eval('.shopcard:has-text("Watsons") .inm', e => e.map(x => x.textContent)));
  await p.screenshot({ path: 'shot-9-shops.png', fullPage: true });
  // Arrange: put MR DIY first and Any shop second, seen on both phones
  await p.click('button[data-act=new-shop]'); await sleep(200);
  await p.click('form[data-form=shop] button[data-act=shop-suggest]:has-text("MR DIY")');
  await p.click('form[data-form=shop] button:has-text("Add shop")'); await sleep(300);
  await p.fill('#add-item', 'Batteries'); await p.press('#add-item', 'Enter'); await sleep(300);
  const cardOrder = pg => pg.$$eval('.shopcard:not(.slim) .shophead .sname', e => e.map(x => x.textContent.trim()));
  console.log('order before arrange:', await cardOrder(p));
  // hold MR DIY (half a second), drag it above Watsons, let go
  const dragCard = async (name, toName, hold = 600) => {
    const a = await p.$('#shopcards > .shopcard[data-shop]:has-text("' + name + '")'); const b = await p.$('#shopcards > .shopcard:has-text("' + toName + '")');
    const ra = await a.boundingBox(), rb = await b.boundingBox();
    await p.mouse.move(ra.x + 60, ra.y + 20); await p.mouse.down(); await sleep(hold);
    const lifted = await a.evaluate(e => e.classList.contains('lifted'));
    for (let k = 1; k <= 12; k++) { await p.mouse.move(ra.x + 60, ra.y + 20 + (rb.y - 10 - ra.y) * k / 12); await sleep(30); }
    if (name === 'MR DIY') await p.screenshot({ path: 'shot-9b-drag.png' });
    await p.mouse.up(); await sleep(400);
    return lifted;
  };
  console.log('hint shown:', !!(await p.$('text=Hold a shop to move it')));
  console.log('lifted after hold:', await dragCard('MR DIY', 'Watsons'));
  console.log('order after drag:', await cardOrder(p), '| no sheet opened:', !(await p.$('.sheet')), '| tick unchanged:', await p.textContent('.shopcard:has-text("MR DIY") .sinfo .small'));
  // a quick tap-and-drag (no hold) doesn't move anything
  await dragCard('Any shop', 'MR DIY', 50);
  console.log('order after a quick swipe:', await cardOrder(p));
  await dragCard('Any shop', 'Watsons');
  console.log('order after drags:', await cardOrder(p));
  await p2.reload(); await sleep(800); await p2.click('button[data-tab=shopping]'); await sleep(200);
  console.log('phone 2 order:', await cardOrder(p2));

  // Family: add kid, get code
  await p.click('button[data-tab=family]'); await sleep(200);
  await p.click('text=+ Add a person'); await p.fill('form[data-form=member] input[name=name]', 'Khayla');
  await p.click('.swatch >> nth=2'); await p.click('form[data-form=member] button:has-text("Add")'); await sleep(400);
  await p.click('.card:has-text("Khayla") button:has-text("Join code")'); await sleep(300);
  console.log('code sheet:', (await p.textContent('.sheet')).slice(0, 80));
  await p.click('.sheet button:has-text("Close")');
  await p.screenshot({ path: 'shot-4-family.png', fullPage: true });
  // a parent deletes a shop: its items move to Any shop
  await p.click('.card:has-text("Watsons") [data-act=edit-shop]'); await sleep(200);
  await p.click('button[data-act=delete-shop]'); await p.click('button[data-act=delete-shop]'); await sleep(400);
  await p.click('button[data-tab=shopping]'); await sleep(200);
  console.log('after deleting Watsons, Any shop has:', await p.$$eval('.shopcard.any .inm', e => e.map(x => x.textContent)));
  // More than one person: a task for Mum and Khayla, each ticks their own
  await p.click('button[data-tab=upcoming]'); await sleep(150);
  await p.click('button[data-act=up-tab][data-v=tasks]'); await sleep(150);
  await p.click('button[data-act=new-task]'); await sleep(150);
  await p.fill('form[data-form=new-task] input[name=title]', 'Clean the garage');
  await p.click('form[data-form=new-task] button[data-act=set-day]:has-text("In a week")');
  await p.click('form[data-form=new-task] button[data-act=pick-person]:has-text("Mum")'); await sleep(100);
  await p.click('form[data-form=new-task] button[data-act=pick-person]:has-text("Khayla")'); await sleep(100);
  console.log('two picked:', await p.$$eval('form[data-form=new-task] button[data-act=pick-person].sel', e => e.map(x => x.textContent)), '|', await p.textContent('form[data-form=new-task] .field:has(button[data-act=pick-person]) .small'));
  await p.click('form[data-form=new-task] button:has-text("Add")'); await sleep(500);
  const garage = () => p.evaluate(() => JSON.parse(localStorage.getItem('mockdb')).tasks.filter(t => t.title.startsWith('Clean the garage')));
  let g = await garage();
  console.log('garage copies:', g.length, '| same group:', g[0].group_id && g[0].group_id === g[1].group_id);
  console.log('garage cards:', await p.$$eval('.card:has-text("Clean the garage") .m', e => e.map(x => x.textContent)));
  await p.click('.card:has-text("Clean the garage"):has-text("with Khayla") .chk'); await sleep(400);
  g = await garage();
  console.log('after Mum ticks hers:', g.map(t => t.status).sort(), '| Khayla card says:', await p.textContent('.card:has-text("Clean the garage"):has-text("with Mum") .m'));
  await p.click('.card:has-text("Clean the garage"):has-text("with Mum") .body'); await sleep(150);
  console.log('edit shows both:', await p.$$eval('form[data-form=task] button[data-act=pick-person].sel', e => e.map(x => x.textContent)));
  await p.fill('form[data-form=task] input[name=title]', 'Clean the garage and shed');
  await p.click('form[data-form=task] button:has-text("Save")'); await sleep(500);
  g = await garage();
  console.log('rename reaches both:', g.map(t => t.title));
  await p.click('.card:has-text("Clean the garage") .body >> nth=0'); await sleep(150);
  await p.click('form[data-form=task] button[data-act=pick-person]:has-text("Khayla")'); await sleep(100);
  await p.click('form[data-form=task] button:has-text("Save")'); await sleep(500);
  g = await garage();
  console.log('Khayla taken off:', g.length, (await p.$$eval('.card:has-text("Clean the garage") .m', e => e.map(x => x.textContent))));
  await p.click('.card:has-text("Clean the garage") .body'); await sleep(150);
  await p.click('.sheet button[data-act=delete-task]'); await sleep(400);
  await p.click('button[data-tab=family]'); await sleep(200);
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
  // a chore for Khayla and Mum: each gets their own copy and tick
  await p.click('button[data-act=new-chore]'); await sleep(200);
  await p.fill('form[data-form=chore] input[name=title]', 'Water plants');
  await p.click('form[data-form=chore] button[data-act=pick-person]:has-text("Mum")'); await sleep(100);
  console.log('chore for two:', await p.$$eval('form[data-form=chore] button[data-act=pick-person].sel', e => e.map(x => x.textContent)));
  await p.click('form[data-form=chore] button:has-text("Add")'); await sleep(400);
  const rowsOf = async who => { await p.click('button[data-act=chores-for]:has-text("' + who + '")'); await sleep(150); return p.$$eval('.tt td.name', e => e.map(x => x.textContent)); };
  console.log('Khayla rows:', await rowsOf('Khayla'), '| Mum rows:', await rowsOf('Mum'));
  await p.click('.tt tr:has-text("Water plants") td.today button'); await sleep(300);
  const mumTick = await p.$eval('.tt tr:has-text("Water plants") td.today button', e => e.className);
  const kRows = await rowsOf('Khayla');
  const kTick = await p.$eval('.tt tr:has-text("Water plants") td.today button', e => e.className);
  console.log('Mum ticked hers:', mumTick, "| Khayla's still:", kTick, kRows.length);
  await p.click('.tt tr:has-text("Water plants") td.name'); await sleep(150);
  await p.fill('form[data-form=chore] input[name=title]', 'Water the plants');
  await p.click('form[data-form=chore] button:has-text("Save")'); await sleep(400);
  console.log('rename both:', await p.evaluate(() => JSON.parse(localStorage.getItem('mockdb')).chores.filter(c => c.title.startsWith('Water')).map(c => c.title)));
  await p.click('.tt tr:has-text("Water the plants") td.name'); await sleep(150);
  console.log('delete label:', await p.textContent('.sheet button[data-act=delete-chore]'));
  await p.click('.sheet button[data-act=delete-chore]'); await p.click('.sheet button[data-act=delete-chore]'); await sleep(400);
  console.log('both copies gone:', await p.evaluate(() => JSON.parse(localStorage.getItem('mockdb')).chores.filter(c => c.title.startsWith('Water')).length), '| Mum rows:', await rowsOf('Mum'));
  await rowsOf('Khayla');
  // Up for grabs (weekly, every day) and monthly chores
  await p.click('button[data-act=new-chore]'); await sleep(200);
  await p.fill('form[data-form=chore] input[name=title]', 'Wash car');
  await p.click('form[data-form=chore] button[data-act=pick-person][data-v=""]'); await sleep(100);
  await p.click('form[data-form=chore] button:has-text("Add")'); await sleep(300);
  await p.click('button[data-act=new-chore]'); await sleep(200);
  await p.fill('form[data-form=chore] input[name=title]', 'Clean aircond filter');
  await p.click('form[data-form=chore] button[data-act=pick-person][data-v=""]'); await sleep(100);
  await p.click('button[data-act=chore-repeat][data-v=monthly]'); await sleep(100);
  console.log('monthly sheet keeps days:', (await p.$$('form[data-form=chore] button[data-act=chore-day]')).length, '| default:', await p.textContent('form[data-form=chore] .repeat-sum'));
  await p.click('button[data-act=chore-week][data-v="0"]'); await sleep(100);
  console.log('any-week summary:', await p.textContent('form[data-form=chore] .repeat-sum'));
  await p.click('form[data-form=chore] button:has-text("Add")'); await sleep(300);
  console.log('anyone timetable:', await p.$$eval('.tt td.name', e => e.map(x => x.textContent)), '| this month:', await p.$$eval('.mrow .m', e => e.map(x => x.textContent)));
  // a monthly chore for Khayla on this week of the month, any weekday -> due today
  const now = new Date(), dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const wk = now.getDate() + 7 > dim ? 5 : Math.ceil(now.getDate() / 7);
  await p.click('button[data-act=chores-for]:has-text("Khayla")'); await sleep(150);
  await p.click('button[data-act=new-chore]'); await sleep(200);
  await p.fill('form[data-form=chore] input[name=title]', 'Big tidy');
  await p.click('button[data-act=chore-repeat][data-v=monthly]'); await sleep(100);
  await p.click(`button[data-act=chore-week][data-v="${wk}"]`); await sleep(100);
  await p.click('button[data-act=chore-every][data-v="3"]'); await sleep(100);
  console.log('nth-week summary:', await p.textContent('form[data-form=chore] .repeat-sum'));
  await p.click('form[data-form=chore] button:has-text("Add")'); await sleep(300);
  console.log('Khayla this month:', await p.$$eval('.mrow .t', e => e.map(x => x.textContent)), await p.$$eval('.mrow .m', e => e.map(x => x.textContent)));
  await p.screenshot({ path: 'shot-7-chores-parent.png', fullPage: true });
  // Parent's Today: sections in order, and Kids' chores today
  await p.click('button[data-tab=today]'); await sleep(200);
  console.log('parent today headings:', await p.$$eval('h2', e => e.map(x => x.textContent)));
  console.log('kids card:', await p.$$eval('.kidrow', e => e.map(x => x.textContent.replace(/\s+/g, ' ').trim())));
  await p.screenshot({ path: 'shot-7b-parent-today.png', fullPage: true });
  await p.click('.kidrow:has-text("Khayla")'); await sleep(200);
  console.log('tap opens:', await p.textContent('nav button.on, nav button[aria-current=page]').catch(() => '?'), '| for:', await p.textContent('button[data-act=chores-for].sel, button[data-act=chores-for][aria-pressed=true]').catch(() => '?'));
  await p.click('button[data-tab=family]'); await sleep(200);
  // Stars: Mum adds two rewards, gives Khayla a bonus, and makes a "parent checks it" chore
  for (const [t, n] of [['Screen time', '3'], ['Sleepover', '50']]) {
    await p.click('button[data-act=new-privilege]'); await sleep(150);
    await p.fill('form[data-form=privilege] input[name=title]', t); await p.fill('form[data-form=privilege] input[name=stars]', n);
    if (t === 'Screen time') await p.selectOption('form[data-form=privilege] select[name=minutes]', '60');
    await p.click('form[data-form=privilege] button:has-text("Add")'); await sleep(250);
  }
  console.log('family rewards:', await p.$$eval('[data-act=edit-privilege]', e => e.map(x => x.innerText.replace(/\s+/g, ' ').trim())));
  await p.click('button[data-act=give-bonus]'); await sleep(150);
  await p.click('button[data-act=bonus-stars][data-v="2"]'); await sleep(100);
  await p.fill('form[data-form=bonus] input[name=reason]', 'Helped Grandma');
  await p.click('form[data-form=bonus] button:has-text("Give")'); await sleep(900);
  console.log('bonus toast:', await p.textContent('#toast'), '| Khayla pill:', await p.textContent('button[data-act=rewards]:has-text("Khayla")'));
  await p.screenshot({ path: 'shot-10-family-rewards.png', fullPage: true });
  await p.click('button[data-tab=chores]'); await sleep(150);
  await p.click('button[data-act=chores-for]:has-text("Khayla")'); await sleep(100);
  await p.click('button[data-act=new-chore]'); await sleep(150);
  await p.fill('form[data-form=chore] input[name=title]', 'Clean room');
  await p.click('button[data-act=chore-check][data-v="1"]'); await sleep(100);
  await p.click('form[data-form=chore] button[data-act=pick-stars][data-v="3"]'); await sleep(100);
  console.log('stars field:', (await p.textContent('form[data-form=chore] .field:has(button[data-act=pick-stars]) .small')));
  console.log('check hint:', await p.textContent('form[data-form=chore] .field:has(button[data-act=chore-check]) .small'));
  await p.click('form[data-form=chore] button:has-text("Add")'); await sleep(300);
  await p.click('button[data-tab=family]'); await sleep(200);
  // Kid joins on page 2 after sign out of p1 (same storage): simulate new device
  await p2.close();
  await p.click('button[data-act=sign-out]'); await sleep(400);
  await p.click('text=I have a join code'); await p.fill('input[name=code]', 'kids 2345'); await p.click('button:has-text("Join")'); await sleep(900);
  console.log('kid header:', await p.textContent('h1'));
  console.log('kid sees tasks:', await p.$$eval('.card .t', e => e.map(x => x.textContent)));
  console.log('kid sees kids card:', !!(await p.$('.kidrow')));
  await p.click('button[data-tab=family]'); await sleep(200);
  console.log('kid sees add-person button:', !!(await p.$('text=+ Add a person')), '| summary form:', !!(await p.$('form[data-form=summary]')), '| shop settings:', !!(await p.$('[data-act=edit-shop]')), '| drag hint:', await (async () => { await p.click('button[data-tab=shopping]'); await sleep(150); const a = !!(await p.$('text=Hold a shop to move it')); await p.click('button[data-tab=family]'); await sleep(150); return a; })());
  // Kid: today's chores on Today, tick one, timetable is read-only for editing
  await p.click('button[data-tab=today]'); await sleep(200);
  console.log('kid chores today:', await p.$$eval('h2:has-text("Chores today") + .stack .t', e => e.map(x => x.textContent)));
  console.log('kid ring before:', await p.getAttribute('.ring', 'aria-label'));
  console.log('kid up for grabs:', await p.$$eval('.card.grab .t', e => e.map(x => x.textContent)));
  await p.click('.card.grab:has-text("Wash car") button[data-act=chore-grab]'); await sleep(300);
  console.log('after grab, kid chores today:', await p.$$eval('h2:has-text("Chores today") + .stack .t', e => e.map(x => x.textContent)), '| grabs left:', await p.$$eval('.card.grab .t', e => e.map(x => x.textContent)));
  await p.click('.card:has-text("Wash car") .chk'); await sleep(300);
  await p.click('.card:has-text("Big tidy") .chk'); await sleep(300);
  await p.click('.card:has-text("Make bed") .chk'); await sleep(300);
  console.log('kid ring after:', await p.getAttribute('.ring', 'aria-label'), '|', await p.textContent('.head2'));
  await p.click('button[data-tab=chores]'); await sleep(200);
  console.log('kid chores tab: add button', !!(await p.$('button[data-act=new-chore]')), '| editable names', (await p.$$('.tt td.name[data-act]')).length,
    '| streak:', await p.textContent('.head .pill').catch(() => 'none'));
  const db3 = await p.evaluate(() => JSON.parse(localStorage.getItem('mockdb')));
  const kidId = db3.members.find(m => m.display_name === 'Khayla').id;
  const madeBed = db3.chore_done.filter(d => db3.chores.find(c => c.id === d.chore_id).title === 'Make bed');
  console.log('tick saved by kid:', madeBed.length === 1 && madeBed[0].done_by === kidId);
  const wash = db3.chore_done.find(d => db3.chores.find(c => c.id === d.chore_id).title === 'Wash car');
  const tidy = db3.chore_done.find(d => db3.chores.find(c => c.id === d.chore_id).title === 'Big tidy');
  console.log('grab saved: claimed by kid', wash && wash.claimed_by === kidId, '| done by kid', wash && wash.done_by === kidId,
    '| monthly tick on 1st of month:', tidy && tidy.on_date === new Date().toISOString().slice(0, 8) + '01');
  await p.screenshot({ path: 'shot-8-chores-kid.png', fullPage: true });
  // Kid: stars on Today, a "parent checks it" chore waits, ask for a reward, save for another
  await p.click('button[data-tab=upcoming]'); await sleep(200);
  await p.click('button[data-act=new-task]'); await sleep(200);
  console.log('kid sees Stars on a new task:', !!(await p.$('button[data-act=pick-stars]')));
  await p.click('.sheet button:has-text("Close")'); await sleep(150);
  await p.click('button[data-tab=today]'); await sleep(300);
  console.log('clean room tag:', await p.textContent('.card:has-text("Clean room") .m'));
  console.log('kid star pill:', await p.textContent('.starpill'), '| earn tags:', await p.$$eval('.card .m .earn', e => e.length));
  await p.click('.card:has-text("Clean room") .chk'); await sleep(500);
  // it stays a moment so the tick shows, then folds into one "✓ N done" line; tapping it shows them again
  console.log('still there just after tick:', !!(await p.$('.card:has-text("Clean room")')));
  await sleep(1600);
  console.log('folded after tick:', !(await p.$('.card:has-text("Clean room")')), '|', (await p.textContent('.donefold')).trim());
  await p.screenshot({ path: 'shot-12a-folded.png', fullPage: true });
  await p.click('.donefold'); await sleep(200);
  console.log('clean room waits:', await p.$eval('.card:has-text("Clean room") .chk', e => e.className), '|', await p.textContent('.card:has-text("Clean room") .m'));
  const before = await p.textContent('.starpill');
  await p.click('.starpill'); await sleep(200);
  console.log('rewards sheet:', await p.textContent('.sheet h3'), await p.textContent('.starbig'), '| rows:', await p.$$eval('.rrow', e => e.map(x => x.innerText.replace(/\s+/g, ' ').trim())));
  await p.click('.rrow:has-text("Screen time") button[data-act=ask-reward]'); await sleep(200);
  console.log('when sheet:', await p.textContent('.sheet h3'), '|', await p.textContent('.ask-sum'));
  await p.fill('form[data-form=ask] input[name=time]', '23:59'); await sleep(100);
  console.log('summary follows the time:', await p.textContent('.ask-sum'));
  await p.screenshot({ path: 'shot-11b-ask-when.png' });
  await p.click('button[data-act=ask-now]'); await sleep(700);
  console.log('asked:', await p.textContent('#toast'), '| row now:', (await p.textContent('.rrow:has-text("Screen time")')).replace(/\s+/g, ' ').trim());
  await p.click('.rrow:has-text("Sleepover") button[data-act=pin-goal]'); await sleep(150);
  await p.screenshot({ path: 'shot-11-kid-rewards.png', fullPage: true });
  await p.click('.sheet button:has-text("Close")'); await sleep(150);
  console.log('goal card:', (await p.textContent('.card.goal')).replace(/\s+/g, ' ').trim(), '| pill before/after:', before, await p.textContent('.starpill'));
  await p.screenshot({ path: 'shot-12-kid-today-stars.png', fullPage: true });
  // Themes: a kid picks their own; it applies at once and only on this phone
  await p.click('button[data-tab=family]'); await sleep(200);
  await p.click('button[data-act=theme][data-v=kawaii]'); await sleep(200);
  console.log('kid theme:', await p.evaluate(() => document.documentElement.dataset.theme), '| picker shows', (await p.$$('button[data-act=theme]')).length, 'themes');
  // Mum signs back in: approves the request, checks Clean room, then undoes the approval
  await p.click('button[data-act=sign-out]'); await sleep(400);
  await p.click('text=Sign in with email');
  await p.fill('input[name=email]', 'izzah@example.com'); await p.click('text=Email me a code'); await sleep(200);
  await p.fill('input[name=code]', '123456'); await p.click('button:has-text("Sign in")'); await sleep(900);
  await p.click('button[data-tab=today]'); await sleep(300);
  console.log('mum today headings:', await p.$$eval('h2', e => e.map(x => x.textContent)));
  console.log('request card:', (await p.textContent('.card.ask')).replace(/\s+/g, ' ').trim());
  await p.screenshot({ path: 'shot-13-parent-approvals.png', fullPage: true });
  const kidStars = async () => (await p.textContent('.kidrow .kstars')).trim();
  const s0 = await kidStars();
  await p.click('button[data-act=check][data-v="1"]'); await sleep(700);
  const s1 = await kidStars();
  await p.click('button[data-act=decide][data-v="1"]'); await sleep(900);
  const s2 = await kidStars();
  console.log('stars: before', s0, '| after check', s1, '| after approve', s2, '| sections left:', await p.$$eval('h2', e => e.map(x => x.textContent)));
  console.log('in use:', await p.$$eval('.card.inuse', e => e.map(x => x.innerText.replace(/\s+/g, ' ').trim())), '| live:', await p.$$eval('.card.inuse.live', e => e.length));
  await p.screenshot({ path: 'shot-14-in-use.png', fullPage: true });
  await p.click('button[data-tab=family]'); await sleep(200);
  await p.click('button[data-act=rewards]:has-text("Khayla")'); await sleep(200);
  console.log('history:', await p.$$eval('.hrow', e => e.slice(0, 4).map(x => x.innerText.replace(/\s+/g, ' ').trim())));
  await p.click('.hrow:has-text("Screen time") button[data-act=undo-reward]'); await p.click('.hrow:has-text("Screen time") button[data-act=undo-reward]'); await sleep(900);
  console.log('after undo:', await p.textContent('.starbig'), '| row:', (await p.textContent('.hrow:has-text("Screen time")')).replace(/\s+/g, ' ').trim());
  const db4 = await p.evaluate(() => JSON.parse(localStorage.getItem('mockdb')));
  console.log('db: request', db4.star_requests.map(r => r.status), '| bonus kinds', db4.star_bonus.map(b => b.kind + ' ' + b.stars));
  await p.click('.sheet button:has-text("Close")');
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e => { console.error('TEST FAILED', e); process.exit(1); });
