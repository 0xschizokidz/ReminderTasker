# 02 · Requirements

Tags: [DECIDED] owner chose it · [PROPOSED] AI suggestion, build as default and flag · [OPEN] ask the owner.

## Households and members
- **FR-1 [DECIDED]** A household has adult and kid members. Each person has their own login on their own device. Kid profiles are created and managed by parents.
  - *Done when:* a parent can add a kid profile and invite the kid's device; a parent can remove a member.
- **FR-2 [PROPOSED]** The data model supports multiple households from day one. Version 1 shows one household.

## Tasks
- **FR-3 [DECIDED]** Anyone can create a task and assign it to anyone, including parents and kids.
- **FR-4 [DECIDED]** Unassigned tasks appear as "Up for grabs". Anyone can claim one.
- **FR-5 [DECIDED]** Overdue tasks simply stay on the list. No automatic reminders, rescheduling or notifications for overdue tasks.
  - **[PROPOSED]** Show them under a calm "Earlier" label, no red or alarm styling.
- **FR-6 [PROPOSED]** Task fields: title, optional due time, assignee (optional), done state.
- **FR-7 [PROPOSED]** Complete and undo with one tap.

## Today view
- **FR-8 [DECIDED]** Shows only what matters today: today's tasks, up-for-grabs tasks, and the morning summary.
- **FR-9 [PROPOSED]** A progress ring ("3/5 done") and a streak badge, as in the mockup.

## Quick add [DECIDED]
- **FR-10** Three ways to add a task: tap from a list of common tasks, type one short line, or dictate.
- **FR-11** Dictation uses the phone keyboard's built-in microphone. Do not build custom speech recognition.
- **FR-12 [PROPOSED]** Common-task list is editable. Defaults: Rubbish, Laundry, Groceries.
  - *Done when:* adding a task takes seconds and at most two taps from Today.

## Shopping list
- **FR-13 [DECIDED]** Items are checked off live while shopping. A check on one phone appears on the others within a few seconds.
- **FR-14 [DECIDED]** Works with weak signal: the list is readable offline and changes sync when the connection returns.
- **FR-15 [PROPOSED]** Checked items move to an "In the trolley" section. Optional progress bar ("2 of 8 in the trolley") and "Dad is in the shop" presence pill; confirm with the owner.
  - Not chosen: per-store lists, recurring staples.

## Reminders
- **FR-16 [DECIDED]** Only two kinds: a daily morning summary and reminders at a set time.
  - Explicitly not wanted: repeat-until-done, notification on assignment, overdue notifications.
- **FR-17 [OPEN]** Morning summary time. Suggest a default of 07:00, changeable per household.
- **FR-18 [PROPOSED]** Delivered as web push to the installed web app. Default time zone Asia/Kuala_Lumpur, stored as UTC.

## Family screen
- **FR-19 [DECIDED]** A shared screen at home shows today's tasks. Hardware: iPad mini 1st generation (iOS 9.3.5), landscape, 1024×768.
- **FR-20 [PROPOSED]** Read-only, refreshes about every 60 seconds, large text. Shows each person's tasks, up for grabs, shopping count, progress and streak.

## Kids' chores (version 1.1)
- **FR-21 [DECIDED]** Recurring chores for kids. Motivation: privileges (screen time, outings) and praise, stars or streaks. No pocket money.
- **FR-22 [PROPOSED]** Recurrence is flexible: missing one day never blocks the next occurrence (a common complaint about other apps).
- **FR-23 [OPEN]** Star values and the "perfect day" bonus. The mockup shows +1 per task, +2 for a grabbed task and a bonus star; these numbers are placeholders.

## Bills (later)
- **FR-24 [DECIDED]** Bills and due dates are the lowest priority. Do not build until the owner asks.

## Non-functional requirements
- **NFR-1** Supported: Android Chrome; iPhone Safari 16.4 or later as a Home Screen web app (required for notifications); iPad mini 1 Safari on iOS 9.3.5 for the family screen only.
- **NFR-2** English only in version 1.
- **NFR-3** Touch targets at least 44 px. Text contrast at least 4.5:1.
- **NFR-4 [PROPOSED]** Near-zero running cost for one family (free tiers). Verify current limits.
- **NFR-5 [PROPOSED]** Data in Postgres so it can move to another host later.
- **NFR-6 [PROPOSED]** Kids' data is parent-managed. No kid-to-kid chat. If ever released in Malaysia, review PDPA and online-safety rules first; this is not legal advice.

## How success is judged
By the family after one month (see `01`), not by usage metrics.
