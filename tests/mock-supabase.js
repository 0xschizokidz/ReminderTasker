// Test double for supabase-js: in-memory DB in localStorage, shared across tabs, BroadcastChannel "realtime".
(function () {
  var KEY = 'mockdb';
  function load() {
    var db = JSON.parse(localStorage.getItem(KEY) || '{"households":[],"members":[],"tasks":[],"shopping_items":[],"push_subscriptions":[],"invites":[],"users":[]}');
    db.chores = db.chores || []; db.chore_done = db.chore_done || []; db.shops = db.shops || [];
    db.privileges = db.privileges || []; db.star_requests = db.star_requests || []; db.star_bonus = db.star_bonus || []; db.star_events = db.star_events || [];
    return db;
  }
  function save(db) { localStorage.setItem(KEY, JSON.stringify(db)); }
  var bc = new BroadcastChannel('mock-rt');
  var listeners = [];
  bc.onmessage = function (e) { deliver(e.data); };
  function deliver(msg) { listeners.forEach(function (l) { if (l.table === msg.table) l.cb(msg.payload); }); }
  function emit(table, payload) { var m = { table: table, payload: payload }; bc.postMessage(m); setTimeout(function () { deliver(m); }, 5); }
  function uuid() { return crypto.randomUUID(); }
  function sessUser() { var s = JSON.parse(localStorage.getItem('mock.session') || 'null'); return s && s.user; }
  function myMember(db, hh) { var u = sessUser(); return db.members.filter(function (m) { return m.household_id === hh && m.user_id === (u && u.id); })[0]; }
  window.__mockFail = false;
  function isChild(db, id) { return db.members.some(function (m) { return m.id === id && m.role === 'child'; }); }
  function isAdultIn(db, hh) { var m = myMember(db, hh); return !!(m && m.role === 'adult'); }
  function setEvent(db, src, row, owner, stars, title) {
    var i, ev = null;
    for (i = 0; i < db.star_events.length; i++) if (db.star_events[i].source === src && db.star_events[i].source_id === row.id) { ev = db.star_events[i]; break; }
    if (owner && isChild(db, owner)) {
      if (ev) { ev.member_id = owner; ev.stars = stars; ev.title = title; emit('star_events', { eventType: 'UPDATE', new: ev, old: { id: ev.id } }); }
      else { ev = { id: uuid(), household_id: row.household_id, member_id: owner, source: src, source_id: row.id, title: title, stars: stars, created_at: new Date().toISOString() }; db.star_events.push(ev); emit('star_events', { eventType: 'INSERT', new: ev, old: {} }); }
    } else if (ev) { db.star_events.splice(i, 1); emit('star_events', { eventType: 'DELETE', new: {}, old: { id: ev.id } }); }
  }
  function syncStars(db, table, row) {
    if (table === 'tasks') {
      var ok = row.status === 'done' && !row.is_reminder && row.assignee_id;
      setEvent(db, 'task', row, ok ? row.assignee_id : null, row.stars || (row.grabbed ? 2 : 1), row.title);
    } else if (table === 'chore_done') {
      var c = db.chores.filter(function (x) { return x.id === row.chore_id; })[0];
      if (!c) return;
      var owner = c.member_id || row.claimed_by || row.done_by;
      var good = row.done && (!c.needs_check || row.confirmed_by);
      setEvent(db, 'chore', row, good ? owner : null, c.stars || (c.member_id ? 1 : 2), c.title);
    }
  }
  function balance(db, id) {
    var n = 0;
    db.star_events.forEach(function (e) { if (e.member_id === id) n += e.stars; });
    db.star_bonus.forEach(function (e) { if (e.member_id === id) n += e.stars; });
    db.star_requests.forEach(function (e) { if (e.member_id === id && e.status === 'approved') n -= e.stars; });
    return n;
  }

  function Q(table) { this.t = table; this.f = []; this.op = 'select'; this.one = false; this.ret = false; }
  Q.prototype.select = function () { if (this.op !== 'select') this.ret = true; return this; };
  Q.prototype.eq = function (c, v) { this.f.push(function (r) { return r[c] === v; }); return this; };
  Q.prototype.in = function (c, v) { this.f.push(function (r) { return v.indexOf(r[c]) >= 0; }); return this; };
  Q.prototype.is = function (c, v) { this.f.push(function (r) { return r[c] == v; }); return this; };
  Q.prototype.or = function () { return this; };
  Q.prototype.not = function () { return this; };
  Q.prototype.lte = function () { return this; };
  Q.prototype.gte = function (c, v) { this.f.push(function (r) { return r[c] >= v; }); return this; };
  Q.prototype.order = function () { return this; };
  Q.prototype.single = function () { this.one = true; return this; };
  Q.prototype.insert = function (row) { this.op = 'insert'; this.row = row; return this; };
  Q.prototype.update = function (p) { this.op = 'update'; this.patch = p; return this; };
  Q.prototype.delete = function () { this.op = 'delete'; return this; };
  Q.prototype.then = function (res, rej) {
    var self = this;
    return new Promise(function (resolve) { setTimeout(resolve, 20); }).then(function () {
      if (window.__mockFail || !navigator.onLine) return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } };
      var db = load(), arr = db[self.t], out;
      var match = function (r) { return self.f.every(function (fn) { return fn(r); }); };
      var now = new Date().toISOString();
      if (self.op === 'select') {
        out = arr.filter(match);
        if (['members', 'tasks', 'shopping_items', 'households', 'chores', 'chore_done', 'shops', 'privileges', 'star_requests', 'star_bonus', 'star_events'].indexOf(self.t) >= 0) {
          var u = sessUser();
          var mine = db.members.filter(function (m) { return u && m.user_id === u.id; }).map(function (m) { return m.household_id; });
          out = out.filter(function (r) { return mine.indexOf(r.household_id || r.id) >= 0; });
        }
      } else if (self.op === 'insert') {
        var rows = [].concat(self.row).map(function (r) {
          var x = Object.assign({ id: uuid(), created_at: now }, r);
          if (arr.some(function (y) { return y.id === x.id; })) return null;
          if (self.t === 'chore_done' && arr.some(function (y) { return y.chore_id === x.chore_id && y.on_date === x.on_date; })) return null;
          var me = myMember(db, x.household_id);
          if (self.t === 'tasks') { x.created_by = me && me.id; x.status = x.status || 'open'; }
          if (self.t === 'shopping_items' || self.t === 'chores' || self.t === 'shops') x.created_by = me && me.id;
          if (self.t === 'chore_done') { x.done = x.done !== false; x.done_by = x.done ? me && me.id : null; x.done_at = x.done ? now : null; if (x.claimed_by) x.claimed_by = me && me.id;
            x.confirmed_by = x.done && me && me.role === 'adult' ? me.id : null; }
          if (self.t === 'tasks') { x.grabbed = false; if (!(me && me.role === 'adult') || x.is_reminder) x.stars = null; }   // only parents set a value
          if (self.t === 'privileges') x.created_by = me && me.id;
          if (self.t === 'star_bonus') { x.created_by = me && me.id; x.kind = 'manual'; x.on_date = null; }
          if (self.t === 'members') { x.user_id = null; x.avatar_color = x.avatar_color || '#B9A8FF'; }
          arr.push(x); return x;
        });
        if (rows.indexOf(null) >= 0) return { data: null, error: { message: 'duplicate key', code: '23505' } };
        rows.forEach(function (x) { syncStars(db, self.t, x); });
        save(db); rows.forEach(function (x) { emit(self.t, { eventType: 'INSERT', new: x, old: {} }); });
        out = rows;
      } else if (self.op === 'update') {
        out = arr.filter(match).map(function (r) {
          var me = myMember(db, r.household_id);
          if (self.t === 'tasks' && self.patch.status && self.patch.status !== r.status) { r.done_at = self.patch.status === 'done' ? now : null; r.done_by = self.patch.status === 'done' ? me && me.id : null; }
          if (self.t === 'shopping_items' && 'checked' in self.patch && self.patch.checked !== r.checked) { r.checked_by = self.patch.checked ? me && me.id : null; }
          if (self.t === 'chore_done' && 'done' in self.patch && self.patch.done !== r.done) { r.done_by = self.patch.done ? me && me.id : null; r.done_at = self.patch.done ? now : null;
            r.confirmed_by = self.patch.done && me && me.role === 'adult' ? me.id : null; }
          if (self.t === 'tasks' && 'assignee_id' in self.patch && self.patch.assignee_id !== r.assignee_id) r.grabbed = !r.assignee_id && !!self.patch.assignee_id && self.patch.assignee_id === (me && me.id);
          if (self.t === 'chore_done' && self.patch.claimed_by) self.patch.claimed_by = me && me.id;
          var patch = Object.assign({}, self.patch);
          if (self.t === 'tasks' && 'stars' in patch && !(me && me.role === 'adult')) patch.stars = r.stars;   // only parents set a value
          Object.assign(r, patch); r.updated_at = now; syncStars(db, self.t, r); return r;
        });
        save(db); out.forEach(function (x) { emit(self.t, { eventType: 'UPDATE', new: x, old: { id: x.id } }); });
      } else {
        out = arr.filter(match);
        db[self.t] = arr.filter(function (r) { return !match(r); });
        if (self.t === 'shops') {                  // like the real foreign key: items move to "any shop"
          var gone = out.map(function (x) { return x.id; });
          db.shopping_items.forEach(function (it) { if (gone.indexOf(it.shop_id) >= 0) { it.shop_id = null; emit('shopping_items', { eventType: 'UPDATE', new: it, old: { id: it.id } }); } });
        }
        if (self.t === 'chores' && db.chore_done) {   // like the real foreign key: a chore's ticks go with it
          var goneC = out.map(function (x) { return x.id; });
          db.chore_done = db.chore_done.filter(function (d) { return goneC.indexOf(d.chore_id) < 0; });
        }
        save(db); out.forEach(function (x) { emit(self.t, { eventType: 'DELETE', new: {}, old: { id: x.id } }); });
      }
      if (self.op !== 'select' && !self.ret) return { data: null, error: null };
      return { data: self.one ? out[0] || null : out, error: null };
    }).then(res, rej);
  };

  var authCbs = [];
  function setSession(s, ev) { localStorage.setItem('mock.session', JSON.stringify(s)); authCbs.forEach(function (cb) { cb(ev, s); }); }
  var auth = {
    getSession: function () { return Promise.resolve({ data: { session: JSON.parse(localStorage.getItem('mock.session') || 'null') } }); },
    onAuthStateChange: function (cb) { authCbs.push(cb); var s = JSON.parse(localStorage.getItem('mock.session') || 'null'); setTimeout(function () { cb('INITIAL_SESSION', s); }, 0); return { data: { subscription: { unsubscribe: function () {} } } }; },
    signInWithOtp: function () { return Promise.resolve({ error: null }); },
    verifyOtp: function (o) {
      if (o.token !== '123456') return Promise.resolve({ error: { message: 'Token has expired or is invalid' } });
      var db = load(); var u = db.users.filter(function (x) { return x.email === o.email; })[0];
      if (!u) { u = { id: uuid(), email: o.email }; db.users.push(u); save(db); }
      var s = { user: { id: u.id, email: u.email, is_anonymous: false } }; setSession(s, 'SIGNED_IN');
      return Promise.resolve({ data: { session: s }, error: null });
    },
    signInAnonymously: function () { var s = { user: { id: uuid(), is_anonymous: true } }; setSession(s, 'SIGNED_IN'); return Promise.resolve({ data: { session: s }, error: null }); },
    signOut: function () { localStorage.removeItem('mock.session'); authCbs.forEach(function (cb) { cb('SIGNED_OUT', null); }); return Promise.resolve({ error: null }); }
  };

  function rpc(name, a) {
    return new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      var db = load(), u = sessUser();
      if (name === 'create_household') {
        var hh = { id: uuid(), name: a.p_name, timezone: 'Asia/Kuala_Lumpur', morning_summary_time: '07:00:00', morning_summary_enabled: true, common_tasks: ['Rubbish', 'Laundry', 'Groceries'], created_at: new Date().toISOString() };
        db.households.push(hh);
        db.members.push({ id: uuid(), household_id: hh.id, user_id: u.id, display_name: a.p_display_name, role: 'adult', avatar_color: a.p_color, created_at: new Date().toISOString() });
        save(db); return { data: hh.id, error: null };
      }
      if (name === 'create_invite') {
        var m = db.members.filter(function (x) { return x.id === a.p_member_id; })[0];
        var code = 'KIDS2345'; db.invites.push({ code: code, member_id: m.id, household_id: m.household_id }); save(db);
        return { data: code, error: null };
      }
      if (name === 'redeem_invite') {
        var inv = db.invites.filter(function (x) { return x.code === a.p_code.toUpperCase().replace(/\s/g, '') && !x.used; })[0];
        if (!inv) return { data: null, error: { message: 'That code is not valid or has expired. Ask a parent for a new one.' } };
        inv.used = true;
        db.members.forEach(function (x) { if (x.id === inv.member_id) x.user_id = u.id; });
        save(db); return { data: inv.household_id, error: null };
      }
      if (name === 'save_push_subscription') { db.push_subscriptions.push(a); save(db); return { data: null, error: null }; }
      function fail(msg) { return { data: null, error: { message: msg } }; }
      if (name === 'star_totals') {
        return { data: db.members.filter(function (m) { return m.household_id === a.p_household && m.role === 'child'; }).map(function (m) {
          var e = 0, b = 0, sp = 0;
          db.star_events.forEach(function (x) { if (x.member_id === m.id) e += x.stars; });
          db.star_bonus.forEach(function (x) { if (x.member_id === m.id) b += x.stars; });
          db.star_requests.forEach(function (x) { if (x.member_id === m.id && x.status === 'approved') sp += x.stars; });
          return { member_id: m.id, earned: e, bonus: b, spent: sp, balance: e + b - sp };
        }), error: null };
      }
      if (name === 'ask_reward') {
        var pv = db.privileges.filter(function (x) { return x.id === a.p_privilege; })[0];
        if (!pv) return fail('That reward is no longer on the list.');
        var me = myMember(db, pv.household_id);
        if (!me || me.role !== 'child') return fail('Only kids can ask for rewards.');
        var others = (a.p_with || []).filter(function (x, i, arr) { return x !== me.id && arr.indexOf(x) === i; });
        var n = 1 + others.length;
        if (n > 1) {
          if (!pv.shareable) return fail('That reward can\'t be shared.');
          if (others.some(function (x) { return !isChild(db, x); })) return fail('You can only team up with the other kids in your family.');
          if (pv.stars < n) return fail('That reward is too small to split.');
        }
        if (db.star_requests.some(function (x) { return others.concat(me.id).indexOf(x.member_id) >= 0 && x.privilege_id === pv.id && (x.status === 'pending' || x.status === 'invited'); }))
          return fail('Someone already asked for that. Wait until it\'s answered.');
        var each = Math.floor(pv.stars / n), mine = pv.stars - each * (n - 1);
        if (balance(db, me.id) < mine) return fail('Not enough stars yet.');
        if (pv.minutes && !a.p_starts_at) return fail('Pick when you want to start.');
        var gid = n > 1 ? uuid() : null, now0 = new Date().toISOString(), first = null;
        [me.id].concat(others).forEach(function (mid, i) {
          var rq = { id: uuid(), household_id: pv.household_id, member_id: mid, privilege_id: pv.id, title: pv.title, stars: i ? each : mine,
            status: i ? 'invited' : 'pending', group_id: gid, created_at: now0, starts_at: pv.minutes ? a.p_starts_at : null, minutes: pv.minutes || null };
          if (!first) first = rq;
          db.star_requests.push(rq); emit('star_requests', { eventType: 'INSERT', new: rq, old: {} });
        });
        save(db);
        return { data: first.id, error: null };
      }
      if (name === 'answer_share') {
        var r1 = db.star_requests.filter(function (x) { return x.id === a.p_request; })[0];
        var me1 = r1 && myMember(db, r1.household_id);
        if (!r1 || !me1 || me1.id !== r1.member_id) return fail('That isn\'t yours to answer.');
        if (!r1.group_id) return fail('That reward isn\'t shared.');
        var changed = [];
        if (a.p_yes) {
          if (r1.status !== 'invited') return fail('You already answered that.');
          if (balance(db, r1.member_id) < r1.stars) return fail('Not enough stars for your share yet.');
          r1.status = 'pending'; changed.push(r1);
        } else {
          if (r1.status !== 'invited' && r1.status !== 'pending') return fail('That was already answered.');
          db.star_requests.forEach(function (x) { if (x.group_id === r1.group_id && (x.status === 'invited' || x.status === 'pending')) { x.status = 'declined'; x.decided_by = null; x.decided_at = new Date().toISOString(); changed.push(x); } });
        }
        save(db); changed.forEach(function (x) { emit('star_requests', { eventType: 'UPDATE', new: x, old: { id: x.id } }); });
        return { data: null, error: null };
      }
      if (name === 'decide_reward' || name === 'undo_reward') {
        var r0 = db.star_requests.filter(function (x) { return x.id === a.p_request; })[0];
        if (!r0 || !isAdultIn(db, r0.household_id)) return fail('Only a parent in this household can do that.');
        var team0 = db.star_requests.filter(function (x) { return x === r0 || (r0.group_id && x.group_id === r0.group_id); });
        var hit;
        if (name === 'undo_reward') {
          if (r0.status !== 'approved') return fail('Only an approved reward can be undone.');
          hit = team0.filter(function (x) { return x.status === 'approved'; }); hit.forEach(function (x) { x.status = 'undone'; });
        } else {
          if (team0.some(function (x) { return x.status === 'invited'; })) return fail('Still waiting for everyone on the team to say yes.');
          if (r0.status !== 'pending') return fail('That request was already answered.');
          hit = team0.filter(function (x) { return x.status === 'pending'; });
          if (a.p_approve && hit.some(function (x) { return balance(db, x.member_id) < x.stars; })) return fail('Not enough stars for that any more.');
          hit.forEach(function (x) { x.status = a.p_approve ? 'approved' : 'declined'; });
        }
        var by = myMember(db, r0.household_id).id, at = new Date().toISOString();
        hit.forEach(function (x) { x.decided_by = by; x.decided_at = at; });
        save(db); hit.forEach(function (x) { emit('star_requests', { eventType: 'UPDATE', new: x, old: { id: x.id } }); });
        return { data: null, error: null };
      }
      if (name === 'check_chore') {
        var d0 = db.chore_done.filter(function (x) { return x.id === a.p_tick; })[0];
        if (!d0 || !isAdultIn(db, d0.household_id)) return fail('Only a parent in this household can do that.');
        if (a.p_ok) { if (d0.done) d0.confirmed_by = myMember(db, d0.household_id).id; }
        else { d0.done = false; d0.done_by = null; d0.done_at = null; d0.confirmed_by = null; }
        syncStars(db, 'chore_done', d0);
        save(db); emit('chore_done', { eventType: 'UPDATE', new: d0, old: { id: d0.id } });
        return { data: null, error: null };
      }
      return { data: null, error: { message: 'unknown rpc ' + name } };
    });
  }

  window.supabase = {
    createClient: function () {
      return {
        auth: auth,
        from: function (t) { return new Q(t); },
        rpc: rpc,
        channel: function () {
          var ch = { on: function (_t, opt, cb) { listeners.push({ table: opt.table, cb: cb }); return ch; }, subscribe: function () { return ch; } };
          return ch;
        },
        removeChannel: function () { listeners = []; }
      };
    }
  };
})();
