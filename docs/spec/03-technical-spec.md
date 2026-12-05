# 03 · Technical Spec

Tags: [DECIDED] owner chose it · [PROPOSED] recommendation, confirm before locking in · [OPEN] ask the owner.

## Overview
- **[DECIDED]** First version is a **web app installed to each phone's Home Screen** (no app stores). A separate simple page drives the family screen.
- **[PROPOSED]** Managed cloud backend on Postgres, so data stays portable. Supabase fits (Postgres, auth, realtime, scheduled jobs, storage). Verify current free-tier limits and region options before committing.
- **[PROPOSED]** Front end: any modern framework. Suggested: TypeScript + Vite with a PWA plugin; React or Svelte is fine.
- **[DECIDED]** Standalone app, not a WhatsApp bot (WhatsApp messaging is charged per message; the family does not use a group for this).

## Platforms and constraints
| Device | Notes |
|---|---|
| Android phones | Chrome; web push works on installed web apps |
| iPhones | Notifications only work after "Add to Home Screen" from Safari, and on iOS 16.4 or later. Each iPhone needs a one-time setup |
| iPad mini 1 (family screen) | Max iOS 9.3.5 (Wi-Fi). Safari cannot be updated separately. See next section |

## Family screen on the iPad mini 1
Verified from web sources in December 2026:
- The highest supported version is iOS 9.3.5 (Wi-Fi) or 9.3.6 (cellular): https://everymac.com/systems/apple/ipad/ipad-mini-faq/ipad-mini-ios-version-compatibility-support.html
- iOS 9 lacks the ISRG Root X1 certificate, so Let's Encrypt-only HTTPS chains show as untrusted. A user can install the root by hand; a site owner cannot fix it server-side: https://community.letsencrypt.org/t/isrg-root-x1-not-supported-on-ios-9-3-5/162193
- Safari 10.1 added CSS Grid, Fetch and async/await, so iOS 9 has none of them: https://developer.apple.com/library/archive/releasenotes/General/WhatsNewInSafari/Articles/Safari_10_1.html
- A working example of a page built for this exact iPad uses ES5, XMLHttpRequest and flexbox with -webkit- prefixes: https://github.com/gininaba/legacychat

**[PROPOSED] Rules for the family-screen page (`/screen`):**
- Plain ES5 JavaScript. No async/await, fetch, modules, arrow functions or classes unless transpiled to ES5.
- Layout with flexbox and margins. **No CSS Grid, no flex `gap`, no CSS custom properties, no conic-gradient.**
- Progress ring as inline SVG. System font stack (no Google Fonts).
- Poll for data about every 60 seconds with XMLHttpRequest. Read-only. No service worker, no push.
- Access through a long random read-only screen token in the URL, revocable by a parent. Keep it scoped to one household and to read access.
- Landscape 1024×768. Keep the iPad awake: Auto-Lock off, Guided Access, kept on a charger. Check the old battery occasionally.
- **[OPEN]** HTTPS. First spike: open a page from the candidate host in the iPad's Safari. If the certificate fails, install the root certificate on the iPad once, or pick a host whose chain iOS 9 trusts (not verified for any provider).

## Data model (Postgres) [PROPOSED]
All tables carry `household_id` and are protected by row-level security so a user only sees households they belong to.

- `households(id, name, timezone default 'Asia/Kuala_Lumpur', morning_summary_time)`
- `members(id, household_id, user_id nullable, display_name, role 'adult'|'child', managed_by nullable, avatar_color)`
- `tasks(id, household_id, title, notes, assignee_id nullable, created_by, due_at nullable, remind_at nullable, status 'open'|'done', done_at, done_by, recurrence nullable, created_at)`
- `shopping_items(id, household_id, name, quantity_text, checked bool, checked_by, checked_at, created_by)`
- `push_subscriptions(id, member_id, endpoint, keys, user_agent, created_at)`
- `screen_tokens(id, household_id, token_hash, created_at, revoked_at)`
- Version 1.1: `chore_templates`, `star_log`, `rewards` (privileges list)

## Realtime and offline
- **Realtime:** subscribe to `tasks` and `shopping_items` changes so a check-off appears on other phones within seconds.
- **Offline shopping list:** service worker caches the app shell; keep a local copy of the list; queue changes made offline and sync on reconnect. Last write wins is acceptable for check-offs.

## Reminders
- **Morning summary:** a scheduled job per household at `morning_summary_time` sends one push per member listing their tasks and up-for-grabs count.
- **Set-time reminders:** a job runs every minute (or uses scheduled delivery) and sends pushes for tasks whose `remind_at` has arrived.
- No overdue, repeat or on-assignment notifications. Keep notification volume low.
- Use Web Push with VAPID keys. Supabase scheduled functions (pg_cron plus edge functions) are the suggested mechanism; verify limits first.

## Authentication [OPEN]
Needs a decision in Phase 0. Options to put to the owner: email magic link for adults plus a family invite code for kids' devices (recommended), or a shared family code for everyone. Kids' profiles are parent-managed either way.

## Security and privacy
- Secrets only in environment variables. Never commit keys.
- Row-level security on every table. Screen token is read-only and revocable.
- Collect the minimum about kids (display name, avatar colour). No kid chat, no location, no photos.
- If released later in Malaysia: review PDPA (recent amendments include breach notification) and online-safety rules first. Not legal advice.

## Testing checklist
Android phone, iPhone installed to Home Screen (iOS 16.4+), and the real iPad mini 1. Test notifications, offline shopping list, and two phones checking off the same list at once.
