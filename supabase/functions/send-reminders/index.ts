// Supabase Edge Function: send-reminders
// Runs every minute (scheduled by cron.sql). Sends only these notifications:
//   1. the daily morning summary (per household, at morning_summary_time)
//   2. set-time reminders (tasks whose remind_at has arrived)
//   3. to parents: a kid asked for a reward, or kids teamed up for one (owner's call, 6 and 9 Dec 2026)
//      and to a kid: a brother or sister wants to team up for a reward (owner's call, 9 Dec 2026)
//   4. to a kid: their timed reward (say 1 hour of screen time) is over
// Nothing else: no overdue, repeat or on-assignment notifications.
// It also adds the perfect-day bonus star once a day, just after midnight.
//
// Secrets to set in Supabase > Edge Functions > Secrets:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...), CRON_SECRET
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from 'npm:@supabase/supabase-js@2';

// ===== webpush start (RFC 8291 encryption + RFC 8292 VAPID, Web Crypto only) =====
const enc = new TextEncoder();

function b64u(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64u(str: string): Uint8Array {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

export async function encryptPayload(
  plaintext: string, p256dh: string, auth: string,
  opts: { salt?: string; asPrivate?: { d: string; x: string; y: string } } = {},
): Promise<{ body: Uint8Array; debug: Record<string, Uint8Array> }> {
  const uaPublic = unb64u(p256dh);
  const authSecret = unb64u(auth);
  if (uaPublic.length !== 65 || authSecret.length !== 16) throw new Error('bad subscription keys');

  let asPrivKey: CryptoKey, asPublic: Uint8Array;
  if (opts.asPrivate) {
    const { d, x, y } = opts.asPrivate;
    asPrivKey = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d, x, y, ext: true },
      { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    asPublic = concat(new Uint8Array([4]), unb64u(x), unb64u(y));
  } else {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
    asPrivKey = pair.privateKey;
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  }
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPrivKey, 256));

  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])));
  const salt = opts.salt ? unb64u(opts.salt) : crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);

  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 },
    aesKey, concat(enc.encode(plaintext), new Uint8Array([2]))));
  const header = concat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([asPublic.length]), asPublic); // rs = 4096
  return { body: concat(header, cipher), debug: { ecdhSecret, prkKey, ikm, prk, cek, nonce } };
}

export async function vapidHeader(endpoint: string, subject: string, publicKey: string, privateKey: string): Promise<string> {
  const pub = unb64u(publicKey);
  const key = await crypto.subtle.importKey('jwk', {
    kty: 'EC', crv: 'P-256', d: privateKey, x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ext: true,
  }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject,
  })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + claims)));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${publicKey}`;
}

export async function sendPush(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: Record<string, unknown>,
  vapid: { publicKey: string; privateKey: string; subject: string },
): Promise<number> {
  const { body } = await encryptPayload(JSON.stringify(payload), sub.p256dh, sub.auth);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      TTL: '3600',
      Urgency: 'normal',
      Authorization: await vapidHeader(sub.endpoint, vapid.subject, vapid.publicKey, vapid.privateKey),
    },
    body,
  });
  await res.body?.cancel();
  return res.status;
}
// ===== webpush end =====

type Sub = { id: string; member_id: string; endpoint: string; p256dh: string; auth: string };

function localNow(timeZone: string): { date: string; minutes: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}
function previousDay(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}
function toMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}
function isoWeekday(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1;   // Monday = 1 ... Sunday = 7
}
type Chore = { id: string; title: string; member_id: string | null; due_time: string | null; days: number[];
  repeat: string; month_week: number | null; every_months: number; created_at: string };
type Tick = { chore_id: string; on_date: string; done: boolean; claimed_by: string | null };

// Is this chore on today's list? Same rules as the app: weekly on its days; monthly on its
// set day, or for "any day" chores in the month's last week until done.
function choreDueToday(c: Chore, ymd: string, ticks: Tick[]): boolean {
  const created = String(c.created_at).slice(0, 10);
  if (created > ymd || !c.days.includes(isoWeekday(ymd))) return false;
  if (c.repeat !== 'monthly') return true;
  const [y, m, d] = ymd.split('-').map(Number);
  const [cy, cm] = created.split('-').map(Number);
  const k = (y * 12 + m) - (cy * 12 + cm);
  if (k < 0 || k % (c.every_months || 1) !== 0) return false;
  if (ticks.some((t) => t.chore_id === c.id && t.on_date === ymd.slice(0, 8) + '01' && t.done)) return false;
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (c.month_week === 0) return dim - d < 7;
  return c.month_week === 5 ? d + 7 > dim : Math.ceil(d / 7) === c.month_week;
}
function listTitles(titles: string[]): string {
  if (titles.length <= 3) return titles.join(', ');
  return `${titles.slice(0, 3).join(', ')} and ${titles.length - 3} more`;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('unauthorised', { status: 401 });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const vapid = {
    publicKey: Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
    privateKey: Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
    subject: Deno.env.get('VAPID_SUBJECT') ?? '',
  };
  if (!vapid.publicKey || !vapid.privateKey || !/^(mailto:|https:\/\/)/.test(vapid.subject)) {
    return new Response('VAPID secrets missing', { status: 500 });
  }

  const stats = { reminders: 0, summaries: 0, rewardAsks: 0, teamInvites: 0, timesUp: 0, perfectDays: 0, sent: 0, failed: 0, expiredSubs: 0, skippedStale: 0, householdErrors: 0 };
  const subsCache = new Map<string, Sub[]>();

  async function subsFor(memberIds: string[]): Promise<Sub[]> {
    const missing = memberIds.filter((id) => !subsCache.has(id));
    if (missing.length) {
      const { data } = await db.from('push_subscriptions').select('id, member_id, endpoint, p256dh, auth').in('member_id', missing);
      for (const id of missing) subsCache.set(id, []);
      for (const s of (data ?? []) as Sub[]) subsCache.get(s.member_id)!.push(s);
    }
    return memberIds.flatMap((id) => subsCache.get(id) ?? []);
  }

  async function notify(memberIds: string[], payload: Record<string, unknown>) {
    for (const sub of await subsFor(memberIds)) {
      try {
        const status = await sendPush(sub, payload, vapid);
        if (status >= 200 && status < 300) stats.sent++;
        else if (status === 404 || status === 410) {
          stats.expiredSubs++;
          await db.from('push_subscriptions').delete().eq('id', sub.id);
        } else { stats.failed++; console.error('push failed', status, new URL(sub.endpoint).host); }
      } catch (e) { stats.failed++; console.error('push error', String(e)); }
    }
  }

  const nowIso = new Date().toISOString();

  // ---- 1. Set-time reminders ----
  // Claim due rows first (so two overlapping runs never double-send).
  const { data: claimed } = await db.from('tasks')
    .update({ reminded_at: nowIso })
    .eq('status', 'open').is('reminded_at', null).lte('remind_at', nowIso)
    .select('id, household_id, title, assignee_id, remind_at, is_reminder');
  for (const t of claimed ?? []) {
    // Don't fire reminders that are more than 2 hours late (e.g. after downtime).
    if (Date.now() - new Date(t.remind_at).getTime() > 2 * 3600 * 1000) { stats.skippedStale++; continue; }
    let recipients: string[];
    if (t.assignee_id) recipients = [t.assignee_id];
    else {
      const { data: ms } = await db.from('members').select('id').eq('household_id', t.household_id);
      recipients = (ms ?? []).map((m) => m.id);
    }
    stats.reminders++;
    await notify(recipients, {
      title: t.assignee_id || t.is_reminder ? 'Reminder' : 'Up for grabs',
      body: t.title,
      url: './',
      tag: `task-${t.id}`,
    });
  }

  // ---- 2. Morning summary ----
  const { data: households } = await db.from('households')
    .select('id, timezone, morning_summary_time, last_summary_on').eq('morning_summary_enabled', true);
  // Each household is handled on its own, so one household's problem (e.g. a bad
  // time zone) can't stop the other households' summaries.
  for (const h of households ?? []) {
    try {
      await morningSummary(h);
    } catch (e) {
      stats.householdErrors++;
      console.error('morning summary failed', h.id, String(e));
    }
  }

  // ---- 3. Reward requests: a kid asked for a privilege, tell the parents (owner's call) ----
  // A team ask (kids sharing the cost, same group_id) is told once, after everyone on the team said yes.
  const { data: asks } = await db.from('star_requests')
    .update({ notified_at: nowIso })
    .eq('status', 'pending').is('notified_at', null).is('group_id', null)
    .select('id, household_id, member_id, title, stars');
  const { data: teamRows } = await db.from('star_requests')
    .select('group_id').eq('status', 'pending').is('notified_at', null).not('group_id', 'is', null);
  const teams: { id: string; household_id: string; names: string[]; title: string; stars: number }[] = [];
  for (const g of new Set<string>((teamRows ?? []).map((r) => r.group_id as string))) {
    const { data: all } = await db.from('star_requests').select('status').eq('group_id', g);
    if ((all ?? []).some((r) => r.status === 'invited')) continue;            // someone hasn't said yes yet
    const { data: mine } = await db.from('star_requests').update({ notified_at: nowIso })
      .eq('group_id', g).eq('status', 'pending').is('notified_at', null)
      .select('id, household_id, member_id, title, stars');
    if (!mine?.length) continue;                                              // another run took it
    const { data: ms } = await db.from('members').select('id, display_name').eq('household_id', mine[0].household_id);
    teams.push({ id: g, household_id: mine[0].household_id, title: mine[0].title,
      stars: mine.reduce((n, r) => n + r.stars, 0),
      names: mine.map((r) => (ms ?? []).find((m) => m.id === r.member_id)?.display_name ?? 'A kid') });
  }
  const asksAll = (asks ?? []).map((r) => ({ id: r.id, household_id: r.household_id, title: r.title, stars: r.stars, names: [r.member_id as string], solo: true }))
    .concat(teams.map((t) => ({ ...t, solo: false })));
  for (const r of asksAll) {
    const { data: ms } = await db.from('members').select('id, display_name, role').eq('household_id', r.household_id);
    const who = r.solo ? [(ms ?? []).find((m) => m.id === r.names[0])?.display_name ?? 'A kid'] : r.names;
    const parents = (ms ?? []).filter((m) => m.role === 'adult').map((m) => m.id);
    stats.rewardAsks++;
    await notify(parents, {
      title: r.solo ? 'Reward request' : 'Team reward request',
      body: `${who.join(' and ')} ${who.length > 1 ? 'ask' : 'asks'} for ${r.title} (${r.stars} ★)`,
      url: './',
      tag: `ask-${r.id}`,
    });
  }

  // ---- 3a. Team rewards: tell each invited kid someone wants to team up (owner's call, 9 Dec 2026) ----
  const { data: invites } = await db.from('star_requests')
    .update({ invite_notified_at: nowIso })
    .eq('status', 'invited').is('invite_notified_at', null)
    .select('id, household_id, member_id, group_id, title, stars');
  for (const r of invites ?? []) {
    const [{ data: team }, { data: ms }] = await Promise.all([
      db.from('star_requests').select('member_id').eq('group_id', r.group_id),
      db.from('members').select('id, display_name').eq('household_id', r.household_id),
    ]);
    const others = (team ?? []).filter((x) => x.member_id !== r.member_id)
      .map((x) => (ms ?? []).find((m) => m.id === x.member_id)?.display_name ?? 'Someone');
    stats.teamInvites++;
    await notify([r.member_id], {
      title: 'Team up?',
      body: `${others.join(' and ')} ${others.length > 1 ? 'want' : 'wants'} to team up for ${r.title}. Your share: ${r.stars} ★`,
      url: './',
      tag: `invite-${r.id}`,
    });
  }

  // ---- 3b. Timed rewards (say 1 hour of screen time): tell the kid when the time is up ----
  const { data: running } = await db.from('star_requests')
    .select('id, member_id, title, starts_at, minutes')
    .eq('status', 'approved').is('end_notified_at', null).not('starts_at', 'is', null).lte('starts_at', nowIso);
  for (const r of running ?? []) {
    const ends = new Date(r.starts_at).getTime() + (r.minutes ?? 0) * 60000;
    if (ends > Date.now()) continue;                                          // still going
    const { data: mine } = await db.from('star_requests').update({ end_notified_at: nowIso })
      .eq('id', r.id).is('end_notified_at', null).select('id');
    if (!mine?.length) continue;                                              // another run took it
    if (Date.now() - ends > 2 * 3600 * 1000) { stats.skippedStale++; continue; }   // long gone (e.g. after downtime)
    stats.timesUp++;
    await notify([r.member_id], { title: "Time's up", body: `${r.title} is over.`, url: './', tag: `timesup-${r.id}` });
  }

  // ---- 4. Perfect-day bonus: once a day, after midnight, +1 star for each kid who did everything yesterday ----
  const { data: allHouseholds } = await db.from('households').select('id, timezone, last_perfect_on');
  for (const h of allHouseholds ?? []) {
    try {
      await perfectDays(h);
    } catch (e) {
      stats.householdErrors++;
      console.error('perfect days failed', h.id, String(e));
    }
  }

  return new Response(JSON.stringify(stats), { headers: { 'Content-Type': 'application/json' } });

  async function perfectDays(h: { id: string; timezone: string; last_perfect_on: string | null }) {
    const day = previousDay(localNow(h.timezone).date);
    if (h.last_perfect_on && h.last_perfect_on >= day) return;
    const { data: won } = await db.from('households').update({ last_perfect_on: day })
      .eq('id', h.id).or(`last_perfect_on.is.null,last_perfect_on.lt.${day}`).select('id');
    if (!won?.length) return;                                                 // another run already did it
    const monthKey = day.slice(0, 8) + '01';
    const [{ data: kids }, { data: chores }, { data: ticks }, { data: tasks }] = await Promise.all([
      db.from('members').select('id').eq('household_id', h.id).eq('role', 'child'),
      db.from('chores').select('id, title, member_id, due_time, days, repeat, month_week, every_months, created_at, needs_check').eq('household_id', h.id),
      db.from('chore_done').select('chore_id, on_date, done, claimed_by, confirmed_by').eq('household_id', h.id).in('on_date', [monthKey, day]),
      db.from('tasks').select('assignee_id, status').eq('household_id', h.id).eq('due_on', day).eq('is_reminder', false).not('assignee_id', 'is', null),
    ]);
    const all = (chores ?? []) as (Chore & { needs_check: boolean })[];
    const tk = (ticks ?? []) as (Tick & { confirmed_by: string | null })[];
    const tickOf = (c: Chore) => tk.find((t) => t.chore_id === c.id && t.on_date === (c.repeat === 'monthly' ? monthKey : day));
    for (const kid of kids ?? []) {
      // that day's chores for this kid (its own, and up-for-grabs ones they grabbed), and its tasks due that day
      const due = all.filter((c) => (c.member_id === kid.id || (!c.member_id && tickOf(c)?.claimed_by === kid.id)) && choreDueToday(c, day, []));
      const chOk = due.map((c) => { const t = tickOf(c); return !!t?.done && (!c.needs_check || !!t.confirmed_by); });
      const tsOk = (tasks ?? []).filter((t) => t.assignee_id === kid.id).map((t) => t.status === 'done');
      const items = chOk.concat(tsOk);
      if (!items.length || items.some((ok) => !ok)) continue;
      const { error } = await db.from('star_bonus').insert({ household_id: h.id, member_id: kid.id, stars: 1, reason: 'Perfect day', kind: 'perfect', on_date: day });
      if (!error) stats.perfectDays++;
      else if (error.code !== '23505') console.error('perfect day bonus failed', h.id, error.message);   // 23505 = already given
    }
  }

  async function morningSummary(h: { id: string; timezone: string; morning_summary_time: string; last_summary_on: string | null }) {
    const clock = localNow(h.timezone);
    const start = toMinutes(h.morning_summary_time);
    // only within 2 h of the set time; a late time (say 23:00) runs on past midnight
    const since = (clock.minutes - start + 1440) % 1440;
    if (since > 120) return;
    // the summary belongs to the day it was set for, even when it goes out just after midnight
    const now = { date: clock.minutes >= start ? clock.date : previousDay(clock.date), minutes: clock.minutes };
    if (h.last_summary_on && h.last_summary_on >= now.date) return;
    const { data: won } = await db.from('households').update({ last_summary_on: now.date })
      .eq('id', h.id).or(`last_summary_on.is.null,last_summary_on.lt.${now.date}`).select('id');
    if (!won?.length) return;                                                 // another run already sent it

    const [{ data: members }, { data: tasks }, { data: chores }, { data: choreTicks }] = await Promise.all([
      db.from('members').select('id, display_name').eq('household_id', h.id).not('user_id', 'is', null),
      db.from('tasks').select('title, assignee_id, due_on, due_time, is_reminder').eq('household_id', h.id).eq('status', 'open')
        .or(`due_on.is.null,due_on.eq.${now.date}`),
      // the household's chores and this month's ticks (days: 1 = Monday ... 7 = Sunday, household time zone)
      db.from('chores').select('id, title, member_id, due_time, days, repeat, month_week, every_months, created_at').eq('household_id', h.id),
      db.from('chore_done').select('chore_id, on_date, done, claimed_by').eq('household_id', h.id).in('on_date', [now.date.slice(0, 8) + '01', now.date]),
    ]);
    const ticks = (choreTicks ?? []) as Tick[];
    const today = ((chores ?? []) as Chore[]).filter((c) => choreDueToday(c, now.date, ticks))
      .sort((a, b) => (a.due_time ?? '99').localeCompare(b.due_time ?? '99'));
    const tickFor = (c: Chore) => ticks.find((t) => t.chore_id === c.id && t.on_date === (c.repeat === 'monthly' ? now.date.slice(0, 8) + '01' : now.date));
    // reminders (things happening today) go to everyone; the rest are tasks
    const happening = (tasks ?? []).filter((t) => t.is_reminder && t.due_on === now.date)
      .sort((a, b) => (a.due_time ?? '99').localeCompare(b.due_time ?? '99')).map((t) => t.title);
    const todo = (tasks ?? []).filter((t) => !t.is_reminder);
    const grabs = todo.filter((t) => !t.assignee_id).length +
      today.filter((c) => !c.member_id && !tickFor(c)?.claimed_by && !tickFor(c)?.done).length;
    for (const m of members ?? []) {
      const mine = todo.filter((t) => t.assignee_id === m.id).map((t) => t.title)
        .concat(today.filter((c) => c.member_id === m.id || (!c.member_id && tickFor(c)?.claimed_by === m.id)).map((c) => c.title));
      if (!mine.length && !grabs && !happening.length) continue;              // nothing to say: stay quiet
      const parts = [];
      if (happening.length) parts.push(`Happening: ${listTitles(happening)}`);
      if (mine.length) parts.push(`Today: ${listTitles(mine)}`);
      if (grabs) parts.push(`${grabs} up for grabs`);
      stats.summaries++;
      await notify([m.id], {
        title: `Morning, ${m.display_name}!`,
        body: parts.join(' · '),
        url: './',
        tag: `summary-${now.date}`,
      });
    }
  }
});
