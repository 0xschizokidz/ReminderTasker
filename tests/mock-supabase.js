// Test double for supabase-js: in-memory DB in localStorage, shared across tabs, BroadcastChannel "realtime".
(function () {
  var KEY = 'mockdb';
  function load() {
    var db = JSON.parse(localStorage.getItem(KEY) || '{"households":[],"members":[],"tasks":[],"shopping_items":[],"push_subscriptions":[],"invites":[],"users":[]}');
    db.chores = db.chores || []; db.chore_done = db.chore_done || []; db.shops = db.shops || [];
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
        if (['members', 'tasks', 'shopping_items', 'households', 'chores', 'chore_done', 'shops'].indexOf(self.t) >= 0) {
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
          if (self.t === 'chore_done') { x.done = x.done !== false; x.done_by = x.done ? me && me.id : null; x.done_at = x.done ? now : null; if (x.claimed_by) x.claimed_by = me && me.id; }
          if (self.t === 'members') { x.user_id = null; x.avatar_color = x.avatar_color || '#B9A8FF'; }
          arr.push(x); return x;
        });
        if (rows.indexOf(null) >= 0) return { data: null, error: { message: 'duplicate key', code: '23505' } };
        save(db); rows.forEach(function (x) { emit(self.t, { eventType: 'INSERT', new: x, old: {} }); });
        out = rows;
      } else if (self.op === 'update') {
        out = arr.filter(match).map(function (r) {
          var me = myMember(db, r.household_id);
          if (self.t === 'tasks' && self.patch.status && self.patch.status !== r.status) { r.done_at = self.patch.status === 'done' ? now : null; r.done_by = self.patch.status === 'done' ? me && me.id : null; }
          if (self.t === 'shopping_items' && 'checked' in self.patch && self.patch.checked !== r.checked) { r.checked_by = self.patch.checked ? me && me.id : null; }
          if (self.t === 'chore_done' && 'done' in self.patch && self.patch.done !== r.done) { r.done_by = self.patch.done ? me && me.id : null; r.done_at = self.patch.done ? now : null; }
          if (self.t === 'chore_done' && self.patch.claimed_by) self.patch.claimed_by = me && me.id;
          Object.assign(r, self.patch); r.updated_at = now; return r;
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
