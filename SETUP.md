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
| `supabase/update-03.sql` | Gives the app access to its tables on a database set up before 6 Dec 2026. Skip it on a new project |
| `supabase/update-04.sql` | Adds shopping lists per shop to a database set up before them. Skip it on a new project |
| `supabase/update-05.sql` | Adds up-for-grabs and monthly chores to a database set up before them. Skip it on a new project |
| `supabase/update-07.sql` | Adds stars and privileges to a database set up before them. Skip it on a new project |
| `supabase/update-08.sql` | Lets parents set how many stars a task or chore is worth, and adds team rewards. Skip it on a new project |
| `supabase/update-06.sql` | Adds reminders (apart from tasks), the shop order, more-than-one-person tasks and chores, and safer join codes to a database set up before them. Skip it on a new project |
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
| Email (SMTP) password, e.g. a Gmail app password | Supabase **Authentication → Emails → SMTP Settings** only | **Yes** |

Never put the private key, the CRON_SECRET or the Supabase `service_role` key into `web/` or into any chat.

---

## 1. Create the Supabase project
1. Go to supabase.com and create a new project. Pick the **Southeast Asia (Singapore)** region, which is closest to Malaysia. Save the database password somewhere safe.
2. Go to **SQL Editor → New query**. Paste all of `supabase/schema.sql` and click **Run**. You should see "Success".
   *Already ran an older `schema.sql`?* Don't run it again. Instead paste `supabase/update-01.sql` into a new query and click **Run**, then do the same with `supabase/update-02.sql` then `supabase/update-03.sql`, then `supabase/update-04.sql`, then `supabase/update-05.sql`, then `supabase/update-06.sql`, then `supabase/update-07.sql`, then `supabase/update-08.sql`, then redeploy the reminder function (step 4) with the latest `index.ts`.

## 2. Sign-in settings (Authentication)
1. **Your own email sender (needed, and do it first).** Supabase's built-in sender only delivers to people on your Supabase account's team, and only 2 emails an hour. Your partner's sign-in code would never arrive. So connect an email account of your own:
   - Go to **Authentication → Emails → SMTP Settings** and switch on **Custom SMTP**.
   - **Simplest free option, a Gmail account:** in that Google account, turn on 2-Step Verification, then create an **App password** (Google Account → Security → App passwords). In Supabase enter host `smtp.gmail.com`, port `465`, username = the Gmail address, password = the app password, sender email = the same Gmail address, sender name = the app's name.
   - Any email service that gives you SMTP details works the same way (a transactional email service, or your own domain's mail). Check that service's own free limits.
   - Supabase then allows 30 sign-in emails an hour, plenty for one family. A person can ask for a new code once a minute.
   - Test it: on the app, sign in with an email address that is **not** your own. The code should arrive within a minute (check spam the first time).
2. **Email codes:** go to **Authentication → Emails → Magic Link**. Supabase only lets you edit this email once your own email sender (step 1 above) is saved. Set the subject to `Your sign-in code`, click **Source** above the body, and replace the body with `Your sign-in code is {{ .Token }}`, then **Save changes**. The app signs adults in with a typed code. A link would open in Safari instead of the Home Screen app on iPhone and wouldn't sign the app in.
3. **Kids' join codes:** go to **Authentication → Sign In / Providers** and switch on **Allow anonymous sign-ins**. Kids' phones get a sign-in with no email, but they can only see anything after a parent's join code links them to their profile.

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
It also sets up a small daily job that clears old timer logs, so they don't fill the free database. *Ran an older `cron.sql` before 5 Dec 2026?* Run just the `trim-cron-history` block from it.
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
| 2 | Type a task, pick a person in the "For" row, then tap Add | Shows under Tasks today with their avatar |
| 3 | Tap **Grab it** on another phone | Moves to that person on every phone within seconds |
| 4 | Tick a task, then untick it | Ring and "x/y" update. One tap each way |
| 5 | Two phones on Shopping: add items, then tick one | The other phone updates within seconds |
| 5b | **Shopping → + New shop**: add Watsons, then add two items | They appear on a big **Watsons** card on both phones. The add box says "Add to Watsons" |
| 5c | Tap the **big tick** on the Watsons card | Every Watsons item is ticked; the card shrinks to "all done · Clear". Tap the tick again to undo, or **Clear** to remove them |
| 6 | Turn on airplane mode and tick shopping items | Banner says Offline and the ticks stay. Turn airplane mode off: they sync |
| 7 | Open a task, set Today and a time 3 minutes away with **Remind me: At the time**, then save | Notification arrives at that time, even with the app closed |
| 8 | Set the morning summary to a time 2 minutes away (Family tab) | Each person with tasks today gets one summary. People with nothing get none |
| 9 | Leave a task overdue | It moves to a calm "Earlier" list. No notification, no red |
| 10 | On a kid's phone, open Family | Kids can't add people or change settings |
| 11 | **Upcoming** tab, **Reminders**: tap **+ Add a reminder**, choose **tomorrow**, a time **3 minutes from now**, and **Remind me: 1 day before** | It's listed under This week (or Next week) with a bell and "🔔 1 day before", and every phone gets the notification in about 3 minutes |
| 11b | Switch to **Tasks**, add one for Mum next week | It's listed under Tasks with Mum's initial and a tick circle. Reminders has no tick |
| 11c | Add a reminder for **today** | It shows under **Happening today** on Today, and doesn't count in the day's progress |
| 12 | Add something for a date already this week with **1 week before** | You're told that time has passed, and no reminder is set |
| 13 | As a parent, **Chores** tab: pick a kid, tap **+ Add a chore**, choose some days, Add | It shows in the kid's weekly timetable on the right days, on every phone |
| 14 | On the kid's phone, tick today's chore on **Today** (or in the timetable) | It turns green on every phone. The kid can't add or change chores, or tick someone else's |
| 15 | Set the morning summary a few minutes ahead on a day the kid has chores | The kid's summary lists today's chores |
| 15b | **Chores → + Add a chore**, For: **Anyone**, every day | It shows under **Up for grabs** on everyone's Today. When one person taps **Grab it**, it moves to their chores and leaves the others' Up for grabs |
| 15c | Add a chore with **Monthly**, **Any**, every 3 months | It's listed under **This month** on the Chores tab with "by" the month's last day. Tick it: it shows "Done" and the next month it's due |
| 15f | On a parent's **Today**, after a kid ticks a chore | **Kids' chores today** updates (e.g. 1 of 2); tapping the kid opens their timetable. Kids don't see this card |
| 15e | Add a task (or chore) and pick **two people** under Who (For) | Each gets their own card or timetable row. When one ticks theirs, the other's stays open and says "with … ✓" |
| 15g | Family → Rewards: add "Screen time" for 3 stars. On the kid's phone tap their ★ on Today → **Ask for it** | Parents get a notification within a minute and see it on Today. **Approve** takes 3 stars off the kid's count |
| 15i | Give "Screen time" a length of **1 hour**. On the kid's phone, ask for it and pick a start time a few minutes ahead; approve it | It shows under **Rewards in use** on both phones with start and finish; at the finish time the kid's phone says "Time's up" |
| 15h | Make a chore with **Parent checks it: Yes**; the kid ticks it | The tick is dashed and waits under **Waiting for your check**. ✓ Good gives the star; Send back unticks it |
| 15d | As a parent on **Shopping**, hold a shop card until it lifts, drag it to the top and let go | It's first on every phone. On a kid's phone, holding a card does nothing |
| 16 | **Family → Your theme**: pick a different theme on two phones | Each phone keeps its own look, also after closing and reopening the app |

## What I chose as defaults (tell me if you'd like them changed)
- **Overdue tasks** sit under a collapsed **"Earlier"** link, in plain styling (FR-5).
- **Reminders and tasks** (your call, 6 Dec 2026): Upcoming has a **Reminders | Tasks** switch. A reminder is something happening: it has a day, goes to the whole family, has nothing to tick, shows under **Happening today** on its day and then drops off. The morning summary starts with "Happening: …". Older items all count as tasks. The add sheet asks **Reminder or Task?** and you can switch an item later.
- **Upcoming tab** (added at your request): everything dated after today, grouped as This week (to Sunday), Next week, then by month. Today keeps only a small "Coming up (n) →" link to it.
- **Remind me** choices are: no reminder, at the time, 1 hour, 1 day or 1 week before. New upcoming items start on **1 day before**. If something has no time, its reminder comes at **9:00 AM**. If the chosen time has already passed, no reminder is set and the app says so. Times are the household's time zone (Malaysia by default), even on a phone set to another zone.
- **Small fixes** (6 Dec 2026): signing out with changes that haven't synced yet asks you to tap again first; join codes use a secure random source; a morning summary set late in the evening (up to 11:59 PM) still goes out; the app's Netlify settings file `web/_headers` serves the install manifest correctly; old test files `vapid.json`/`vapid2.json` were removed from the repo (they held throwaway test keys, not the real one).
- When you add a time to a task that had no time and no reminder, **Remind me** switches to "At the time" (as before), unless you've already picked something.
- **Streak** means days in a row on which the family finished at least one task.
- **Stars** are not shown yet. You chose to start chores without them; the star values (FR-23) can be decided once you've seen the kids use it.
- **Up-for-grabs chores** (your call, 6 Dec 2026): a chore for **Anyone** appears under Up for grabs on everyone's Today on its days. Grabbing it is for that day (or month) only; next time it's up for grabs again. It counts toward the perfect-days badge of whoever grabbed it.
- **Monthly chores** (your call, 6 Dec 2026): **How often → Monthly** keeps the day buttons and adds **Which week** (1st, 2nd, 3rd, 4th, Last or Any) and **Every 1, 2, 3 or 6 months**. They're listed under **This month** on the Chores tab. Set-week chores show on Today on that day; **Any**-week chores show on Today in the month's last week until done. One tick covers the whole month. The morning summary follows the same rules.
- **Shopping per shop** (your call, 6 Dec 2026; the original plan had one list): each shop (Watsons, MR DIY, ...) is a big card with its items as small rows, its own progress bar and a big tick that ticks off the whole shop (tap again to undo). Finished shops shrink to a slim card with **Clear**. Items without a shop go on the **Any shop** card. The add box's shop picker decides where new items go. Anyone can add a shop; parents rename or delete shops under Family, and deleting a shop moves its items to Any shop.
- **Stars and privileges** (your call, 6 Dec 2026), kids only: +1 star for each chore or task a kid ticks, +2 for a job they grabbed from Up for grabs, +1 bonus for a perfect day (added just after midnight). Unticking takes the star back; missing costs nothing; kids keep stars earned before stars existed. Parents can **give** bonus stars with a reason (Family → Rewards → Give bonus stars), never take. Parents keep the **Rewards** list (Family → Rewards; it starts empty). A kid taps their ★ on Today → **Ask for it**; parents get a notification (your call, an exception to the two-notification rule) and see it on Today → **Approve** (stars come off) or **Not now**. An approval can be undone from the kid's star history. A kid can pin one reward with ☆ to save for it; it shows on their Today. A reward can have a **length** (How long: 15 min to 3 hours), for things like screen time: the kid picks the day and start time (or **Now**) when asking, parents see the slot on the request, and once approved it shows under **Rewards in use** on the kid's and parents' Today ("Starts 4:00 PM", "Now · 25 min left", "Finished 5:00 PM"). At the finish time the kid's phone gets "Time's up" (your call). A chore can be set to **Parent checks it**: the kid's tick waits (dashed) under parents' **Waiting for your check** until a parent taps ✓ Good (star given) or Send back. Parents can set how many **stars a task or chore is worth** (Stars for kids: Usual, 1, 2, 3, 5 or 10 ★) when adding or editing it; Usual means 1 ★, or 2 ★ when it's up for grabs. Only parents see this option, and the database ignores a kid trying to set it (your call, 9 Dec 2026).
- **Team rewards** (your call, 9 Dec 2026): in Family → Rewards, set **Kids can team up** to Yes on a reward. A kid taps **Ask for it**, picks who joins, and the price is split (the one asking pays any odd star). The others get a **Team up?** notification and see it on their Today; they tap **Yes, chip in** or **No thanks** (a no calls it off for everyone). Parents see it under Reward requests only once everyone said yes, get one notification, and **Approve** takes each kid's share. Undo gives every share back.
- **Celebrations** (your call, 9 Dec 2026): when a kid ticks something, confetti pops and "+1 ★" flies into their star count; the last thing of the day brings a big **Perfect day!** with falling confetti. Kids only; parents' screens stay calm. Phones set to reduce motion get a quieter version.
- **What's new** (your call, 9 Dec 2026): after each update, every phone shows a short card of what changed (kids see only the kid lines, parents the parent lines). Tap ✕ to close it; it won't come back until the next update. Family → **What's new** shows it again.
- **Chores timetable** (your call, 6 Dec 2026): today sits in the middle column, with 3 days before and 3 after. The heading says "Today, Sun 6 Dec"; the arrows move a week at a time and **Back to today** returns.
- **Today's sections** (your call, 6 Dec 2026), top to bottom: Happening today, Tasks today (the whole family's), Chores today (your own), then, on parents' phones only, **Kids' chores today**: each kid's progress ("2 of 3 · Piano practice left" or "All done ✓"); tap a kid to open their timetable. Then Up for grabs, Earlier and Coming up.
- **More than one person** (your call, 6 Dec 2026): Who (tasks) and For (chores) let you pick several people. Each person gets their own copy with their own tick ("Mum · with Khayla ✓" shows who else has done theirs). Editing one copy changes them all; taking someone off removes their copy; **Delete** removes everyone's. Reminders and the morning summary go to each person for their own copy.
- **Moving shops** (your call, 6 Dec 2026): a parent holds a shop card for about half a second until it lifts and is outlined, then drags it up or down and lets go. A quick swipe still just scrolls. The order is shared by the whole family. Shops still to visit follow it; finished and empty shops still move to the bottom. Other phones get a new Any shop position when the app is next opened or comes back online.
- **No Mic button** (your call, 6 Dec 2026): the family won't use it. Anyone whose keyboard has a microphone can still speak into any box.
- **Themes** (added at your request): Sunny (default), Midnight (black, clean), Rose (blush pink), Pixel (blocky game style) and Kawaii (pastel and cute). Each person picks one under **Family → Your theme**; it only changes that phone. Pixel and Kawaii are original designs in those styles, not copies of any game's or brand's characters or look.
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
- **If sign-in seems to fail** (the code is accepted but the app goes back or shows an error), check **Logs → API Gateway** in Supabase. Lots of `403` lines mean the app has no table access: run `supabase/update-03.sql`.
- I tested this against a simulated backend and a local copy of the database. It has not yet been run on a live Supabase project or on real phones, so steps 6 to 7 above are the first real run.
- **Pausing:** a free Supabase project is paused after 1 week of inactivity. Supabase doesn't say exactly what counts as activity, so don't count on the reminder timer keeping it awake; daily family use should. If it does get paused, nothing is lost: open the project in the Supabase dashboard and restore it with one click (possible for a year).
- **No automatic backups on the free plan.** Supabase recommends exporting your data yourself now and then (its `supabase db dump` command) and keeping the copy somewhere else.
- **Free plan limits, checked on supabase.com on 5 Dec 2026** (they can change): 2 active projects, 500 MB database, 1 GB file storage, 5 GB data transfer, 50,000 monthly users, 500,000 function runs a month, 200 phones connected live at once. This app's reminder timer uses about 45,000 function runs a month; everything else is tiny for one family.
- Kids who clear their browser data or change phones need a new join code. Use **New code** on the Family tab.
