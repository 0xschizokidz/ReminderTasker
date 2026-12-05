# Household Reminders App: Handoff Pack

*Draft v1 · 5 December 2026 · Working title, name not chosen yet*

This pack lets another AI (or developer) build the app without the original chat. The owner is the **product director**: he sets direction and approves key decisions. The AI does the execution.

## What the app is
A small app for one family, built family-first and possibly released later. It helps everyone in the house remember what they need to do, in one shared place: shared tasks with reminders, a shopping list, and (next) recurring chores for the kids. A tablet at home shows today's tasks.

## Files, in reading order
| File | What it holds |
|---|---|
| `KICKOFF-PROMPT.md` | Paste this into the new AI first |
| `01-product-brief.md` | Problem, goal, users, scope, success measures |
| `02-requirements.md` | Numbered requirements with acceptance criteria |
| `03-technical-spec.md` | Architecture, data model, reminders, the iPad mini constraints |
| `04-design-spec.md` | Visual language, components, screen layouts |
| `05-build-plan.md` | Phases, "done when" checks, approval gates |
| `06-decisions-and-research.md` | Decision log, rejected options, market and Malaysia research |
| `design/*.html` | Standalone mockups of the three designed screens |

## Status tags used everywhere
- **[DECIDED]** the owner chose this. Treat it as a requirement.
- **[PROPOSED]** suggested by the AI during planning and not yet confirmed. Build it as the default, but flag it.
- **[OPEN]** not decided. Do not decide silently. Ask the owner with two or three options and a recommendation.

## How to use
1. Give the new AI this whole pack (or paste the files in order).
2. Paste `KICKOFF-PROMPT.md` as the first message.
3. Approve each phase before the next starts (see `05-build-plan.md`).

## Caveats
- Research findings come from web searches in December 2026 and were not independently verified. Re-check prices, free-tier limits and rules before relying on them.
- The family screen has never been tested on the real iPad mini 1. See the first spike in `05-build-plan.md`.
- Sample names in the mockups (Dad, Mum, Kid) and sample tasks are placeholders.
