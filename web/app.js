/* Family app (MVP): tasks + Today, live shopping list, family settings, notifications.
 * Plain JavaScript, no build step. Data lives in Supabase (see supabase/schema.sql).
 */
(function () {
  'use strict';

  var CFG = window.APP_CONFIG || {};
  var APP_NAME = CFG.APP_NAME || 'Family';
  var VERSION = 'mvp-11';
  // "What's new": shown once on each phone after an update (newest first; add one entry per
  // release with VERSION). Each line is for everyone, or only parents ('adult') or kids ('child').
  var NOTES = [
    { v: 'mvp-11', date: '9 Dec 2026', items: [
      { t: 'What&#39;s new: after each update, this card shows what changed. Tap ✕ to close it. See it again any time in Family → What&#39;s new.' },
      { t: 'Stars per job: when you add or edit a task or chore, pick how many stars it&#39;s worth under <b>Stars for kids</b> (Usual, 1, 2, 3, 5 or 10 ★). Only parents can set it.', for: 'adult' },
      { t: 'Some jobs are now worth more stars. Look for the <b>+★</b> on each task and chore to see what it earns.', for: 'child' },
      { t: 'Team rewards: mark a reward <b>Kids can team up</b> (Family → Rewards). Kids can then share the cost: one asks and picks who joins, the others say yes, and you approve once for everyone.', for: 'adult' },
      { t: 'Team up! Rewards marked <b>team</b> can be shared with your brothers and sisters. Tap Ask for it, pick who joins, and you each pay part of the stars. They get a notification to say yes.', for: 'child' },
      { t: 'Tick something off and watch the stars fly! Finish everything for the day for a big surprise.', for: 'child' },
      { t: 'Finished chores fold into one "✓ done" line on Today, so the list gets shorter as you go. Tap it to see them again.' }
    ] }
  ];
  var COLORS = ['#B9A8FF', '#FF8A7A', '#3DCBA8', '#FFC93C', '#7FC8F8', '#F7A8D8', '#A8E06C', '#FFB36B'];
  // Looks each person can pick for their own phone (styles.css has the details).
  // mini = colours for the little preview; bar = the phone's status bar colour.
  var THEMES = [
    { id: 'sunny', name: 'Sunny', bar: '#FFF6E5', mini: ['#FFF6E5', '#FFC93C', '#7B5CF0', '#2B2140'] },
    { id: 'midnight', name: 'Midnight', bar: '#0E0F12', mini: ['#0E0F12', '#2C3038', '#34D399', '#ECEDEF'] },
    { id: 'rose', name: 'Rose', bar: '#FFF5F7', mini: ['#FFF5F7', '#F2B8C8', '#9C5A52', '#4A2432'] },
    { id: 'pixel', name: 'Pixel', bar: '#CDEBFA', mini: ['#CDEBFA', '#6CC24A', '#6B4426', '#1B1B1B'] },
    { id: 'kawaii', name: 'Kawaii', bar: '#FFF0F6', mini: ['#FFF0F6', '#FFB8D6', '#DCC6FF', '#A8E6CF'] }
  ];
  function applyTheme(id) {
    var t = THEMES.filter(function (x) { return x.id === id; })[0] || THEMES[0];
    document.documentElement.setAttribute('data-theme', t.id);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t.bar);
    return t.id;
  }

  if (!window.supabase || !/^https:\/\//.test(CFG.SUPABASE_URL || '') || /CHANGE-ME/.test(CFG.SUPABASE_URL + CFG.SUPABASE_ANON_KEY)) {
    document.getElementById('app').innerHTML = '<div class="screen"><h1>Almost there</h1><p>Open <b>config.js</b> and fill in your Supabase project URL and public key, then upload the folder again.</p>' +
      (!window.supabase ? '<p class="muted">(The Supabase library did not load. Check the internet connection.)</p>' : '') + '</div>';
    return;
  }

  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });

  // ---------- small helpers ----------
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem('fam.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('fam.' + k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } },
    del: function (k) { try { localStorage.removeItem('fam.' + k); } catch (e) { /* ignore */ } }
  };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayStr() { return dateStr(new Date()); }
  function addDays(ymd, n) { var p = ymd.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2] + n); return dateStr(d); }
  function localDateOf(iso) { return iso ? dateStr(new Date(iso)) : null; }
  function fmtTime(t) {
    if (!t) return '';
    var p = t.split(':'); var h = +p[0]; var ap = h >= 12 ? 'PM' : 'AM';
    return ((h % 12) || 12) + ':' + p[1] + ' ' + ap;
  }
  function fmtDay(ymd) {
    var t = todayStr();
    if (ymd === t) return 'Today';
    if (ymd === addDays(t, 1)) return 'Tomorrow';
    if (ymd === addDays(t, -1)) return 'Yesterday';
    var p = ymd.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function fmtDate(ymd) {   // "Mon 30 Nov", never "Tomorrow"
    var p = ymd.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function fmtMonth(ymd) {
    var p = ymd.split('-'); var d = new Date(+p[0], +p[1] - 1, 1);
    return d.toLocaleDateString('en-GB', p[0] === todayStr().slice(0, 4) ? { month: 'long' } : { month: 'long', year: 'numeric' });
  }

  // ---------- reminders: "remind me" choices, stored only as remind_at ----------
  // Value = minutes before the task's time. Tasks with no time use 9:00 AM on the day.
  var REMIND_OPTS = [['none', 'No reminder'], ['0', 'At the time'], ['60', '1 hour before'], ['1440', '1 day before'], ['10080', '1 week before']];
  var REMIND_TIME_IF_NONE = '09:00';
  // The day and time are the household's (its time zone), not the phone's: a phone set to
  // another time zone, or travelling, still reminds at the family's 3:00 PM.
  function remindBase(dueOn, time) {
    var ymd = (dueOn || todayStr()).split('-').map(Number), hm = (time || REMIND_TIME_IF_NONE).slice(0, 5).split(':').map(Number);
    var wall = Date.UTC(ymd[0], ymd[1] - 1, ymd[2], hm[0], hm[1]);
    var tz = S.hh && S.hh.timezone;
    if (!tz) return new Date(wall + new Date(wall).getTimezoneOffset() * 60000);   // no household yet: the phone's time
    var at = wall;
    for (var i = 0; i < 2; i++) at = wall - tzOffset(tz, at);   // twice, in case the offset changes around that moment
    return new Date(at);
  }
  // how far ahead of UTC time zone tz is at instant ms, in milliseconds
  function tzOffset(tz, ms) {
    try {
      var p = {};
      new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
        .formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
    } catch (e) { return -new Date(ms).getTimezoneOffset() * 60000; }
  }
  function remindChoice(x) {
    if (!x.remind_at) return 'none';
    var diff = String(Math.round((remindBase(x.due_on, x.due_time) - new Date(x.remind_at)) / 60000));
    for (var i = 0; i < REMIND_OPTS.length; i++) if (REMIND_OPTS[i][0] === diff) return diff;
    return 'keep';                                  // a time the app didn't make: leave it alone
  }
  function remindLabel(x) {
    var c = remindChoice(x);
    for (var i = 1; i < REMIND_OPTS.length; i++) if (REMIND_OPTS[i][0] === c) return REMIND_OPTS[i][1].toLowerCase();
    return 'reminder set';
  }
  // Turns the chosen option into a remind_at value. Returns undefined if the time has already passed.
  function remindAtFor(choice, dueOn, time, old) {
    if (choice === 'none') return null;
    if (choice === 'keep') return old || null;
    var at = new Date(remindBase(dueOn, time).getTime() - Number(choice) * 60000);
    if (old && new Date(old).getTime() === at.getTime()) return old;  // unchanged
    if (at.getTime() < Date.now() - 60000) return undefined;
    return at.toISOString();
  }
  function reminderField(choice, auto) {
    var opts = REMIND_OPTS.slice();
    if (choice === 'keep') opts.push(['keep', 'Keep the current reminder']);
    return '<label class="field">Remind me<select name="remind"' + (auto ? ' data-auto="1"' : '') + '>' + opts.map(function (o) {
      return '<option value="' + o[0] + '"' + (o[0] === choice ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('') + '</select></label><p class="muted small hint">No time set? The reminder comes at 9:00 AM.</p>';
  }

  function initial(name) { return esc((name || '?').trim().charAt(0).toUpperCase()); }
  function isNetErr(err) {
    return !navigator.onLine || (err && !err.code && /fetch|network|load failed|timed out/i.test(err.message || ''));
  }

  // ---------- state ----------
  var S = {
    session: null,
    view: 'loading',           // loading | auth | onboard | main
    authStep: LS.get('authStep', 'start'), // start | email | code | join
    authEmail: LS.get('authEmail', ''),
    busy: false,
    tab: LS.get('tab', 'today'),
    hh: null, me: null, members: [], tasks: [], items: [], chores: [], choreDone: [], shops: [],
    privileges: [], requests: [], bonus: [], starEvents: [], stars: {},   // stars: kid id -> {earned, bonus, spent, balance}
    goal: LS.get('goal', null),  // this phone's kid: the reward they're saving for
    upTab: LS.get('upTab', 'reminders'), // Upcoming tab: 'reminders' | 'tasks'
    addShop: LS.get('addShop', null), // which shop the Shopping add box files new items under (null = any shop)
    choresFor: null,           // whose timetable the Chores tab shows
    weekOffset: 0,             // Chores tab: 0 = the 7 days around today, -1 = a week back, 1 = a week ahead
    forWho: null,              // quick-add assignee (null = anyone)
    showEarlier: false,
    showDoneChores: false,     // Today: finished chores folded away until tapped
    justDone: {},              // chore ids ticked a moment ago (fold after the tick shows)
    dragging: false,           // Shopping: a parent is moving a shop card (renders wait until they let go)
    sheet: null,
    outbox: LS.get('outbox', []),
    online: navigator.onLine,
    channel: null,
    pushState: 'unknown'
  };

  function memberById(id) { for (var i = 0; i < S.members.length; i++) if (S.members[i].id === id) return S.members[i]; return null; }
  function isAdult() { return S.me && S.me.role === 'adult'; }
  function list(table) {
    return table === 'tasks' ? S.tasks : table === 'chores' ? S.chores : table === 'chore_done' ? S.choreDone
      : table === 'shops' ? S.shops : table === 'privileges' ? S.privileges : table === 'star_requests' ? S.requests
        : table === 'star_bonus' ? S.bonus : table === 'star_events' ? S.starEvents : S.items;
  }

  function saveCache() {
    if (!S.session || !S.hh) return;
    LS.set('cache', { uid: S.session.user.id, hh: S.hh, me: S.me, members: S.members, tasks: S.tasks, items: S.items, chores: S.chores, choreDone: S.choreDone, shops: S.shops,
      privileges: S.privileges, requests: S.requests, bonus: S.bonus, starEvents: S.starEvents, stars: S.stars });
  }

  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg; el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 3200);
  }

  // ---------- offline-first writes (queue, apply locally, sync) ----------
  function applyLocal(op) {
    var arr = list(op.table);
    var i, row = null;
    for (i = 0; i < arr.length; i++) if (arr[i].id === op.id) { row = arr[i]; break; }
    var nowIso = new Date().toISOString();
    if (op.kind === 'insert' && !row) {
      row = Object.assign({ created_at: nowIso, created_by: S.me && S.me.id }, op.row);
      if (op.table === 'tasks' && row.status === 'done') { row.done_at = nowIso; row.done_by = S.me && S.me.id; }
      if (op.table === 'chore_done') {
        row.done = row.done !== false;
        row.done_at = row.done ? nowIso : null; row.done_by = row.done ? S.me && S.me.id : null;
        if (row.claimed_by) row.claimed_by = S.me && S.me.id;   // grabbing is always for yourself
        row.confirmed_by = row.done && isAdult() ? S.me.id : null;
      }
      arr.push(row);
    } else if (op.kind === 'update' && row) {
      if (op.table === 'tasks' && op.patch.status && op.patch.status !== row.status) {
        row.done_at = op.patch.status === 'done' ? nowIso : null;
        row.done_by = op.patch.status === 'done' ? S.me && S.me.id : null;
      }
      if (op.table === 'shopping_items' && 'checked' in op.patch && op.patch.checked !== row.checked) {
        row.checked_at = op.patch.checked ? nowIso : null;
        row.checked_by = op.patch.checked ? S.me && S.me.id : null;
      }
      if (op.table === 'chore_done' && 'done' in op.patch && op.patch.done !== row.done) {
        row.done_at = op.patch.done ? nowIso : null;
        row.done_by = op.patch.done ? S.me && S.me.id : null;
        row.confirmed_by = op.patch.done && isAdult() ? S.me.id : null;   // a parent's tick counts as checked
      }
      Object.assign(row, op.patch);
    } else if (op.kind === 'delete' && row) {
      arr.splice(i, 1);
    }
  }

  function queue(op) {
    S.outbox.push(op);
    LS.set('outbox', S.outbox);
    applyLocal(op);
    saveCache();
    render();
    flush();
  }

  // Several changes at once (e.g. ticking off a whole shop), with one redraw.
  function queueMany(ops) {
    if (!ops.length) return;
    ops.forEach(function (op) { S.outbox.push(op); applyLocal(op); });
    LS.set('outbox', S.outbox);
    saveCache();
    render();
    flush();
  }

  var flushing = false;
  function flush() {
    if (flushing || !S.outbox.length || !S.session) return Promise.resolve();
    flushing = true;
    var hadError = false, reload = false;
    function next() {
      if (!S.outbox.length) return Promise.resolve();
      var op = S.outbox[0];
      var q = sb.from(op.table);
      var p = op.kind === 'insert' ? q.insert(op.row)
        : op.kind === 'update' ? q.update(op.patch).eq('id', op.id)
          : q.delete().eq('id', op.id);
      return p.then(function (res) {
        if (res.error) {
          if (isNetErr(res.error)) throw res.error;               // still offline: keep the queue
          if (!(op.kind === 'insert' && res.error.code === '23505')) { // 23505 = already saved earlier
            hadError = true;
            toast('Could not save a change: ' + res.error.message);
          } else if (op.table === 'chore_done') reload = true;     // someone else ticked it first: fetch their row
        }
        S.outbox.shift();
        LS.set('outbox', S.outbox);
        return next();
      });
    }
    return next().catch(function () { /* offline: try again later */ }).then(function () {
      flushing = false;
      if (hadError || reload) return loadData();
      render();
    });
  }

  // ---------- loading data ----------
  function loadData() {
    if (!S.session) return Promise.resolve();
    var uid = S.session.user.id;
    return sb.from('members').select('*').eq('user_id', uid).then(function (r) {
      if (r.error) throw r.error;
      if (!r.data.length) { S.view = 'onboard'; S.hh = null; render(); return; }
      var pick = r.data[0];
      var hhId = pick.household_id;
      var since = new Date(Date.now() - 60 * 864e5).toISOString();
      return Promise.all([
        sb.from('households').select('*').eq('id', hhId).single(),
        sb.from('members').select('*').eq('household_id', hhId).order('created_at'),
        sb.from('tasks').select('*').eq('household_id', hhId).or('status.eq.open,done_at.gte.' + since).order('created_at'),
        sb.from('shopping_items').select('*').eq('household_id', hhId).order('created_at'),
        sb.from('chores').select('*').eq('household_id', hhId).order('created_at'),
        sb.from('chore_done').select('*').eq('household_id', hhId).gte('on_date', addDays(todayStr(), -60)),
        sb.from('shops').select('*').eq('household_id', hhId).order('created_at'),
        sb.from('privileges').select('*').eq('household_id', hhId).order('stars'),
        sb.from('star_requests').select('*').eq('household_id', hhId).or('status.in.(pending,invited),created_at.gte.' + since).order('created_at'),
        sb.from('star_bonus').select('*').eq('household_id', hhId).gte('created_at', since).order('created_at'),
        sb.from('star_events').select('*').eq('household_id', hhId).gte('created_at', since).order('created_at'),
        sb.rpc('star_totals', { p_household: hhId })
      ]).then(function (res) {
        for (var i = 0; i < res.length; i++) if (res[i].error) throw res[i].error;
        S.hh = res[0].data; S.members = res[1].data; S.tasks = res[2].data; S.items = res[3].data;
        S.chores = res[4].data; S.choreDone = res[5].data; S.shops = res[6].data;
        S.privileges = res[7].data; S.requests = res[8].data; S.bonus = res[9].data; S.starEvents = res[10].data;
        setStars(res[11].data);
        S.me = memberById(pick.id) || pick;
        S.outbox.forEach(applyLocal);                         // keep unsynced changes visible
        S.view = 'main';
        saveCache();
        subscribe();
        render();
      });
    }).catch(function (err) {
      var c = LS.get('cache', null);
      if (c && c.uid === uid) {
        S.hh = c.hh; S.me = c.me; S.members = c.members; S.tasks = c.tasks; S.items = c.items;
        S.chores = c.chores || []; S.choreDone = c.choreDone || []; S.shops = c.shops || [];
        S.privileges = c.privileges || []; S.requests = c.requests || []; S.bonus = c.bonus || []; S.starEvents = c.starEvents || []; S.stars = c.stars || {};
        S.view = 'main';
        render();
        if (!isNetErr(err)) toast('Could not refresh: ' + err.message);
      } else if (isNetErr(err)) {
        S.view = 'main'; S.hh = null;
        document.getElementById('app').innerHTML = '<div class="screen"><h1>You are offline</h1><p>Connect once to load your family\'s lists. After that they work offline too.</p></div>';
      } else {
        toast('Something went wrong: ' + err.message);
      }
    });
  }

  function subscribe() {
    if (S.channel || !S.hh) return;
    var f = 'household_id=eq.' + S.hh.id;
    S.channel = sb.channel('hh-' + S.hh.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks', filter: f }, function (p) { onChange('tasks', p); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_items', filter: f }, function (p) { onChange('shopping_items', p); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: f }, function (p) { onChange('members', p); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chores', filter: f }, function (p) { onChange('chores', p); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chore_done', filter: f }, function (p) { onChange('chore_done', p); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shops', filter: f }, function (p) { onChange('shops', p); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'privileges', filter: f }, function (p) { onChange('privileges', p); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'star_requests', filter: f }, function (p) { onChange('star_requests', p); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'star_bonus', filter: f }, function (p) { onChange('star_bonus', p); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'star_events', filter: f }, function (p) { onChange('star_events', p); })
      .subscribe();
  }

  function onChange(table, p) {
    var arr = table === 'members' ? S.members : list(table);
    var id = (p.new && p.new.id) || (p.old && p.old.id);
    var i, idx = -1;
    for (i = 0; i < arr.length; i++) if (arr[i].id === id) { idx = i; break; }
    if (p.eventType === 'DELETE') {
      if (idx >= 0) arr.splice(idx, 1);
      if (table === 'members' && S.me && id === S.me.id) { toast('You were removed from this household.'); signOut(); return; }
      if (table === 'members') S.chores = S.chores.filter(function (c) { return c.member_id !== id; });   // their chores went with them
      if (table === 'chores') S.choreDone = S.choreDone.filter(function (d) { return d.chore_id !== id; });
      if (table === 'shops') forgetShop(id);
    } else if (idx >= 0) arr[idx] = p.new; else arr.push(p.new);
    if (table === 'members' && S.me && id === S.me.id && p.new) S.me = p.new;
    // re-apply any of my unsynced changes to this row, so they don't flicker back
    S.outbox.forEach(function (op) { if (op.id === id && op.table === table) applyLocal(op); });
    if (/^star_/.test(table)) refreshStars();
    saveCache();
    render();
  }

  // ---------- stars: totals come from the server (they cover all time, not just what's loaded) ----------
  function setStars(rows) {
    S.stars = {};
    (rows || []).forEach(function (r) { S.stars[r.member_id] = r; });
  }
  var starTimer = null;
  function refreshStars() {                 // a burst of changes -> one fetch
    clearTimeout(starTimer);
    starTimer = setTimeout(function () {
      if (!S.hh || !S.online) return;
      sb.rpc('star_totals', { p_household: S.hh.id }).then(function (r) {
        if (r.error) return;
        setStars(r.data); saveCache(); render();
      });
    }, 400);
  }
  // fetch the reward requests again after asking / answering (realtime also brings them)
  function refreshRequests() {
    if (!S.hh) return Promise.resolve();
    var since = new Date(Date.now() - 60 * 864e5).toISOString();
    return sb.from('star_requests').select('*').eq('household_id', S.hh.id).or('status.in.(pending,invited),created_at.gte.' + since).order('created_at')
      .then(function (r) { if (!r.error) { S.requests = r.data; saveCache(); render(); } refreshStars(); });
  }

  // ---------- auth ----------
  // Stop this device getting notifications: remove its saved subscription from the
  // database (while still signed in, so the delete is allowed) and unsubscribe locally.
  function forgetPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return Promise.resolve();
    return navigator.serviceWorker.getRegistration().then(function (reg) {
      return reg ? reg.pushManager.getSubscription() : null;
    }).then(function (s) {
      if (!s) return;
      var drop = S.session
        ? sb.from('push_subscriptions').delete().eq('endpoint', s.endpoint).then(function () {}, function () {})
        : Promise.resolve();
      return drop.then(function () { return s.unsubscribe(); });
    }).catch(function () { /* best effort */ }).then(function () {
      S.pushState = 'off'; LS.del('push');
    });
  }

  function signOut() {
    if (S.channel) { sb.removeChannel(S.channel); S.channel = null; }
    LS.del('cache'); LS.del('outbox'); S.outbox = [];
    S.hh = null; S.me = null; S.members = []; S.tasks = []; S.items = []; S.chores = []; S.choreDone = []; S.shops = []; S.choresFor = null;
    setAuthStep('start');
    return forgetPush().then(function () {
      return sb.auth.signOut().catch(function () {});
    }).then(function () { S.session = null; S.view = 'auth'; render(); });
  }
  function setAuthStep(step) { S.authStep = step; LS.set('authStep', step); }

  // ---------- derived data for Today ----------
  function todayModel() {
    var t = todayStr();
    var mine = [], grabs = [], earlier = [], later = [], reminders = [], soon = 0;
    S.tasks.forEach(function (x) {
      if (x.is_reminder) {                       // reminders: today's show on Today, past ones drop off
        if (x.due_on === t) reminders.push(x); else if (x.due_on > t) soon++;
        return;
      }
      var doneToday = x.status === 'done' && localDateOf(x.done_at) === t;
      if (x.status === 'open') {
        if (x.due_on && x.due_on < t) earlier.push(x);
        else if (x.due_on && x.due_on > t) later.push(x);
        else if (x.assignee_id) mine.push(x);
        else grabs.push(x);
      } else if (doneToday && (!x.due_on || x.due_on <= t)) {
        mine.push(x);
      }
    });
    function byTime(a, b) {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
      return (a.due_time || '99').localeCompare(b.due_time || '99') || a.created_at.localeCompare(b.created_at);
    }
    mine.sort(byTime); grabs.sort(byTime); reminders.sort(byTime);
    earlier.sort(function (a, b) { return a.due_on.localeCompare(b.due_on); });
    later.sort(function (a, b) { return a.due_on.localeCompare(b.due_on) || (a.due_time || '').localeCompare(b.due_time || ''); });
    // my chores for today (weekly, monthly when due, and up-for-grabs ones I grabbed)
    var chores = S.me ? choresFor(S.me.id).filter(function (c) { return dueToday(c, t); }).concat(grabbedBy(S.me.id, t)) : [];
    var grabChores = choresFor(ANYONE).filter(function (c) {
      var tk = choreTick(c, t);
      return dueToday(c, t) && !(tk && (tk.done || tk.claimed_by));
    });
    var done = mine.filter(function (x) { return x.status === 'done'; }).length +
      chores.filter(function (c) { return isChoreDone(c, t); }).length;
    return { mine: mine, grabs: grabs, grabChores: grabChores, earlier: earlier, later: later, reminders: reminders, soon: later.length + soon, chores: chores, done: done, total: mine.length + chores.length };
  }

  function streak() {
    var days = {};
    S.tasks.forEach(function (x) { if (x.status === 'done' && x.done_at) days[localDateOf(x.done_at)] = true; });
    var d = todayStr();
    if (!days[d]) d = addDays(d, -1);
    var n = 0;
    while (days[d]) { n++; d = addDays(d, -1); }
    return n;
  }

  // ---------- views ----------
  function starSvg() {
    return '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l3 6.5 7 .9-5.2 4.8 1.4 7L12 17.8 5.8 21.2l1.4-7L2 9.4l7-.9z"/></svg>';
  }
  function ring(done, total) {
    var r = 26, c = 2 * Math.PI * r, f = total ? done / total : 0;
    return '<svg class="ring" width="64" height="64" viewBox="0 0 64 64" aria-label="' + done + ' of ' + total + ' done">' +
      '<circle class="track" cx="32" cy="32" r="' + r + '" fill="none" stroke-width="8"/>' +
      (f > 0 ? '<circle class="fill" cx="32" cy="32" r="' + r + '" fill="none" stroke-width="8" stroke-linecap="round" stroke-dasharray="' +
        (c * f).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 32 32)"/>' : '') +
      '<text x="32" y="38" text-anchor="middle" font-size="17" font-weight="700">' + done + '/' + total + '</text></svg>';
  }
  function avatar(m) {
    if (!m) return '<div class="av anyone" aria-hidden="true">?</div>';
    return '<div class="av" style="background:' + esc(m.avatar_color) + '" aria-hidden="true">' + initial(m.display_name) + '</div>';
  }

  // detail = true on the Upcoming tab: also say when the reminder comes
  function taskMeta(x, detail) {
    var bits = [];
    if (x.status === 'done') {
      var by = memberById(x.done_by);
      bits.push(by && by.id !== x.assignee_id ? 'Done by ' + esc(by.display_name) : 'Done!');
    } else {
      var who = memberById(x.assignee_id);
      if (who) bits.push(esc(who.display_name));
      var others = groupOf(S.tasks, x).filter(function (c) { return c !== x; }).map(function (c) {
        var m = memberById(c.assignee_id); return m ? esc(m.display_name) + (c.status === 'done' ? ' ✓' : '') : null;
      }).filter(function (v) { return v; });
      if (others.length) bits.push('with ' + others.join(', '));
      if (!x.is_reminder && ((isKid() && x.assignee_id === S.me.id) || (isAdult() && x.stars && (!who || who.role === 'child')))) bits.push(starTag(taskStars(x)));
      if (x.due_on && x.due_on !== todayStr()) bits.push(fmtDay(x.due_on));
      if (detail) {
        if (x.due_time) bits.push(fmtTime(x.due_time));
        if (x.remind_at) bits.push('🔔 ' + remindLabel(x));
      } else if (x.due_time) bits.push(fmtTime(x.due_time) + (x.remind_at ? ' 🔔' : ''));
      else if (x.remind_at) bits.push('🔔');
    }
    return bits.join(' · ');
  }

  function taskCard(x, calm, detail) {
    var done = x.status === 'done';
    return '<div class="card' + (done ? ' done' : '') + (calm ? ' calm' : '') + '">' +
      avatar(memberById(x.assignee_id)) +
      '<div class="body" data-act="edit-task" data-id="' + x.id + '"><div class="t">' + esc(x.title) + '</div>' +
      '<div class="m">' + (taskMeta(x, detail) || '&nbsp;') + '</div></div>' +
      '<button class="chk' + (done ? ' on' : '') + '" data-act="toggle-task" data-id="' + x.id + '" aria-label="' + (done ? 'Mark not done' : 'Mark done') + '">' + (done ? '&#10003;' : '') + '</button></div>';
  }
  // a reminder: something happening, nothing to tick
  function reminderCard(x, detail) {
    var bits = [];
    if (x.due_on !== todayStr()) bits.push(fmtDay(x.due_on));
    if (x.due_time) bits.push(fmtTime(x.due_time));
    if (detail && x.remind_at) bits.push('🔔 ' + remindLabel(x));
    return '<div class="card reminder"><div class="av bell" aria-hidden="true">🔔</div>' +
      '<div class="body" data-act="edit-task" data-id="' + x.id + '"><div class="t">' + esc(x.title) + '</div>' +
      '<div class="m">' + (bits.join(' · ') || 'Today') + '</div></div></div>';
  }
  function grabCard(x) {
    return '<div class="card grab"><div class="body" data-act="edit-task" data-id="' + x.id + '"><div class="t">' + esc(x.title) + '</div>' +
      '<div class="m">Up for grabs' + (x.due_time ? ' · ' + fmtTime(x.due_time) : '') + (isKid() || x.stars ? ' · ' + starTag(taskStars(x, true)) : '') + '</div></div>' +
      '<button class="btn" data-act="grab" data-id="' + x.id + '">Grab it</button></div>';
  }

  function greeting() {
    var h = new Date().getHours();
    var part = h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening';
    return part + ', ' + esc(S.me ? S.me.display_name : 'team') + '!';
  }

  function viewToday() {
    var m = todayModel();
    var n = streak();
    var head, sub;
    if (!m.total) { head = 'A clear day'; sub = m.grabs.length ? 'Grab something below, or add a task.' : 'Nothing due. Add a task below.'; }
    else if (m.done === m.total) { head = 'Perfect day!'; sub = isKid() ? 'Everything done. Your bonus star comes after midnight.' : 'Everything done. Brilliant teamwork.'; }
    else if (m.total - m.done === 1) { head = 'Nearly a perfect day!'; sub = '1 to go. You can do it.'; }
    else if (m.done === 0) { head = "Let's get going"; sub = m.total + ' things today.'; }
    else { head = 'Nice, keep going'; sub = (m.total - m.done) + ' to go.'; }

    var h = '<div class="head"><h1>' + greeting() + '</h1>' +
      '<div class="headbtns">' + (n ? '<span class="pill">' + starSvg() + n + ' day streak</span>' : '') + (isKid() ? starPill(S.me.id) : '') + '</div></div>';
    h += '<div class="card progress">' + ring(m.done, m.total) + '<div><div class="head2">' + head + '</div><div class="sub2">' + sub + '</div></div></div>';
    h += inviteCards() + goalCard() + askCards() + inUseCards() + checkCards();

    if (m.reminders.length) {
      h += '<h2>Happening today</h2><div class="stack">' + m.reminders.map(function (x) { return reminderCard(x); }).join('') + '</div>';
    }
    // order (owner's call): Happening today, Tasks today, Chores today, Kids' chores today
    if (m.mine.length || !m.chores.length) {
      h += '<h2>Tasks today</h2><div class="stack">' +
        (m.mine.length ? m.mine.map(function (x) { return taskCard(x); }).join('') : '<div class="empty">Nothing assigned for today.</div>') + '</div>';
    }
    if (m.chores.length) {
      var td = todayStr();
      // finished chores fold into one "✓ N done" line so a long list shrinks as the day goes (owner, 9 Dec 2026)
      var folded = function (c) { return isChoreDone(c, td) && !S.justDone[c.id]; };
      var openC = m.chores.filter(function (c) { return !folded(c); });
      var doneC = m.chores.filter(folded);
      h += '<h2>Chores today</h2><div class="stack">' + openC.map(function (c) { return choreCard(c, td); }).join('');
      if (doneC.length) {
        h += '<button class="link donefold" data-act="toggle-done-chores" aria-expanded="' + !!S.showDoneChores + '">&#10003; ' + doneC.length + ' done ' + (S.showDoneChores ? '▴' : '▾') + '</button>';
        if (S.showDoneChores) h += doneC.map(function (c) { return choreCard(c, td); }).join('');
      }
      h += '</div>';
    }
    h += kidsChoresCard();
    if (m.grabs.length || m.grabChores.length) {
      h += '<h2>Up for grabs</h2><div class="stack">' + m.grabs.map(grabCard).join('') + m.grabChores.map(grabChoreCard).join('') + '</div>';
    }
    if (m.earlier.length) {
      h += '<button class="link" data-act="toggle-earlier">Earlier (' + m.earlier.length + ') ' + (S.showEarlier ? '▴' : '▾') + '</button>';
      if (S.showEarlier) h += '<div class="stack">' + m.earlier.map(function (x) { return taskCard(x, true); }).join('') + '</div>';
    }
    if (m.soon) {
      h += '<button class="link" data-act="tab" data-tab="upcoming">Coming up (' + m.soon + ') →</button>';
    }
    return h;
  }

  // ---------- stars and privileges ----------
  function isKid() { return !!(S.me && S.me.role === 'child'); }
  function kidsList() { return S.members.filter(function (m) { return m.role === 'child'; }); }
  function starsOf(id) { var t = S.stars[id]; return t ? t.balance : 0; }
  function privilegeById(id) { for (var i = 0; i < S.privileges.length; i++) if (S.privileges[i].id === id) return S.privileges[i]; return null; }
  function privilegesSorted() { return S.privileges.slice().sort(function (a, b) { return a.stars - b.stars || a.title.localeCompare(b.title); }); }
  function starTag(n) { return '<span class="earn">+' + n + ' ★</span>'; }
  // what a job is worth: the value a parent set, else 1 (2 for an up-for-grabs job)
  function taskStars(x, grab) { return x.stars || (grab || x.grabbed ? 2 : 1); }
  function choreStars(c) { return c.stars || (c.member_id ? 1 : 2); }
  // parents only: how many stars a job is worth ("Usual" = 1, or 2 when up for grabs)
  var STAR_CHOICES = [[1, '1'], [2, '2'], [3, '3'], [5, '5'], [10, '10']];
  function starsField(cur) {
    function pill(v, label) {
      var on = String(v) === String(cur || '');
      return '<button type="button" class="pill' + (on ? ' sel' : ' white') + '" data-act="pick-stars" data-v="' + v + '" aria-pressed="' + on + '">' + label + '</button>';
    }
    return '<div class="field">Stars for kids<div class="pills wrap">' + pill('', 'Usual') +
      STAR_CHOICES.map(function (o) { return pill(o[0], o[1] + ' ★'); }).join('') + '</div>' +
      '<span class="muted small">' + (cur ? 'A kid earns ' + cur + ' ★ for doing it. Only parents can change this.'
        : 'Usual: 1 ★, or 2 ★ when it&#39;s up for grabs. Only parents can change this.') + '</span></div>';
  }
  // ---- timed rewards (say 1 hour of screen time) ----
  var LENGTHS = [['', 'Not timed'], ['15', '15 min'], ['30', '30 min'], ['45', '45 min'], ['60', '1 hour'], ['90', '1½ hours'], ['120', '2 hours'], ['180', '3 hours']];
  function lengthText(min) {
    if (!min) return '';
    if (min < 60) return min + ' min';
    var h = min / 60;
    return (h === 1 ? '1 hour' : (h % 1 === 0.5 ? Math.floor(h) + '½' : h % 1 ? h.toFixed(1) : h) + ' hours');
  }
  function hhTz() { return (S.hh && S.hh.timezone) || undefined; }
  function clockOf(ms) {   // "4:00 PM" in the household's time zone
    try { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: hhTz() }); }
    catch (e) { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
  }
  function dayOf(ms) {     // "2026-12-07" in the household's time zone
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: hhTz(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
    catch (e) { return localDateOf(new Date(ms).toISOString()); }
  }
  function slotText(startMs, minutes) {
    var d = dayOf(startMs);
    return (d === todayStr() ? '' : fmtDay(d) + ', ') + clockOf(startMs) + ' – ' + clockOf(startMs + minutes * 60000);
  }
  function rewardSlot(r) { return r.starts_at && r.minutes ? slotText(new Date(r.starts_at).getTime(), r.minutes) : ''; }
  // approved timed rewards from now until the end of today (and those that finished in the last hour)
  function rewardsInUse() {
    var now = Date.now(), t = todayStr(), seenTeam = {};
    return S.requests.filter(function (r) {
      if (r.status !== 'approved' || !r.starts_at || !r.minutes) return false;
      if (isKid() && r.member_id !== S.me.id) return false;
      if (!isKid() && r.group_id) { if (seenTeam[r.group_id]) return false; seenTeam[r.group_id] = true; }
      var st = new Date(r.starts_at).getTime(), en = st + r.minutes * 60000;
      return en > now - 3600000 && dayOf(st) <= t;
    }).sort(function (a, b) { return a.starts_at.localeCompare(b.starts_at); });
  }
  function inUseCards() {
    if (!isKid() && !isAdult()) return '';
    var list = rewardsInUse();
    if (!list.length) return '';
    var now = Date.now();
    return '<h2>Rewards in use</h2><div class="stack">' + list.map(function (r) {
      var kid = memberById(r.member_id), st = new Date(r.starts_at).getTime(), en = st + r.minutes * 60000;
      var state = now < st ? 'Starts ' + clockOf(st) : now < en ? 'Now · ' + Math.max(1, Math.ceil((en - now) / 60000)) + ' min left' : 'Finished ' + clockOf(en);
      var cls = now < st ? '' : now < en ? ' live' : ' calm';
      return '<div class="card inuse' + cls + '">' + avatar(kid) + '<div class="body"><div class="t">' + esc(r.title) + '</div>' +
        '<div class="m">' + (isKid() ? (r.group_id ? 'With ' + esc(names(teamOf(r).filter(function (x) { return x.member_id !== S.me.id; }).map(function (x) { return x.member_id; }))) + ' · ' : '')
          : esc(r.group_id ? teamText(r) : kid ? kid.display_name : '') + ' · ') + slotText(st, r.minutes) + '</div></div>' +
        '<span class="usestate">' + state + '</span></div>';
    }).join('') + '</div>';
  }
  // a kid's tick on a "parent checks this" chore that no parent has confirmed yet
  function waitingCheck(c, ymd) { var tk = choreTick(c, ymd); return !!(c.needs_check && tk && tk.done && !tk.confirmed_by); }
  function pendingAsks() { return S.requests.filter(function (r) { return r.status === 'pending'; }); }
  function pendingChecks() {
    var from = addDays(todayStr(), -7);
    return S.choreDone.filter(function (d) {
      var c = choreById(d.chore_id);
      return c && c.needs_check && d.done && !d.confirmed_by && d.on_date >= from;
    }).sort(function (a, b) { return a.on_date.localeCompare(b.on_date); });
  }
  function starPill(id) {
    return '<button class="pill starpill" data-act="rewards" data-id="' + id + '" aria-label="' + starsOf(id) + ' stars. Open rewards">★ ' + starsOf(id) + '</button>';
  }
  function askSummary(pv, day, time) {
    if (!day || !time) return 'Pick a day and a start time';
    return slotText(remindBase(day, time).getTime(), pv.minutes);
  }
  function nextQuarter() {   // the next quarter hour, as "HH:MM" on the household clock
    var ms = Math.ceil(Date.now() / 900000) * 900000;
    return clockOf24(ms);
  }
  function clockOf24(ms) {
    try { return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: hhTz() }); }
    catch (e) { var d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  }
  function sendAsk(id, startsAt, withIds) {
    if (!S.online) { toast('You need to be online to ask.'); return; }
    var args = { p_privilege: id };
    if (startsAt) args.p_starts_at = startsAt;
    if (withIds && withIds.length) args.p_with = withIds;
    sb.rpc('ask_reward', args).then(function (r) {
      if (r.error) { toast(r.error.message); render(); return; }
      S.sheet = S.sheet && S.sheet.type === 'ask' ? { type: 'rewards', member: S.me.id } : S.sheet;
      toast(withIds && withIds.length ? 'Asked! Waiting for ' + names(withIds) + ' to say yes.' : 'Asked! A parent will see it.');
      refreshRequests();
    });
  }
  // ---- team rewards: kids share the cost (one star_requests row each, joined by group_id) ----
  function canTeam(pv) { return !!(pv && pv.shareable && kidsList().length > 1); }
  function splitOf(stars, n) { var each = Math.floor(stars / n); return { mine: stars - each * (n - 1), each: each }; }
  function names(ids) {
    var list = ids.map(function (id) { var m = memberById(id); return m ? m.display_name : 'someone'; });
    return list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list.join('');
  }
  function teamOf(r) { return r.group_id ? S.requests.filter(function (x) { return x.group_id === r.group_id; }) : [r]; }
  function teamText(r) { return names(teamOf(r).map(function (x) { return x.member_id; })); }
  // kids: someone asked you to team up
  function inviteCards() {
    if (!isKid()) return '';
    var mine = S.requests.filter(function (r) { return r.status === 'invited' && r.member_id === S.me.id; });
    if (!mine.length) return '';
    var bal = starsOf(S.me.id);
    return '<h2>Team up?</h2><div class="stack">' + mine.map(function (r) {
      var others = teamOf(r).filter(function (x) { return x.member_id !== S.me.id; }).map(function (x) { return x.member_id; });
      var short = bal < r.stars;
      return '<div class="card block ask"><div class="askline">' + avatar(memberById(others[0])) + '<div><b>' + esc(names(others)) + '</b> ' +
        (others.length > 1 ? 'want' : 'wants') + ' to team up for <b>' + esc(r.title) + '</b>' +
        '<div class="m">' + (r.starts_at ? '<b>' + rewardSlot(r) + '</b> · ' : '') + 'Your share: ' + r.stars + ' ★ · you have ' + bal + (short ? ' (not enough yet)' : '') + '</div></div></div>' +
        '<div class="row"><button class="btn" data-act="share-answer" data-id="' + r.id + '" data-v="1"' + (short ? ' disabled' : '') + '>Yes, chip in</button>' +
        '<button class="btn white" data-act="share-answer" data-id="' + r.id + '" data-v="0">No thanks</button></div></div>';
    }).join('') + '</div>';
  }

  // the kid's savings goal (pinned on this phone)
  function goalCard() {
    var g = isKid() && S.goal && privilegeById(S.goal);
    if (!g) return '';
    var bal = starsOf(S.me.id), pct = Math.min(100, Math.round(100 * bal / g.stars));
    return '<button class="card goal" data-act="rewards" data-id="' + S.me.id + '"><span class="kbody"><span class="m">Saving for</span>' +
      '<span class="kname">' + esc(g.title) + '</span><span class="m">' + Math.min(bal, g.stars) + ' of ' + g.stars + ' ★ · ' +
      (bal >= g.stars ? 'you can ask for it now!' : (g.stars - bal) + ' to go') + '</span>' +
      '<span class="bar-track thin"><span class="bar-fill" style="width:' + pct + '%"></span></span></span><span class="kgo" aria-hidden="true">›</span></button>';
  }
  // parents: kids asking for a reward
  function askCards() {
    if (!isAdult()) return '';
    var seenTeam = {};
    var asks = pendingAsks().filter(function (r) {
      if (!r.group_id) return true;
      if (seenTeam[r.group_id] || teamOf(r).some(function (x) { return x.status === 'invited'; })) return false;
      return (seenTeam[r.group_id] = true);
    });
    if (!asks.length) return '';
    return '<h2>Reward requests</h2><div class="stack">' + asks.map(function (r) {
      if (r.group_id) {
        var team = teamOf(r).filter(function (x) { return x.status === 'pending'; });
        var tshort = team.some(function (x) { return starsOf(x.member_id) < x.stars; });
        var total = team.reduce(function (n, x) { return n + x.stars; }, 0);
        return '<div class="card block ask"><div class="askline">' + avatar(memberById(r.member_id)) + '<div><b>' + esc(teamText(r)) + '</b> team up for <b>' + esc(r.title) + '</b>' +
          '<div class="m">' + (r.starts_at ? '<b>' + rewardSlot(r) + '</b> · ' : '') + total + ' ★: ' + team.map(function (x) {
            var m = memberById(x.member_id), b = starsOf(x.member_id);
            return esc(m ? m.display_name : '') + ' ' + x.stars + ' (has ' + b + ')';
          }).join(', ') + (tshort ? ' · not enough now' : '') + '</div></div></div>' +
          '<div class="row"><button class="btn" data-act="decide" data-id="' + r.id + '" data-v="1"' + (tshort ? ' disabled' : '') + '>Approve</button>' +
          '<button class="btn white" data-act="decide" data-id="' + r.id + '" data-v="0">Not now</button></div></div>';
      }
      var kid = memberById(r.member_id), bal = starsOf(r.member_id), short = bal < r.stars;
      return '<div class="card block ask"><div class="askline">' + avatar(kid) + '<div><b>' + esc(kid ? kid.display_name : 'A kid') + '</b> asks for <b>' + esc(r.title) + '</b>' +
        '<div class="m">' + (r.starts_at ? '<b>' + rewardSlot(r) + '</b> · ' : '') + r.stars + ' ★ · has ' + bal + (short ? ' (not enough now)' : '') + '</div></div></div>' +
        '<div class="row"><button class="btn" data-act="decide" data-id="' + r.id + '" data-v="1"' + (short ? ' disabled' : '') + '>Approve</button>' +
        '<button class="btn white" data-act="decide" data-id="' + r.id + '" data-v="0">Not now</button></div></div>';
    }).join('') + '</div>';
  }
  // parents: kids' ticks on "parent checks this" chores
  function checkCards() {
    if (!isAdult()) return '';
    var list = pendingChecks();
    if (!list.length) return '';
    return '<h2>Waiting for your check</h2><div class="stack">' + list.map(function (d) {
      var c = choreById(d.chore_id), kid = memberById(c.member_id || d.claimed_by || d.done_by);
      return '<div class="card">' + avatar(kid) + '<div class="body"><div class="t">' + esc(c.title) + '</div><div class="m">' +
        esc(kid ? kid.display_name : '') + ' · ' + (isMonthly(c) ? 'this month' : fmtDay(d.on_date)) + '</div></div>' +
        '<div class="checkbtns"><button class="btn small-btn" data-act="check" data-id="' + d.id + '" data-v="1" aria-label="' + esc(c.title) + ': looks good">✓ Good</button>' +
        '<button class="btn white small-btn" data-act="check" data-id="' + d.id + '" data-v="0">Send back</button></div></div>';
    }).join('') + '</div>';
  }

  // Parents only: how far each kid is with today's chores. Tap a kid to open their timetable.
  function kidsChoresCard() {
    if (!isAdult()) return '';
    var t = todayStr();
    var rows = S.members.filter(function (k) { return k.role === 'child'; }).map(function (k) {
      var list = choresFor(k.id).filter(function (c) { return dueToday(c, t); }).concat(grabbedBy(k.id, t));
      if (!list.length) return '';
      var left = list.filter(function (c) { return !isChoreDone(c, t); });
      var got = list.length - left.length;
      var sub = got + ' of ' + list.length + (left.length && left.length <= 2 ? ' · ' + left.map(function (c) { return esc(c.title); }).join(', ') + ' left' : '');
      return '<button class="kidrow" data-act="kid-chores" data-id="' + k.id + '" aria-label="' + esc(k.display_name) + ': ' + got + ' of ' + list.length + ' chores done. Open their timetable">' +
        avatar(k) + '<span class="kbody"><span class="kname">' + esc(k.display_name) + ' <span class="kstars">★ ' + starsOf(k.id) + '</span></span><span class="m">' + sub + '</span>' +
        '<span class="bar-track thin"><span class="bar-fill" style="width:' + Math.round(100 * got / list.length) + '%"></span></span></span>' +
        (left.length ? '<span class="kgo" aria-hidden="true">›</span>' : '<span class="kdone">All done ✓</span>') + '</button>';
    }).join('');
    return rows ? '<h2>Kids&#39; chores today</h2><div class="card block kids">' + rows + '</div>' : '';
  }

  // ---------- Upcoming: everything dated after today ----------
  function upcomingList(reminders) {
    var t = todayStr();
    return S.tasks.filter(function (x) { return x.due_on && x.due_on > t && !x.is_reminder === !reminders; });
  }
  function upcomingGroups(reminders) {
    var t = todayStr();
    var endThis = addDays(t, 6 - (new Date().getDay() + 6) % 7);   // weeks run Monday to Sunday
    var endNext = addDays(endThis, 7);
    var groups = [], byKey = {};
    upcomingList(reminders).sort(function (a, b) {
      return a.due_on.localeCompare(b.due_on) || (a.due_time || '99').localeCompare(b.due_time || '99') || a.created_at.localeCompare(b.created_at);
    }).forEach(function (x) {
      var key = x.due_on <= endThis ? 'This week' : x.due_on <= endNext ? 'Next week' : fmtMonth(x.due_on);
      if (!byKey[key]) { byKey[key] = []; groups.push({ name: key, items: byKey[key] }); }
      byKey[key].push(x);
    });
    return groups;
  }

  function viewUpcoming() {
    var rem = S.upTab !== 'tasks';
    var groups = upcomingGroups(rem);
    var h = '<div class="head"><h1>Upcoming</h1></div>' +
      '<div class="seg" role="tablist">' +
      [['reminders', 'Reminders', upcomingList(true).length], ['tasks', 'Tasks', upcomingList(false).length]].map(function (o) {
        var on = (o[0] === 'reminders') === rem;
        return '<button role="tab" class="' + (on ? 'on' : '') + '" aria-selected="' + on + '" data-act="up-tab" data-v="' + o[0] + '">' +
          o[1] + (o[2] ? ' <span class="n">' + o[2] + '</span>' : '') + '</button>';
      }).join('') + '</div>';
    if (!groups.length) {
      return h + '<div class="empty">' + (rem
        ? 'No reminders yet. Add appointments, school dates or renewals, and get a heads-up before them.'
        : 'No tasks coming up. Add things someone has to do by a date, like paying a bill.') + '</div>';
    }
    groups.forEach(function (g) {
      h += '<h2>' + esc(g.name) + '</h2><div class="stack">' + g.items.map(function (x) {
        return rem ? reminderCard(x, true) : taskCard(x, false, true);
      }).join('') + '</div>';
    });
    return h;
  }
  function dockUpcoming() {
    return '<button class="btn wide" data-act="new-task">+ Add a ' + (S.upTab === 'tasks' ? 'task' : 'reminder') + '</button>';
  }

  // ---------- Chores: repeating chores and the weekly timetable ----------
  var DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  function isoDay(ymd) { var p = ymd.split('-'); return (new Date(+p[0], +p[1] - 1, +p[2]).getDay() + 6) % 7 + 1; }  // Mon = 1 ... Sun = 7
  function choreById(id) { for (var i = 0; i < S.chores.length; i++) if (S.chores[i].id === id) return S.chores[i]; return null; }
  var ANYONE = 'anyone';                       // Chores tab: the up-for-grabs timetable
  var DAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  var WEEK_NAMES = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 5: 'Last', 0: 'Any' };
  var WEEK_WORDS = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'last' };
  function daysInMonth(ymd) { var p = ymd.split('-'); return new Date(+p[0], +p[1], 0).getDate(); }
  function monthStart(ymd) { return ymd.slice(0, 8) + '01'; }
  function monthEnd(ymd) { return ymd.slice(0, 8) + pad(daysInMonth(ymd)); }
  function monthIndex(ymd) { var p = ymd.split('-'); return +p[0] * 12 + (+p[1] - 1); }
  function monthFromIndex(i) { return Math.floor(i / 12) + '-' + pad(i % 12 + 1) + '-01'; }
  function monthName(ymd) { var p = ymd.split('-'); return new Date(+p[0], +p[1] - 1, 1).toLocaleDateString('en-GB', { month: 'long' }); }
  function isMonthly(c) { return c.repeat === 'monthly'; }
  function startedBy(c, ymd) { return localDateOf(c.created_at) <= ymd; }
  // a monthly chore's months: the month it was made, then every 1, 2, 3 or 6 months
  function monthActive(c, ymd) {
    var k = monthIndex(ymd) - monthIndex(localDateOf(c.created_at));
    return k >= 0 && k % (c.every_months || 1) === 0;
  }
  function nextActiveMonth(c, fromYmd, includeThis) {
    for (var k = includeThis ? 0 : 1; k <= 12; k++) { var m = monthFromIndex(monthIndex(fromYmd) + k); if (monthActive(c, m)) return m; }
    return null;
  }
  function inMonthWeek(c, ymd) {
    var d = +ymd.slice(8);
    return c.month_week === 5 ? d + 7 > daysInMonth(ymd) : Math.ceil(d / 7) === c.month_week;
  }
  // Is the chore set for this exact day? (Monthly "any day" chores have no set day.)
  // A chore counts from the day it was made, so earlier days don't look missed.
  function choreOn(c, ymd) {
    if (!startedBy(c, ymd) || c.days.indexOf(isoDay(ymd)) < 0) return false;
    if (!isMonthly(c)) return true;
    return c.month_week !== 0 && monthActive(c, ymd) && inMonthWeek(c, ymd);
  }
  function tickKey(c, ymd) { return isMonthly(c) ? monthStart(ymd) : ymd; }   // monthly chores are ticked once per month
  function choreTick(c, ymd) {
    var key = tickKey(c, ymd);
    for (var i = 0; i < S.choreDone.length; i++) { var d = S.choreDone[i]; if (d.chore_id === c.id && d.on_date === key) return d; }
    return null;
  }
  function isChoreDone(c, ymd) { var t = choreTick(c, ymd); return !!(t && t.done); }
  // Does the chore belong on Today? Weekly: on its days. Monthly: on its set day; "any day"
  // chores in the month's last week (on the chosen weekdays) until done. Done today stays, ticked.
  function dueToday(c, ymd) {
    if (!isMonthly(c)) return choreOn(c, ymd);
    if (!startedBy(c, ymd) || !monthActive(c, ymd)) return false;
    var tk = choreTick(c, ymd);
    if (tk && tk.done) return localDateOf(tk.done_at) === ymd;
    if (c.month_week !== 0) return choreOn(c, ymd);
    return daysInMonth(ymd) - (+ymd.slice(8)) < 7 && c.days.indexOf(isoDay(ymd)) >= 0;
  }
  function byChoreTime(a, b) { return (a.due_time || '99').localeCompare(b.due_time || '99') || a.created_at.localeCompare(b.created_at); }
  function choresFor(memberId) {
    var want = memberId === ANYONE ? null : memberId;
    return S.chores.filter(function (c) { return (c.member_id || null) === want; }).sort(byChoreTime);
  }
  function choresOn(memberId, ymd) { return choresFor(memberId).filter(function (c) { return choreOn(c, ymd); }); }
  // up-for-grabs chores this person grabbed for that day (or month)
  function grabbedBy(memberId, ymd) {
    return choresFor(ANYONE).filter(function (c) { var tk = choreTick(c, ymd); return tk && tk.claimed_by === memberId && dueToday(c, ymd); });
  }
  function canTick(c) { return isAdult() || (S.me && (!c.member_id || c.member_id === S.me.id)); }
  function choresWho() {
    if (S.choresFor === ANYONE) return ANYONE;
    if (S.choresFor && memberById(S.choresFor)) return S.choresFor;
    if (S.me && (S.me.role === 'child' || choresFor(S.me.id).length)) return S.me.id;
    var kids = S.members.filter(function (m) { return m.role === 'child'; });
    var busy = kids.filter(function (k) { return choresFor(k.id).length; });
    return (busy[0] || kids[0] || S.me || {}).id;
  }
  function daysText(days) {
    var d = days.slice().sort().join(',');
    if (d === '1,2,3,4,5,6,7') return 'every day';
    if (d === '1,2,3,4,5') return 'weekdays';
    if (d === '6,7') return 'weekends';
    return days.slice().sort().map(function (i) { return DAY_NAMES[i - 1]; }).join(', ');
  }
  function describeRepeat(c) {
    if (c.repeat !== 'monthly') return 'Weekly: ' + daysText(c.days);
    var every = (c.every_months || 1) > 1 ? 'every ' + c.every_months + ' months' : 'every month';
    if (c.month_week === 0) return 'Any day, ' + every + (c.days.length < 7 ? ' (' + daysText(c.days) + ')' : '');
    var wk = WEEK_WORDS[c.month_week];
    if (c.days.length === 1) return 'The ' + wk + ' ' + DAY_FULL[c.days[0] - 1] + ', ' + every;      // "The first Saturday, every month"
    var dt = daysText(c.days);
    return (dt === 'every day' ? 'Any day' : dt.charAt(0).toUpperCase() + dt.slice(1)) + ' in the ' + wk + ' week, ' + every;
  }
  // Perfect days in a row: every chore that day done (including up-for-grabs chores the
  // person grabbed). Days with no chores are skipped; today only counts once it's complete.
  function choreStreak(memberId) {
    if (memberId === ANYONE) return 0;
    var mine = choresFor(memberId);
    if (!mine.length) return 0;
    var first = mine.map(function (c) { return localDateOf(c.created_at); }).sort()[0];
    function dueOn(d) { return choresOn(memberId, d).concat(grabbedBy(memberId, d)); }
    var d = todayStr(), n = 0;
    var today = dueOn(d);
    if (today.length && !today.every(function (c) { return isChoreDone(c, d); })) d = addDays(d, -1);
    for (var k = 0; k < 60 && d >= first; k++, d = addDays(d, -1)) {
      var due = dueOn(d);
      if (!due.length) continue;
      if (due.every(function (c) { return isChoreDone(c, d); })) n++; else break;
    }
    return n;
  }

  function tickCell(c, ymd) {
    var t = todayStr(), done = isChoreDone(c, ymd);
    var label = esc(c.title) + ', ' + fmtDay(ymd) + (done ? ': done' : '');
    if (!done && !choreOn(c, ymd)) return '<span class="dot" aria-hidden="true">·</span>';
    if (ymd > t) return '<span class="tick future" aria-label="' + label + '"></span>';
    if (!canTick(c)) return '<span class="tick ro' + (done ? ' on' : '') + '" aria-label="' + label + '">' + (done ? '&#10003;' : '') + '</span>';
    var wait = waitingCheck(c, ymd);
    return '<button class="tick' + (done ? ' on' : '') + (wait ? ' wait' : '') + '" data-act="chore-tick" data-id="' + c.id + '" data-d="' + ymd + '" aria-label="' + label + (wait ? ', waiting for a parent to check' : '') + '">' + (done ? '&#10003;' : '') + '</button>';
  }

  function monthlyRow(c) {
    var t = todayStr(), active = monthActive(c, t), tk = choreTick(c, t), done = !!(tk && tk.done);
    var who = memberById(c.member_id), doer = tk && memberById(tk.done_by), claimer = tk && memberById(tk.claimed_by);
    var meta;
    if (!active) {
      var nm = nextActiveMonth(c, t, false);
      meta = describeRepeat(c) + (nm ? ' · next in ' + monthName(nm) : '');
    } else if (done) {
      var nx = nextActiveMonth(c, t, false);
      meta = 'Done ' + fmtDate(localDateOf(tk.done_at)) + (!c.member_id && doer ? ' by ' + esc(doer.display_name) : '') + (waitingCheck(c, t) ? ' · waiting for a parent to check' : '') + (nx ? ' · next in ' + monthName(nx) : '');
    } else {
      var when;
      if (c.month_week === 0) when = 'by ' + fmtDate(monthEnd(t));
      else {
        var dates = [];
        for (var d = 1; d <= daysInMonth(t); d++) { var ymd = t.slice(0, 8) + pad(d); if (choreOn(c, ymd)) dates.push(ymd); }
        var next = dates.filter(function (x) { return x >= t; })[0];
        when = next ? fmtDay(next) : dates.length ? 'was ' + fmtDate(dates[dates.length - 1]) : describeRepeat(c);
      }
      meta = (c.member_id ? '' : claimer ? esc(claimer.display_name) + ' has it · ' : 'Up for grabs · ') + when;
    }
    var tick = active && canTick(c)
      ? '<button class="chk' + (done ? ' on' : '') + '" data-act="chore-tick" data-id="' + c.id + '" data-d="' + t + '" aria-label="' + esc(c.title) + (done ? ': not done yet' : ': done this month') + '">' + (done ? '&#10003;' : '') + '</button>'
      : '';
    return '<div class="card mrow' + (done ? ' done' : '') + (active ? '' : ' calm') + '">' + avatar(who) +
      '<div class="body"' + (isAdult() ? ' data-act="edit-chore" data-id="' + c.id + '"' : '') + '><div class="t">' + esc(c.title) + '</div><div class="m">' + meta + (c.stars ? ' · ' + starTag(c.stars) : '') + '</div></div>' + tick + '</div>';
  }

  function viewChores() {
    var who = choresWho(), anyone = who === ANYONE, person = anyone ? null : memberById(who);
    var adult = isAdult(), t = todayStr();
    var n = who ? choreStreak(who) : 0;
    var h = '<div class="head"><h1>Chores</h1>' + (n ? '<span class="pill">' + starSvg() + n + ' perfect day' + (n > 1 ? 's' : '') + '</span>' : '') + '</div>';
    h += '<div class="pills" aria-label="Whose chores">' + S.members.map(function (m) {
      return '<button class="pill white' + (m.id === who ? ' sel' : '') + '" data-act="chores-for" data-id="' + m.id + '">' + esc(m.display_name) + '</button>';
    }).join('') + (adult || choresFor(ANYONE).length
      ? '<button class="pill white' + (anyone ? ' sel' : '') + '" data-act="chores-for" data-id="' + ANYONE + '">Anyone</button>' : '') + '</div>';
    var all = who ? choresFor(who) : [];
    if (!all.length) {
      return h + '<div class="empty">' + (anyone
        ? (adult ? 'Nothing up for grabs yet. Tap <b>+ Add a chore</b> and choose <b>Anyone</b>.' : 'Nothing up for grabs.')
        : adult ? 'No chores for ' + esc(person ? person.display_name : 'them') + ' yet. Tap <b>+ Add a chore</b> to set one for the week.'
          : 'No chores yet. A parent can add them here.') + '</div>';
    }
    var list2 = all.filter(function (c) { return !isMonthly(c); });
    var monthly = all.filter(isMonthly);
    if (list2.length) {
      // today in the middle: 3 days back, 3 days ahead; the arrows move a week (owner's call)
      var ws = addDays(t, -3 + 7 * S.weekOffset), we = addDays(ws, 6);
      var wname = (S.weekOffset === 0 ? 'Today, ' : '') + fmtDate(addDays(ws, 3));   // the middle day's date
      h += '<div class="weeknav"><button class="btn white" data-act="week" data-v="-1" aria-label="Previous week">‹</button>' +
        '<div class="center"><b>' + wname + '</b><div class="muted small">' + fmtDate(ws) + ' – ' + fmtDate(we) + '</div></div>' +
        '<button class="btn white" data-act="week" data-v="1" aria-label="Next week">›</button></div>';
      var days = []; for (var i = 0; i < 7; i++) days.push(addDays(ws, i));
      h += '<table class="tt"><thead><tr><th class="name"></th>' + days.map(function (d, i) {
        return '<th' + (d === t ? ' class="today"' : '') + '><span>' + DAY_NAMES[isoDay(d) - 1].charAt(0) + '<br>' + +d.slice(8) + '</span></th>';
      }).join('') + '</tr></thead><tbody>' + list2.map(function (c) {
        return '<tr><td class="name"' + (adult ? ' data-act="edit-chore" data-id="' + c.id + '"' : '') + '>' + esc(c.title) +
          (c.due_time ? '<div class="muted small">' + fmtTime(c.due_time) + '</div>' : '') + '</td>' +
          days.map(function (d) { return '<td' + (d === t ? ' class="today"' : '') + '>' + tickCell(c, d) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
      var due = 0, done = 0;
      days.forEach(function (d) { if (d > t) return; list2.forEach(function (c) { if (choreOn(c, d)) { due++; if (isChoreDone(c, d)) done++; } }); });
      if (due) h += '<p class="muted center">' + (S.weekOffset > 0 ? '' : done + ' of ' + due + ' done so far' + (S.weekOffset < 0 ? '' : ' in these 7 days') + '.') + '</p>';
      if (S.weekOffset !== 0) h += '<button class="link" data-act="week-now">Back to today</button>';
    }
    if (monthly.length) {
      h += '<h2>This month</h2><div class="stack">' + monthly.map(monthlyRow).join('') + '</div>';
    }
    return h;
  }
  function dockChores() {
    return isAdult() ? '<button class="btn wide" data-act="new-chore">+ Add a chore</button>' : '';
  }
  function choreCard(c, ymd) {
    var done = isChoreDone(c, ymd), wait = waitingCheck(c, ymd);
    var meta = (c.due_time ? fmtTime(c.due_time) + ' · ' : '') + (!c.member_id ? 'Chore · you grabbed it' : isMonthly(c) ? 'Chore · this month' : 'Chore') +
      (wait ? ' · waiting for a parent to check' : (isKid() || c.stars) && !done ? ' · ' + starTag(choreStars(c)) : '');
    return '<div class="card' + (done ? ' done' : '') + '">' + avatar(memberById(c.member_id) || S.me) +
      '<div class="body" data-act="tab" data-tab="chores"><div class="t">' + esc(c.title) + '</div>' +
      '<div class="m">' + meta + '</div></div>' +
      '<button class="chk' + (done ? ' on' : '') + (wait ? ' wait' : '') + '" data-act="chore-tick" data-id="' + c.id + '" data-d="' + ymd + '" aria-label="' + (done ? 'Mark not done' : 'Mark done') + '">' + (done ? '&#10003;' : '') + '</button></div>';
  }

  function grabChoreCard(c) {
    return '<div class="card grab"><div class="body" data-act="tab" data-tab="chores"><div class="t">' + esc(c.title) + '</div>' +
      '<div class="m">Chore · up for grabs' + (c.due_time ? ' · ' + fmtTime(c.due_time) : '') + (isMonthly(c) ? ' · this month' : '') + (isKid() || c.stars ? ' · ' + starTag(choreStars(c)) : '') + '</div></div>' +
      '<button class="btn" data-act="chore-grab" data-id="' + c.id + '">Grab it</button></div>';
  }

  function dockToday() {
    var who = '<button class="pill white' + (!S.forWho ? ' sel' : '') + '" data-act="for" data-id="">Anyone</button>' +
      S.members.map(function (mm) {
        return '<button class="pill white' + (S.forWho === mm.id ? ' sel' : '') + '" data-act="for" data-id="' + mm.id + '">' + esc(mm.display_name) + '</button>';
      }).join('');
    var common = (S.hh.common_tasks || []).map(function (c) {
      return '<button class="pill" data-act="quick" data-title="' + esc(c) + '">+ ' + esc(c) + '</button>';
    }).join('');
    return '<div class="pills" aria-label="Who is it for">' + who + '</div>' +
      '<div class="pills" aria-label="Common tasks">' + common + '</div>' +
      '<form class="bar" data-form="add-task" autocomplete="off"><input id="add-task" name="title" maxlength="120" placeholder="Add a task" aria-label="Add a task" enterkeyhint="done">' +
      '<button class="btn">Add</button></form>';
  }

  // ---------- Shopping: one big card per shop, items as small rows inside ----------
  var SHOP_SUGGESTIONS = ['Supermarket', 'Watsons', 'Guardian', 'MR DIY', '99 Speedmart', "Lotus's", 'Pasar'];
  function shopById(id) { for (var i = 0; i < S.shops.length; i++) if (S.shops[i].id === id) return S.shops[i]; return null; }
  // the family's order: arranged shops first (position), then newer ones oldest first
  function shopsSorted() {
    return S.shops.slice().sort(function (a, b) {
      var pa = a.position == null ? 1e9 : a.position, pb = b.position == null ? 1e9 : b.position;
      return pa - pb || a.created_at.localeCompare(b.created_at);
    });
  }
  // every card in order, "Any shop" as null at its saved place (default: after the shops)
  function shopOrder() {
    var list = shopsSorted().map(function (sh) { return sh.id; });
    var at = S.hh && S.hh.any_shop_pos != null ? Math.min(S.hh.any_shop_pos, list.length) : list.length;
    list.splice(at, 0, null);
    return list;
  }
  function forgetShop(id) {                       // a shop was deleted: its items become "any shop"
    S.items.forEach(function (i) { if (i.shop_id === id) i.shop_id = null; });
    if (S.addShop === id) { S.addShop = null; LS.set('addShop', null); }
  }
  // items for one shop (shopId null = any shop, including items whose shop no longer exists)
  function itemsOf(shopId) {
    return S.items.filter(function (i) { return shopId ? i.shop_id === shopId : !(i.shop_id && shopById(i.shop_id)); })
      .sort(function (a, b) { return (a.checked === b.checked ? 0 : a.checked ? 1 : -1) || a.created_at.localeCompare(b.created_at); });
  }
  function itemRow(i) {
    var by = memberById(i.checked_by);
    return '<div class="irow' + (i.checked ? ' done' : '') + '">' +
      '<button class="itick' + (i.checked ? ' on' : '') + '" data-act="toggle-item" data-id="' + i.id + '" aria-label="' + esc(i.name) +
        (i.checked ? ': put back on the list' : ': in the trolley') + '"><span>' + (i.checked ? '&#10003;' : '') + '</span></button>' +
      '<div class="ibody" data-act="edit-item" data-id="' + i.id + '"><span class="inm">' + esc(i.name) + '</span>' +
        (i.quantity_text ? ' <span class="iq">' + esc(i.quantity_text) + '</span>' : '') +
        (i.checked && by ? ' <span class="iq">· ' + esc(by.display_name) + '</span>' : '') + '</div></div>';
  }
  function shopCard(shop, items) {
    var id = shop ? shop.id : '', name = shop ? shop.name : 'Any shop';
    var n = items.length, got = items.filter(function (x) { return x.checked; }).length;
    if (shop && !n) {
      return '<div class="shopcard slim empty" data-shop="' + id + '"><span class="sname">' + esc(name) + '</span><span class="muted small">Nothing to buy</span>' +
        '<button class="btn white small-btn" data-act="add-to" data-id="' + id + '">+ Add</button></div>';
    }
    if (got === n) {
      return '<div class="shopcard slim done" data-shop="' + id + '"><button class="bigtick on" data-act="shop-tick" data-id="' + id + '" aria-label="Put all ' + esc(name) + ' items back on the list">&#10003;</button>' +
        '<span class="sname">' + esc(name) + ' <span class="muted small">· all ' + n + ' done</span></span>' +
        '<button class="btn white small-btn" data-act="clear-shop" data-id="' + id + '">Clear</button></div>';
    }
    return '<div class="shopcard' + (shop ? '' : ' any') + '" data-shop="' + id + '"><div class="shophead"><div class="sinfo"><div class="sname">' + esc(name) + '</div>' +
      '<div class="muted small">' + got + ' of ' + n + ' in the trolley</div>' +
      '<div class="bar-track thin"><div class="bar-fill" style="width:' + Math.round(100 * got / n) + '%"></div></div></div>' +
      '<button class="bigtick" data-act="shop-tick" data-id="' + id + '" aria-label="Tick off everything for ' + esc(name) + '"></button></div>' +
      '<div class="irows">' + items.map(itemRow).join('') + '</div>' +
      '<div class="cardfoot"><button class="addto" data-act="add-to" data-id="' + id + '">+ Add to ' + esc(name) + '</button>' +
      (got ? '<button class="addto" data-act="clear-shop" data-id="' + id + '">Clear ' + got + ' ticked</button>' : '') + '</div></div>';
  }
  function viewShopping() {
    var h = '<div class="head"><h1>Shopping</h1><button class="pill white" data-act="new-shop">+ New shop</button></div>';
    if (!S.items.length && !S.shops.length) {
      return h + '<div class="empty">The list is empty. Add something below, or tap <b>+ New shop</b> to keep a list for Watsons, MR DIY and so on.</div>';
    }
    // in the family's order, but finished shops and empty ones still move down
    var active = [], done = [], empty = [];
    shopOrder().forEach(function (id) {
      var sh = id ? shopById(id) : null, it = itemsOf(id);
      if (!id && !it.length) return;                 // "Any shop" only shows when it has items
      (!it.length ? empty : it.every(function (x) { return x.checked; }) ? done : active).push(shopCard(sh, it));
    });
    if (!S.items.length) h += '<div class="empty">Nothing to buy right now.</div>';
    var cards = active.concat(done, empty);
    return h + '<div class="stack" id="shopcards">' + cards.join('') + '</div>' +
      (isAdult() && cards.length > 1 ? '<p class="muted small center">Hold a shop to move it up or down.</p>' : '');
  }
  // Save the family's shop order. order = shop ids top to bottom, null = "Any shop".
  function saveShopOrder(order) {
    var ops = [];
    order.filter(function (id) { return id; }).forEach(function (id, n) {
      var sh = shopById(id);
      if (sh && sh.position !== n) ops.push({ table: 'shops', kind: 'update', id: id, patch: { position: n } });
    });
    var anyAt = order.indexOf(null);
    if (S.hh.any_shop_pos !== anyAt) {
      S.hh.any_shop_pos = anyAt; saveCache();
      sb.from('households').update({ any_shop_pos: anyAt }).eq('id', S.hh.id).then(function (r) {
        if (r.error) toast(isNetErr(r.error) ? 'You need to be online to move Any shop.' : r.error.message);
      });
    }
    if (ops.length) queueMany(ops); else render();
  }
  function dockShopping() {
    var sel = S.addShop && shopById(S.addShop) ? S.addShop : '';
    return '<form class="bar" data-form="add-item" autocomplete="off">' +
      '<label class="shopto"><span class="sr">Which shop</span><select name="shop" data-nokeep>' +
        '<option value="">Any shop</option>' + shopsSorted().map(function (sh) {
          return '<option value="' + sh.id + '"' + (sh.id === sel ? ' selected' : '') + '>' + esc(sh.name) + '</option>';
        }).join('') + '</select></label>' +
      '<input id="add-item" name="name" maxlength="80" placeholder="' + (sel ? 'Add to ' + esc(shopById(sel).name) : 'Add item, e.g. Milk x2') +
        '" aria-label="Add item" enterkeyhint="done">' +
      '<button class="btn">Add</button></form>';
  }

  function viewFamily() {
    var adult = isAdult();
    var h = '<div class="head"><h1>' + esc(S.hh.name) + '</h1>' + (adult ? '<button class="btn white" data-act="edit-household">Rename</button>' : '') + '</div>';
    h += '<h2>People</h2><div class="stack">' + S.members.map(function (m) {
      var you = S.me && m.id === S.me.id;
      var canEdit = adult || you;
      return '<div class="card">' + avatar(m) + '<div class="body"' + (canEdit ? ' data-act="edit-member" data-id="' + m.id + '"' : '') + '>' +
        '<div class="t">' + esc(m.display_name) + (you ? ' (you)' : '') + '</div>' +
        '<div class="m">' + (m.role === 'adult' ? 'Parent' : 'Kid · ★ ' + starsOf(m.id)) + ' · ' + (m.user_id ? 'On their phone' : 'Not joined yet') + '</div></div>' +
        (adult && !you ? '<button class="btn white" data-act="invite" data-id="' + m.id + '">' + (m.user_id ? 'New code' : 'Join code') + '</button>' : '') + '</div>';
    }).join('') + '</div>';
    if (adult) h += '<button class="btn" data-act="add-member">+ Add a person</button>';

    h += '<h2>Morning summary</h2><div class="card block">';
    if (adult) {
      h += '<form data-form="summary" class="stack"><label class="check-row"><input type="checkbox" name="enabled"' + (S.hh.morning_summary_enabled ? ' checked' : '') + '> Send everyone a morning summary</label>' +
        '<label class="field">Time<input type="time" name="time" value="' + esc((S.hh.morning_summary_time || '07:00').slice(0, 5)) + '"></label>' +
        '<button class="btn">Save</button></form>';
    } else {
      h += '<div>' + (S.hh.morning_summary_enabled ? 'Every day at ' + fmtTime(S.hh.morning_summary_time) : 'Off') + '</div>';
    }
    h += '</div>';

    if (adult) {
      h += '<h2>Quick-add buttons</h2><div class="card block"><form data-form="common" class="stack">' +
        '<label class="field">Separate with commas<input name="common" maxlength="200" value="' + esc((S.hh.common_tasks || []).join(', ')) + '"></label>' +
        '<button class="btn">Save</button></form></div>';
    }

    if (adult) {
      var ks = kidsList();
      h += '<h2>Rewards</h2><p class="muted small">What kids can spend their stars on. They tap Ask for it; you approve.</p><div class="stack">' +
        (S.privileges.length ? privilegesSorted().map(function (pv) {
          return '<div class="card"><div class="body" data-act="edit-privilege" data-id="' + pv.id + '"><div class="t">' + esc(pv.title) + '</div>' +
            '<div class="m">' + (pv.minutes ? lengthText(pv.minutes) + ' · ' : '') + pv.stars + ' ★' + (pv.shareable ? ' · team' : '') + ' · tap to change</div></div></div>';
        }).join('') : '<div class="empty">No rewards yet. Add the first one, like 30 min screen time for 10 stars.</div>') + '</div>' +
        '<div class="row"><button class="btn white" data-act="new-privilege">+ Add a reward</button>' +
        (ks.length ? '<button class="btn white" data-act="give-bonus">+ Give bonus stars</button>' : '') + '</div>' +
        (ks.length ? '<div class="pills wrap">' + ks.map(function (k) {
          return '<button class="pill white" data-act="rewards" data-id="' + k.id + '">' + esc(k.display_name) + ' · ★ ' + starsOf(k.id) + '</button>';
        }).join('') + '</div>' : '');
    }

    if (adult && S.shops.length) {
      h += '<h2>Shops</h2><div class="stack">' + shopsSorted().map(function (sh) {
        var left = itemsOf(sh.id).filter(function (i) { return !i.checked; }).length;
        return '<div class="card"><div class="body" data-act="edit-shop" data-id="' + sh.id + '"><div class="t">' + esc(sh.name) + '</div>' +
          '<div class="m">' + (left ? left + ' to buy' : 'Nothing to buy') + ' · tap to rename or delete</div></div></div>';
      }).join('') + '</div>';
    }

    h += '<h2>Your theme</h2><div class="card block stack"><div class="themes" role="radiogroup" aria-label="Theme">' + THEMES.map(function (t) {
      var on = S.theme === t.id;
      return '<button class="theme-opt' + (on ? ' sel' : '') + '" data-act="theme" data-v="' + t.id + '" role="radio" aria-checked="' + on + '">' +
        '<span class="mini" aria-hidden="true">' + t.mini.map(function (c) { return '<i style="background:' + c + '"></i>'; }).join('') + '</span>' + t.name + '</button>';
    }).join('') + '</div><p class="muted small" style="margin:0">Only changes this phone. Everyone can pick their own.</p></div>';

    h += '<h2>This phone</h2><div class="card block stack">' + notifBlock() +
      '<button class="btn white" data-act="open-news">What&#39;s new</button>' +
      '<button class="btn white" data-act="sign-out">Sign out</button></div>' +
      '<p class="muted small center">' + esc(APP_NAME) + ' · ' + VERSION + '</p>';
    return h;
  }

  function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function isStandalone() { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; }

  function notifBlock() {
    var perm = window.Notification ? Notification.permission : 'unsupported';
    if (isIOS() && !isStandalone()) {
      return '<div><b>Notifications</b></div><div class="muted">On iPhone, add this app to the Home Screen first: tap Share, then <b>Add to Home Screen</b>, and open it from the new icon.</div>';
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || perm === 'unsupported') {
      return '<div><b>Notifications</b></div><div class="muted">This browser cannot receive notifications. Use Chrome on Android or the Home Screen app on iPhone.</div>';
    }
    if (perm === 'denied') return '<div><b>Notifications are blocked</b></div><div class="muted">Allow them in the phone\'s Settings for this app, then come back.</div>';
    if (S.pushState === 'on') return '<div><b>Notifications are on</b></div><div class="muted">You\'ll get the morning summary and reminders you set. Nothing else.</div>' +
      '<button class="btn white" data-act="push-test">Show a test</button>';
    return '<div><b>Notifications</b></div><div class="muted">Morning summary and reminders at the times you set. Nothing else.</div>' +
      '<button class="btn" data-act="push-on">Turn on notifications</button>';
  }

  function viewAuth() {
    var h = '<img class="logo" src="icon-192.png" alt=""><h1 class="center">' + esc(APP_NAME) + '</h1>' +
      '<p class="center muted" style="margin-top:-6px">Everyone\'s tasks and the shopping list, in one calm place.</p>';
    if (S.authStep === 'email') {
      h += '<form class="stack" data-form="email"><label class="field">Your email<input type="email" name="email" autocomplete="email" required value="' + esc(S.authEmail) + '"></label>' +
        '<button class="btn wide"' + (S.busy ? ' disabled' : '') + '>Email me a code</button></form><button class="link" data-act="auth-step" data-step="start">Back</button>';
    } else if (S.authStep === 'code') {
      h += '<form class="stack" data-form="otp"><p style="margin:0">We sent a code to <b>' + esc(S.authEmail) + '</b>. Type it here. (Check spam if it hasn\'t arrived.)</p>' +
        '<label class="field">Code<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,12}" required></label>' +
        '<button class="btn wide"' + (S.busy ? ' disabled' : '') + '>Sign in</button></form>' +
        '<button class="link" data-act="auth-step" data-step="email">Use a different email or resend</button>';
    } else if (S.authStep === 'join') {
      h += joinForm('Kids and phones without email: type the code a parent gave you.') +
        '<button class="link" data-act="auth-step" data-step="start">Back</button>';
    } else {
      h += '<button class="btn wide" data-act="auth-step" data-step="email">Sign in with email</button>' +
        '<button class="btn wide white" data-act="auth-step" data-step="join">I have a join code</button>' +
        '<p class="muted small center">Parents sign in with email. Kids use a join code from a parent.</p>';
    }
    return h;
  }
  function joinForm(intro) {
    return '<form class="stack" data-form="join"><p style="margin:0">' + intro + '</p>' +
      '<label class="field">Join code<input name="code" autocapitalize="characters" autocomplete="off" maxlength="12" required style="text-transform:uppercase;letter-spacing:.1em"></label>' +
      '<button class="btn wide"' + (S.busy ? ' disabled' : '') + '>Join</button></form>';
  }

  function viewOnboard() {
    var anon = S.session && S.session.user && S.session.user.is_anonymous;
    var h = '<h1>Welcome!</h1>';
    if (!anon) {
      h += '<div class="card block stack"><b>Start your household</b><form class="stack" data-form="create">' +
        '<label class="field">Household name<input name="hh" maxlength="60" required placeholder="e.g. The Rahman family"></label>' +
        '<label class="field">Your name (as the family sees it)<input name="me" maxlength="30" required placeholder="e.g. Mum"></label>' +
        '<button class="btn"' + (S.busy ? ' disabled' : '') + '>Create</button></form></div>' +
        '<h2>Or join one</h2>';
    }
    h += '<div class="card block">' + joinForm(anon ? 'Type the code a parent gave you.' : 'Your partner can make you a join code in the Family tab.') + '</div>' +
      '<button class="link" data-act="sign-out">Sign out</button>';
    return h;
  }

  // ---------- more than one person: one linked copy each (same group_id) ----------
  function groupOf(list, x) { return x.group_id ? list.filter(function (y) { return y.group_id === x.group_id; }) : [x]; }
  // people = member ids ([] = Anyone). Updates the copies that stay, adds copies for new people,
  // removes copies for people taken off. Returns the queued ops.
  // reuse = hand a removed person's copy to an added person instead of delete + insert
  // (tasks: kids may not delete; chores never, since each copy's ticks belong to its person).
  function syncGroup(table, key, copies, people, shared, extra, reuse) {
    var want = people.length ? people.slice() : [null];
    var gid = want.length > 1 ? (copies.filter(function (c) { return c.group_id; })[0] || {}).group_id || (copies[0] && copies[0].id) || uuid() : null;
    var ops = [], left = want.slice(), spare = [];
    copies.forEach(function (c) { var i = left.indexOf(c[key] || null); if (i < 0) spare.push(c); else left.splice(i, 1); });
    copies.forEach(function (c) {
      var patch = Object.assign({}, shared);
      if (spare.indexOf(c) >= 0) {
        if (!reuse || !left.length) { ops.push({ table: table, kind: 'delete', id: c.id }); return; }
        patch[key] = left.shift(); Object.assign(patch, extra || {});   // a fresh copy for the new person
      }
      if (want.length > 1 || c.group_id) patch.group_id = gid || c.group_id;
      ops.push({ table: table, kind: 'update', id: c.id, patch: patch });
    });
    left.forEach(function (pid) {
      var row = Object.assign({ id: uuid(), household_id: S.hh.id }, shared, extra || {});
      row[key] = pid; row.group_id = gid;
      ops.push({ table: table, kind: 'insert', id: row.id, row: row });
    });
    return ops;
  }
  function peoplePicker(people, anyLabel) {
    function pill(v, label, on) {
      return '<button type="button" class="pill' + (on ? ' sel' : ' white') + '" data-act="pick-person" data-v="' + v + '" aria-pressed="' + on + '">' + label + '</button>';
    }
    return '<div class="pills wrap">' + pill('', anyLabel, !people.length) + S.members.map(function (m) {
      return pill(m.id, esc(m.display_name), people.indexOf(m.id) >= 0);
    }).join('') + '</div>';
  }

  // ---------- sheets ----------
  function kindPicker(isRem) {
    return '<div class="field">What is it?<div class="pills">' + [['reminder', 'Reminder'], ['task', 'Task']].map(function (o) {
      var on = (o[0] === 'reminder') === isRem;
      return '<button type="button" class="pill' + (on ? ' sel' : ' white') + '" data-act="task-kind" data-v="' + o[0] + '" aria-pressed="' + on + '">' + o[1] + '</button>';
    }).join('') + '</div><span class="muted small">' +
      (isRem ? 'Something happening. The whole family gets the heads-up; nothing to tick.' : 'Something someone has to do, and tick off.') + '</span></div>';
  }
  function whoField() {
    var n = S.sheet.people.length;
    return '<div class="field">Who' + peoplePicker(S.sheet.people, 'Anyone (up for grabs)') +
      (n > 1 ? '<span class="muted small">Each of the ' + n + ' gets their own copy to tick.</span>' : '') + '</div>';
  }
  function sheetHtml() {
    var s = S.sheet;
    if (!s) return '';
    var inner = '';
    if (s.type === 'task') {
      var x = S.tasks.filter(function (t) { return t.id === s.id; })[0];
      if (!x) { S.sheet = null; return ''; }
      var canDelete = isAdult() || (S.me && x.created_by === S.me.id);
      var due = x.due_on || '';
      if (!s.kind) s.kind = x.is_reminder ? 'reminder' : 'task';
      if (!s.people) s.people = groupOf(S.tasks, x).map(function (c) { return c.assignee_id; }).filter(function (v) { return v; });
      if (!('stars' in s)) s.stars = x.stars || null;
      var isRem = s.kind === 'reminder';
      inner = '<h3>' + (isRem ? 'Edit reminder' : 'Edit task') + '</h3><form class="stack" data-form="task" data-id="' + x.id + '">' +
        kindPicker(isRem) +
        '<label class="field">What<input name="title" maxlength="120" required value="' + esc(x.title) + '"></label>' +
        (isRem ? '' : whoField()) +
        (isRem || !isAdult() ? '' : starsField(s.stars)) +
        '<label class="field">Day<input type="date" id="due-date" name="due_on"' + (isRem ? ' required' : '') + ' value="' + esc(due) + '"></label>' +
        '<div class="pills"><button type="button" class="pill white" data-act="set-day" data-v="' + todayStr() + '">Today</button>' +
        '<button type="button" class="pill white" data-act="set-day" data-v="' + addDays(todayStr(), 1) + '">Tomorrow</button>' +
        (isRem ? '' : '<button type="button" class="pill white" data-act="set-day" data-v="">Any day</button>') + '</div>' +
        '<label class="field">Time (optional)<input type="time" name="due_time" value="' + esc((x.due_time || '').slice(0, 5)) + '"></label>' +
        // a task with no time and no reminder gets "At the time" as soon as a time is typed (see the input listener)
        reminderField(remindChoice(x), !x.remind_at && !x.due_time) +
        '<label class="field">Notes<textarea name="notes" rows="2" maxlength="1000">' + esc(x.notes || '') + '</textarea></label>' +
        '<button class="btn">Save</button></form>' +
        '<div class="row">' + (isRem ? '' : '<button class="btn white" data-act="toggle-task" data-id="' + x.id + '" data-close="1">' + (x.status === 'done' ? 'Not done yet' : 'Mark done') + '</button>') +
        (canDelete ? '<button class="btn danger" data-act="delete-task" data-id="' + x.id + '">Delete</button>' : '') + '</div>';
    } else if (s.type === 'new-task') {
      var tmrw = addDays(todayStr(), 1);
      var newRem = s.kind === 'reminder';
      inner = '<h3>' + (newRem ? 'Add a reminder' : 'Add a task') + '</h3><form class="stack" data-form="new-task" autocomplete="off">' +
        kindPicker(newRem) +
        '<label class="field">What<input name="title" maxlength="120" required placeholder="' + (newRem ? 'e.g. Dentist for Khayla' : 'e.g. Pay school fees') + '"></label>' +
        (newRem ? '' : whoField()) +
        (newRem || !isAdult() ? '' : starsField(s.stars)) +
        '<label class="field">Day<input type="date" id="due-date" name="due_on" required min="' + todayStr() + '" value="' + tmrw + '"></label>' +
        '<div class="pills"><button type="button" class="pill white" data-act="set-day" data-v="' + tmrw + '">Tomorrow</button>' +
        '<button type="button" class="pill white" data-act="set-day" data-v="' + addDays(todayStr(), 7) + '">In a week</button></div>' +
        '<label class="field">Time (optional)<input type="time" name="due_time"></label>' +
        reminderField('1440', false) +
        '<label class="field">Notes<textarea name="notes" rows="2" maxlength="1000"></textarea></label>' +
        '<button class="btn">Add</button></form>';
    } else if (s.type === 'chore') {
      var ch = s.id ? choreById(s.id) : null;
      if (s.id && !ch) { S.sheet = null; return ''; }
      var monthlySel = s.repeat === 'monthly';
      function pickPills(act, opts, cur) {
        return opts.map(function (o) {
          var on = String(o[0]) === String(cur);
          return '<button type="button" class="pill' + (on ? ' sel' : ' white') + '" data-act="' + act + '" data-v="' + o[0] + '" aria-pressed="' + on + '">' + o[1] + '</button>';
        }).join('');
      }
      inner = '<h3>' + (ch ? 'Edit chore' : 'Add a chore') + '</h3><form class="stack" data-form="chore" data-id="' + (ch ? ch.id : '') + '" autocomplete="off">' +
        '<label class="field">What<input name="title" maxlength="80" required placeholder="e.g. Make your bed" value="' + esc(ch ? ch.title : '') + '"></label>' +
        '<div class="field">For' + peoplePicker(s.people, 'Anyone (up for grabs)') +
          (s.people.length > 1 ? '<span class="muted small">Each of the ' + s.people.length + ' gets it in their own timetable, with their own tick.</span>' : '') + '</div>' +
        starsField(s.stars) +
        '<div class="field">Parent checks it<div class="pills">' + pickPills('chore-check', [[0, 'No'], [1, 'Yes']], s.check ? 1 : 0) + '</div>' +
          '<span class="muted small">' + (s.check ? 'A kid&#39;s tick earns a star only after a parent taps ✓ Good.' : 'A kid&#39;s tick earns a star straight away.') + '</span></div>' +
        '<div class="field">How often<div class="pills">' + pickPills('chore-repeat', [['weekly', 'Weekly'], ['monthly', 'Monthly']], s.repeat) + '</div></div>' +
        (monthlySel ? '<div class="field">Which week<div class="pills wrap">' +
          pickPills('chore-week', [[1, '1st'], [2, '2nd'], [3, '3rd'], [4, '4th'], [5, 'Last'], [0, 'Any']], s.week) + '</div></div>' : '') +
        '<div class="field">Which days<div class="pills">' + DAY_NAMES.map(function (nm, i) {
          var on = s.days.indexOf(i + 1) >= 0;
          return '<button type="button" class="pill' + (on ? ' sel' : ' white') + '" data-act="chore-day" data-v="' + (i + 1) + '" aria-pressed="' + on + '">' + nm + '</button>';
        }).join('') + '</div><div class="pills">' +
        '<button type="button" class="pill white" data-act="chore-days" data-v="1234567">Every day</button>' +
        '<button type="button" class="pill white" data-act="chore-days" data-v="12345">Weekdays</button>' +
        '<button type="button" class="pill white" data-act="chore-days" data-v="67">Weekends</button></div></div>' +
        (monthlySel ? '<div class="field">Every<div class="pills">' +
          pickPills('chore-every', [[1, '1 month'], [2, '2'], [3, '3'], [6, '6 months']], s.every) + '</div></div>' : '') +
        '<label class="field">Time (optional)<input type="time" name="due_time" value="' + esc((ch && ch.due_time || '').slice(0, 5)) + '"></label>' +
        '<p class="repeat-sum">' + (s.days.length ? describeRepeat({ repeat: s.repeat, month_week: s.week, every_months: s.every, days: s.days }) : 'Pick at least one day') + '</p>' +
        '<p class="muted small hint">' + (!monthlySel ? 'It repeats every week. Each day stands on its own, so a missed day never blocks the next.'
          : s.week === 0 ? 'Can be done any day that month. It shows on Today in the month\'s last week if it isn\'t done.'
            : 'It shows on Today on that day. Ticking it once covers the whole month.') + '</p>' +
        '<button class="btn">' + (ch ? 'Save' : 'Add') + '</button></form>' +
        (ch ? '<button class="btn danger" data-act="delete-chore" data-id="' + ch.id + '">Delete chore' + (groupOf(S.chores, ch).length > 1 ? ' for everyone' : '') + '</button>' : '');
    } else if (s.type === 'rewards') {
      var kid = memberById(s.member);
      if (!kid) { S.sheet = null; return ''; }
      var mine = S.me && kid.id === S.me.id, bal = starsOf(kid.id);
      inner = '<h3>' + (mine ? 'Your stars' : esc(kid.display_name) + '&#39;s stars') + '</h3><div class="starbig">★ ' + bal + '</div>' +
        (mine ? '<p class="muted small center">+1 for each chore or task you tick, +2 for a job you grab, +1 bonus for a perfect day.</p>' : '');
      inner += '<h4>Rewards</h4><div class="stack">' + (S.privileges.length ? privilegesSorted().map(function (pv) {
        var ask = S.requests.filter(function (r) { return r.member_id === kid.id && r.privilege_id === pv.id && (r.status === 'pending' || r.status === 'invited'); })[0];
        var right = '';
        if (mine) {
          var waitFor = ask ? teamOf(ask).filter(function (x) { return x.status === 'invited'; }).map(function (x) { return x.member_id; }) : [];
          var need = canTeam(pv) ? splitOf(pv.stars, kidsList().length).mine : pv.stars;   // the least they could pay, sharing with everyone
          right = ask && ask.status === 'invited' ? '<span class="muted small">' + esc(teamText(ask)) + ' asked you · see Today</span>'
            : ask ? '<span class="muted small">Asked' + (ask.starts_at ? ' for ' + rewardSlot(ask) : '') + ' · ' +
                (waitFor.length ? 'waiting for ' + esc(names(waitFor)) : 'waiting for a parent') + '</span><button class="link small" data-act="cancel-ask" data-id="' + ask.id + '">Cancel</button>'
            : bal >= need ? '<button class="btn small-btn" data-act="ask-reward" data-id="' + pv.id + '">Ask for it</button>'
              : '<span class="muted small">' + (need - bal) + ' to go</span>';
          var on = S.goal === pv.id;
          right = '<button class="pin' + (on ? ' on' : '') + '" data-act="pin-goal" data-id="' + pv.id + '" aria-pressed="' + on + '" aria-label="' + (on ? 'Stop saving for ' : 'Save for ') + esc(pv.title) + '">' + (on ? '★' : '☆') + '</button>' + right;
        } else if (ask) right = '<span class="muted small">Asked</span>';
        return '<div class="rrow"><div class="kbody"><span class="kname">' + esc(pv.title) + '</span><span class="m">' + (pv.minutes ? lengthText(pv.minutes) + ' · ' : '') + pv.stars + ' ★' + (canTeam(pv) ? ' · team' : '') + '</span></div><div class="rright">' + right + '</div></div>';
      }).join('') : '<div class="empty">' + (isAdult() ? 'No rewards yet. Add some in Family → Rewards.' : 'No rewards yet. Ask a parent to add some.') + '</div>') + '</div>';
      if (mine && S.privileges.length) inner += '<p class="muted small">Tap ☆ to save for a reward. It shows on your Today.</p>';
      if (isAdult()) inner += '<button class="btn white" data-act="give-bonus" data-id="' + kid.id + '">+ Give ' + esc(kid.display_name) + ' bonus stars</button>';
      // recent history: earned, bonus, spent
      var hist = [];
      S.starEvents.forEach(function (e) { if (e.member_id === kid.id) hist.push({ at: e.created_at, text: esc(e.title), n: e.stars }); });
      S.bonus.forEach(function (b) { if (b.member_id === kid.id) hist.push({ at: b.created_at, text: esc(b.reason) + (b.kind === 'manual' ? ' (bonus)' : ''), n: b.stars, bonus: b.kind === 'manual' ? b.id : null }); });
      S.requests.forEach(function (r) {
        if (r.member_id !== kid.id || r.status === 'pending' || r.status === 'invited') return;
        var mates = r.group_id ? teamOf(r).filter(function (x) { return x.member_id !== kid.id; }).map(function (x) { return x.member_id; }) : [];
        hist.push({ at: r.decided_at || r.created_at, text: esc(r.title) + (mates.length ? ' · with ' + esc(names(mates)) : '') + (r.starts_at ? ' · ' + rewardSlot(r) : '') +
          (r.status === 'declined' ? (r.decided_by ? ' (not now)' : ' (called off)') : r.status === 'undone' ? ' (undone)' : ''), n: r.status === 'approved' ? -r.stars : 0, req: r.status === 'approved' ? r.id : null });
      });
      hist.sort(function (a, b) { return b.at.localeCompare(a.at); });
      if (hist.length) {
        inner += '<h4>Recent</h4><div class="hist">' + hist.slice(0, 15).map(function (x) {
          var undo = isAdult() && x.req ? '<button class="link small" data-act="undo-reward" data-id="' + x.req + '">Undo</button>'
            : isAdult() && x.bonus ? '<button class="link small" data-act="remove-bonus" data-id="' + x.bonus + '">Remove</button>' : '';
          return '<div class="hrow"><span class="muted small">' + fmtDate(localDateOf(x.at)) + '</span><span class="htext">' + x.text + '</span>' + undo +
            '<span class="hn' + (x.n < 0 ? ' minus' : '') + '">' + (x.n > 0 ? '+' + x.n : x.n < 0 ? '−' + -x.n : '') + '</span></div>';
        }).join('') + '</div>';
      }
    } else if (s.type === 'ask') {
      var ap = privilegeById(s.id);
      if (!ap) { S.sheet = null; return ''; }
      var tmr = addDays(todayStr(), 1);
      if (!s.with) s.with = [];
      var team = canTeam(ap), sp = splitOf(ap.stars, 1 + s.with.length), myBal = starsOf(S.me.id), enough = myBal >= sp.mine;
      var teamHtml = team ? '<div class="field">Team up with (optional)<div class="pills wrap">' + kidsList().filter(function (k) { return k.id !== S.me.id; }).map(function (k) {
          var on = s.with.indexOf(k.id) >= 0;
          return '<button type="button" class="pill' + (on ? ' sel' : ' white') + '" data-act="ask-with" data-v="' + k.id + '" aria-pressed="' + on + '">' + esc(k.display_name) + '</button>';
        }).join('') + '</div><p class="repeat-sum">' + (s.with.length ? 'You pay ' + sp.mine + ' ★ · ' + esc(names(s.with)) + (s.with.length > 1 ? ' pay ' + sp.each + ' ★ each' : ' pays ' + sp.each + ' ★') : 'You pay all ' + ap.stars + ' ★') +
          (enough ? '' : ' · you have ' + myBal) + '</p>' +
          (s.with.length ? '<span class="muted small">They each get asked on their Today. A parent sees it once everyone says yes.</span>' : '') + '</div>' : '';
      if (!ap.minutes) {
        inner = '<h3>Ask for ' + esc(ap.title) + '</h3><p>' + ap.stars + ' ★ · team reward</p><form class="stack" data-form="ask" autocomplete="off">' + teamHtml +
          '<button class="btn"' + (enough ? '' : ' disabled') + '>' + (s.with.length ? 'Ask the team' : 'Ask for it') + '</button></form>';
      } else
      inner = '<h3>When do you want to start?</h3><p><b>' + esc(ap.title) + '</b> · ' + lengthText(ap.minutes) + ' · ' + ap.stars + ' ★</p>' +
        '<form class="stack" data-form="ask" autocomplete="off">' + teamHtml +
        '<button type="button" class="btn white" data-act="ask-now"' + (enough ? '' : ' disabled') + '>Now</button>' +
        '<label class="field">Day<input type="date" id="ask-day" name="day" min="' + todayStr() + '" max="' + addDays(todayStr(), 14) + '" value="' + esc(s.day) + '"></label>' +
        '<div class="pills"><button type="button" class="pill white" data-act="ask-day" data-v="' + todayStr() + '">Today</button>' +
        '<button type="button" class="pill white" data-act="ask-day" data-v="' + tmr + '">Tomorrow</button></div>' +
        '<label class="field">Start time<input type="time" name="time" required value="' + esc(s.time) + '"></label>' +
        '<p class="repeat-sum ask-sum">' + askSummary(ap, s.day, s.time) + '</p>' +
        '<button class="btn"' + (enough ? '' : ' disabled') + '>' + (s.with.length ? 'Ask the team' : 'Ask for it') + '</button></form>';
    } else if (s.type === 'privilege') {
      var pv = s.id ? privilegeById(s.id) : null;
      if (s.id && !pv) { S.sheet = null; return ''; }
      if (!('share' in s)) s.share = !!(pv && pv.shareable);
      inner = '<h3>' + (pv ? 'Change reward' : 'Add a reward') + '</h3><form class="stack" data-form="privilege" data-id="' + (pv ? pv.id : '') + '" autocomplete="off">' +
        '<label class="field">Reward<input name="title" maxlength="60" required placeholder="e.g. 30 min screen time" value="' + esc(pv ? pv.title : '') + '"></label>' +
        '<label class="field">Stars it costs<input name="stars" type="number" inputmode="numeric" min="1" max="999" required value="' + (pv ? pv.stars : '') + '" placeholder="e.g. 10"></label>' +
        '<label class="field">How long (for things like screen time)<select name="minutes">' + LENGTHS.map(function (o) {
          return '<option value="' + o[0] + '"' + (String((pv && pv.minutes) || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></label>' +
        '<p class="muted small hint">Timed rewards: the kid picks a start time when asking. It shows on Today with its start and finish, and their phone says when time is up.</p>' +
        '<div class="field">Kids can team up<div class="pills">' + [[0, 'No'], [1, 'Yes']].map(function (o) {
          var on = (o[0] === 1) === s.share;
          return '<button type="button" class="pill' + (on ? ' sel' : ' white') + '" data-act="priv-share" data-v="' + o[0] + '" aria-pressed="' + on + '">' + o[1] + '</button>';
        }).join('') + '</div><span class="muted small">' + (s.share ? 'Kids can share the cost: one asks and picks who joins, each pays part, and you approve once for everyone.' : 'Each kid pays the whole price.') + '</span></div>' +
        '<button class="btn">' + (pv ? 'Save' : 'Add') + '</button></form>' +
        (pv ? '<button class="btn danger" data-act="delete-privilege" data-id="' + pv.id + '">Delete reward</button>' : '');
    } else if (s.type === 'bonus') {
      var ks2 = kidsList();
      if (!ks2.length) { S.sheet = null; return ''; }
      if (!memberById(s.member)) s.member = ks2[0].id;
      inner = '<h3>Give bonus stars</h3><form class="stack" data-form="bonus" autocomplete="off">' +
        (ks2.length > 1 ? '<div class="field">To<div class="pills wrap">' + ks2.map(function (k) {
          var on = k.id === s.member;
          return '<button type="button" class="pill' + (on ? ' sel' : ' white') + '" data-act="bonus-kid" data-v="' + k.id + '" aria-pressed="' + on + '">' + esc(k.display_name) + '</button>';
        }).join('') + '</div></div>' : '<p>To <b>' + esc(ks2[0].display_name) + '</b></p>') +
        '<div class="field">Stars<div class="pills">' + [1, 2, 3, 5, 10].map(function (n) {
          var on = n === s.stars;
          return '<button type="button" class="pill' + (on ? ' sel' : ' white') + '" data-act="bonus-stars" data-v="' + n + '" aria-pressed="' + on + '">+' + n + '</button>';
        }).join('') + '</div></div>' +
        '<label class="field">What for<input name="reason" maxlength="80" required placeholder="e.g. Helped Grandma"></label>' +
        '<button class="btn">Give ★ ' + s.stars + '</button></form>';
    } else if (s.type === 'item') {
      var it = S.items.filter(function (i) { return i.id === s.id; })[0];
      if (!it) { S.sheet = null; return ''; }
      inner = '<h3>Edit item</h3><form class="stack" data-form="item" data-id="' + it.id + '">' +
        '<label class="field">Item<input name="name" maxlength="80" required value="' + esc(it.name) + '"></label>' +
        '<label class="field">How many (optional)<input name="qty" maxlength="30" value="' + esc(it.quantity_text || '') + '" placeholder="e.g. 2 packs"></label>' +
        '<label class="field">Shop<select name="shop"><option value="">Any shop</option>' + shopsSorted().map(function (sh) {
          return '<option value="' + sh.id + '"' + (sh.id === it.shop_id ? ' selected' : '') + '>' + esc(sh.name) + '</option>';
        }).join('') + '</select></label>' +
        '<button class="btn">Save</button></form><button class="btn danger" data-act="delete-item" data-id="' + it.id + '">Remove from list</button>';
    } else if (s.type === 'shop') {
      var sh = s.id ? shopById(s.id) : null;
      if (s.id && !sh) { S.sheet = null; return ''; }
      var taken = S.shops.map(function (x) { return x.name.toLowerCase(); });
      inner = '<h3>' + (sh ? 'Edit shop' : 'New shop') + '</h3><form class="stack" data-form="shop" data-id="' + (sh ? sh.id : '') + '" autocomplete="off">' +
        '<label class="field">Shop name<input name="name" maxlength="40" required placeholder="Watsons" value="' + esc(sh ? sh.name : '') + '"></label>' +
        (sh ? '' : '<div class="pills wrap">' + SHOP_SUGGESTIONS.filter(function (n) { return taken.indexOf(n.toLowerCase()) < 0; }).map(function (n) {
          return '<button type="button" class="pill white" data-act="shop-suggest" data-v="' + esc(n) + '">' + esc(n) + '</button>';
        }).join('') + '</div>') +
        '<button class="btn">' + (sh ? 'Save' : 'Add shop') + '</button></form>' +
        (sh ? '<button class="btn danger" data-act="delete-shop" data-id="' + sh.id + '">Delete shop</button><p class="muted small hint">Its items move to Any shop.</p>' : '');
    } else if (s.type === 'member' || s.type === 'new-member') {
      var m = s.type === 'member' ? memberById(s.id) : { display_name: '', role: 'child', avatar_color: COLORS[S.members.length % COLORS.length] };
      if (!m) { S.sheet = null; return ''; }
      var color = s.color || m.avatar_color;
      var you = S.me && m.id === S.me.id;
      inner = '<h3>' + (s.type === 'member' ? esc(m.display_name) : 'Add a person') + '</h3><form class="stack" data-form="member" data-id="' + (m.id || '') + '">' +
        '<label class="field">Name<input name="name" maxlength="30" required value="' + esc(m.display_name) + '"></label>' +
        (s.type === 'new-member' ? '<label class="field">They are<select name="role"><option value="child">A kid</option><option value="adult">A parent / adult</option></select></label>' : '') +
        '<div class="field">Colour<div class="swatches">' + COLORS.map(function (c) {
          return '<button type="button" class="swatch' + (c === color ? ' sel' : '') + '" style="background:' + c + '" data-act="pick-color" data-v="' + c + '" aria-label="Colour"></button>';
        }).join('') + '</div></div>' +
        '<button class="btn">' + (s.type === 'member' ? 'Save' : 'Add') + '</button></form>' +
        (s.type === 'member' && isAdult() && !you ? '<button class="btn danger" data-act="remove-member" data-id="' + m.id + '">Remove from household</button>' : '');
      if (s.type === 'new-member') inner += '<p class="muted small">After adding, tap <b>Join code</b> next to their name to connect their phone. Kids only need a name; no email.</p>';
    } else if (s.type === 'code') {
      var who = memberById(s.id);
      inner = '<h3>Join code for ' + esc(who ? who.display_name : '') + '</h3><div class="code">' + esc(s.code.slice(0, 4) + ' ' + s.code.slice(4)) + '</div>' +
        '<p>On ' + esc(who ? who.display_name : 'their') + '\'s phone, open the app and tap ' +
        (who && who.role === 'adult' ? '<b>Sign in with email</b>, then enter this code.' : '<b>I have a join code</b>.') +
        ' It works once, for 7 days.' + (who && who.user_id ? ' Using it moves them to the new phone.' : '') + '</p>';
    } else if (s.type === 'household') {
      inner = '<h3>Household name</h3><form class="stack" data-form="household"><label class="field">Name<input name="name" maxlength="60" required value="' + esc(S.hh.name) + '"></label><button class="btn">Save</button></form>';
    }
    return '<div class="scrim" data-act="close-sheet"><div class="sheet" role="dialog" aria-modal="true">' + inner +
      '<button class="link" data-act="close-sheet">Close</button></div></div>';
  }

  // ---------- render ----------
  // ---------- What's new ----------
  function newsFor(note) {
    var role = S.me && S.me.role;
    return note.items.filter(function (it) { return !it.for || it.for === role; });
  }
  function newsToShow() {
    if (S.newsAll) return NOTES;                              // opened from Family: show them all
    var seen = LS.get('seen', null);
    if (seen === VERSION) return [];
    for (var i = 0; i < NOTES.length; i++) if (NOTES[i].v === seen) return NOTES.slice(0, i);
    return NOTES.slice(0, 1);                                 // never seen any: just the latest
  }
  function newsHtml() {
    if (!S.me) return '';
    var list = newsToShow().filter(function (n) { return newsFor(n).length; });
    if (!list.length) return '';
    return '<div class="news" role="dialog" aria-modal="true" aria-labelledby="news-h"><div class="news-card">' +
      '<button class="news-x" data-act="close-news" aria-label="Close">&#10005;</button>' +
      '<h3 id="news-h">What&#39;s new</h3>' + list.map(function (n) {
        return '<h4>' + esc(n.date) + '</h4><ul>' + newsFor(n).map(function (it) { return '<li>' + it.t + '</li>'; }).join('') + '</ul>';
      }).join('') + '</div></div>';
  }

  function render() {
    if (S.dragging) { S.renderLater = true; return; }   // redraw once the card is dropped
    var root = document.getElementById('app');
    // keep what people are typing across re-renders (live updates arrive any time)
    function keyOf(el) {
      var f = el.closest('form');
      return (f ? f.getAttribute('data-form') + '/' + (f.getAttribute('data-id') || '') : '') + ':' + (el.id || el.name);
    }
    var keep = {}, focusKey = null, selStart = null;
    Array.prototype.forEach.call(root.querySelectorAll('input,textarea,select'), function (el) {
      if ((!el.id && !el.name) || el.hasAttribute('data-nokeep')) return;
      keep[keyOf(el)] = el.type === 'checkbox' ? el.checked : el.value;
    });
    var ae = document.activeElement;
    if (ae && root.contains(ae) && (ae.id || ae.name)) {
      focusKey = keyOf(ae);
      try { selStart = ae.selectionStart; } catch (e) { selStart = null; }
    }
    var sheetOpen = !!root.querySelector('.sheet');

    var html;
    if (S.view === 'auth') html = '<div class="screen">' + viewAuth() + '</div>';
    else if (S.view === 'onboard') html = '<div class="screen">' + viewOnboard() + '</div>';
    else if (S.view === 'main' && S.hh) {
      var body = S.tab === 'shopping' ? viewShopping() : S.tab === 'family' ? viewFamily() : S.tab === 'upcoming' ? viewUpcoming()
        : S.tab === 'chores' ? viewChores() : viewToday();
      var dock = S.tab === 'shopping' ? dockShopping() : S.tab === 'family' ? '' : S.tab === 'upcoming' ? dockUpcoming()
        : S.tab === 'chores' ? dockChores() : dockToday();
      var pending = S.outbox.length;
      var banner = !S.online ? '<div class="banner">Offline. You can still tick things off; changes will sync when you\'re back online.</div>'
        : pending ? '<div class="banner">Syncing ' + pending + ' change' + (pending > 1 ? 's' : '') + '…</div>' : '';
      html = '<div class="screen with-nav"' + (S.tab === 'family' ? ' style="padding-bottom:calc(90px + env(safe-area-inset-bottom))"' : '') + '>' + banner + body + '</div>' +
        '<div class="dock">' + (dock ? '<div class="dock-inner">' + dock + '</div>' : '') +
        '<nav class="nav"><div class="nav-inner">' +
        ['today', 'chores', 'upcoming', 'shopping', 'family'].map(function (t) {
          var toBuy = S.items.filter(function (i) { return !i.checked; }).length;
          var label = t === 'today' ? 'Today' : t === 'chores' ? 'Chores' : t === 'upcoming' ? 'Upcoming' : t === 'shopping' ? 'Shopping' + (toBuy ? ' <span class="badge" aria-label="(' + toBuy + ' to buy)">' + toBuy + '</span>' : '') : 'Family';
          return '<button class="' + (S.tab === t ? 'active' : '') + '" data-act="tab" data-tab="' + t + '">' + label + '</button>';
        }).join('') + '</div></nav></div>' + sheetHtml() + newsHtml();
    } else {
      html = '<div class="screen"><p class="muted center">Loading…</p></div>';
    }
    root.innerHTML = html;

    var stillSheet = !!root.querySelector('.sheet');
    Array.prototype.forEach.call(root.querySelectorAll('input,textarea,select'), function (el) {
      if (!el.id && !el.name) return;
      var k = keyOf(el);
      if (!(k in keep)) return;
      if (sheetOpen !== stillSheet && el.closest('.sheet')) return; // a freshly opened sheet starts clean
      if (el.type === 'checkbox') el.checked = keep[k]; else el.value = keep[k];
      if (k === focusKey) {
        el.focus();
        try { if (selStart != null) el.setSelectionRange(selStart, selStart); } catch (e) { /* not a text field */ }
      }
    });
  }

  // ---------- Celebrations (kids only): a confetti pop and "+N ★" when they tick something,
  // and a big "Perfect day!" when the last thing of the day is done. Drawn in #fx, outside #app,
  // so re-renders don't cut them short. Calmer (no flying bits) when the phone asks for less motion.
  var FX_COLORS = {
    sunny: ['#FFC93C', '#FF8A7A', '#3DCBA8', '#7FB3FF', '#B9A8FF'], midnight: ['#ECEDEF', '#9AA4B2', '#5B6270', '#FFFFFF'],
    rose: ['#F2B8C8', '#E07A97', '#FFD6A5', '#B8E0D2'], pixel: ['#6CC24A', '#F7D23E', '#E8524A', '#3B82F6'],
    kawaii: ['#FFB8D6', '#B8E6FF', '#FFF1A8', '#CDB8FF', '#B8F2D8']
  };
  function fxLayer() {
    var l = document.getElementById('fx');
    if (!l) { l = document.createElement('div'); l.id = 'fx'; l.setAttribute('aria-hidden', 'true'); document.body.appendChild(l); }
    return l;
  }
  function lessMotion() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function confettiBit(cls, x, y, color) {
    var b = document.createElement('span');
    var shape = S.theme === 'pixel' ? ' sq' : S.theme === 'kawaii' ? ' heart' : S.theme === 'midnight' ? ' dash' : '';
    b.className = cls + shape;
    if (shape === ' heart') { b.textContent = '♥'; b.style.color = color; } else b.style.background = color;
    b.style.left = x + 'px'; b.style.top = y + 'px';
    return b;
  }
  function burst(x, y, n) {
    if (lessMotion()) return;
    var layer = fxLayer(), cols = FX_COLORS[S.theme] || FX_COLORS.sunny;
    for (var i = 0; i < n; i++) {
      var a = (Math.PI * 2 * i) / n + Math.random() * 0.5, d = 40 + Math.random() * 50;
      var b = confettiBit('confetti', x, y, cols[i % cols.length]);
      b.style.setProperty('--dx', Math.round(Math.cos(a) * d) + 'px');
      b.style.setProperty('--dy', Math.round(Math.sin(a) * d - 20) + 'px');
      b.style.setProperty('--r', Math.round(Math.random() * 360) + 'deg');
      layer.appendChild(b);
      setTimeout(function (el) { return function () { el.remove(); }; }(b), 1000);
    }
  }
  // "+3 ★" rises from the tick and flies into the kid's star count, which gives a little bounce
  function flyStars(x, y, text) {
    var layer = fxLayer(), t = document.createElement('span');
    t.className = 'fx-earn'; t.textContent = text;
    t.style.left = x + 'px'; t.style.top = y + 'px';
    layer.appendChild(t);
    var pill = document.querySelector('.starpill');
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (pill && !lessMotion()) {
          var r = pill.getBoundingClientRect();
          t.style.transform = 'translate(' + (r.left + r.width / 2 - x) + 'px,' + (r.top + r.height / 2 - y) + 'px) translate(-50%,-50%) scale(.5)';
        } else t.style.transform = 'translate(-50%,-160%)';
        t.style.opacity = '0';
      });
    });
    setTimeout(function () {
      t.remove();
      var p2 = document.querySelector('.starpill');
      if (p2) { p2.classList.remove('bump'); void p2.offsetWidth; p2.classList.add('bump'); }
    }, 950);
  }
  function celebrateTick(rect, stars, waiting) {
    var x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    burst(x, y, waiting ? 8 : 16);
    flyStars(x, y, waiting ? 'Sent to a parent ✓' : '+' + stars + ' ★');
    if (navigator.vibrate) { try { navigator.vibrate(20); } catch (e) { /* not allowed */ } }
  }
  function celebrateDay() {
    var layer = fxLayer();
    var old = document.querySelector('.fx-day'); if (old) old.remove();
    var box = document.createElement('div');
    box.className = 'fx-day';
    box.innerHTML = '<div class="fx-msg"><div class="fx-big">★</div><div class="fx-title">Perfect day!</div>' +
      '<div class="fx-sub">You did everything today. Your bonus star comes after midnight.</div></div>';
    box.setAttribute('role', 'status');
    document.body.appendChild(box);
    if (!lessMotion()) {
      var cols = FX_COLORS[S.theme] || FX_COLORS.sunny, w = window.innerWidth;
      for (var i = 0; i < 70; i++) {
        var b = confettiBit('fall', Math.random() * w, -20, cols[i % cols.length]);
        b.style.animationDelay = Math.round(Math.random() * 900) + 'ms';
        b.style.animationDuration = (1800 + Math.round(Math.random() * 1200)) + 'ms';
        b.style.setProperty('--sway', Math.round(Math.random() * 80 - 40) + 'px');
        layer.appendChild(b);
        setTimeout(function (el) { return function () { el.remove(); }; }(b), 4200);
      }
    }
    function close() { box.classList.add('out'); setTimeout(function () { box.remove(); }, 300); }
    box.addEventListener('click', close);
    setTimeout(close, 3500);
    if (navigator.vibrate) { try { navigator.vibrate([30, 60, 30]); } catch (e) { /* not allowed */ } }
  }
  // wrap a kid's tick: celebrate it, and the whole day when this was the last thing
  function withCelebration(el, stars, waiting, doTick) {
    var rect = el.getBoundingClientRect();
    var before = todayModel();
    doTick();
    celebrateTick(rect, stars, waiting);
    var after = todayModel();
    if (after.total && after.done === after.total && before.done < before.total) setTimeout(celebrateDay, 700);
  }

  // ---------- actions ----------
  function addTask(title, opts) {
    title = (title || '').trim();
    if (!title) return;
    var row = Object.assign({
      id: uuid(), household_id: S.hh.id, title: title, assignee_id: S.forWho || null,
      due_on: todayStr(), status: 'open'
    }, opts || {});
    queue({ table: 'tasks', kind: 'insert', id: row.id, row: row });
  }

  function enablePush() {
    var key = CFG.VAPID_PUBLIC_KEY || '';
    if (/CHANGE-ME/.test(key) || key.length < 80) { toast('Notifications are not set up yet (VAPID key missing in config.js).'); return; }
    navigator.serviceWorker.ready.then(function (reg) {
      return Notification.requestPermission().then(function (perm) {
        if (perm !== 'granted') throw new Error('Notifications were not allowed.');
        return reg.pushManager.getSubscription().then(function (s) {
          if (s) return s;
          var pad2 = '='.repeat((4 - key.length % 4) % 4);
          var raw = atob((key + pad2).replace(/-/g, '+').replace(/_/g, '/'));
          var arr = new Uint8Array(raw.length);
          for (var i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: arr });
        });
      });
    }).then(function (sub) {
      var j = sub.toJSON();
      return sb.rpc('save_push_subscription', {
        p_household: S.hh.id, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_user_agent: navigator.userAgent
      }).then(function (r) { if (r.error) throw r.error; });
    }).then(function () {
      S.pushState = 'on'; LS.set('push', 'on'); render(); toast('Notifications are on.');
    }).catch(function (e) { toast(e.message || 'Could not turn on notifications.'); render(); });
  }

  function checkPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (s) {
      var st = s && window.Notification && Notification.permission === 'granted' ? 'on' : 'off';
      if (st !== S.pushState) { S.pushState = st; render(); }
    }).catch(function () { /* ignore */ });
  }

  function busy(on) { S.busy = on; render(); }

  var actions = {
    'theme': function (el) { S.theme = applyTheme(el.getAttribute('data-v')); LS.set('theme', S.theme); render(); },
    'tab': function (el) { S.tab = el.getAttribute('data-tab'); LS.set('tab', S.tab); S.sheet = null; render(); window.scrollTo(0, 0); if (S.tab === 'family') checkPush(); },
    'toggle-task': function (el) {
      var id = el.getAttribute('data-id');
      var x = S.tasks.filter(function (t) { return t.id === id; })[0];
      if (!x) return;
      if (el.getAttribute('data-close')) S.sheet = null;
      var tick = function () { queue({ table: 'tasks', kind: 'update', id: id, patch: { status: x.status === 'done' ? 'open' : 'done' } }); };
      if (isKid() && x.status !== 'done' && x.assignee_id === S.me.id) withCelebration(el, taskStars(x), false, tick);
      else tick();
    },
    'grab': function (el) {
      var gx = S.tasks.filter(function (t) { return t.id === el.getAttribute('data-id'); })[0];
      if (gx) gx.grabbed = true;
      queue({ table: 'tasks', kind: 'update', id: el.getAttribute('data-id'), patch: { assignee_id: S.me.id } });
      toast('It\'s yours!');
    },
    'edit-task': function (el) { S.sheet = { type: 'task', id: el.getAttribute('data-id') }; render(); },
    'chores-for': function (el) { S.choresFor = el.getAttribute('data-id'); render(); },
    'kid-chores': function (el) {
      S.choresFor = el.getAttribute('data-id'); S.weekOffset = 0; S.tab = 'chores'; LS.set('tab', S.tab); render(); window.scrollTo(0, 0);
    },
    'week': function (el) { S.weekOffset += Number(el.getAttribute('data-v')); render(); },
    'week-now': function () { S.weekOffset = 0; render(); },
    'chore-tick': function (el) {
      var c = choreById(el.getAttribute('data-id')), d = el.getAttribute('data-d');
      if (!c || !canTick(c) || d > todayStr()) return;
      var tk = choreTick(c, d);
      var tick = function () {
        if (tk) queue({ table: 'chore_done', kind: 'update', id: tk.id, patch: { done: !tk.done } });
        else {
          var row = { id: uuid(), household_id: S.hh.id, chore_id: c.id, on_date: tickKey(c, d), done: true };
          queue({ table: 'chore_done', kind: 'insert', id: row.id, row: row });
        }
      };
      if (!(tk && tk.done)) {                  // stay in place a moment so the tick (and celebration) shows, then fold
        S.justDone[c.id] = true;
        setTimeout(function () { delete S.justDone[c.id]; render(); }, 1600);
      }
      if (isKid() && !(tk && tk.done)) withCelebration(el, choreStars(c), !!c.needs_check, tick);
      else tick();
    },
    'new-chore': function () {
      if (!isAdult()) return;
      var who = choresWho();
      S.sheet = { type: 'chore', people: who && who !== ANYONE ? [who] : [], days: [1, 2, 3, 4, 5, 6, 7], repeat: 'weekly', week: 1, every: 1, check: false }; render();
      var t = document.querySelector('form[data-form=chore] input[name=title]'); if (t) t.focus();
    },
    'edit-chore': function (el) {
      var c = choreById(el.getAttribute('data-id'));
      if (!c || !isAdult()) return;
      S.sheet = { type: 'chore', id: c.id, days: c.days.slice(), repeat: c.repeat || 'weekly', check: !!c.needs_check, stars: c.stars || null,
        people: groupOf(S.chores, c).map(function (g) { return g.member_id; }).filter(function (v) { return v; }),
        week: c.month_week == null ? 1 : c.month_week, every: c.every_months || 1 }; render();
    },
    'chore-day': function (el) {
      var v = Number(el.getAttribute('data-v')), i = S.sheet.days.indexOf(v);
      if (i >= 0) S.sheet.days.splice(i, 1); else S.sheet.days.push(v);
      render();
    },
    'chore-days': function (el) { S.sheet.days = el.getAttribute('data-v').split('').map(Number); render(); },
    'chore-repeat': function (el) { S.sheet.repeat = el.getAttribute('data-v'); render(); },
    'chore-week': function (el) { S.sheet.week = Number(el.getAttribute('data-v')); render(); },
    'chore-every': function (el) { S.sheet.every = Number(el.getAttribute('data-v')); render(); },
    'chore-grab': function (el) {
      var c = choreById(el.getAttribute('data-id')), t = todayStr();
      if (!c || !S.me) return;
      var tk = choreTick(c, t);
      if (tk) queue({ table: 'chore_done', kind: 'update', id: tk.id, patch: { claimed_by: S.me.id } });
      else {
        var row = { id: uuid(), household_id: S.hh.id, chore_id: c.id, on_date: tickKey(c, t), done: false, claimed_by: S.me.id };
        queue({ table: 'chore_done', kind: 'insert', id: row.id, row: row });
      }
      toast('It\'s yours!');
    },
    'delete-chore': function (el) {
      var c = choreById(el.getAttribute('data-id'));
      if (!c) return;
      if (S.sheet.confirm !== c.id) { S.sheet.confirm = c.id; el.textContent = 'Tap again to delete "' + c.title + '" and its ticks'; return; }
      S.sheet = null;
      var ids = groupOf(S.chores, c).map(function (g) { return g.id; });
      S.choreDone = S.choreDone.filter(function (d) { return ids.indexOf(d.chore_id) < 0; });
      queueMany(ids.map(function (id) { return { table: 'chores', kind: 'delete', id: id }; }));
      toast('Chore deleted.');
    },
    'rewards': function (el) { S.sheet = { type: 'rewards', member: el.getAttribute('data-id') || (S.me && S.me.id) }; render(); },
    'pin-goal': function (el) { var id = el.getAttribute('data-id'); S.goal = S.goal === id ? null : id; LS.set('goal', S.goal); render(); },
    'ask-reward': function (el) {
      var pv = privilegeById(el.getAttribute('data-id'));
      if (!pv) return;
      if (pv.minutes || canTeam(pv)) { S.sheet = { type: 'ask', id: pv.id, day: todayStr(), time: nextQuarter(), with: [] }; render(); return; }
      el.disabled = true;
      sendAsk(pv.id, null);
    },
    'ask-now': function () { sendAsk(S.sheet.id, new Date().toISOString(), S.sheet.with); },
    'ask-with': function (el) {
      var v = el.getAttribute('data-v'), w = S.sheet.with, i = w.indexOf(v);
      if (i >= 0) w.splice(i, 1); else w.push(v);
      render();
    },
    'share-answer': function (el) {
      if (!S.online) { toast('You need to be online for that.'); return; }
      var yes = el.getAttribute('data-v') === '1';
      el.disabled = true;
      sb.rpc('answer_share', { p_request: el.getAttribute('data-id'), p_yes: yes }).then(function (r) {
        if (r.error) { toast(r.error.message); render(); return; }
        toast(yes ? 'You\'re in! A parent will see it once everyone says yes.' : 'Okay, it\'s called off.');
        refreshRequests();
      });
    },
    'priv-share': function (el) { S.sheet.share = el.getAttribute('data-v') === '1'; render(); },
    'ask-day': function (el) { var d = document.getElementById('ask-day'); if (d) { d.value = el.getAttribute('data-v'); S.sheet.day = d.value; updateAskSum(); } },
    'cancel-ask': function (el) {
      if (!S.online) { toast('You need to be online for that.'); return; }
      var cr = S.requests.filter(function (r) { return r.id === el.getAttribute('data-id'); })[0];
      (cr && cr.group_id ? sb.rpc('answer_share', { p_request: cr.id, p_yes: false })     // a team ask is called off for everyone
        : sb.from('star_requests').delete().eq('id', el.getAttribute('data-id'))).then(function (r) {
        if (r.error) toast(r.error.message); refreshRequests();
      });
    },
    'decide': function (el) {
      if (!S.online) { toast('You need to be online for that.'); return; }
      var ok = el.getAttribute('data-v') === '1', id = el.getAttribute('data-id');
      var rq = S.requests.filter(function (r) { return r.id === id; })[0], kid = rq && memberById(rq.member_id);
      el.disabled = true;
      sb.rpc('decide_reward', { p_request: id, p_approve: ok }).then(function (r) {
        if (r.error) { toast(r.error.message); render(); return; }
        if (rq) { rq.status = ok ? 'approved' : 'declined'; rq.decided_at = new Date().toISOString(); }
        toast(ok ? 'Approved. ' + (kid ? kid.display_name + '\'s' : 'Their') + ' stars were taken off.' : 'Okay, not now.');
        refreshRequests();
      });
    },
    'undo-reward': function (el) {
      var id = el.getAttribute('data-id');
      if (S.sheet && S.sheet.confirm !== id) { S.sheet.confirm = id; el.textContent = 'Tap again to undo'; return; }
      if (!S.online) { toast('You need to be online for that.'); return; }
      sb.rpc('undo_reward', { p_request: id }).then(function (r) {
        if (r.error) { toast(r.error.message); return; }
        toast('Undone. The stars are back.'); refreshRequests();
      });
    },
    'check': function (el) {
      if (!S.online) { toast('You need to be online for that.'); return; }
      var id = el.getAttribute('data-id'), ok = el.getAttribute('data-v') === '1';
      sb.rpc('check_chore', { p_tick: id, p_ok: ok }).then(function (r) {
        if (r.error) { toast(r.error.message); return; }
        var d = S.choreDone.filter(function (x) { return x.id === id; })[0];
        if (d) { if (ok) d.confirmed_by = S.me.id; else { d.done = false; d.done_by = null; d.done_at = null; } }
        toast(ok ? 'Checked. Star given.' : 'Sent back to do again.');
        saveCache(); render(); refreshStars();
      });
    },
    'new-privilege': function () { if (isAdult()) { S.sheet = { type: 'privilege' }; render(); var t = document.querySelector('form[data-form=privilege] input[name=title]'); if (t) t.focus(); } },
    'edit-privilege': function (el) { if (isAdult()) { S.sheet = { type: 'privilege', id: el.getAttribute('data-id') }; render(); } },
    'delete-privilege': function (el) {
      var pv = privilegeById(el.getAttribute('data-id'));
      if (!pv) return;
      if (S.sheet.confirm !== pv.id) { S.sheet.confirm = pv.id; el.textContent = 'Tap again to delete ' + pv.title; return; }
      S.sheet = null;
      if (S.goal === pv.id) { S.goal = null; LS.set('goal', null); }
      queue({ table: 'privileges', kind: 'delete', id: pv.id });
      toast('Reward deleted.');
    },
    'give-bonus': function (el) { if (isAdult()) { S.sheet = { type: 'bonus', member: el.getAttribute('data-id') || null, stars: 1 }; render(); } },
    'bonus-kid': function (el) { S.sheet.member = el.getAttribute('data-v'); render(); },
    'bonus-stars': function (el) { S.sheet.stars = Number(el.getAttribute('data-v')); render(); },
    'remove-bonus': function (el) {
      var id = el.getAttribute('data-id');
      if (S.sheet && S.sheet.confirm !== id) { S.sheet.confirm = id; el.textContent = 'Tap again to remove'; return; }
      queue({ table: 'star_bonus', kind: 'delete', id: id });
      refreshStars();
      toast('Bonus removed.');
    },
    'pick-stars': function (el) { var v = el.getAttribute('data-v'); S.sheet.stars = v ? Number(v) : null; render(); },
    'chore-check': function (el) { S.sheet.check = el.getAttribute('data-v') === '1'; render(); },
    'up-tab': function (el) { S.upTab = el.getAttribute('data-v'); LS.set('upTab', S.upTab); render(); },
    'task-kind': function (el) { S.sheet.kind = el.getAttribute('data-v'); render(); },
    'pick-person': function (el) {
      var v = el.getAttribute('data-v'), p = S.sheet.people;
      if (!v) S.sheet.people = [];
      else if (p.indexOf(v) >= 0) p.splice(p.indexOf(v), 1);
      else p.push(v);
      render();
    },
    'new-task': function () { S.sheet = { type: 'new-task', kind: S.upTab === 'tasks' ? 'task' : 'reminder', people: [] }; render(); var t = document.querySelector('form[data-form=new-task] input[name=title]'); if (t) t.focus(); },
    'delete-task': function (el) {
      var x = S.tasks.filter(function (t) { return t.id === el.getAttribute('data-id'); })[0];
      if (!x) return;
      S.sheet = null;
      queueMany(groupOf(S.tasks, x).map(function (c) { return { table: 'tasks', kind: 'delete', id: c.id }; }));
      toast('Deleted.');
    },
    'set-day': function (el) { var d = document.getElementById('due-date'); if (d) d.value = el.getAttribute('data-v'); },
    'toggle-earlier': function () { S.showEarlier = !S.showEarlier; render(); },
    'toggle-done-chores': function () { S.showDoneChores = !S.showDoneChores; render(); },
    'for': function (el) { S.forWho = el.getAttribute('data-id') || null; render(); },
    'quick': function (el) { addTask(el.getAttribute('data-title')); toast('Added "' + el.getAttribute('data-title') + '"'); },
    'toggle-item': function (el) {
      var id = el.getAttribute('data-id');
      var it = S.items.filter(function (i) { return i.id === id; })[0];
      if (it) queue({ table: 'shopping_items', kind: 'update', id: id, patch: { checked: !it.checked } });
    },
    'edit-item': function (el) { S.sheet = { type: 'item', id: el.getAttribute('data-id') }; render(); },
    'delete-item': function (el) { S.sheet = null; queue({ table: 'shopping_items', kind: 'delete', id: el.getAttribute('data-id') }); },
    'shop-tick': function (el) {                       // tick off (or put back) everything for one shop
      var id = el.getAttribute('data-id') || null;
      var items = itemsOf(id);
      var allDone = items.length && items.every(function (x) { return x.checked; });
      queueMany(items.filter(function (x) { return x.checked === allDone; }).map(function (x) {
        return { table: 'shopping_items', kind: 'update', id: x.id, patch: { checked: !allDone } };
      }));
    },
    'clear-shop': function (el) {
      var items = itemsOf(el.getAttribute('data-id') || null).filter(function (x) { return x.checked; });
      queueMany(items.map(function (x) { return { table: 'shopping_items', kind: 'delete', id: x.id }; }));
      if (items.length) toast('Cleared ' + items.length + (items.length > 1 ? ' items.' : ' item.'));
    },
    'add-to': function (el) {
      S.addShop = el.getAttribute('data-id') || null; LS.set('addShop', S.addShop); render();
      var n = document.getElementById('add-item'); if (n) n.focus();
    },
    'new-shop': function () {
      S.sheet = { type: 'shop' }; render();
      var n = document.querySelector('form[data-form=shop] input[name=name]'); if (n) n.focus();
    },
    'edit-shop': function (el) { if (isAdult()) { S.sheet = { type: 'shop', id: el.getAttribute('data-id') }; render(); } },
    'shop-suggest': function (el) {
      var n = document.querySelector('form[data-form=shop] input[name=name]'); if (n) { n.value = el.getAttribute('data-v'); n.focus(); }
    },
    'delete-shop': function (el) {
      var sh = shopById(el.getAttribute('data-id'));
      if (!sh) return;
      if (S.sheet.confirm !== sh.id) { S.sheet.confirm = sh.id; el.textContent = 'Tap again to delete ' + sh.name; return; }
      S.sheet = null;
      forgetShop(sh.id);
      queue({ table: 'shops', kind: 'delete', id: sh.id });
      toast(sh.name + ' deleted. Its items are under Any shop.');
    },
    'edit-member': function (el) { S.sheet = { type: 'member', id: el.getAttribute('data-id') }; render(); },
    'add-member': function () { S.sheet = { type: 'new-member' }; render(); },
    'pick-color': function (el) {
      S.sheet.color = el.getAttribute('data-v');
      Array.prototype.forEach.call(document.querySelectorAll('.swatch'), function (s) { s.classList.toggle('sel', s === el); });
    },
    'invite': function (el) {
      var id = el.getAttribute('data-id');
      if (!S.online) { toast('You need to be online for that.'); return; }
      sb.rpc('create_invite', { p_member_id: id }).then(function (r) {
        if (r.error) { toast(r.error.message); return; }
        S.sheet = { type: 'code', id: id, code: r.data }; render();
      });
    },
    'remove-member': function (el) {
      var m = memberById(el.getAttribute('data-id'));
      if (!m) return;
      if (S.sheet.confirm !== m.id) { S.sheet.confirm = m.id; el.textContent = 'Tap again to remove ' + m.display_name; return; }
      sb.from('members').delete().eq('id', m.id).then(function (r) {
        if (r.error) { toast(r.error.message); return; }
        S.members = S.members.filter(function (x) { return x.id !== m.id; });
        S.sheet = null; render(); toast(m.display_name + ' removed.');
      });
    },
    'edit-household': function () { S.sheet = { type: 'household' }; render(); },
    'close-news': function () { LS.set('seen', VERSION); S.newsAll = false; render(); },
    'open-news': function () { S.newsAll = true; render(); },
    'close-sheet': function (el, ev) { if (el.classList.contains('scrim') && ev.target !== el) return; S.sheet = null; render(); },
    'push-on': enablePush,
    'push-test': function () {
      navigator.serviceWorker.ready.then(function (reg) {
        return reg.showNotification(APP_NAME, { body: 'Test: notifications work on this phone.', icon: 'icon-192.png' });
      }).catch(function (e) { toast(e.message); });
    },
    'sign-out': function (el) {
      // changes made offline that haven't reached the server would be lost: ask once more
      var n = S.outbox.length;
      if (n && !el.getAttribute('data-sure')) {
        el.setAttribute('data-sure', '1');
        el.textContent = 'Sign out anyway (lose ' + n + (n > 1 ? ' changes)' : ' change)');
        toast((S.online ? 'Still saving ' : 'You\'re offline. ') + n + (n > 1 ? ' changes haven\'t' : ' change hasn\'t') +
          ' reached the family yet. Wait until you\'re online, or tap again to sign out and lose ' + (n > 1 ? 'them.' : 'it.'));
        return;
      }
      signOut();
    },
    'auth-step': function (el) { setAuthStep(el.getAttribute('data-step')); render(); }
  };

  function dbErr(r) { if (r.error) throw r.error; return r; }

  var forms = {
    'add-task': function (f) {
      var v = f.elements.title.value; f.elements.title.value = '';   // clear before re-render
      addTask(v);
      var n = document.getElementById('add-task'); if (n) n.focus();
    },
    'add-item': function (f) {
      var i = f.elements.name; var v = i.value.trim(); if (!v) return;
      i.value = '';                                                  // clear before re-render
      var qty = null, m = /^(.*?)\s*[x×]\s*(\d+)$/i.exec(v);
      if (m && m[1]) { v = m[1]; qty = 'x' + m[2]; }
      var shop = f.elements.shop && f.elements.shop.value;
      var row = { id: uuid(), household_id: S.hh.id, name: v, quantity_text: qty, checked: false, shop_id: shop && shopById(shop) ? shop : null };
      queue({ table: 'shopping_items', kind: 'insert', id: row.id, row: row });
      var n = document.getElementById('add-item'); if (n) n.focus();
    },
    'task': function (f) {
      var id = f.getAttribute('data-id');
      var x = S.tasks.filter(function (t) { return t.id === id; })[0] || {};
      var e = f.elements;
      var dueOn = e.due_on.value || null;
      var time = e.due_time.value || null;
      var isRem = S.sheet.kind === 'reminder';
      if (isRem && !dueOn) return;
      var remindAt = remindAtFor(e.remind.value, dueOn, time, x.remind_at);
      var people = isRem ? [] : S.sheet.people.slice();
      var starV = S.sheet.stars || null;
      S.sheet = null;
      var shared = {
        title: e.title.value.trim(), is_reminder: isRem, due_on: dueOn,
        due_time: time, remind_at: remindAt || null, notes: e.notes.value.trim() || null
      };
      if (isRem) shared.status = 'open';             // reminders are never ticked
      if (isAdult()) shared.stars = isRem ? null : starV;   // the database ignores a kid's value anyway
      queueMany(syncGroup('tasks', 'assignee_id', groupOf(S.tasks, x), people, shared, { status: 'open' }, true));
      if (remindAt === undefined) toast('That reminder time has already passed, so no reminder was set.');
    },
    'new-task': function (f) {
      var e = f.elements;
      var title = e.title.value.trim();
      var dueOn = e.due_on.value;
      if (!title || !dueOn) return;
      var time = e.due_time.value || null;
      var remindAt = remindAtFor(e.remind.value, dueOn, time, null);
      var isRem = S.sheet.kind === 'reminder';
      var people = isRem ? [] : S.sheet.people.slice();
      var shared = {
        title: title, is_reminder: isRem, status: 'open',
        due_on: dueOn, due_time: time, remind_at: remindAt || null, notes: e.notes.value.trim() || null
      };
      if (isAdult() && !isRem && S.sheet.stars) shared.stars = S.sheet.stars;
      S.sheet = null;
      S.upTab = isRem ? 'reminders' : 'tasks'; LS.set('upTab', S.upTab);   // show the list it went into
      queueMany(syncGroup('tasks', 'assignee_id', [], people, shared));
      toast(remindAt === undefined ? 'Added, but that reminder time has already passed, so no reminder was set.'
        : 'Added for ' + fmtDay(dueOn) + (remindAt ? '. Reminder set.' : '.'));
    },
    'chore': function (f) {
      var id = f.getAttribute('data-id');
      var e = f.elements;
      var days = S.sheet.days.slice().sort();
      var title = e.title.value.trim();
      if (!title) return;
      if (!days.length) { toast('Pick at least one day.'); return; }
      var monthly = S.sheet.repeat === 'monthly';
      var fields = { title: title, days: days, due_time: e.due_time.value || null,
        repeat: monthly ? 'monthly' : 'weekly', month_week: monthly ? S.sheet.week : null, every_months: monthly ? S.sheet.every : 1,
        needs_check: !!S.sheet.check, stars: S.sheet.stars || null };
      var people = S.sheet.people.slice();
      var c = id ? choreById(id) : null;
      var copies = c ? groupOf(S.chores, c) : [];
      // ticks of a removed person's copy go with it
      var gone = copies.filter(function (g) { return (people.length ? people : [null]).indexOf(g.member_id || null) < 0; }).map(function (g) { return g.id; });
      S.choreDone = S.choreDone.filter(function (d) { return gone.indexOf(d.chore_id) < 0; });
      S.sheet = null;
      if (!people.length) S.choresFor = ANYONE;
      else if (people.indexOf(S.choresFor) < 0) S.choresFor = people[0];
      queueMany(syncGroup('chores', 'member_id', copies, people, fields));
      toast(id ? 'Saved.' : 'Chore added.');
    },
    'ask': function (f) {
      var apv = privilegeById(S.sheet.id);
      if (apv && !apv.minutes) { sendAsk(apv.id, null, S.sheet.with); return; }
      var day = f.elements.day.value, time = f.elements.time.value;
      if (!day || !time) { toast('Pick a day and a start time.'); return; }
      var at = remindBase(day, time);
      if (at.getTime() < Date.now() - 5 * 60000) { toast('That time has passed. Pick a later one, or tap Now.'); return; }
      sendAsk(S.sheet.id, at.toISOString(), S.sheet.with);
    },
    'privilege': function (f) {
      var id = f.getAttribute('data-id');
      var title = f.elements.title.value.trim().replace(/\s+/g, ' ');
      var stars = Math.round(Number(f.elements.stars.value));
      if (!title) return;
      if (!(stars >= 1 && stars <= 999)) { toast('Stars: a number from 1 to 999.'); return; }
      var shareable = !!S.sheet.share;
      S.sheet = null;
      var minutes = Number(f.elements.minutes.value) || null;
      if (id) queue({ table: 'privileges', kind: 'update', id: id, patch: { title: title, stars: stars, minutes: minutes, shareable: shareable } });
      else { var row = { id: uuid(), household_id: S.hh.id, title: title, stars: stars, minutes: minutes, shareable: shareable }; queue({ table: 'privileges', kind: 'insert', id: row.id, row: row }); }
      toast(id ? 'Saved.' : 'Reward added.');
    },
    'bonus': function (f) {
      var reason = f.elements.reason.value.trim();
      if (!reason) return;
      var kid = memberById(S.sheet.member), n = S.sheet.stars;
      var row = { id: uuid(), household_id: S.hh.id, member_id: S.sheet.member, stars: n, reason: reason, kind: 'manual' };
      S.sheet = null;
      queue({ table: 'star_bonus', kind: 'insert', id: row.id, row: row });
      refreshStars();
      toast('Gave ' + (kid ? kid.display_name : 'them') + ' ' + n + ' ★.');
    },
    'item': function (f) {
      S.sheet = null;
      queue({ table: 'shopping_items', kind: 'update', id: f.getAttribute('data-id'), patch: {
        name: f.elements.name.value.trim(), quantity_text: f.elements.qty.value.trim() || null, shop_id: f.elements.shop.value || null } });
    },
    'shop': function (f) {
      var id = f.getAttribute('data-id');
      var name = f.elements.name.value.trim().replace(/\s+/g, ' ');
      if (!name) return;
      var clash = S.shops.filter(function (x) { return x.id !== id && x.name.toLowerCase() === name.toLowerCase(); })[0];
      if (clash) { toast('You already have a shop called ' + clash.name + '.'); return; }
      S.sheet = null;
      if (id) { queue({ table: 'shops', kind: 'update', id: id, patch: { name: name } }); toast('Saved.'); return; }
      var row = { id: uuid(), household_id: S.hh.id, name: name };
      S.addShop = row.id; LS.set('addShop', S.addShop);     // new items go to the new shop
      queue({ table: 'shops', kind: 'insert', id: row.id, row: row });
      toast(name + ' added. New items go there until you pick another shop.');
    },
    'member': function (f) {
      var id = f.getAttribute('data-id');
      var name = f.elements.name.value.trim();
      var color = S.sheet.color || (memberById(id) || {}).avatar_color || COLORS[0];
      var p = id
        ? sb.from('members').update({ display_name: name, avatar_color: color }).eq('id', id).select().single()
        : sb.from('members').insert({ household_id: S.hh.id, display_name: name, role: f.elements.role.value, avatar_color: color }).select().single();
      p.then(dbErr).then(function (r) {
        var row = r.data, found = false;
        S.members = S.members.map(function (m) { if (m.id === row.id) { found = true; return row; } return m; });
        if (!found) S.members.push(row);
        if (S.me && row.id === S.me.id) S.me = row;
        S.sheet = null; saveCache(); render();
        toast(id ? 'Saved.' : name + ' added. Tap "Join code" to connect their phone.');
      }).catch(function (e) { toast(isNetErr(e) ? 'You need to be online for that.' : e.message); });
    },
    'household': function (f) { updateHousehold({ name: f.elements.name.value.trim() }); },
    'summary': function (f) { updateHousehold({ morning_summary_enabled: f.elements.enabled.checked, morning_summary_time: f.elements.time.value || '07:00' }); },
    'common': function (f) {
      var list2 = f.elements.common.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 8);
      updateHousehold({ common_tasks: list2 });
    },
    'email': function (f) {
      S.authEmail = f.elements.email.value.trim(); LS.set('authEmail', S.authEmail);
      busy(true);
      sb.auth.signInWithOtp({ email: S.authEmail, options: { shouldCreateUser: true } }).then(function (r) {
        S.busy = false;
        if (r.error) { toast(r.error.message); render(); return; }
        setAuthStep('code'); render();
      });
    },
    'otp': function (f) {
      busy(true);
      sb.auth.verifyOtp({ email: S.authEmail, token: f.elements.code.value.replace(/\s/g, ''), type: 'email' }).then(function (r) {
        S.busy = false;
        if (r.error) { toast(r.error.message); render(); return; }
        setAuthStep('start');
        // onAuthStateChange loads the household
      });
    },
    'join': function (f) {
      var code = f.elements.code.value;
      LS.set('seen', VERSION);
      busy(true);
      var ensure = S.session ? Promise.resolve() : sb.auth.signInAnonymously().then(function (r) {
        if (r.error) throw new Error(r.error.message + ' (A parent may need to switch on anonymous sign-ins in Supabase.)');
        S.session = r.data.session;
      });
      ensure.then(function () { return sb.rpc('redeem_invite', { p_code: code }); }).then(dbErr).then(function () {
        S.busy = false; setAuthStep('start'); return loadData();
      }).catch(function (e) {
        S.busy = false;
        if (S.session && S.view === 'auth') S.view = 'onboard';
        toast(e.message); render();
      });
    },
    'create': function (f) {
      LS.set('seen', VERSION);
      busy(true);
      sb.rpc('create_household', { p_name: f.elements.hh.value, p_display_name: f.elements.me.value, p_color: COLORS[1] })
        .then(dbErr).then(function () { S.busy = false; return loadData(); })
        .catch(function (e) { S.busy = false; toast(e.message); render(); });
    }
  };

  function updateHousehold(patch) {
    sb.from('households').update(patch).eq('id', S.hh.id).select().single().then(dbErr).then(function (r) {
      S.hh = r.data; S.sheet = null; saveCache(); render(); toast('Saved.');
    }).catch(function (e) { toast(isNetErr(e) ? 'You need to be online for that.' : e.message); });
  }

  // ---------- Shopping: hold a shop card, then drag it up or down (parents) ----------
  (function () {
    var HOLD_MS = 450, SLOP = 10;
    var timer = null, card = null, list = null, startY = 0, startTop = 0, x0 = 0, y0 = 0, lastTouch = 0, swallowClick = false;
    function pointY(ev) { var t = ev.touches ? ev.touches[0] || ev.changedTouches[0] : ev; return t.clientY; }
    function pointX(ev) { var t = ev.touches ? ev.touches[0] || ev.changedTouches[0] : ev; return t.clientX; }
    function cancelHold() { clearTimeout(timer); timer = null; if (!S.dragging) card = null; }
    function down(ev) {
      if (ev.type === 'mousedown' && (ev.button !== 0 || Date.now() - lastTouch < 800)) return;
      if (ev.type === 'touchstart') { lastTouch = Date.now(); if (ev.touches.length > 1) return; }
      var c = ev.target.closest && ev.target.closest('#shopcards > .shopcard');
      if (!c || S.sheet || !isAdult() || c.parentNode.children.length < 2) return;
      card = c; list = c.parentNode; x0 = pointX(ev); y0 = pointY(ev);
      clearTimeout(timer);
      timer = setTimeout(function () { lift(y0); }, HOLD_MS);
    }
    function lift(y) {
      timer = null;
      if (!card || !card.isConnected) { card = null; return; }
      S.dragging = true;
      startY = y + window.scrollY; startTop = card.getBoundingClientRect().top + window.scrollY;
      card.classList.add('lifted'); document.body.classList.add('dragging');
      if (navigator.vibrate) { try { navigator.vibrate(25); } catch (e) { /* not allowed */ } }
    }
    function move(ev) {
      if (!card) return;
      var y = pointY(ev);
      if (!S.dragging) {                             // still waiting: a scroll or swipe cancels the hold
        if (Math.abs(y - y0) > SLOP || Math.abs(pointX(ev) - x0) > SLOP) cancelHold();
        return;
      }
      if (ev.cancelable) ev.preventDefault();        // the page doesn't scroll while a card is held
      if (y < 70) window.scrollBy(0, -10); else if (y > window.innerHeight - 150) window.scrollBy(0, 10);
      var want = startTop + (y + window.scrollY - startY);
      var h = card.offsetHeight, prev = card.previousElementSibling, next = card.nextElementSibling;
      card.style.transform = '';
      if (prev) { var pr = prev.getBoundingClientRect(); if (want < pr.top + window.scrollY + pr.height / 2) list.insertBefore(card, prev); }
      if (next) { var nr = next.getBoundingClientRect(); if (want + h > nr.top + window.scrollY + nr.height / 2) list.insertBefore(next, card); }
      var natural = card.getBoundingClientRect().top + window.scrollY;
      card.style.transform = 'translateY(' + (want - natural) + 'px)';
    }
    function up() {
      if (!S.dragging) { cancelHold(); return; }
      var order = Array.prototype.map.call(list.children, function (c) { return c.getAttribute('data-shop') || null; });
      card.classList.remove('lifted'); card.style.transform = ''; document.body.classList.remove('dragging');
      card = null; S.dragging = false; S.renderLater = false;
      swallowClick = true; setTimeout(function () { swallowClick = false; }, 400);
      if (order.indexOf(null) < 0) {                 // "Any shop" isn't showing: keep its place
        var old = shopOrder(), at = old.indexOf(null), before = old.slice(0, at).filter(function (id) { return id; });
        var k = 0; for (var i = 0; i < order.length; i++) if (before.indexOf(order[i]) >= 0) k = i + 1;
        order.splice(k, 0, null);
      }
      saveShopOrder(order);
    }
    document.addEventListener('touchstart', down, { passive: true });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', up); document.addEventListener('touchcancel', up);
    document.addEventListener('mousedown', down);
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    document.addEventListener('contextmenu', function (ev) { if (card) ev.preventDefault(); });
    document.addEventListener('click', function (ev) {   // letting go of a card isn't a tap on it
      if (swallowClick) { swallowClick = false; ev.stopPropagation(); ev.preventDefault(); }
    }, true);
  })();

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]');
    if (!el) return;
    var fn = actions[el.getAttribute('data-act')];
    if (fn) { if (el.tagName === 'BUTTON') ev.preventDefault(); fn(el, ev); }
  });
  function updateAskSum() {
    var f = document.querySelector('form[data-form=ask]'), pv = S.sheet && S.sheet.type === 'ask' && privilegeById(S.sheet.id);
    if (!f || !pv || !f.elements.day) return;
    S.sheet.day = f.elements.day.value; S.sheet.time = f.elements.time.value;
    var el = f.querySelector('.ask-sum'); if (el) el.textContent = askSummary(pv, S.sheet.day, S.sheet.time);
  }
  document.addEventListener('input', function (ev) { if (ev.target.closest && ev.target.closest('form[data-form=ask]')) updateAskSum(); });
  // Reminder choice in the task sheets: typing a time turns on "At the time" for a task that had
  // neither a time nor a reminder, unless the person already picked something themselves.
  document.addEventListener('change', function (ev) {
    if (ev.target.matches && ev.target.matches('select[name=remind]') && S.sheet) S.sheet.remindTouched = true;
  });
  document.addEventListener('change', function (ev) {
    if (ev.target.matches && ev.target.matches('form[data-form=add-item] select[name=shop]')) {
      S.addShop = ev.target.value || null; LS.set('addShop', S.addShop); render();
      var n = document.getElementById('add-item'); if (n) n.focus();
    }
  });
  document.addEventListener('input', function (ev) {
    var el = ev.target;
    if (!el.matches || !el.matches('input[name=due_time]') || !el.value || !S.sheet || S.sheet.remindTouched) return;
    var sel = el.form && el.form.querySelector('select[name=remind][data-auto]');
    if (sel && sel.value === 'none') sel.value = '0';
  });
  document.addEventListener('submit', function (ev) {
    var f = ev.target.closest('form[data-form]');
    if (!f) return;
    ev.preventDefault();
    var fn = forms[f.getAttribute('data-form')];
    if (fn) fn(f);
  });

  // ---------- connectivity ----------
  function refresh() { if (S.session && S.view === 'main') flush().then(loadData); }
  window.addEventListener('online', function () { S.online = true; render(); refresh(); });
  window.addEventListener('offline', function () { S.online = false; render(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') refresh(); });
  setInterval(function () { if (S.view === 'main' && (S.tab === 'today' || S.tab === 'upcoming' || S.tab === 'chores') && !S.sheet) render(); }, 60000); // new day, greeting

  // ---------- start ----------
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* offline cache unavailable */ });
  }
  S.pushState = LS.get('push', 'unknown');
  S.theme = applyTheme(LS.get('theme', 'sunny'));

  var started = false;
  sb.auth.onAuthStateChange(function (event, session) {
    var hadUser = S.session && S.session.user && S.session.user.id;
    S.session = session;
    if (!session) { if (S.view !== 'auth') { S.view = 'auth'; render(); } return; }
    if (!started || (event === 'SIGNED_IN' && hadUser !== session.user.id)) {
      started = true;
      setTimeout(function () { loadData().then(flush); }, 0); // outside the auth callback
    }
  });
  sb.auth.getSession().then(function (r) {
    if (!r.data.session) { S.view = 'auth'; render(); }
  });
})();
