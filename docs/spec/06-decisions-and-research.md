# 06 · Decisions and Research

## Decision log
| Decision | Status | Notes |
|---|---|---|
| Build for own family first, maybe release later | DECIDED | |
| First users: own household (couple with kids) | DECIDED | |
| Problems to solve: forgetting what to do; too many things to track | DECIDED | Fair split and kid nagging were not picked |
| Today's tracking: phone notes, paper or whiteboard, memory | DECIDED | Not a WhatsApp group |
| Users: both parents and kids, each on their own phone | DECIDED | Mix of Android and iPhone |
| Priority: tasks and reminders, shopping, kids' chores, bills | DECIDED | |
| Reminders: morning summary and set-time only | DECIDED | |
| Anyone can add and assign; unassigned tasks can be claimed | DECIDED | Auto-rotation and parent-only assigning not picked |
| Overdue tasks stay on the list, nothing else happens | DECIDED | |
| Kids motivated by privileges and praise, stars, streaks | DECIDED | Not pocket money |
| Shared screen at home: iPad mini 1 | DECIDED | |
| Shopping: live check-off | DECIDED | |
| Quick add: common tasks, one line, dictation | DECIDED | |
| Success: less reminding, fewer forgotten tasks, smoother shopping | DECIDED | |
| English only | DECIDED | |
| First build is a web app on each Home Screen | DECIDED | |
| Playful, game-like design direction | DECIDED | Starting point; will keep changing |
| Managed cloud, Postgres-based (e.g. Supabase) | PROPOSED | Owner asked for a recommendation |
| App name, sign-in method, summary time, star values | OPEN | |

## Rejected or parked
- **WhatsApp bot:** per-message charges (utility and service messages are billed, and service replies became billable after a free allowance in October 2026). Standalone app chosen instead.
- **Native iOS/Android apps first:** store fees and friction. Revisit if released.
- **Pocket money feature:** crowded, regulated, and research suggests money rewards can crowd out intrinsic motivation. Privileges and recognition chosen.
- **Home server for data:** reminders need an always-on server; a home outage would mean missed reminders.

## Market research (December 2026, not independently verified)
- The category is crowded. Established apps: Cozi (Gold about US$30 a year), Tody (Pro about US$10 a year), Sweepy, OurHome. A 2026 wave of AI family organisers (for example ChoreBot, Nori, Famloop) shows AI and gamification are not differentiators. Family-level price anchors are roughly US$15 to 20 a year.
- Why chore apps fail: one person becomes the manager; recurring tasks are rigid (missing a day blocks the next); reminders become the whole system; upkeep is too high. A gap some users mention: household inventory.
- No Malaysian chore app was found; adjacent ones exist (Vircle, Sarangku, HLB Pocket Connect, RinggitWise). The search was not exhaustive; check the Malaysian app stores directly.

## Malaysia context
- Unpaid domestic work is unevenly shared (women about 6 h 7 min a day, men a much smaller share), and many people say it should be shared equally. This supports the fairness angle even though the owner did not pick it as the main problem.
- Average household size about 3.8; multigenerational homes are common. Mobile phone use is near-universal; about 60.7% of children own an internet-connected device. Android share is roughly 54 to 60%.
- WhatsApp is used by about 90% of Malaysians, but it was rejected here on cost and habit.
- Privacy: PDPA was amended (breach notification and more); under-18s cannot give consent; online-safety rules may restrict messaging features for under-16s. Not legal advice.
- Costs: Apple Developer about US$99 a year; Google Play US$25 once, and new personal accounts need 12 testers for 14 days. Not needed for the web-app version.

## Parked ideas (not requested for version 1)
- Seasonal modes (Raya and other festival cleaning)
- Coordinating siblings around a parents' home
- Prayer-time-aware reminders using JAKIM e-Solat data (open wrappers exist)
- Bahasa Malaysia and Indonesian for helpers
- Household inventory
