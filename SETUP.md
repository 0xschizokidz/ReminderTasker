# Family app MVP: setup and testing

The app covers tasks with a Today view, a live shopping list that also works offline, family members with join codes, and notifications (a morning summary and set-time reminders only).

You'll need about 45 minutes, a laptop with Node.js 18 or later (only for making keys), and a free Supabase account. Supabase screen names change from time to time, so if a label looks different, look for the nearest match.

## What's in this folder
| Folder | What it is |
|---|---|
| `web/` | The app itself. You upload this folder to a free host |
| `supabase/schema.sql` | The database tables and security rules. You run it once |
| `supabase/update-01.sql` | A small fix for a database set up before 5 Dec 2026. Skip it on a new project |
| `supabase/update-02.sql` | Adds kids' chores to a database set up before them. Skip it on a new project |
| `supabase/functions/send-reminders/index.ts` | The reminder job, which sends the notifications |
| `supabase/cron.sql` | Runs the reminder job every minute |
| `tools/push.js` | Makes notification keys and sends test pushes (the same tool as the notification test kit) |

## Settings and secrets you'll create
| Name | Where it goes | Secret? |
|---|---|---|
| `SUPABASE_URL` | `web/config.js` | No (public) |
| `SUPABASE_ANON_KEY` (anon or publishable key) | `web/config.js` | No (public) |
| `VAPID_PUBLIC_KEY` | `web/config.js` **and** Edge Function secrets | No |
| `VAPID_PRIVATE_KEY` | Edge Function secrets only | **Yes** |
| `VAPID_SUBJECT` (`mailto:you@…`) | Edge Function secrets | No |
| `CRON_SECRET` (any long random text) | Edge Function secrets **and** `cron.sql` (stored in Vault) | **Yes** |

Never put the private key, the CRON_SECRET or the Supabase `service_role` key into `web/` or into any chat.

---

## 1. Create the Supabase project
1. Go to supabase.com and create a new project. Pick the **Southeast Asia (Singapore)** region, which is closest to Malaysia. Save the database password somewhere safe.
2. Go to **SQL Editor → New query**. Paste all of `supabase/schema.sql` and click **Run**. You should see "Success".
   *Already ran an older `schema.sql`?* Don't run it again. Instead paste `supabase/update-01.sql` into a new query and click **Run**, then do the same with `supabase/update-02.sql`, then redeploy the reminder function (step 4) with the latest `index.ts`.

## 2. Sign-in settings (Authentication)
1. **Email codes:** go to **Authentication → Emails (Templates) → Magic Link**. Add `{{ .Token }}` to the email body, for example `Your sign-in code is {{ .Token }}`. The app signs adults in with a typed code. A link would open in Safari instead of the Home Screen app on iPhone and wouldn't sign the app in.
2. **Kids' join codes:** go to **Authentication → Sign In / Providers** and switch on **Allow anonymous sign-ins**. Kids' phones get a sign-in with no email, but they can only see anything after a parent's join code links them to their profile.
3. Supabase's built-in email sender only allows a few emails per hour. That's fine for one family. If codes stop arriving, wait an hour, or connect your own email service later.

## 3. Keys
On the laptop, open a terminal in this folder:
```
node tools/push.js keys
```
If you already did the notification test, reuse those keys from `tools/vapid-keys.json` and skip this step.
To make a CRON_SECRET, run:
```
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

## 4. The reminder function
1. Go to **Edge Functions → Deploy a new function → Via editor**. Name it exactly `send-reminders`.
2. Paste all of `supabase/functions/send-reminders/index.ts` and deploy.
3. In the function's settings, turn **off** "Enforce JWT verification" (it may be called "Verify JWT"). The function checks its own CRON_SECRET instead.
4. Go to **Edge Functions → Secrets** and add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and `CRON_SECRET`.

## 5. Schedule it
Open `supabase/cron.sql` and replace the two `CHANGE-ME` values: your project URL, and the same CRON_SECRET. Run it in the **SQL Editor**.
About a minute later, run `select status_code, content from net._http_response order by created desc limit 3;`. You should see `200` with a small summary such as `{"reminders":0,...}`. If you see `401`, the two CRON_SECRET values don't match.

## 6. Put the app online
1. Fill in `web/config.js`. You'll find the Project URL and the anon or publishable key under **Project Settings → API** (or the **Connect** button). Also add the VAPID public key.
2. Go to **app.netlify.com/drop** and drag the `web` folder onto the page. Create a free account when it asks, so the site stays up. Each new upload uses some of the free monthly allowance, so upload changes in batches.

## 7. First use
1. On your phone, open the address. On iPhone, open it in Safari, tap Share, then **Add to Home Screen**, and from then on open the app from the icon.
2. Tap **Sign in with email**, type the code from the email, and create the household.
3. Go to the **Family** tab and tap **+ Add a person** for your partner and each kid. Then tap **Join code** next to a name.
   - **Kid's phone:** open the app, tap **I have a join code**, and type the code.
   - **Partner's phone:** sign in with their own email, choose **Or join one**, and type the code.
4. On each phone, go to **Family → Turn on notifications**.

---

## How to test the MVP (please report back)
| # | Try this | Expected |
|---|---|---|
| 1 | Tap **+ Rubbish** on Today | Added in one tap, shows under Up for grabs |
| 2 | Type a task, pick a person in the "For" row, then tap Add | Shows under Due today with their avatar |
| 3 | Tap **Grab it** on another phone | Moves to that person on every phone within seconds |
| 4 | Tick a task, then untick it | Ring and "x/y" update. One tap each way |
| 5 | Two phones on Shopping: add items, then tick one | The other phone updates within seconds |
| 6 | Turn on airplane mode and tick shopping items | Banner says Offline and the ticks stay. Turn airplane mode off: they sync |
| 7 | Open a task, set Today and a time 3 minutes away with **Remind me: At the time**, then save | Notification arrives at that time, even with the app closed |
| 8 | Set the morning summary to a time 2 minutes away (Family tab) | Each person with tasks today gets one summary. People with nothing get none |
| 9 | Leave a task overdue | It moves to a calm "Earlier" list. No notification, no red |
| 10 | On a kid's phone, open Family | Kids can't add people or change settings |
| 11 | **Upcoming** tab: tap **+ Add something coming up**, choose tomorrow, a time 1 hour and 3 minutes from now, and **Remind me: 1 hour before** | It's listed under This week (or Next week) with "🔔 1 hour before", and the notification arrives in about 3 minutes |
| 12 | Add something for a date already this week with **1 week before** | You're told that time has passed, and no reminder is set |
| 13 | As a parent, **Chores** tab: pick a kid, tap **+ Add a chore**, choose some days, Add | It shows in the kid's weekly timetable on the right days, on every phone |
| 14 | On the kid's phone, tick today's chore on **Today** (or in the timetable) | It turns green on every phone. The kid can't add or change chores, or tick someone else's |
| 15 | Set the morning summary a few minutes ahead on a day the kid has chores | The kid's summary lists today's chores |

## What I chose as defaults (tell me if you'd like them changed)
- **Overdue tasks** sit under a collapsed **"Earlier"** link, in plain styling (FR-5).
- **Upcoming tab** (added at your request): everything dated after today, grouped as This week (to Sunday), Next week, then by month. Today keeps only a small "Coming up (n) →" link to it.
- **Remind me** choices are: no reminder, at the time, 1 hour, 1 day or 1 week before. New upcoming items start on **1 day before**. If something has no time, its reminder comes at **9:00 AM**. If the chosen time has already passed, no reminder is set and the app says so.
- When you add a time to a task that had no time and no reminder, **Remind me** switches to "At the time" (as before), unless you've already picked something.
- **Streak** means days in a row on which the family finished at least one task.
- **Stars** are not shown yet. You chose to start chores without them; the star values (FR-23) can be decided once you've seen the kids use it.
- **Bottom nav** shows Today, Chores, Upcoming, Shopping and Family. The shopping count is a small badge so five tabs fit.
- **Chores** (added at your request): a parent sets a chore once with its weekdays (Every day / Weekdays / Weekends shortcuts) and an optional time. Each kid sees a Monday-to-Sunday timetable and can step back or forward a week.
  - Only parents add, change or delete chores. A kid can tick only their own; a parent can tick for anyone. Ticks for past days still count, so a forgotten tick can be caught up later.
  - Each day stands on its own: a missed day never blocks the next (FR-22). Missed days just stay empty, with no red and no notification.
  - A chore only appears from the day it was made, so earlier days don't look missed.
  - **Today** shows your own chores for the day, and they count in the progress ring.
  - **Perfect days** (the badge on the Chores tab) means days in a row where every chore that day was done. Days without chores are skipped, and today only counts once it's complete.
  - Today's chores are added to that person's **morning summary**. Chores don't get their own reminders, keeping notifications to the two agreed kinds.
  - Deleting a chore also deletes its ticks.
- The **"Dad is in the shop" pill** was left out. The trolley progress bar is in.
- **Sign-in** uses an emailed code rather than a link, because links break the iPhone Home Screen app.
- **Data model:** tasks use `due_on` (day) plus `due_time` instead of one `due_at` timestamp, so "today, no time" is clear. Multiple households are still supported.
- Reminders more than 2 hours late (for example after downtime) are skipped rather than sent in a burst.
- Unassigned tasks with a reminder notify everyone in the household.

## Known limits
- I tested this against a simulated backend and a local copy of the database. It has not yet been run on a live Supabase project or on real phones, so steps 6 to 7 above are the first real run.
- If a free Supabase project has no activity for 7 days, it gets paused. Daily family use avoids that. If it ever happens, restore it from the dashboard.
- Kids who clear their browser data or change phones need a new join code. Use **New code** on the Family tab.
