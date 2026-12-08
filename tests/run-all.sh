#!/bin/sh
# Run every Fox Arcade check. Python tests need nothing but python3; the browser
# tests need Node 18+ and Playwright with Chromium (they skip if it is missing).
set -e
cd "$(dirname "$0")/.."
python3 -m unittest discover -s tests -p 'test_*.py' -v
node --test tests/label-snapshot.test.js tests/new-games.test.js tests/polish.test.js tests/pegs-rules.test.js tests/pegs.test.js
