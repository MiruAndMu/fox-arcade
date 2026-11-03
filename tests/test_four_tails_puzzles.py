"""Four Tails puzzle data rules (stdlib only, no browser needed).

Heartbeat taps tiles by label ("Tile LANTERN"), matching exact > starts-with >
substring. So on any one board no tile word may equal another or be a prefix of
another ("Tile ANT" beside "Tile ANTLER" would make a selected ANT ambiguous).

Run:   python3 tests/test_four_tails_puzzles.py
Lint a draft file of puzzles:   python3 tests/test_four_tails_puzzles.py --file draft.json
"""
from pathlib import Path
import json, os, re, sys, unittest, itertools, collections

ROOT = Path(os.environ.get('FOX_ARCADE_ROOT', Path(__file__).resolve().parents[1]))
PAGE = ROOT / 'four-tails.html'

MIN_PUZZLES = 90
MAX_WORD_LEN = 10
WORD_RE = re.compile(r'^[A-Z]+( [A-Z]+)?$')
# Every other label on a Four Tails screen. Tile labels all start with "Tile ".
FIXED_LABELS = ['Submit group', 'Clear selection', 'New puzzle', 'Back to Arcade', 'Back to Fox Arcade']
# A small guard rail, not a full filter: the puzzles are hand-reviewed too.
BLOCKLIST = {'BEER', 'WINE', 'SAKE', 'VODKA', 'GIN', 'RUM', 'WHISKY', 'WHISKEY', 'GUN', 'RIFLE', 'PISTOL',
             'BOMB', 'KILL', 'DEAD', 'DEATH', 'BLOOD', 'SEXY', 'DRUG', 'DRUGS', 'CIGAR', 'SMOKE', 'CASINO',
             'POKER', 'DAMN', 'HELL', 'GRAVE', 'COFFIN', 'SKULL', 'WAR', 'KNIFE', 'DAGGER'}


def norm(s):
    return re.sub(r'\s+', ' ', s).strip().lower()


def load_from_page():
    html = PAGE.read_text(encoding='utf-8')
    m = re.search(r'<script type="application/json" id="four-tails-puzzles">(.*?)</script>', html, re.S)
    if not m:
        raise AssertionError('four-tails.html has no <script type="application/json" id="four-tails-puzzles"> block')
    return json.loads(m.group(1))


def board_labels(p):
    return ['Tile ' + w for g in p['groups'] for w in g['words']]


def problems_for(puzzles, require_count=True):
    """Return a list of human-readable problems (empty list = valid)."""
    out = []
    if require_count and len(puzzles) < MIN_PUZZLES:
        out.append(f'only {len(puzzles)} puzzles; need at least {MIN_PUZZLES}')
    seen_ids, seen_cats, seen_sets = set(), {}, {}
    word_use = collections.Counter()
    for i, p in enumerate(puzzles):
        pid = p.get('id')
        tag = f'puzzle {pid}'
        if not isinstance(pid, int):
            out.append(f'puzzle at index {i}: id must be an int'); continue
        if pid in seen_ids: out.append(f'{tag}: duplicate id')
        seen_ids.add(pid)
        if not isinstance(p.get('title'), str) or not p['title'].strip():
            out.append(f'{tag}: needs a title')
        groups = p.get('groups') or []
        if len(groups) != 4:
            out.append(f'{tag}: needs exactly 4 groups'); continue
        levels = sorted(g.get('level') for g in groups)
        if levels != [1, 2, 3, 4]:
            out.append(f'{tag}: levels must be 1,2,3,4 once each (got {levels})')
        words = []
        for g in groups:
            name = g.get('name', '')
            if not name or name != name.strip() or len(name) > 48:
                out.append(f'{tag}: bad group name {name!r}')
            if name.lower().startswith('tile'):
                out.append(f'{tag}: group name {name!r} may not start with "Tile"')
            if any(ch in name for ch in ',;'):
                out.append(f'{tag}: group name {name!r} should not contain commas/semicolons (they separate label state)')
            key = norm(name)
            if key in seen_cats:
                out.append(f'{tag}: category "{name}" already used in puzzle {seen_cats[key]}')
            seen_cats[key] = pid
            gw = g.get('words') or []
            if len(gw) != 4:
                out.append(f'{tag}: group "{name}" needs 4 words'); continue
            fs = frozenset(gw)
            if fs in seen_sets:
                out.append(f'{tag}: group "{name}" repeats the exact words of puzzle {seen_sets[fs]}')
            seen_sets[fs] = pid
            for w in gw:
                if not WORD_RE.match(w):
                    out.append(f'{tag}: word {w!r} must be UPPERCASE A-Z (one optional single space)')
                if len(w) > MAX_WORD_LEN:
                    out.append(f'{tag}: word {w!r} longer than {MAX_WORD_LEN}')
                if w in BLOCKLIST:
                    out.append(f'{tag}: word {w!r} is not family-friendly for this arcade')
                words.append(w)
                word_use[w] += 1
        # The rule Heartbeat needs: no duplicate and no prefix among the board's labels.
        labels = board_labels(p) + FIXED_LABELS
        for a, b in itertools.permutations(labels, 2):
            if norm(b).startswith(norm(a)):
                out.append(f'{tag}: label "{a}" is a prefix of (or equal to) "{b}"')
    for w, n in word_use.items():
        if n > 3:
            out.append(f'word {w} appears on {n} boards; keep reuse to 3 or fewer')
    return out


class FourTailsPuzzleTests(unittest.TestCase):
    def test_page_puzzles_follow_every_rule(self):
        puzzles = load_from_page()
        probs = problems_for(puzzles)
        self.assertEqual(probs, [], '\n'.join(probs))

    def test_ids_are_sequential_from_one(self):
        puzzles = load_from_page()
        self.assertEqual([p['id'] for p in puzzles], list(range(1, len(puzzles) + 1)))

    def test_prefix_rule_catches_ant_antler(self):
        bad = [{'id': 1, 'title': 'x', 'groups': [
            {'name': 'a', 'level': 1, 'words': ['ANT', 'BEE', 'FLY', 'MOTH']},
            {'name': 'b', 'level': 2, 'words': ['ANTLER', 'HORN', 'TUSK', 'HOOF']},
            {'name': 'c', 'level': 3, 'words': ['RED', 'BLUE', 'GREEN', 'PINK']},
            {'name': 'd', 'level': 4, 'words': ['ONE', 'TWO', 'SIX', 'TEN']}]}]
        probs = problems_for(bad, require_count=False)
        self.assertTrue(any('"Tile ANT" is a prefix' in p for p in probs), probs)


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--file':
        data = json.loads(Path(sys.argv[2]).read_text(encoding='utf-8'))
        probs = problems_for(data, require_count=False)
        print('\n'.join(probs) if probs else f'OK: {len(data)} puzzles pass the data rules')
        sys.exit(1 if probs else 0)
    unittest.main()
