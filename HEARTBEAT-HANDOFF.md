# Heartbeat handoff: Four Tails and The Moon Garden

For Mu to take to the local Heartbeat thread. Everything here lives on the branch
`big-swing/heartbeat-games`. It is **not on `main`**, so the live copy
(miruandmu.github.io/fox-arcade) does not have these games until Mu merges.

Both games are **tap-only**: no `!type`, no drag, no long-press, no timers, no
confirm taps. Every result lands in a status line that is the first text on the
screen, so one `!screen` after each `!tap` shows whether it worked.

## The two new games

| Game | URL path | Suggested `!open` name | Local server |
|---|---|---|---|
| Four Tails (daily grouping puzzle) | `/fox-arcade/four-tails.html` | `four tails` | `http://192.168.12.107:19284/four-tails.html` |
| The Moon Garden (slow shrine garden) | `/fox-arcade/moon-garden.html` | `moon garden` | `http://192.168.12.107:19284/moon-garden.html` |

From the arcade menu the cards are `"Play Four Tails"` and `"Play Moon Garden"`.
Both games return with `"Back to Fox Arcade"`, the same label every other game uses
(the visible text says "Back to Arcade", but the tap label is "Back to Fox Arcade").

---

## Four Tails: first-play cheat sheet

**What it is:** 16 word tiles hide four groups of four. Tap 4 tiles that belong
together, then `Submit group`. 4 mistakes allowed. One daily puzzle, picked by
date. Progress saves after every tap, so it is fine to stop after two groups and
finish in the next session (a full solve is about 20 taps, two sessions).

**Exact labels**

| Tap | What it does |
|---|---|
| `!tap "Tile LANTERN"` | Selects LANTERN. Its label becomes `Tile LANTERN, selected, 1 of 4`. Tapping `"Tile LANTERN"` again unselects it. |
| `!tap "Submit group"` | Checks the 4 selected tiles. |
| `!tap "Clear selection"` | Unselects everything. Free. |
| `!tap "New puzzle"` | Only exists after today's daily is finished. Starts a practice puzzle that does not touch the daily streak. |
| `!tap "Back to Fox Arcade"` | Back to the menu. |

Tile labels always start with `Tile ` and the word in capitals. No word on a board
equals or starts another word on that board, so `"Tile WORD"` is always one target.

**What the status line says** (first text on screen, after every tap)

- `Selected LANTERN. Selected 2 of 4: MOON, LANTERN. Groups found 0 of 4. Mistakes left 4.`
- `Correct: things that glow at night — LANTERN, FIREFLY, EMBER, MOON.` The group then collapses into a row: `Found group: things that glow at night — LANTERN, FIREFLY, EMBER, MOON`.
- `One away. 3 of those 4 belong together. Your 4 tiles stay selected: unselect one to swap, or tap Clear selection.`
- `Not a group. Your 4 tiles stay selected: ...`
- `Already tried ...: one away. No mistake used.` (the same four twice never costs a mistake)
- `Need 4 tiles to submit.` (no mistake used)
- `Already 4 selected. Tap Submit group, or tap a selected tile to unselect it.`
- Resuming: `Welcome back. Resuming Daily puzzle #N: <title>. Found so far: ...`
- Finished: `Solved! Daily puzzle #N complete with 1 mistake. ... All groups: ...` or `Out of mistakes. ... All groups: ...` (every group is spelled out either way).
- Later the same day: `Welcome back. Today's daily puzzle #N is complete: solved with 1 mistake. Next daily puzzle tomorrow.`
- Below the board: `Wrong guesses so far: ...` (so a retry never repeats one) and `Four Tails stats: daily played 3, solved 3, current streak 3, ...`.

**Sample session** (puzzle #1, the first daily; recorded by playing it blind by labels)

Spoiler note: this solves puzzle #1 ("Kettle On", the daily for 3 Nov 2026).
Puzzles run one per day from that date, so once Mu merges, today's daily will be a
later number and #1 only comes back as a practice puzzle or after 366 days. If
Heartbeat reads this file directly, the table above is enough on its own.

Session 1 (10 steps, stops partway; that is fine):

```
!screen   -> Daily puzzle #1: Kettle On. Tap 4 tiles that belong together, then Submit group.
             Selected 0 of 4. Groups found 0 of 4. Mistakes left 4.
1  !tap "Tile MILK"      -> Selected MILK. Selected 1 of 4: MILK. ...
2  !tap "Tile SUGAR"     -> Selected SUGAR. Selected 2 of 4: MILK, SUGAR. ...
3  !tap "Tile HONEY"     -> Selected HONEY. Selected 3 of 4: MILK, SUGAR, HONEY. ...
4  !tap "Tile LEMON"     -> Selected LEMON. 4 tiles ready: tap Submit group. ...
5  !tap "Submit group"   -> Correct: added to a cup of tea — MILK, SUGAR, HONEY, LEMON.
                            Selected 0 of 4. Groups found 1 of 4. Mistakes left 4.
6  !tap "Tile TOASTER"   -> Selected TOASTER. Selected 1 of 4: TOASTER. ...
7  !tap "Tile BLENDER"   -> Selected BLENDER. Selected 2 of 4: TOASTER, BLENDER. ...
8  !tap "Tile KETTLE"    -> Selected KETTLE. Selected 3 of 4: TOASTER, BLENDER, KETTLE. ...
9  !tap "Tile EGG"       -> Selected EGG. 4 tiles ready: tap Submit group. ...
10 !tap "Submit group"   -> One away. 3 of those 4 belong together. Your 4 tiles stay selected:
                            unselect one to swap, or tap Clear selection. Selected 4 of 4:
                            TOASTER, BLENDER, KETTLE, EGG. Groups found 1 of 4. Mistakes left 3.
```

Session 2, two hours later, picks up exactly there:

```
!screen   -> Welcome back. Resuming Daily puzzle #1: Kettle On. Found so far: added to a cup of tea.
             Selected 4 of 4: TOASTER, BLENDER, KETTLE, EGG. Groups found 1 of 4. Mistakes left 3.
             Found group: added to a cup of tea — MILK, SUGAR, HONEY, LEMON
             Wrong guesses so far: TOASTER BLENDER KETTLE EGG (one away).
1  !tap "Tile EGG"       -> Unselected EGG. Selected 3 of 4: TOASTER, BLENDER, KETTLE. ...
2  !tap "Tile FRIDGE"    -> Selected FRIDGE. 4 tiles ready: tap Submit group. ...
3  !tap "Submit group"   -> Correct: kitchen appliances — TOASTER, BLENDER, FRIDGE, KETTLE.
                            Groups found 2 of 4. Mistakes left 3.
4-8   POACHED, SCRAMBLED, FRIED, BOILED, Submit group  -> Correct: ways to cook an egg — ...
9-13  EGG, PAPER, WORLD, SUCTION, Submit group         -> Correct: words before CUP — ...
      Solved! Daily puzzle #1 complete with 1 mistake. Come back tomorrow for the next daily
      puzzle, or tap New puzzle for a practice puzzle. All groups: ...
```

---

## The Moon Garden: first-play cheat sheet

**What it is:** six plots beside a little fox shrine. Each visit is a few taps.
Plants grow one stage each real night (just planted, sprouting, budding, in
bloom): two steps a night when the soil is damp, one when dry. Watering only
helps; **nothing ever dies or fails**, and a bloom waits until harvested.
Visitors come and go on their own and leave keepsakes on a shelf. Every visit
opens with **`Since you were last here:`**, the part worth telling Mu about.

**What to read first** (top of `!screen`, in this order)

1. Status line: the result of the last tap, or `Welcome back to the Moon Garden. This is visit N.`
2. `Garden now: ready to harvest: plot 1; dry soil: plot 2 and 3; empty: plot 5. Chosen seed: moon lily.` (what needs her, always current)
3. Whatever she last looked at (journal, shrine, or shelf).
4. `Since you were last here:` the overnight news for this visit.
5. One text line per plot: `Plot 2: moon lily, budding, soil dry, about 1 night to bloom if watered`.

**Exact labels** (each plot shows exactly one of the first three)

| Tap | When it appears | What it does |
|---|---|---|
| `!tap "Water plot 2"` | plot has a plant that is not yet blooming | soil damp until morning: twice the growth tonight |
| `!tap "Plant moon lily in plot 3"` | plot is empty (names the chosen seed) | plants it |
| `!tap "Harvest plot 1"` | plot is in bloom | gathers it and offers it at the shrine; the plot is empty again (the tea bush regrows instead) |
| `!tap "Dig up plot 3"` | plot has a plant that is not yet blooming (never offered on a bloom) | the plant goes back to the seed pouch, the soil keeps its dampness, and the plot is empty for a different seed (added 11/03) |
| `!tap "Put the moon lily back in plot 3"` | the same day that plot was dug up, while it is still empty | the plant returns exactly as it was (same stage) |
| `!tap "Seed firefly fern"` | always (one per unlocked seed) | chooses the seed empty plots offer; the chosen one reads `Seed firefly fern, chosen` |
| `!tap "Read journal"` | always | the 12 newest journal entries |
| `!tap "Look at the shrine"` | always | the shrine, its offerings, tonight's moon phase |
| `!tap "Look at the shelf"` | always | every keepsake, who left it, and when |
| `!tap "Greet the tanuki"` (also crow, frog, moon rabbit, white fox, fireflies) | only while that visitor is there | a small moment, written in the journal |
| `!tap "Back to Fox Arcade"` | always | back to the menu |

Seeds unlock with harvests: moon lily and firefly fern from the start, then
kitsune lantern (1 harvest), bellflower (3), tea bush (5), silver grass (8). The
seed pouch never runs out. Tapping `Water` on a plot that is already damp just
says so; nothing is wasted.

**Sample session** (first visit, then the next evening; recorded by playing blind by labels)

Visit 1, a Tuesday evening (6 steps):

```
!screen   -> You step through the torii into the Moon Garden.
             Garden now: dry soil: plot 1; empty: plot 3, 4, 5 and 6. Chosen seed: moon lily.
             Welcome to the Moon Garden ... Nothing here ever dies. A plot simply waits for you. ...
             Plot 1: moon lily, sprouting, soil dry, about 2 nights to bloom if watered
             Plot 2: firefly fern, just planted, soil damp, about 2 nights to bloom
             Plot 3: empty, soil dry   (plots 4-6 the same)
1  !tap "Water plot 1"                  -> You watered plot 1. The moon lily will drink tonight and grow twice as fast.
2  !tap "Plant moon lily in plot 3"     -> You planted moon lily in plot 3. Tap Water plot 3 to help it.
                                           With water it blooms in about 3 nights.
3  !tap "Water plot 3"                  -> You watered plot 3. The moon lily will drink tonight and grow twice as fast.
4  !tap "Seed firefly fern"             -> Chosen seed: firefly fern. Empty plots now offer Plant firefly fern in plot 4.
5  !tap "Plant firefly fern in plot 4"  -> You planted firefly fern in plot 4. Tap Water plot 4 to help it. ...
6  !tap "Look at the shrine"            -> You look at the shrine. What you see is shown just below.
                                           The little shrine stands at the top of the garden: a red torii, two stone
                                           foxes, and a paper lantern, lit. ... Tonight's moon: last quarter moon.
```

Visit 2, the next evening (4 steps):

```
!screen   -> Welcome back to the Moon Garden. This is visit 2.
             Garden now: dry soil: plot 1, 2, 3 and 4; empty: plot 5 and 6. Chosen seed: firefly fern.
             Since you were last here:
               1 night passed (last visit: evening of Tue 3 Nov).
               Plot 1 moon lily budded.
               Plot 2 firefly fern budded.
               Plot 3 moon lily sprouted.
               Plot 4 firefly fern sprouted.
               Fireflies are drifting over the garden this evening.
             Plot 1: moon lily, budding, soil dry, about 1 night to bloom if watered
             ...
7  !tap "Water plot 1"    -> You watered plot 1. The moon lily will drink tonight and grow twice as fast.
8  !tap "Water plot 3"    -> You watered plot 3. ...
9  !tap "Water plot 4"    -> You watered plot 4. The firefly fern will drink tonight and grow twice as fast.
10 !tap "Read journal"    -> You open the journal. It is shown just below.
                             (Journal, newest first: Wed 4 Nov: You watered plot 4 (firefly fern). ...)
```

Visitors and weather are seeded per garden, so her own nights will differ (rain,
a crow with a brass button, a tanuki napping in a plot...). That is the point: the
`Since you were last here:` list is hers, and it is the thing to tell Mu about.

---

## Changed labels on existing games

**None.** No existing label was removed, renamed, or given added detail. This is
test-enforced: `tests/label-snapshot.test.js` recorded every interactive label,
every aria-label and the `data-fixed-primary` set on every page before the polish
pass (`tests/label-baseline.json`), and fails if any of them disappears.
`tests/label-changes.json` (where any detail-added label would have to be listed
with a reason) does not exist because nothing needed it.

What did change on existing pages, in case Heartbeat notices:

- **Arcade menu (`index.html`):** two new cards, `"Play Four Tails"` and
  `"Play Moon Garden"`. The cards are more compact, so every card now sits above
  the fold on the phone (`"Play Fox Battleship"` used to straddle it, which meant
  a fold-clamped tap). Card labels, links and order are unchanged.
- **Fox Wordle:** today's guesses are now saved. If the tab reloads mid-game the
  board comes back (message `Welcome back: 2 guesses restored`, assist
  `2 guesses restored`). Opening Wordle again after finishing shows the result
  instead of replaying the same word: `Today's word is solved in 4. New word
  tomorrow.` (or `Today's word was CRANE. New word tomorrow.`) and the assist
  says `Game complete`. A new day starts a fresh board exactly as before. Keys,
  cells and `Backspace` keep their exact labels.
- **All games:** CSS only (a faint star backdrop, focus rings, reduced-motion
  support, a back arrow drawn before "Back to Arcade" on Wordle, Chess and
  Sudoku). Nothing moved and no label changed.
