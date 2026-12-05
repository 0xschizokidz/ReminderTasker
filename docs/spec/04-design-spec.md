# 04 · Design Spec

The look was changed once on the owner's feedback: the first plain version felt boring and "like an extra task". The current playful, game-like direction is approved as a starting point and will keep changing while development goes on. Standalone mockups are in `design/`.

## Principles (from the family's biggest risks)
1. Adding a task takes seconds.
2. The Today screen shows only what matters today.
3. It still works when someone forgets to update it. Overdue items just stay visible, no alarm styling.
4. Few notifications.
5. Reward and progress come first; the list is second. It should feel like a game, not admin.

## Tokens
| Token | Value |
|---|---|
| Background | `#FFF6E5` (warm cream) |
| Ink / outlines | `#2B2140` |
| Muted text | `#5B4F78` |
| Sun yellow | `#FFC93C` (pills, buttons) |
| Pale yellow | `#FFF0B8` (up for grabs) |
| Mint | `#3DCBA8` (done, shopping) |
| Mint tint | `#D8F5EC` (done rows) |
| Violet | `#7B5CF0` (progress card, white text) |
| Avatar colours | Dad `#B9A8FF`, Mum `#FF8A7A`, Kid `#3DCBA8` (placeholders) |
| Radius | cards 22 px, small buttons 14 px |
| Style | 2 px ink outline plus a 4 px hard shadow (`0 4px 0 #2B2140`) |
| Font (phones) | Fredoka, weights 400 to 700 |
| Font (family screen) | System stack: Helvetica Neue, Helvetica, Arial (iOS 9 safe) |
| Touch targets | At least 44 px |

## Components
- **Task card:** avatar of the owner on the left; title (18 px, 600) and meta line (13 px); 44 px round check button on the right. Done state: mint tint, strikethrough, filled mint check.
- **Up-for-grabs card:** pale yellow, dashed outline, no shadow, "Grab it" button, meta "+2 stars" (placeholder).
- **Progress card:** violet, ring with "3/5", headline "Nearly a perfect day!", subline.
- **Streak pill:** yellow pill with a star and "5 day streak".
- **Quick-add bar:** white outlined bar with input, Mic button (uses the keyboard's dictation) and Add button, with common-task pills above it ("Rubbish", "Laundry", "Groceries").
- **Bottom nav:** dark ink bar with Today, Shopping, Chores; active tab in yellow. The Chores screen is not designed yet.

## Screens
**Today (390×844, phone).** Header "Morning, team!" with the streak pill; progress card; "Due today" cards (four sample tasks, one done); up-for-grabs card; common-task pills; add bar; nav. The earlier "Earlier" section was dropped from this version to keep it light, so decide how overdue items appear (FR-5).

**Shopping (390×844, phone).** Title "Shopping" with a presence pill ("Dad is in the shop"); "2 of 8 in the trolley" with a progress bar; six unchecked item cards; an "In the trolley" section with two checked items; add bar; nav.

**Family screen (1024×768, iPad mini).** Title with the date and the streak pill; progress card; three person cards (avatar, name, star count, task chips) and a side column with "Up for grabs" and "Shopping, 6 items to get". Large type for reading across the room. Uses only iOS 9-safe CSS.

## Not designed yet
Kids' chores and stars screen, privileges list, settings (morning summary time, members, screen token), onboarding and invites, empty states, bills.

## Copy tone
Friendly and short ("Nearly a perfect day!", "Grab it"). Avoid guilt or pressure. Sample names and tasks in the mockups are placeholders.
