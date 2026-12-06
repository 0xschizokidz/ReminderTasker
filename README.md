# Family

A calm household app for one family: shared tasks, dated reminders, kids' chores and a live shopping list. Each person installs it from their phone's Home Screen. There's no app store and no build step.

Built family-first. Success means less reminding each other, fewer forgotten tasks and smoother shopping trips, not more time in an app.

## Features

- **Today**: everyone's tasks for the day, a progress ring and a streak. Unassigned tasks are "up for grabs" and anyone can claim them. Overdue tasks sit quietly under "Earlier", with no red alarms.
- **Upcoming**: reminders (things happening, like the dentist) and tasks (things to do by a date), each grouped by week and month, with an alert at the time or 1 hour, 1 day or 1 week before.
- **Stars and rewards**: kids earn stars for what they tick (more for grabbed jobs, a bonus for a perfect day) and spend them on privileges the parents list; parents approve each request.
- **More than one person**: give a task or chore to several people; each gets their own copy to tick.
- **Chores**: parents set weekly chores on chosen days, or monthly ones (say, the first Saturday, or any day every 3 months). Each kid gets a Monday-to-Sunday timetable plus a "This month" list. Chores for "Anyone" are up for grabs. A missed day never blocks the next one, and "Perfect days" counts days with every chore done.
- **Shopping**: one big card per shop (Watsons, MR DIY, the supermarket...) with its items inside, and one tap to tick off a whole shop. The list syncs between phones within seconds and keeps working offline.
- **Notifications**: only two kinds, a morning summary and reminders at a set time. No nagging, no overdue alerts.
- **Family**: parents add people and hand out one-time join codes. Kids don't need an email address.
- **Themes**: each person picks their own look on their own phone: Sunny, Midnight, Rose, Pixel or Kawaii.

## How it works

| Part | What it uses |
|---|---|
| App | Plain JavaScript, HTML and CSS in `web/`, installable as a PWA, with an offline cache in `sw.js` |
| Data | [Supabase](https://supabase.com) free plan: Postgres, Auth, Realtime |
| Sign-in | Parents get a 6-digit email code. Kids use anonymous sign-in plus a parent's join code |
| Security | Row-level security in Postgres: each household only ever sees its own rows, and triggers record who did what |
| Reminders | `send-reminders` Edge Function (Web Push using Web Crypto, RFC 8291/8292), called every minute by `pg_cron` |
| Hosting | Any static host with HTTPS, for example Netlify |

## Project layout

```
web/                      the app (upload this folder as-is)
  app.js                  UI, data, offline outbox
  styles.css              themes as CSS variables
  sw.js                   offline cache + notification handling
  config.js               public settings only (project URL, publishable key, VAPID public key)
supabase/
  schema.sql              tables, triggers, functions, row-level security
  update-01..07.sql       catch-up scripts for projects set up with an older schema
  cron.sql                runs the reminder function every minute
  functions/send-reminders/index.ts
tests/                    database security tests, browser test with a mock backend, push encryption tests
tools/push.js             makes VAPID keys and sends test pushes (Node, no dependencies)
docs/spec/                the original product brief, requirements and designs
```

## Getting started

[SETUP.md](SETUP.md) is the step-by-step guide. It takes about 45 minutes and every service it uses is free. In short:

1. Create a Supabase project and run `supabase/schema.sql` in the SQL Editor.
2. Connect your own email sender (SMTP) and set the sign-in email to show `{{ .Token }}`. Supabase's built-in sender only reaches your own team.
3. Make keys with `node tools/push.js keys`, deploy `send-reminders`, and add its secrets.
4. Run `supabase/cron.sql` to start the every-minute reminder job.
5. Fill in `web/config.js` and upload the `web/` folder to a static host.

**Never commit secrets.** The VAPID private key, the `CRON_SECRET`, the SMTP password and the Supabase secret key belong only in Supabase's settings. `.env` and `tools/vapid-keys.json` are git-ignored.

## Tests

Install the browser test's tools once with `npm i -D playwright typescript@5` and `npx playwright install chromium`.

- **Database security:** load `tests/stub.sql`, then `supabase/schema.sql`, then `tests/rls_test.sql` into an empty Postgres 16 database. The output should end with `ALL RLS TESTS PASSED`. The stub imitates Supabase's roles and its newer defaults, which give no automatic table access.
- **Browser flow:** copy `web/` to `tests/webtest/`, give that copy a `config.js` with dummy values, serve it, and run `node tests/e2e.js`. Set `APP_URL` if it isn't on port 8766. The test swaps the real Supabase library for `tests/mock-supabase.js`, so nothing reaches a real project.
- **Push encryption:** `node tests/rfc.js` and `node tests/wp_test.mjs` check against the RFC 8291 test vectors.

## Notes

- iPhones need iOS 16.4 or later, and the app opened from the Home Screen, to receive notifications.
- Free Supabase projects pause after a week of inactivity. Restoring takes one click in the dashboard.
- The Pixel and Kawaii themes are original designs in those styles. They aren't affiliated with any game or brand.
- English only for now.
