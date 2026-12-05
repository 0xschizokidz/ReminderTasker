# 05 · Build Plan

Work one phase at a time. At the end of each phase the AI summarises in plain language, shows how to test it, and **stops for the owner's approval** before starting the next phase. Sizes: S small, M medium, L large.

| Phase | Goal | Size |
|---|---|---|
| 0 | Decisions and two risk spikes | S |
| 1 | Foundation | M |
| 2 | Tasks and Today view | M |
| 3 | Shopping list | M |
| 4 | Reminders | L |
| 5 | Family screen (iPad mini) | S to M |
| 6 | Kids' chores (version 1.1) | M |
| 7 | Family trial | n/a |

## Phase 0: Decisions and spikes
**Decide with the owner:** app name [OPEN], sign-in method [OPEN, see `03`], morning summary time [OPEN], confirm the backend choice [PROPOSED].
**Spike A, iPad HTTPS:** host a "hello" page on the candidate host and open it in the iPad mini's Safari. If the certificate fails, test the manual root-certificate fix or another host.
**Spike B, iPhone push:** a minimal installed web app that receives one test notification on an iPhone (iOS 16.4+) and on an Android phone.
*Done when:* decisions are approved and both spikes pass, or a fallback is approved.

## Phase 1: Foundation
Project setup, hosting, database schema with row-level security (multi-household data model), authentication, household and members, parent-managed kid profiles, invites.
*Done when:* two phones sign in to the same household and see the same members.

## Phase 2: Tasks and Today
Create, assign, claim and complete tasks; up-for-grabs; Today view with progress ring and streak; quick add (common tasks, one line, dictation via keyboard).
*Done when:* adding a task takes seconds and Today shows only what matters today (FR-3 to FR-12).

## Phase 3: Shopping list
Add and check off items, realtime sync, offline cache and queued sync.
*Done when:* two phones check off items live and the list works with the connection off (FR-13 to FR-15).

## Phase 4: Reminders
Web push subscription, morning summary, set-time reminders, iPhone Home Screen setup guide, scheduled jobs.
*Done when:* every family phone gets the morning summary and a set-time reminder on time, with no other notifications (FR-16 to FR-18).

## Phase 5: Family screen
The ES5 read-only page for the iPad mini 1 following the rules in `03`, screen token, auto-refresh.
*Done when:* the real iPad mini shows today's tasks and updates within about a minute, staying on all day.

## Phase 6: Kids' chores
Recurring chores with flexible recurrence, stars and streaks, privileges list. Needs the star rules (FR-23) approved first.

## Phase 7: Family trial
Two weeks of real use, then review against the three success measures in `01`. Decide what to change before any release.

## Parked until asked
Bills; releasing to other households; Malaysian-market ideas in `06`.
