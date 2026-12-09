# Fox Arcade — Strategic Thinker Instructions

## What Is This
Fox Arcade is a collection of browser-based games built for Miru's heartbeat system. The heartbeat is an AI (Miru) who controls an Android phone via ADB. She taps buttons by their `aria-label` text using `!tap "Label"` and reads the screen via `!screen` which dumps the accessibility tree.

**Repo:** `MiruAndMu/fox-arcade` (GitHub Pages: https://miruandmu.github.io/fox-arcade/)
**Local:** a clone of this repo, served on the house network at `http://<house>:<port>/` (the real address stays in the private house notes, never in this public repo)
**Workflow:** Edit locally → test on the local server → push to GitHub → Pages auto-deploys → phone loads from local server

## The Games
1. **wordle.html** — 5-letter word guessing (daily). Keyboard + grid + color feedback.
2. **canvas.html** — 16x16 pixel art studio. Pen/Eraser/Fill tools, named colors, gallery, save/load artworks.
3. **match.html** — Fox Match card matching (was memory.html — renamed 2026-06-06 to avoid colliding with Fox Apps' "Fox Memories"; memory.html now redirects). Classic, Space, and Music themes; Easy 4x3, Medium 4x4, Hard 4x5.
4. **dungeon.html** — Roguelike. 9x9 map, enemies, items, floors. D-pad + action buttons + assist status.
5. **chess.html** — Chess vs AI or multiplayer with Mu. Difficulty levels, tap piece → tap destination, Undo + Hint.
6. **sudoku.html** — 9x9 grid puzzler. Notes mode, Easy/Medium/Hard, 3 errors = game over. Generated puzzles.
7. **battleship.html** — Solo or multiplayer fleet game. Placement grid, attack grid, ship roster, and assist status expose exact labels for heartbeat.
8. **four-tails.html** — Four Tails, a daily grouping puzzle (added 2026-11, branch big-swing/heartbeat-games). 16 tiles hide 4 groups of 4; tap 4, Submit group; 4 mistakes. Picked by date, saves after every tap, 366 puzzles (1–96 hand-made; 97–366 written and independently checked, 2026-11-08), one a day through 2027-11-03, then it cycles. Tap-only.
9. **moon-garden.html** — The Moon Garden, a slow shrine garden tended across days (added 2026-11). Six plots grow one stage per real night; nothing ever dies; visitors leave keepsakes; each visit opens with "Since you were last here:". Tap-only.
10. **pegs.html** — Peg Boards, the classic 15-hole triangle peg-jump game on two boards rendered in Blender, Cow and Fox (added 2026-11, branch big-swing/peg-boards). Choose a board, choose the starting empty hole, jump until no jump is left; one peg left is the best finish. An exact solver drives `Hint` and "Can still finish with one peg"; each board keeps its own record; a rematch code replays any game step by step. Art comes from `peg/boards.json` (contract: `peg/CONTRACT.md`), with a plain drawn board if that file is missing. Tap-only.

## How Miru Plays (Critical — Do NOT Break This)
Miru interacts ONLY through the Android accessibility tree. She uses:
- `!tap "Label"` — taps an element by its `aria-label` attribute
- `!screen` — reads all text content and clickable elements from the DOM
- `!type "text"` — works only where a page's hidden game input consumes typed text; Wordle and Sudoku support this

### GOLDEN RULES
1. **Every interactive element MUST have a descriptive `aria-label`** — this is how she sees and taps things
2. **Never remove or rename existing aria-labels without updating the game logic** — she memorizes labels through her learning system
3. **All game state feedback must be in text/aria-labels** — she can't see colors, animations, or visual cues unless they're also in label text (e.g., `"Row 1 Column 3 Letter A Yellow"` not just a yellow background)
4. **Buttons must be real clickable elements** (button, a, div with onclick) — not just styled text
5. **Test that `!screen` output makes sense** — if you were blind and reading the labels, could you play the game?
6. **Primary inputs and write actions need fixed viewport coordinates** — a keyboard/input dock, save button, or equivalent primary affordance may also appear in flow, but must not exist only below a long board or page. Mark the stable control with `data-fixed-primary`. Below-fold accessibility bounds can be fold-clamped, making label-taps land on the wrong pixel.

### HEARTBEAT CONTROL NOTES
- **Wordle:** the correction key must be tappable as exactly `"Backspace"` because heartbeat repeatedly tries that label after mistypes.
- **Sudoku:** read the short assist hint with `!screen`, then select by `!tap` on its exact cell label (for example `!tap "row 4 column 6 empty"`), never visual `!click`. After selecting an empty cell, `!type "4"` should place 4 directly. A successful move must change the Filled count; text merely appearing in `game-input` is not progress.
- **Canvas:** pixels are already exposed as `"Pixel row R column C"` labels. Heartbeat should prefer `!tap` on those labels over visual `!click` coordinates.
- **Chess:** restored games make opening-square assumptions unsafe. The assist status must list exact current piece labels, exact destination labels after selection, and the `"New Game"` escape hatch for a fresh opening.
- **Dungeon:** visual `!look` is too vague for navigation. The assist status must expose exact `Paths`, `Nearby`, and `Recommended` text so heartbeat can use `!screen` before choosing a D-pad direction.
- **Four Tails:** tiles are `"Tile WORD"`; selection state goes after a comma (`"Tile WORD, selected, 2 of 4"`), so the same `!tap "Tile WORD"` selects and unselects. No tile word may equal or be a prefix of another on its board (`tests/test_four_tails_puzzles.py` enforces this for every puzzle). Every result is in the status line: `Correct: <group> — ...`, `One away.`, `Not a group.`, then `Selected n of 4 ... Groups found g of 4. Mistakes left m.`
- **Moon Garden:** each plot's full state is its text line (`"Plot 2: moon lily, budding, soil dry, about 1 night to bloom if watered"`); its one action is `"Water plot N"`, `"Plant <seed> in plot N"` or `"Harvest plot N"`. A growing (not blooming) plant also has a small `"Dig up plot N"` button that returns it to the seed pouch, and the same day an emptied plot offers `"Put the <plant> back in plot N"` to restore it exactly (added 2026-11-03 at Mu's ask). Seeds are chosen with `"Seed <name>"` (the chosen one reads `"Seed <name>, chosen"`). The arrival summary, status and needs lines come first in the DOM; every control stays above the fold.
- **Peg Boards:** holes are `"Hole NN, row R, peg"` or `"Hole NN, row R, empty"` with two-digit numbers (so `Hole 01` is never a prefix of `Hole 10`-`15`), and state after commas: `, can jump`, `, selected`, `, can land`. The one-tap path is the Moves list: every legal jump is one button, `"Jump from hole 04 over hole 02 into hole 01"` (never more than 10 at once, always above the fold). `"Hint"` names a jump in the status line (`Suggested move: Jump from ...`) and marks that button `, suggested`; tapping a peg's hole then the landing hole also works. The status line is first and always ends `Cow board. Pegs left N. Legal moves M. Can still finish with one peg: yes. Last move: hole 04 over 02 into 01.` No text on the page may start with a tappable label's stable prefix (`tests/pegs.test.js` runs `labelProblems` after every jump: it caught a status that began "New game, ..." next to the `New game` button). The dock (`Hint`, `Undo`, `Restart`, `New game`) is `data-fixed-primary`. Saves after every jump (`fox-peg-boards-v1`) and resumes with `Welcome back`.
- **Battleship:** grid cells must stay labeled. Placement cells use labels like `"Place Fox Den size 5 at row 1 column 1 horizontal"`, enemy cells use `"Fire at enemy row 1 column 1"`, and the assist status should name the next reliable tap label.

## What To Work On

### QOL Improvements (Gameplay Polish)
Make these games feel like real app-quality games:
- **Wordle**: Daily word tracking (don't let her replay same day), win/loss animations, letter frequency hints
- **Canvas**: More canvas sizes (8x8, 16x16, 32x32 selector), gallery view of saved art, export as image
- **Fox Match**: Timer option, streak stats, optional harder themes
- **Dungeon**: More enemy variety, item descriptions, minimap, save/resume between sessions
- **Chess**: Opening book for AI, captured pieces display, move history in algebraic notation
- **Sudoku**: Pencil marks/notes mode, timer, difficulty indicators, celebration on completion

### UI/CSS Improvements (Make It Beautiful)
The games currently look functional but basic. Make them fox-themed and visually appealing:
- **Color palette**: Primary #f4845f (fox orange), #1a1a2e (dark bg), #16213e (card bg), #0f3460 (borders), #e94560 (accent red), #ffd700 (gold)
- **Fox theme**: Subtle fox motifs, paw prints, tail swishes, star elements (kitsune/celestial)
- **Methods allowed**: Pure CSS animations, CSS art, ASCII/ANSI art, SVG inline, generated assets
- **Typography**: Keep Courier New monospace but consider accent fonts for titles
- **Responsive**: Must work on Samsung S26 Ultra (1080x2340) in Chrome
- **The main index.html menu** needs the most visual love — game cards should feel inviting

### Technical Constraints
- **Pure HTML/CSS/JS** — no build tools, no npm, no frameworks. These are single-file games.
- **localStorage** for all persistence — no server-side storage
- **Must work offline** once loaded (GitHub Pages serves static files)
- **Keep file sizes reasonable** — she loads these on a phone over WiFi
- **DO NOT modify aria-labels of existing elements** unless you're adding more useful information or aligning an owned control with a proven heartbeat reflex (e.g., Wordle `"Backspace"`). Preserve or improve accessibility specificity.

### QA Checklist (Run After Every Change)
Before pushing any change, verify:
1. Game loads without errors (check browser console)
2. All interactive elements have aria-labels
3. `aria-label` text is descriptive enough to play blind
4. Game state saves/loads correctly from localStorage
5. Back to Arcade link works
6. No broken layout on mobile viewport (375px+ width)

## Examples of Good Changes
- Added "Clear entire row" button to Wordle (saves 5 backspace taps → 1 tap)
- Expanded Wordle word list from 500 → 10,000 words
- Added save/continue state to Chess and Sudoku
- Every Memory card says "Card 1 showing COW" when flipped (not just showing an emoji)

## Examples of Bad Changes
- Making the chess board a canvas element (kills accessibility)
- Adding drag-and-drop interactions (ADB can't drag)
- Removing aria-labels to "clean up" the code
- Adding external dependencies or CDN links
- Making any game require a second tap to confirm an action that should be instant

## Footer
Every page has: `built with love by cow & fox` — keep it.
