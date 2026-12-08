# Peg boards: the asset contract (Blender side → game side)

`peg/boards.json` is written by `peg/blender/build_boards.py` (headless Blender). The game (`pegs.html`) reads ONLY this file and the images it names. All paths are relative to the repo root (where `pegs.html` lives). Image pixel coordinates are in the board image's own pixels (origin top-left); the page scales everything by (displayed width / image width).

```json
{
  "version": 1,
  "boards": {
    "cow": {
      "name": "Cow board",
      "image": "peg/img/cow-board.webp",
      "width": 1080, "height": 1080,
      "holes": [ {"n": 1, "row": 1, "x": 540.0, "y": 312.5}, ... 15 entries, n = 1..15 ],
      "pegs": {
        "cream": [ {"n": 1, "src": "peg/img/cow-peg-cream-01.webp", "x": 512, "y": 230, "w": 56, "h": 96}, ... 15 ],
        "black": [ ... 15 ]
      },
      "turntable": {"src": "peg/img/cow-turn.webp", "frames": 24, "frameWidth": 480, "frameHeight": 480}
    },
    "fox": { ...same shape..., "pegs": { "orange": [ ...15 ] } }
  }
}
```

- **Hole numbering** (classic triangle, apex at the back of the board, away from the camera): row 1 = hole 1; row 2 = 2–3; row 3 = 4–6; row 4 = 7–10; row 5 = 11–15, each row numbered left to right as seen in the image.
- **holes[].x/y**: the hole's centre on the board surface, projected through the render camera. Use it for tap targets, glow rings and jump arcs.
- **holes[].head = {x, y, rx, ry}**: where a peg standing in that hole shows its head (the cup), as a screen ellipse. A person taps what they see, so a touch on a peg's head (or its shank, the line from head down to the hole) means that peg. Test front-most first (highest n), and let the exact hole targets keep priority for Heartbeat's label taps.
- **pegs.<colour>[].x/y/w/h**: where that colour's peg sprite for hole n goes: its top-left corner and size, in board-image pixels. The sprite is already cut by the board where the peg sinks into the hole, and carries its own soft shadow, so the page simply stacks `<img>`s absolutely over the board image. Peg colour is part of a peg's identity: a peg keeps its colour when it jumps (draw the same colour's sprite at the landing hole).
- **Cow** pegs come in two colours (`cream`, `black`); the starting layout alternates by a fixed pattern the game owns. **Fox** pegs are all `orange` (white tips).
- **turntable.src**: a horizontal strip of `frames` frames (a full 360° turn of the full board with pegs), for the title/board-choice screen. Respect `prefers-reduced-motion` (show frame 0 still).
- **Stack sprites in hole order 1 → 15** (hole 1 is at the back, 15 at the front): back pegs first so front pegs overlap them (e.g. `z-index: n`). A hopping peg sits above all of them while it moves.
- Selection glow, hop animation and hint highlights are the page's job (CSS), not rendered.
