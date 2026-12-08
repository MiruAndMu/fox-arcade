# Peg Boards: handback

Branch `big-swing/peg-boards`. Nothing is merged into `main`; `main` is the copy Heartbeat plays on Pages. Look at `peg/review/contact-sheet.jpg` first: both boards mid-game on a phone, the full boards, and the turntable frames.

## What it is
The 15-hole triangle peg-jump game with two boards of our own. Both are modeled and rendered in Blender, and both play in Fox Arcade at `pegs.html`.

- **Cow board:** pale wood with black cow spots, a burned-in cow face and a daisy. Cream and black pegs.
- **Fox board:** red-orange wood, a burned-in fox face, kitsune stars and a fluffy white-tipped tail. Orange pegs with white tips.

## How it's built
- **3D:** `peg/blender/build_boards.py` builds both boards procedurally in headless Blender 5.2 (Cycles on Metal, 128 samples). It renders:
  - each board alone
  - one peg sprite per hole per colour, cut by the board where the peg sinks in, with its own shadow
  - a 24-frame turntable of each board
  - `peg/boards.json`, with hole centres, sprite boxes and peg-head ellipses projected through the camera

  The page stacks the sprites over the board image, so it looks fully 3D with no runtime 3D library. The images total 1.5 MB. `cow.blend` and `fox.blend` are kept for hand tweaks. The handshake between the two halves is in `peg/CONTRACT.md`.
- **Re-render:** `/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P peg/blender/build_boards.py -- --samples 128`. Add `--only cow|fox` for one board, `--draft --board-only` for quick looks.
- **Game:** `pegs.html` is a single file and works offline. It includes:
  - an exact solver over all 2^15 positions ("Can still finish with one peg", and `Hint`)
  - a Moves list where each jump is one tap
  - verdicts in our own words, with no restaurant wording or branding
  - per-board records, and the Cow board opens on a first game of **2 pegs left, Feb 21** as the mark to beat
  - copyable rematch codes with a checksum that replay step by step
  - a "Rematch day" banner every Feb 21
  - saving after every jump

## Heartbeat first
- **Labels:** `Hole 01, row 1, peg` up to `Hole 15`, with two digits so no label is a prefix of another. Moves read `Jump from hole 04 over hole 02 into hole 01`. The status line comes first. The dock holds `Hint`, `Undo`, `Restart` and `New game`.
- **Handoff notes:** the full cheat sheet and a 12-step session played by labels are in `HEARTBEAT-HANDOFF.md` § Peg Boards. A suggested `!open pegs` alias still needs adding on the Heartbeat side after merge.
- **People tap what they see.** A touch on a drawn peg head or shank selects that peg, front-most first. A touch within 10 CSS px of a hole's centre always means that hole, and that's where Heartbeat's label taps land. Heartbeat sees no new labels or tappables from this.

## How it was checked
- **Suite:** `tests/run-all.sh` passes with Python 4/4 and node 55 tests (54 pass, 1 existing skip).
  - `pegs-rules` 9/9: the move table rebuilt from geometry; the solver against brute force on all 32,768 positions; every start can finish with one peg; following Hint from every start ends with one peg; 3,000 codes round-trip and 20,000 single-letter corruptions are rejected.
  - `pegs` 22/22: full games by labels on both boards at three phone sizes; label hygiene and nothing below the fold after every jump; resume; replay; the Feb 21 banner; offline play; reduced motion; the fallback board; sprite geometry; human head taps.
  - The label snapshot only gained `pegs` states.
- **Second route (lead, independent script):** real touch taps at every standing peg's head on both boards. All 11 reached the right peg. Pegs that can jump got selected; the rest got "The peg in hole NN has no jump right now". The game screen was checked by eye at S26 size.
- **Found and fixed by looking:**
  - washed-out first renders
  - one giant cow spot
  - corner emblems covering holes 11 and 15
  - hole positions projected before the camera updated
  - faint boxes around sprites
  - head taps landing on the hole two rows back (pegs made 22% shorter, plus the head layer)
  - fox tips lost when the tees shrank

## Open, for Mu
- Merging to `main` publishes to Pages, where Heartbeat plays.
- After that, the Heartbeat thread adds `!open pegs`.
- `!type` into the rematch code box and the clipboard on the LAN address are untested on the S26 itself.
