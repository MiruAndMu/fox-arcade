# Handback: the Heartbeat big swing (Four Tails, The Moon Garden, polish)

Branch: `big-swing/heartbeat-games`, cut from `main` at `2f2d081`. Nothing was
pushed to or merged into `main`; the live copy Heartbeat plays is untouched
until Mu says so. The companion note for the local Heartbeat thread is
[`HEARTBEAT-HANDOFF.md`](HEARTBEAT-HANDOFF.md).

Before anything else: `PROJECT.md` (named in the brief) does not exist in this
repo or its history, so `ARCADE_INSTRUCTIONS.md`, the games and `tests/` were the
ground truth.

## How to run every check

```bash
tests/run-all.sh
```

That runs the Python tests (`python3 -m unittest discover -s tests -p 'test_*.py'`,
stdlib only) and the browser tests (`node --test ...`, Node 18+ with Playwright and
Chromium; they skip cleanly if Playwright is missing). On a Mac:
`npm i -g playwright && npx playwright install chromium`.

`tests/heartbeat-harness.js` is the stand-in for how Heartbeat plays. `screen()`
is a flat DOM-order dump of every visible label and text node (like `!screen`).
`tap(label)` uses her matcher (case-insensitive, whitespace-normalized,
exact > starts-with > substring; once an exact match exists only exact matches
count; two distinct targets in the winning tier are refused as ambiguous) and then
taps the element's on-screen centre **clamped to the viewport**, failing if that
pixel belongs to anything else. So a control that only exists below the fold
fails a test the same way it would fail her. The browser tests act only through
`tap(label)`, never through CSS selectors. They run with a fixed clock, a seeded
`Math.random`, and every request leaving 127.0.0.1 recorded and refused.

## Results (final run on this branch)

| Check | Result |
|---|---|
| Python: puzzle rules for all 96 boards, ids sequential, prefix rule self-test, HB-001 overscroll on all 11 pages | 4/4 pass |
| `label-snapshot.test.js`: every label on every page in 14 states x 2 viewports still present | pass (the `label-changes.json` check is skipped because no label needed a change) |
| `new-games.test.js`: 16 browser tests for Four Tails and Moon Garden | 16/16 pass |
| `polish.test.js`: console errors, fold, index cards, Wordle restore | 4/4 pass |
| Console errors, every page | 0 |
| Network from the new pages | none: no CDN, no dependencies, no fonts; both play with the browser set offline after load |
| Concurrency | all three browser files run in parallel, 3 runs in a row, all green |

Viewports used: **412x892 at DPR 2.625** (the S26 Ultra's 1080x2340 in Chrome),
**375x812**, and a literal **1080x2340** window. Both new games were played start to
finish at all three **using only labels** (dump, pick a label, tap, dump again); the
real transcripts are the sample sessions in `HEARTBEAT-HANDOFF.md`. From the text
alone each step's outcome was clear, which was the bar.

Two things found along the way, outside this change:
- `chess.html` and `battleship.html` load PeerJS from unpkg for multiplayer (pre-existing). The tests stub it; offline, single-player still works.
- Sudoku's generator can deal a different board from the same seeded random sequence when the CPU is busy (it shows up only when the test files run in parallel). The board is random anyway, so the snapshot compares Sudoku cell labels by format (`row R column C given N` or `empty`) and everything else exactly. A deliberate rename of `Submit guess` (Wordle) or `Clear number` (Sudoku) still fails the test; I checked by mutating both and restoring them.


## Build 1: Four Tails (`four-tails.html`)

**What it is.** 16 tiles, four hidden groups of four, four mistakes. Daily puzzle
by local date (puzzle #1 on 2026-11-03, one per day, cycling after 96). Buttons:
`Submit group`, `Clear selection`, `New puzzle` (only once the daily is finished),
`Back to Fox Arcade`.

**Heartbeat-first decisions.**
- Tile labels are `Tile WORD`; selection state comes after a comma (`Tile WORD, selected, 2 of 4`), so one memorized label selects and unselects.
- Every action writes the live status line (role=status, first text on the page): the event (`Correct: <group> — ...` / `One away. 3 of those 4 belong together.` / `Not a group.`), then `Selected n of 4: ...`, `Groups found g of 4. Mistakes left m.`
- Wrong tiles stay selected, so a one-away swap is 2 taps, not 5. Submitting the same four twice never costs a mistake. Fewer than 4, or a fifth tile, gets a plain-text explanation and costs nothing.
- `Wrong guesses so far: ...` stays on screen so she never repeats one across sessions.
- `Submit group` / `Clear selection` / `New puzzle` live in a fixed bottom dock (`data-fixed-primary`). All 16 tiles fit above it on every board at 375px and on the phone; the test checks the dock never covers a tile.
- Progress saves after every tap. The next session says `Welcome back. Resuming Daily puzzle #N ... Found so far: ...`. A finished daily shows its result for the rest of the day, plus played, solved, current and best streak, perfect, and practice solved. Practice puzzles (walking back through the archive) never touch the daily streak. The index card shows today's state and streak.
- When it ends, win or lose, every group is spelled out in the status line and as rows (`Found group: ...` / `Revealed group: ...`).

**The 96 puzzles.** The first drafts were written in parallel by three helper agents I briefed with disjoint
category territories (A: food, tea, kitchen, fox and kitsune lore, cozy home; B: sky, weather, forest, flowers,
animals, sea, colours; C: music, games, crafts, clothes, books, school, space, travel, fairy tales), the same fairness
rules, and the validator in `tests/test_four_tails_puzzles.py`. Every board was written by hand, not generated from
lists. I then reviewed all 96 myself for a single valid partition, family-friendliness and gettable words, and
changed 15 puzzles. Most fixes were collisions that only show up across batches. For example, A #26 and C #88 had
the identical group WON TOO FOR ATE. A #6 and C #77 shared two whole groups. Two puzzles both used "colours of the
rainbow" plus a hidden-colours group with CHAMBER. Two sets of category names were exact repeats ("knitting words",
"words after HONEY"). Three puzzles used "sounds like a letter". Two palindrome groups and two reversal groups were
in one batch. Others were near-misses: FLY with DRAGON FIRE HOUSE twice, HEIGHT hidden twice, CHEESECAKE twice.
Result: 384 groups with 1,404 distinct words. No two groups share even two words, no word is on more than three
boards, and every category name is unique. Each puzzle has one wordplay group, usually at level 4, and there is fox,
kitsune, tea, moon and forest flavour throughout ("in kitsune legends: NINE TAILS, FOXFIRE, INARI, TRICKSTER";
"where a fox might rest: DEN, EARTH, LAIR, BURROW"). The puzzles live in a JSON block inside the page, and their
review notes were stripped.

**How it was checked.**
- `tests/test_four_tails_puzzles.py` (no browser): 96+ puzzles; 4 groups of 4 with levels 1-4; UPPERCASE words of 10 letters or fewer; **no tile word equal to or a prefix of another on its board** (checked against the button labels too); unique categories; no repeated group; word reuse of 3 boards or fewer; a small family-friendly blocklist; plus a self-test proving `ANT` beside `ANTLER` is caught.
- `tests/new-games.test.js`, Four Tails suite: a full daily played blind by label at all three viewports (including a deliberate one-away, a swap, and the final reveal); mid-puzzle save and resume an hour later; the "need 4" and repeat-guess cases costing nothing; the completed state later the same day; the next day bringing puzzle #2 with the streak carried; four mistakes revealing every group in status and rows; `New puzzle` absent until the daily is done, practice leaving daily stats alone and resuming too; **label hygiene on screen for all 96 boards with two tiles selected** (unique stable prefixes, nothing a prefix of anything, nothing off-screen); offline play.
- Every tile word fits its tile at 375px on all 96 boards (no overflow), and no tile sits under the dock.


## Build 2: The Moon Garden (`moon-garden.html`)

**What it is.** Six plots beside a little fox shrine (CSS/SVG pixel art: torii,
stone lantern, stone foxes, a moon drawn in tonight's real phase). Each visit is a
handful of taps. Growth runs on real nights: each local midnight between visits
gives every plant +1 growth, or +2 if its soil was damp (watered that day, or it
rained). Stages are just planted, sprouting, budding, in bloom; blooms wait,
uncapped in time, until harvested. **Nothing dies, withers or fails anywhere in
the code**: dry soil only means slower growth. Seeds never run out. Absences are
simulated night by night (the last 60 nights; by then everything that can bloom
has), deterministically from a per-garden seed.

**Plants** (growth needed for sprouting/budding/bloom): moon lily 2/4/6, firefly
fern 1/2/4, kitsune lantern 2/5/8, bellflower 2/4/6, tea bush 3/6/9 (regrows
after picking), silver grass 2/4/7. The garden starts with a moon lily sprouting in
plot 1 and a firefly fern just sown in plot 2. Harvests unlock seeds at 1, 3, 5, 8.

**Visitors and keepsakes.** Overnight, per a seeded roll: rain (25%), a crow
(30%, leaves trinkets: brass button, blue glass bead, silver thimble...), a tanuki
who naps in a plot for a day or two and leaves a leaf, acorn or river stone when
it goes, a frog after rain, a white moon rabbit on full-moon nights, and the stone
foxes, who leave a gift after every three offerings. Firefly evenings happen after
dark when a firefly fern is up (or on a seeded evening); greeting them once gives
"a jar of firefly light". 24 keepsakes in all, each kept on the shelf with who
left it and when.

**Heartbeat-first decisions.**
- Every plot's full state is one text line: `Plot 2: moon lily, budding, soil dry, about 1 night to bloom if watered`.
- Each plot has exactly one action button whose label says exactly what it will do (`Water plot 2`, `Plant moon lily in plot 3`, `Harvest plot 1`). Choosing a seed (`Seed firefly fern`) changes the empty plots' labels to `Plant firefly fern in plot N`, so there is never a hidden mode.
- Text comes first in the DOM (status, `Garden now:` needs line, what she is reading, `Since you were last here:`), and CSS `order` shows it below the garden. Controls therefore sit at stable coordinates near the top: the lowest control ends at about y=631 on the phone at the start and about y=718 with all six seeds and two visitors to greet (viewport 892).
- Taps closer than 20 minutes count as one visit, so a reload mid-visit keeps the same arrival summary instead of erasing it.
- Every action writes a journal entry; `Read journal` shows the newest 12.

**How it was checked** (`tests/new-games.test.js`, The Moon Garden suite):
- First visit: welcome text, exact plot lines, every label present, label hygiene, nothing off-screen, no console errors, no network.
- A two-visit session played by labels only at 412x892, 375x812 and 1080x2340: water, plant, choose seed, plant, look at shrine; next evening `1 night passed (last visit: evening of Tue 3 Nov).`, `Plot 1 moon lily budded.`, journal entries.
- Day advance with a mocked clock: a dry plant gains 1, a watered one 2 (rain only ever helps); then 200 nights away: every planted plot `in bloom, ready to harvest`, the summary says so, and no screen text contains die/dead/wither/wilt/rot/failed. Harvest unlocks kitsune lantern and its `Seed kitsune lantern` button.
- Same-visit reload keeps the summary; a visit 3 hours later says `No night has passed, so nothing grew yet`.
- A 40-day tending run (narrow viewport) harvesting, replanting, watering and greeting every day: label hygiene and the fold check pass on every one of the 40 days, all six seeds unlock, keepsakes arrive, `Look at the shelf` lists them.
- Offline after load: still plays.


## Build 3: the polish pass

The rule applied to every candidate: **only what helps her or costs her nothing.**
Before touching anything, `tests/label-snapshot.test.js` recorded every page's
labels (`tests/label-baseline.json`, commit `35febe3`); it passes unchanged after
the polish, so no label was removed, renamed or extended.

| Change | Why it passes the rule | How it was checked |
|---|---|---|
| **index.html: compact two-column cards** (icon left, text right; smaller header) | Helps her: on the phone `Play Fox Battleship` straddled the fold (y 750-900 of 892), so a label tap was fold-clamped. Now the lowest card ends at y=638 on the phone, 652 at 375px, with two more cards. | `polish.test.js` fold check on every page at both sizes; label snapshot |
| **index.html: two new cards** `Play Four Tails` (with today/streak/solved stats) and `Play Moon Garden` (a wide night-garden card with visits/harvests/keepsakes), small NEW ribbons | Requested; the labels share no prefix with the existing `Play Fox ...` labels. Single-player only, so multiplayer mode still lists only Chess and Battleship. | `polish.test.js`: navigates Back to Fox Arcade, then Play Moon Garden, by label; checks stats text and multiplayer filtering |
| **index.html: reduced-motion and focus-visible** | Costs nothing | visual check |
| **Wordle: today's progress is saved** (QOL list: "daily word tracking") | Helps her: Android discards background tabs, and a reload used to wipe her board. Now guesses come back with the same cell labels (`Row 1 Column 1 Letter C Gray`). A finished day shows `Today's word is solved in 4. New word tomorrow.` instead of replaying a known word, and stats are not counted twice. A new day is a fresh board as before. | `polish.test.js` plays a guess by `Letter X` / `Submit guess` taps, reloads, solves, reloads, checks stats stay at 1 played, then the next day is blank; all key labels identical |
| **All seven games: one CSS block** (faint star backdrop, `focus-visible` rings, `prefers-reduced-motion`) and a CSS arrow before "Back to Arcade" on Wordle, Chess and Sudoku, matching the other four | Costs nothing: background and outline only, no layout, no label (the link's name is its aria-label) | label snapshot; fold check; zero console errors on every page |
| **ARCADE_INSTRUCTIONS.md**: the two new games and their Heartbeat control notes | Keeps the golden rules current | read |

**Considered and deliberately not done** (each would cost her something, or only serves humans):
- Fox Match timer: the rules forbid timers that punish.
- Canvas 32x32 size: 1,024 tiny pixel buttons, most below the fold.
- Chess opening book: changes how the AI she knows plays; no benefit to her.
- Accent web fonts: would need a network fetch (offline rule).
- Putting stats into the index card labels (`Play Fox Wordle, streak 3`): would help her read stats from the menu, but it changes labels she has memorized every day. Left for Mu to decide.
- Dungeon save/resume, Chess move history and captured pieces, Sudoku notes/timer/difficulty/celebration: already present.
- Removing the CDN PeerJS from Chess and Battleship: it powers multiplayer rooms; it is pre-existing and only used in multiplayer. Noted, not changed.

