// Team rewards, end to end against the mock: Khayla asks with Fateh, Fateh says yes, Mum approves;
// a second (timed) team ask is called off by Fateh; Mum undoes the first.
// Run like e2e.js: APP_URL=http://127.0.0.1:<port>/ node tests/team_e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const MOCK = fs.readFileSync(__dirname + '/mock-supabase.js', 'utf8');
const URL = process.env.APP_URL || 'http://localhost:8766/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const txt = s => (s || '').replace(/\s+/g, ' ').trim();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ body: MOCK, contentType: 'application/javascript' }));
  await ctx.route('https://fonts.googleapis.com/**', r => r.fulfill({ body: '', contentType: 'text/css' }));
  const errs = [];
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await sleep(300);
  const ids = await p.evaluate(() => {
    const id = () => crypto.randomUUID(), now = new Date().toISOString();
    const hh = id(), U = { mum: id(), kh: id(), fa: id() }, M = { mum: id(), kh: id(), fa: id() };
    const mem = (k, n, r) => ({ id: M[k], household_id: hh, user_id: U[k], display_name: n, role: r, avatar_color: '#C9A7FF', created_at: now });
    const pv = (t, s, min, sh) => ({ id: id(), household_id: hh, title: t, stars: s, minutes: min, shareable: sh, created_at: now });
    const db = { households: [{ id: hh, name: 'Test family', timezone: 'Asia/Kuala_Lumpur', morning_summary_time: '07:00:00', morning_summary_enabled: true, common_tasks: [], created_at: now }],
      members: [mem('mum', 'Mum', 'adult'), mem('kh', 'Khayla', 'child'), mem('fa', 'Fateh', 'child')],
      tasks: [], shopping_items: [], push_subscriptions: [], invites: [], users: [], chores: [], chore_done: [], shops: [],
      privileges: [pv('Movie night', 7, null, true), pv('Screen time', 4, 60, true), pv('Sweets', 3, null, false)],
      star_requests: [], star_events: [],
      star_bonus: [{ id: id(), household_id: hh, member_id: M.kh, stars: 10, reason: 'Start', kind: 'manual', created_at: now },
                   { id: id(), household_id: hh, member_id: M.fa, stars: 5, reason: 'Start', kind: 'manual', created_at: now }] };
    localStorage.setItem('mockdb', JSON.stringify(db));
    return { U, M };
  });
  async function as(who) {
    await p.evaluate(([u, v]) => { localStorage.clear.call; const db = localStorage.getItem('mockdb');
      Object.keys(localStorage).forEach(k => { if (k !== 'mockdb') localStorage.removeItem(k); });
      localStorage.setItem('mockdb', db); localStorage.setItem('fam.seen', JSON.stringify(v));
      localStorage.setItem('mock.session', JSON.stringify({ user: { id: u, is_anonymous: false } })); }, [ids.U[who], 'mvp-11']);
    await p.reload(); await sleep(700);
  }
  const reqs = () => p.evaluate(() => JSON.parse(localStorage.getItem('mockdb')).star_requests.map(r => r.title + ':' + r.stars + ':' + r.status));

  // Mum: a new reward marked for teams
  await as('mum');
  await p.click('button[data-tab=family]'); await sleep(200);
  await p.click('button[data-act=new-privilege]'); await sleep(150);
  await p.fill('form[data-form=privilege] input[name=title]', 'Park trip'); await p.fill('form[data-form=privilege] input[name=stars]', '9');
  await p.click('button[data-act=priv-share][data-v="1"]'); await sleep(100);
  console.log('team hint:', txt(await p.textContent('form[data-form=privilege] .field:has(button[data-act=priv-share]) .small')));
  await p.click('form[data-form=privilege] button:has-text("Add")'); await sleep(300);
  console.log('family list:', await p.$$eval('[data-act=edit-privilege] .m', e => e.map(x => x.textContent)));

  // Khayla asks for Movie night with Fateh
  await as('kh');
  await p.click('.starpill'); await sleep(200);
  console.log('kid rows:', await p.$$eval('.rrow', e => e.map(x => x.innerText.replace(/\s+/g, ' ').trim())));
  await p.click('.rrow:has-text("Movie night") button[data-act=ask-reward]'); await sleep(200);
  console.log('ask sheet:', txt(await p.textContent('.sheet h3')), '|', txt(await p.textContent('.sheet .repeat-sum')));
  await p.click('button[data-act=ask-with]:has-text("Fateh")'); await sleep(150);
  console.log('split:', txt(await p.textContent('.sheet .repeat-sum')), '| button:', txt(await p.textContent('form[data-form=ask] button.btn')));
  await p.click('form[data-form=ask] button.btn'); await sleep(500);
  console.log('toast:', await p.textContent('#toast'), '| row:', txt(await p.textContent('.rrow:has-text("Movie night")')));
  console.log('db:', await reqs());

  // Mum sees nothing yet
  await as('mum');
  console.log('mum before yes, request cards:', await p.$$eval('.card.ask', e => e.length));

  // Fateh says yes on Today
  await as('fa');
  console.log('fateh invite:', txt(await p.textContent('.card.ask')));
  await p.click('button[data-act=share-answer][data-v="1"]'); await sleep(500);
  console.log('fateh toast:', await p.textContent('#toast'), '| db:', await reqs());

  // Mum approves the team
  await as('mum');
  console.log('mum card:', txt(await p.textContent('.card.ask')));
  await p.click('button[data-act=decide][data-v="1"]'); await sleep(900);
  const bal = () => p.$$eval('.kidrow .kstars, button[data-act=rewards]', e => e.map(x => x.textContent.trim()));
  console.log('after approve db:', await reqs());
  await p.click('button[data-tab=family]'); await sleep(300);
  console.log('balances:', await p.$$eval('button.pill[data-act=rewards]', e => e.map(x => x.textContent.trim())));

  // Khayla: timed team ask with Fateh, Now; Fateh says no
  await as('kh');
  await p.click('.starpill'); await sleep(200);
  await p.click('.rrow:has-text("Screen time") button[data-act=ask-reward]'); await sleep(200);
  await p.click('button[data-act=ask-with]:has-text("Fateh")'); await sleep(150);
  console.log('timed split:', txt(await p.textContent('.sheet .repeat-sum')));
  await p.click('button[data-act=ask-now]'); await sleep(500);
  await as('fa');
  console.log('fateh timed invite:', txt(await p.textContent('.card.ask')));
  await p.click('button[data-act=share-answer][data-v="0"]'); await sleep(500);
  console.log('called off db:', await reqs());
  await as('kh');
  await p.click('.starpill'); await sleep(200);
  console.log('kid history:', await p.$$eval('.hrow', e => e.slice(0, 3).map(x => x.innerText.replace(/\s+/g, ' ').trim())));

  // Mum undoes Movie night from Khayla's history: both shares come back
  await as('mum');
  await p.click('button[data-tab=family]'); await sleep(200);
  await p.click('button.pill[data-act=rewards]:has-text("Khayla")'); await sleep(200);
  await p.click('.hrow:has-text("Movie night") button[data-act=undo-reward]'); await p.click('.hrow:has-text("Movie night") button[data-act=undo-reward]'); await sleep(900);
  console.log('after undo db:', await reqs());
  await p.click('.sheet button:has-text("Close")'); await sleep(200);
  console.log('balances after undo:', await p.$$eval('button.pill[data-act=rewards]', e => e.map(x => x.textContent.trim())));
  await p.screenshot({ path: 'shot-team.png', fullPage: true });
  console.log('ERRORS:', errs);
  await b.close();
})();
