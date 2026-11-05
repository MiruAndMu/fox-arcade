// Peg Boards rules engine: the exact <script id="peg-rules"> block that ships in
// pegs.html, evaluated on its own (no DOM, no browser).
//
//   node --test tests/pegs-rules.test.js
//
// The move table is rebuilt here independently from hole coordinates, and the
// memoized solver is checked against plain brute-force search of every one of the
// 2^15 positions.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'pegs.html'), 'utf8');
const SRC = HTML.match(/<script id="peg-rules">([\s\S]*?)<\/script>/);
// Same realm as the test (so deepEqual compares plain arrays), wrapped so nothing leaks.
const P = vm.runInThisContext(`(function () { ${SRC[1]}\n return PegRules; })()`, { filename: 'pegs.html#peg-rules' });
const FULL = (1 << 15) - 1;
const bit = (n) => 1 << (n - 1);

// ── An independent model of the board: holes as points on a triangular lattice. ──
const POINT = [null];
for (let r = 1; r <= 5; r++) for (let p = 1; p <= r; p++) POINT.push({ x: 2 * p - r, y: r }); // unit = half a hole gap
function independentJumps() {
    const at = new Map(POINT.slice(1).map((pt, i) => [`${pt.x},${pt.y}`, i + 1]));
    // The 6 lattice steps: along a row (x +-2), and the two diagonals (x +-1, y +-1).
    const steps = [[2, 0], [-2, 0], [1, 1], [-1, -1], [-1, 1], [1, -1]];
    const out = [];
    for (let a = 1; a <= 15; a++) {
        for (const [dx, dy] of steps) {
            const b = at.get(`${POINT[a].x + dx},${POINT[a].y + dy}`);
            const c = at.get(`${POINT[a].x + 2 * dx},${POINT[a].y + 2 * dy}`);
            if (b && c) out.push(`${a}-${b}-${c}`);
        }
    }
    return out.sort();
}
const NEED = [], TO = [];
for (const key of independentJumps()) {
    const [a, b, c] = key.split('-').map(Number);
    NEED.push(bit(a) | bit(b)); TO.push(bit(c));
}
function popcount(m) { let c = 0; for (; m; m &= m - 1) c++; return c; }
// Plain exhaustive search, no memo: try every jump, recurse. Stops early only at the
// lower bound (1 peg), which no deeper search can beat.
function bruteBest(m) {
    let v = 99, any = false;
    for (let i = 0; i < NEED.length; i++) {
        const nd = NEED[i];
        if ((m & nd) === nd && !(m & TO[i])) {
            any = true;
            const r = bruteBest((m ^ nd) | TO[i]);
            if (r < v) { v = r; if (v === 1) return 1; }
        }
    }
    return any ? v : popcount(m);
}

test('15 holes in 5 rows, numbered 1 at the apex to 11-15 along the front row', () => {
    assert.deepEqual(P.ROW.slice(1), [1, 2, 2, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 5]);
    assert.deepEqual(P.POS.slice(1), [1, 1, 2, 1, 2, 3, 1, 2, 3, 4, 1, 2, 3, 4, 5]);
    assert.equal(P.holeAt(1, 1), 1);
    assert.equal(P.holeAt(5, 5), 15);
    assert.equal(P.holeAt(3, 4), 0);
    assert.equal(P.holeAt(6, 1), 0);
});

test('the move table is exactly the 36 straight-line jumps of the triangle (checked from geometry)', () => {
    const engine = P.JUMPS.map((j) => `${j.from}-${j.over}-${j.to}`).sort();
    assert.equal(engine.length, 36);
    assert.deepEqual(engine, independentJumps());
    // Listed in Moves-list order: by from-hole, then landing hole.
    for (let i = 1; i < P.JUMPS.length; i++) {
        const a = P.JUMPS[i - 1], b = P.JUMPS[i];
        assert.ok(a.from < b.from || (a.from === b.from && a.to < b.to));
    }
});

test('legal moves from the classic start are the two jumps into hole 1', () => {
    const m = P.startMask(1);
    assert.equal(P.count(m), 14);
    assert.deepEqual(P.legalMoves(m).map((j) => [j.from, j.over, j.to]), [[4, 2, 1], [6, 3, 1]]);
    // From the centre-ish hole 5 there are exactly two jumps in too (12 and 14 are not in line).
    assert.deepEqual(P.legalMoves(P.startMask(5)).map((j) => [j.from, j.over, j.to]), [[12, 8, 5], [14, 9, 5]]);
    // Hole 13 empty: 4 ways in (along the front row from 11 and 15, and down the diagonals from 4 and 6).
    assert.deepEqual(P.legalMoves(P.startMask(13)).map((j) => j.from), [4, 6, 11, 15]);
});

test('jump validity: needs a peg to move, a peg to jump, and an empty landing hole in line', () => {
    const start = P.startMask(1);
    const j = P.jumpBetween(4, 1);
    assert.deepEqual([j.from, j.over, j.to], [4, 2, 1]);
    assert.ok(P.isLegal(start, j));
    const after = P.apply(start, j);
    assert.ok(P.has(after, 1) && !P.has(after, 2) && !P.has(after, 4));
    assert.equal(P.count(after), 13);
    assert.ok(!P.isLegal(after, j), 'landing hole now occupied');
    assert.ok(!P.isLegal(after, P.jumpBetween(7, 2)), 'over-hole 4 is empty, so 7 cannot jump into 2');
    assert.ok(!P.isLegal(start & ~bit(6), P.jumpBetween(6, 1)), 'no peg in 6 to move');
    assert.ok(!P.isLegal(start & ~bit(3), P.jumpBetween(6, 1)), 'no peg in 3 to jump over');
    // Not a jump at all: not in line, or too far, or a single step.
    for (const [a, c] of [[1, 5], [1, 2], [1, 11], [4, 9], [2, 3], [11, 15], [7, 10]]) assert.equal(P.jumpBetween(a, c), null, `${a}->${c}`);
    assert.ok(!P.isLegal(start, null));
});

test('the solver matches brute-force search on every one of the 32,768 positions', () => {
    const mismatches = [];
    for (let m = 0; m <= FULL; m++) {
        const b = bruteBest(m);
        if (P.best(m) !== b) mismatches.push(`${m.toString(2)}: solver ${P.best(m)}, brute force ${b}`);
    }
    assert.deepEqual(mismatches.slice(0, 5), []);
});

test('known fact: the classic start (hole 1 empty) can finish with one peg, and so can every start', () => {
    assert.equal(P.best(P.startMask(1)), 1);
    for (let s = 1; s <= 15; s++) assert.equal(P.best(P.startMask(s)), 1, `start ${s}`);
    // And a full count by naive enumeration of every complete game from the classic start.
    let games = 0, ones = 0;
    (function walk(m) {
        let any = false;
        for (let i = 0; i < NEED.length; i++) {
            const nd = NEED[i];
            if ((m & nd) === nd && !(m & TO[i])) { any = true; walk((m ^ nd) | TO[i]); }
        }
        if (!any) { games++; if (popcount(m) === 1) ones++; }
    })(P.startMask(1));
    assert.ok(ones > 0);
    assert.equal(games, 568630);
    assert.equal(ones, 29760);
});

test('Hint always names a legal jump that keeps the best finish in reach, and following it from any start ends with one peg', () => {
    const seen = new Set();
    const stack = [];
    for (let s = 1; s <= 15; s++) stack.push(P.startMask(s));
    while (stack.length) {
        const m = stack.pop();
        if (seen.has(m)) continue;
        seen.add(m);
        const moves = P.legalMoves(m);
        const h = P.hint(m);
        if (!moves.length) { assert.equal(h, null); continue; }
        assert.ok(P.isLegal(m, h));
        assert.equal(P.best(P.apply(m, h)), P.best(m));
        for (const j of moves) stack.push(P.apply(m, j));
    }
    assert.equal(seen.size, 13935, 'every position reachable from the 15 starts');
    for (let s = 1; s <= 15; s++) {
        let m = P.startMask(s), steps = 0;
        for (let h = P.hint(m); h; h = P.hint(m)) { m = P.apply(m, h); steps++; }
        assert.equal(P.count(m), 1, `start ${s}`);
        assert.equal(steps, 13);
    }
    // When one peg is out of reach, Hint goes for the fewest pegs possible.
    // Classic start, then 4->1, 6->4, 13->6: 11 pegs, and the best now is 2. The first
    // jump in the list (4->13) would leave 5 at best; Hint skips it for 7->2.
    let stuck = P.startMask(1);
    for (const [f, t] of [[4, 1], [6, 4], [13, 6]]) stuck = P.apply(stuck, P.jumpBetween(f, t));
    assert.equal(P.best(stuck), 2);
    assert.equal(P.best(P.apply(stuck, P.legalMoves(stuck)[0])), 5);
    const h = P.hint(stuck);
    assert.deepEqual([h.from, h.over, h.to], [7, 4, 2]);
    assert.equal(P.best(P.apply(stuck, h)), 2);
    let worse = 0;
    for (const j of P.legalMoves(stuck)) if (P.best(P.apply(stuck, j)) > 2) worse++;
    assert.ok(worse > 0, 'some jumps here make it worse, and Hint avoids them');
});

// Seeded random games for the code tests.
function rng(seed) {
    let s = seed >>> 0;
    return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function randomGame(rand) {
    const board = rand() < 0.5 ? 'cow' : 'fox';
    const start = 1 + Math.floor(rand() * 15);
    let m = P.startMask(start);
    const moves = [];
    const stopAt = rand() < 0.2 ? Math.floor(rand() * 13) : 99; // some unfinished games too
    while (moves.length < stopAt) {
        const legal = P.legalMoves(m);
        if (!legal.length) break;
        const j = legal[Math.floor(rand() * legal.length)];
        moves.push(j); m = P.apply(m, j);
    }
    return { board, start, moves };
}

test('rematch codes round-trip: board, start hole and every jump come back exactly', () => {
    const rand = rng(21);
    for (let i = 0; i < 3000; i++) {
        const g = randomGame(rand);
        const code = P.encode(g);
        assert.match(code, /^PEG-[0-9A-HJKMNP-TV-Z]{1,4}(-[0-9A-HJKMNP-TV-Z]{1,4})*$/);
        const d = P.decode(code);
        assert.ok(d.ok, `${code}: ${d.reason}`);
        assert.equal(d.board, g.board);
        assert.equal(d.start, g.start);
        assert.deepEqual(d.moves.map((j) => [j.from, j.over, j.to]), g.moves.map((j) => [j.from, j.over, j.to]));
    }
    // A full 13-jump game is short: PEG- plus 28 symbols.
    let m = P.startMask(1); const moves = [];
    for (let h = P.hint(m); h; h = P.hint(m)) { moves.push(h); m = P.apply(m, h); }
    const code = P.encode({ board: 'cow', start: 1, moves });
    assert.equal(code.replace(/^PEG-|-/g, '').length, 28);
    // Forgiving to retype: any case, spaces instead of dashes, no prefix, O for 0 and I/L for 1.
    const body = code.slice(4);
    for (const variant of [code.toLowerCase(), code.replace(/-/g, ' '), body, body.replace(/-/g, ''), ` ${code} `,
        code.replace(/0/g, 'O'), code.replace(/1/g, 'I'), code.replace(/1/g, 'l')]) {
        const d = P.decode(variant);
        assert.ok(d.ok, `${variant}: ${d.reason}`);
        assert.equal(d.moves.length, 13);
    }
});

test('the checksum rejects every single-letter change, and bad codes say why', () => {
    const rand = rng(221);
    let checked = 0;
    for (let i = 0; i < 40; i++) {
        const g = randomGame(rand);
        const body = P.encode(g).slice(4).replace(/-/g, '');
        for (let k = 0; k < body.length; k++) {
            for (const ch of P.ALPHA) {
                if (ch === body[k]) continue;
                const bad = body.slice(0, k) + ch + body.slice(k + 1);
                const d = P.decode(bad);
                assert.ok(!d.ok, `substitution ${body} -> ${bad} was accepted`);
                checked++;
            }
        }
        // A dropped or doubled symbol is caught too.
        assert.ok(!P.decode(body.slice(0, -1)).ok);
        assert.ok(!P.decode(body + body[body.length - 1]).ok);
        assert.ok(!P.decode(body.slice(1)).ok);
    }
    assert.ok(checked > 20000, `checked ${checked} substitutions`);

    assert.match(P.decode('').reason, /empty/);
    assert.match(P.decode('   PEG-  ').reason, /empty/);
    assert.match(P.decode('PEG-HELLO-WORLD!').reason, /isn't a rematch code/);
    assert.match(P.decode('PEG-00').reason, /too short|isn't a rematch code/);
    const good = P.encode({ board: 'fox', start: 1, moves: [P.jumpBetween(4, 1)] });
    const swapped = good.slice(0, -1) + (good.endsWith('0') ? '1' : '0');
    assert.match(P.decode(swapped).reason, /checksum|isn't a rematch code/);

    // A well-formed code (valid checksum) whose moves are illegal is still refused.
    const craft = (bytes) => {
        const c = P.crc16(bytes);
        const all = [...bytes, c >> 8, c & 255];
        let out = '', val = 0, bits = 0;
        for (const b of all) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += P.ALPHA[(val >>> (bits - 5)) & 31]; bits -= 5; } val &= (1 << bits) - 1; }
        if (bits) out += P.ALPHA[(val << (5 - bits)) & 31];
        return 'PEG-' + out;
    };
    assert.ok(P.decode(craft([1, 0x00, 0x30])).ok, 'cow, hole 1 empty, 4 -> 1');
    assert.match(P.decode(craft([1, 0x00, 0x30, 0x30])).reason, /Step 2 .* isn't a legal jump/);
    assert.match(P.decode(craft([1, 0x00, 0x14])).reason, /Step 1 .* isn't a legal jump \(hole 02 into hole 05\)/);
    assert.match(P.decode(craft([2, 0x00, 0x30])).reason, /different version/);
    assert.match(P.decode(craft([1, 0x20, 0x30])).reason, /board or start hole/);
    assert.match(P.decode(craft([1, 0x0F, 0x30])).reason, /board or start hole/);
});
