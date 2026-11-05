// Peg Boards, played the way Heartbeat plays: read the screen as text, tap one
// label, read again. Every game action goes through the harness's !tap stand-in
// (label matching + fold-clamp check), never a selector.
//
//   node --test tests/pegs.test.js
//
// The game draws the Blender-rendered boards from peg/boards.json when that file
// exists, and a plain CSS/SVG board when it does not. The label-only games below run
// on whatever is on disk; the "plain board" test forces the fallback, and the
// contract-geometry test runs only when peg/boards.json exists.
'use strict';
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const H = require('./heartbeat-harness');

const SKIP = !H.playwright && 'playwright not installed';
const CONTRACT_PATH = path.join(H.ROOT, 'peg', 'boards.json');
const HAS_CONTRACT = fs.existsSync(CONTRACT_PATH);
const HAS_HEADS = HAS_CONTRACT && (() => {
    try { return Object.values(JSON.parse(fs.readFileSync(CONTRACT_PATH, 'utf8')).boards).every((b) => b.holes.every((h) => h.head)); } catch (e) { return false; }
})();
const T0 = new Date('2026-11-05T20:00:00');
let browser, srv;

before(async () => {
    if (!H.playwright) return;
    srv = await H.startServer();
    browser = await H.playwright.chromium.launch();
});
after(async () => {
    if (browser) await browser.close();
    if (srv) srv.server.close();
});

// Opens pegs.html. `plain: true` answers peg/boards.json with a 404, which the
// browser itself logs as a console error; that one line (and only that one) is
// expected in plain mode and filtered out by errorsOf().
async function open(opts = {}) {
    const ctx = await H.newPage(browser, srv.base, { viewport: opts.viewport || 'phone', time: opts.time || T0 });
    ctx.plain = !!opts.plain;
    ctx.resourceErrors = [];
    ctx.page.on('console', (m) => { if (m.type() === 'error') ctx.resourceErrors.push({ text: m.text(), url: (m.location() || {}).url || '' }); });
    if (opts.plain) await ctx.context.route('**/peg/boards.json', (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' }));
    if (opts.permissions) await ctx.context.grantPermissions(opts.permissions, { origin: srv.base });
    if (opts.reducedMotion) await ctx.page.emulateMedia({ reducedMotion: 'reduce' });
    await ctx.page.goto(srv.base + 'pegs.html');
    await ready(ctx.page);
    return ctx;
}
async function ready(page) {
    await page.waitForFunction(() => window.pegsReady === true);
    await page.waitForTimeout(120);
}
async function reload(page) { await page.reload(); await ready(page); }
// index.html and pegs.html both opt into cross-document view transitions; while one
// runs (a fraction of a second) the old page's snapshot covers the new one.
async function settled(page) {
    await page.waitForFunction(() => !document.getAnimations().some((a) => String((a.effect && a.effect.pseudoElement) || '').startsWith('::view-transition')));
}
function errorsOf(ctx) {
    if (!ctx.plain) return ctx.consoleErrors;
    const expected = ctx.resourceErrors.filter((e) => e.url.endsWith('/peg/boards.json') && /404/.test(e.text)).map((e) => e.text);
    const out = [...ctx.consoleErrors];
    for (const t of expected) { const i = out.indexOf(t); if (i >= 0) out.splice(i, 1); }
    return out;
}
const statusOf = (page) => page.textContent('#status');
// The !screen dump, one entry per line, with a trailing newline so every line
// (including the last, the dock) can be matched as "[tap] Label\n".
const screenOf = async (page) => `${await H.screen(page)}\n`;
async function hygiene(page, where) {
    const probs = H.labelProblems(await H.screenNodes(page));
    assert.deepEqual(probs, [], `${where}: ${probs.join('\n')}`);
    const off = await H.offscreenTargets(page);
    assert.deepEqual(off, [], `${where}: tappable targets outside the viewport: ${off.join('; ')}`);
}
const holeLines = (scr) => scr.split('\n').filter((l) => /^(\[tap\] )?Hole \d\d, /.test(l)).map((l) => l.replace(/^\[tap\] /, ''));
const pegColourAt = (page, n) => page.evaluate((h) => { const p = document.querySelector(`#board .peg[data-hole="${h}"]`); return p ? p.dataset.colour : null; }, n);

async function askHint(page) {
    await H.tap(page, 'Hint');
    const st = await statusOf(page);
    const m = st.match(/^Suggested move: (Jump from hole (\d\d) over hole (\d\d) into hole (\d\d))\. /);
    assert.ok(m, `hint status: ${st}`);
    assert.ok((await screenOf(page)).includes(`[tap] ${m[1]}, suggested\n`), 'the suggested jump is marked in the Moves list');
    return { label: m[1], from: m[2], over: m[3], to: m[4] };
}
// Plays a jump the two ways Heartbeat can: one Moves-list tap, or peg then landing hole.
async function playJump(page, j, viaHoles) {
    if (!viaHoles) { await H.tap(page, j.label); return; }
    await H.tap(page, `Hole ${j.from}`);
    assert.match(await statusOf(page), new RegExp(`^Selected the peg in hole ${j.from}\\. It can land in .*hole.*${j.to}`));
    const scr = await screenOf(page);
    assert.ok(scr.includes(`[tap] Hole ${j.from}, row `) && new RegExp(`Hole ${j.from}, row \\d, peg, selected\\n`).test(scr), 'selected peg says so');
    assert.match(scr, new RegExp(`\\[tap\\] Hole ${j.to}, row \\d, empty, can land\\n`));
    await H.tap(page, `Hole ${j.to}`);
}
// Follows Hint to the end of the game, checking the text after every jump.
async function playOutWithHints(page, where, opts = {}) {
    let pegs = Number((await statusOf(page)).match(/Pegs left (\d+)\./)[1]);
    let step = 0;
    while (!/Legal moves 0\./.test(await statusOf(page))) {
        step++;
        const j = await askHint(page);
        await hygiene(page, `${where}: hint ${step}`);
        const colour = await pegColourAt(page, Number(j.from));
        await playJump(page, j, opts.viaHoles && step % 2 === 1);
        pegs--;
        const st = await statusOf(page);
        assert.match(st, new RegExp(`Pegs left ${pegs}\\. `), st);
        assert.match(st, new RegExp(`Last move: hole ${j.from} over ${j.over} into ${j.to}\\.`), st);
        if (pegs > 1) assert.match(st, /Can still finish with one peg: yes\./, st);
        assert.equal(await pegColourAt(page, Number(j.to)), colour, 'a peg keeps its colour when it jumps');
        assert.equal(await pegColourAt(page, Number(j.from)), null);
        assert.equal(await pegColourAt(page, Number(j.over)), null, 'the jumped peg comes off');
        await hygiene(page, `${where}: after jump ${step}`);
    }
    return step;
}

describe('Peg Boards', { skip: SKIP }, () => {
    for (const viewport of ['phone', 'narrow', 'literal']) {
        for (const board of ['cow', 'fox']) {
            const Name = board === 'cow' ? 'Cow board' : 'Fox board';
            test(`a full ${Name} game played blind by labels, following Hints to one peg (${viewport})`, async () => {
                const ctx = await open({ viewport });
                const { context, page, external } = ctx;
                let scr = await screenOf(page);
                assert.match(scr.split('\n')[0], /^Peg Boards\. Choose a board: /, 'status line comes first');
                for (const l of ['Back to Fox Arcade', 'Cow board', 'Fox board', 'Rematch code box', 'Replay a rematch code']) assert.ok(scr.includes(`[tap] ${l}\n`), l);
                assert.match(scr, /Cow vs Fox, fewest pegs left\. Cow board best: 2 · Fox board best: none yet\./);
                await hygiene(page, 'home');

                await H.tap(page, Name);
                assert.match(await statusOf(page), new RegExp(`^${Name}\\. Choose the starting empty hole: `));
                scr = await screenOf(page);
                assert.ok(scr.includes('[tap] Begin with hole 01 empty, classic start\n'));
                assert.ok(scr.includes('[tap] Begin with hole 15 empty\n'));
                assert.ok(scr.includes('[tap] Back to boards\n'));
                await hygiene(page, 'start screen');

                await H.tap(page, 'Begin with hole 01 empty');
                assert.equal(await statusOf(page), `Fresh board, classic start: hole 01 is empty. ${Name}. Pegs left 14. Legal moves 2. Can still finish with one peg: yes. No jumps yet.`);
                scr = await screenOf(page);
                const holes = holeLines(scr);
                assert.equal(holes.length, 15);
                assert.equal(holes[0], 'Hole 01, row 1, empty');
                assert.equal(holes[3], 'Hole 04, row 3, peg, can jump');
                assert.equal(holes[4], 'Hole 05, row 3, peg');
                assert.equal(holes[14], 'Hole 15, row 5, peg');
                const jumps = scr.split('\n').filter((l) => l.startsWith('[tap] Jump from '));
                assert.deepEqual(jumps, ['[tap] Jump from hole 04 over hole 02 into hole 01', '[tap] Jump from hole 06 over hole 03 into hole 01']);
                for (const l of ['Hint', 'Undo', 'Restart', 'New game']) assert.ok(scr.includes(`[tap] ${l}\n`), l);
                if (board === 'cow') {
                    for (let n = 2; n <= 15; n++) assert.equal(await pegColourAt(page, n), n % 2 ? 'cream' : 'black', `cow peg ${n}`);
                } else {
                    for (let n = 2; n <= 15; n++) assert.equal(await pegColourAt(page, n), 'orange');
                }
                await hygiene(page, 'game start');

                const steps = await playOutWithHints(page, `${board}@${viewport}`, { viaHoles: true });
                assert.equal(steps, 13);
                const st = await statusOf(page);
                assert.match(st, /^No moves left: 1 peg left\. Moon-crowned! One peg standing: /);
                assert.match(st, new RegExp(`${Name}\\. Pegs left 1\\. Legal moves 0\\. Game over\\. Last move: `));
                if (board === 'cow') {
                    assert.match(st, /New Cow board best: 1 peg left\. The Feb 21 mark of 2 pegs is beaten!/);
                } else {
                    assert.match(st, /First Fox board game on record: 1 peg left\./);
                }
                scr = await screenOf(page);
                assert.ok(scr.includes('[tap] Copy rematch code\n'));
                assert.match(scr, /\nRematch code: PEG-[0-9A-Z-]+\n/);
                assert.doesNotMatch(scr, /\[tap\] Jump from /);
                assert.match(scr, board === 'cow'
                    ? /Cow record: 2 games, best 1 peg left, one-peg finishes 1, last result 1 peg left \(Nov 5\)\./
                    : /Fox record: 1 game, best 1 peg left, one-peg finishes 1, last result 1 peg left \(Nov 5\)\./);
                assert.equal(holeLines(scr).filter((l) => /, peg/.test(l)).length, 1);
                await hygiene(page, 'game over');
                // Hint at the end says so instead of failing.
                await H.tap(page, 'Hint');
                assert.match(await statusOf(page), /^No moves left, so there is nothing to hint\./);
                assert.deepEqual(errorsOf(ctx), []);
                assert.deepEqual(external, []);
                await context.close();
            });
        }
    }

    test('wrong taps explain themselves and change nothing', async () => {
        const ctx = await open({ viewport: 'narrow' });
        const { context, page } = ctx;
        await H.tap(page, 'Cow board');
        await H.tap(page, 'Begin with hole 01 empty');
        await H.tap(page, 'Hole 05');
        assert.match(await statusOf(page), /^The peg in hole 05 has no jump right now\. Pegs that can jump: holes 04 or 06\./);
        await H.tap(page, 'Hole 01');
        assert.match(await statusOf(page), /^Empty hole 01\. A peg can jump into it from holes 04 or 06: tap that peg first\./);
        await H.tap(page, 'Hole 04');
        assert.match(await statusOf(page), /^Selected the peg in hole 04\. It can land in hole 01: tap that hole to jump\./);
        await H.tap(page, 'Hole 04');
        assert.match(await statusOf(page), /^Unselected the peg in hole 04\./);
        await H.tap(page, 'Undo');
        assert.match(await statusOf(page), /^Nothing to undo yet: no jumps played\. Cow board\. Pegs left 14\./);
        await H.tap(page, 'Jump from hole 06 over hole 03 into hole 01');
        await H.tap(page, 'Hole 13');
        await H.tap(page, 'Hole 03');
        assert.match(await statusOf(page), /^The peg in hole 13 can't land in hole 03\. It can land in hole 06\./);
        await H.tap(page, 'Hole 13');
        await H.tap(page, 'Hole 03');
        assert.match(await statusOf(page), /^Empty hole 03\. A peg can jump into it from hole 08: tap that peg first\./);
        assert.match(await statusOf(page), /Pegs left 13\. /);
        await hygiene(page, 'after wrong taps');
        assert.deepEqual(errorsOf(ctx), []);
        await context.close();
    });

    test('a game in progress saves after every jump and resumes on reload with Welcome back', async () => {
        const ctx = await open();
        const { context, page } = ctx;
        await H.tap(page, 'Cow board');
        await H.tap(page, 'Begin with hole 01 empty');
        const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('fox-peg-boards-v1')).game.moves.length);
        for (let i = 1; i <= 3; i++) {
            const j = await askHint(page);
            await H.tap(page, j.label);
            assert.equal(await saved(), i, 'saved right after the jump');
        }
        const before = holeLines(await H.screen(page));
        await reload(page);
        let st = await statusOf(page);
        assert.match(st, /^Welcome back\. Resuming the Cow board: 3 jumps played\. Cow board\. Pegs left 11\. /);
        assert.deepEqual(holeLines(await H.screen(page)), before);
        await hygiene(page, 'resumed');
        await H.tap(page, 'Undo');
        assert.match(await statusOf(page), /^Took back the last jump: hole \d\d over \d\d into \d\d\. Cow board\. Pegs left 12\./);
        await reload(page);
        assert.match(await statusOf(page), /^Welcome back\. Resuming the Cow board: 2 jumps played\./);
        await playOutWithHints(page, 'resume');
        await reload(page);
        st = await statusOf(page);
        assert.match(st, /^Welcome back\. This Cow board game is finished: 1 peg left\. Cow board\. Pegs left 1\. Legal moves 0\. Game over\./);
        assert.ok((await screenOf(page)).includes('[tap] Copy rematch code\n'));
        // Undo works after the end too; finishing again updates this game's record
        // instead of counting a second game.
        await H.tap(page, 'Undo');
        assert.match(await statusOf(page), /^Took back the last jump: .* Pegs left 2\. Legal moves 1\. Can still finish with one peg: yes\./);
        await playOutWithHints(page, 'refinish');
        assert.match(await H.screen(page), /Cow record: 2 games, best 1 peg left, one-peg finishes 1/);
        await H.tap(page, 'Restart');
        assert.match(await statusOf(page), /^Fresh pegs, same start: hole 01 empty\. Cow board\. Pegs left 14\. Legal moves 2\./);
        assert.match(await H.screen(page), /Cow record: 2 games, best 1 peg left, one-peg finishes 1/);
        await H.tap(page, 'New game');
        assert.match(await statusOf(page), /^Ready for a new game\. Peg Boards\. Choose a board: /);
        await reload(page);
        assert.match(await statusOf(page), /^Peg Boards\. Choose a board: /, 'nothing to resume after New game');
        assert.deepEqual(errorsOf(ctx), []);
        await context.close();
    });

    test('a rematch code copies, replays step by step on its board, and a mistyped code is refused', async () => {
        const ctx = await open({ permissions: ['clipboard-read', 'clipboard-write'] });
        const { context, page, external } = ctx;
        // A Fox board game from hole 05 (not the classic start).
        await H.tap(page, 'Fox board');
        await H.tap(page, 'Begin with hole 05 empty');
        assert.match(await statusOf(page), /^Fresh board: hole 05 starts empty\. Fox board\. Pegs left 14\./);
        const played = [];
        while (!/Legal moves 0\./.test(await statusOf(page))) {
            const j = await askHint(page);
            await H.tap(page, j.label);
            played.push(`hole ${j.from} over ${j.over} into ${j.to}`);
        }
        const endHoles = holeLines(await H.screen(page));
        await H.tap(page, 'Copy rematch code');
        await page.waitForTimeout(100);
        const st = await statusOf(page);
        const code = st.match(/^Copied the rematch code: (PEG-[0-9A-Z-]+)\. /)[1];
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), code);
        assert.ok((await H.screen(page)).includes(`Rematch code: ${code}\n`));

        await H.tap(page, 'New game');
        let scr = await screenOf(page);
        assert.ok(scr.includes('[tap] Replay my last game\n'));
        await hygiene(page, 'home with a last game');
        // Heartbeat path: tap the box, type the code (any case), tap Replay.
        await H.tap(page, 'Rematch code box');
        await page.keyboard.type(code.toLowerCase());
        await H.tap(page, 'Replay a rematch code');
        assert.equal(await statusOf(page), 'Replay. Fox board, hole 05 empty at the start, 13 jumps, ended with 1 peg left. Step 0 of 13: the starting board, pegs left 14.');
        scr = await screenOf(page);
        for (const l of ['Previous step', 'Next step', 'Play this start', 'End replay']) assert.ok(scr.includes(`[tap] ${l}\n`), l);
        assert.doesNotMatch(scr, /\[tap\] Hole /, 'replay holes are read-only');
        assert.equal(holeLines(scr).length, 15);
        await hygiene(page, 'replay step 0');
        for (let k = 1; k <= 13; k++) {
            await H.tap(page, 'Next step');
            const s = await statusOf(page);
            assert.ok(s.includes(`Step ${k} of 13: ${played[k - 1]}. Pegs left ${14 - k}.`), s);
            await hygiene(page, `replay step ${k}`);
        }
        assert.match(await statusOf(page), /That is the whole game\. Moon-crowned!/);
        assert.deepEqual(holeLines(await H.screen(page)), endHoles, 'the replay ends on the same board');
        await H.tap(page, 'Next step');
        assert.match(await statusOf(page), /^Already at the last step\./);
        await H.tap(page, 'Previous step');
        assert.ok((await statusOf(page)).includes(`Step 12 of 13: ${played[11]}.`));
        await reload(page);
        assert.ok((await statusOf(page)).startsWith('Welcome back to the replay. Replay. Fox board'));
        assert.ok((await statusOf(page)).includes('Step 12 of 13'));
        await H.tap(page, 'Play this start');
        assert.match(await statusOf(page), /^Rematch: your turn on the Fox board from the same start, hole 05 empty\. Fox board\. Pegs left 14\./);
        await H.tap(page, 'New game');
        await H.tap(page, 'Replay my last game');
        assert.match(await statusOf(page), /^Replaying your last finished game\. Replay\. Fox board, hole 05 empty/);
        await H.tap(page, 'End replay');
        assert.match(await statusOf(page), /^Replay closed\. Peg Boards\. /);

        // One wrong letter: the checksum catches it, and nothing else changes.
        const body = code.replace(/-/g, '');
        const k = body.length - 6;
        const wrong = body.slice(0, k) + (body[k] === 'A' ? 'B' : 'A') + body.slice(k + 1);
        await page.fill('#code-box', wrong);
        await H.tap(page, 'Replay a rematch code');
        assert.match(await statusOf(page), /^That rematch code's checksum doesn't match, so a letter is probably mistyped\. Peg Boards\./);
        assert.equal(await page.inputValue('#code-box'), wrong, 'the typed code stays in the box to fix');
        await page.fill('#code-box', '');
        await H.tap(page, 'Replay a rematch code');
        assert.match(await statusOf(page), /^The Rematch code box is empty\. Rematch codes start with PEG-\./);
        await page.fill('#code-box', 'hello there');
        await H.tap(page, 'Replay a rematch code');
        assert.match(await statusOf(page), /^That isn't a rematch code/);
        await hygiene(page, 'home after refusals');
        assert.deepEqual(errorsOf(ctx), []);
        assert.deepEqual(external, []);
        await context.close();
    });

    test('a weak game ends with the right verdict, and Hint switches to the fewest pegs once one peg is out of reach', async () => {
        const ctx = await open({ viewport: 'narrow' });
        const { context, page } = ctx;
        await H.tap(page, 'Fox board');
        await H.tap(page, 'Begin with hole 01 empty');
        // Always take the last jump in the Moves list.
        let sawNo = false, sawFewest = false;
        while (!/Legal moves 0\./.test(await statusOf(page))) {
            const st = await statusOf(page);
            if (/Can still finish with one peg: no \(best possible from here: \d+ pegs left\)\./.test(st) && !sawFewest) {
                sawNo = true;
                await H.tap(page, 'Hint');
                assert.match(await statusOf(page), /^Suggested move: Jump from .*\. A one-peg finish is out of reach now; this leaves the fewest pegs possible, \d+\./);
                sawFewest = true;
            }
            const jumps = (await H.screen(page)).split('\n').filter((l) => l.startsWith('[tap] Jump from '));
            await H.tap(page, jumps[jumps.length - 1].slice(6).replace(/, suggested$/, ''));
        }
        assert.ok(sawNo && sawFewest);
        const st = await statusOf(page);
        const n = Number(st.match(/^No moves left: (\d+) pegs left\./)[1]);
        assert.ok(n >= 2, st);
        const expected = { 2: /Clever kit! Two pegs left/, 3: /Sly enough\. Three pegs left/, 4: /Den nap\. Four pegs left/ }[n] || new RegExp(`Fox trot! ${n} pegs left`);
        assert.match(st, expected);
        assert.match(st, new RegExp(`First Fox board game on record: ${n} pegs left\\.`));
        // No borrowed scorecard words anywhere on the page.
        const all = (await page.evaluate(() => document.documentElement.outerHTML)).toLowerCase();
        for (const w of ['genius', 'purty', 'plain dumb', 'eg-no-ra-moose', 'ignoramus', 'cracker']) assert.ok(!all.includes(w), w);
        await H.tap(page, 'New game');
        assert.match(await H.screen(page), new RegExp(`Cow vs Fox, fewest pegs left\\. Cow board best: 2 · Fox board best: ${n}\\.`));
        // The arcade card picks up the record.
        await H.tap(page, 'Back to Fox Arcade');
        await page.waitForURL('**/index.html');
        await page.waitForTimeout(150);
        assert.equal(await page.textContent('#pegs-stat'), `Cow best: 2 | Fox best: ${n} | One-peg finishes: 0`);
        assert.deepEqual(errorsOf(ctx), []);
        await context.close();
    });

    test('Rematch day: a banner and a one-tap rematch every Feb 21 (local date), and only then', async () => {
        for (const [when, on] of [['2027-02-21T09:00:00', true], ['2027-02-20T23:59:00', false], ['2027-02-22T00:01:00', false], ['2028-02-21T21:30:00', true], ['2026-11-05T20:00:00', false]]) {
            const ctx = await open({ viewport: 'narrow', time: new Date(when) });
            const { context, page } = ctx;
            const scr = await screenOf(page);
            if (!on) {
                assert.doesNotMatch(scr, /Rematch day/, when);
                assert.doesNotMatch(scr, /Rematch on the Cow board/, when);
                await context.close();
                continue;
            }
            assert.match(scr, /\nRematch day! Feb 21: the day the Cow board's first game on record left 2 pegs\. Beat the mark today\.\n/, when);
            assert.ok(scr.includes('[tap] Rematch on the Cow board\n'));
            await hygiene(page, `rematch day home ${when}`);
            await H.tap(page, 'Rematch on the Cow board');
            assert.match(await statusOf(page), /^Rematch day: the Cow board, classic start\. The mark to beat is 2 pegs left\. Cow board\. Pegs left 14\./);
            assert.match(await H.screen(page), /Rematch day!/, 'banner stays up during the game');
            await hygiene(page, `rematch day game ${when}`);
            await playOutWithHints(page, 'rematch day');
            assert.match(await H.screen(page), /That mark is beaten; play it again for old times' sake\./);
            assert.deepEqual(errorsOf(ctx), []);
            await context.close();
        }
    });

    test('the plain board stands in when peg/boards.json is missing, and plays the same', async () => {
        const ctx = await open({ plain: true, viewport: 'narrow' });
        const { context, page, external } = ctx;
        assert.equal(await page.evaluate(() => assetsSource), 'fallback');
        await H.tap(page, 'Cow board');
        assert.equal(await page.evaluate(() => document.querySelectorAll('#board svg.art').length), 1);
        assert.equal(await page.evaluate(() => document.querySelectorAll('#board img').length), 0);
        await hygiene(page, 'plain start');
        await H.tap(page, 'Begin with hole 01 empty');
        assert.equal(await page.evaluate(() => document.querySelectorAll('#board .peg.fb').length), 14);
        await playOutWithHints(page, 'plain', { viaHoles: true });
        assert.match(await statusOf(page), /^No moves left: 1 peg left\./);
        assert.deepEqual(errorsOf(ctx), []);
        assert.equal(ctx.resourceErrors.filter((e) => e.url.endsWith('/peg/boards.json')).length, 1, 'the only console line is the 404 itself');
        assert.deepEqual(external, []);
        await context.close();
    });

    test('works offline once loaded, rendered pegs included', async () => {
        const ctx = await open();
        const { context, page, external } = ctx;
        // Wait for the background preload of both boards' images (none with the plain board).
        await page.waitForFunction(() => assetsSource === 'fallback'
            || (Object.keys(preloaded).length === 2 && Object.values(preloaded).every((a) => a.every((im) => im.complete))));
        await context.setOffline(true);
        await H.tap(page, 'Fox board');
        await H.tap(page, 'Begin with hole 01 empty');
        for (let i = 0; i < 6; i++) { const j = await askHint(page); await H.tap(page, j.label); }
        assert.match(await statusOf(page), /Pegs left 8\./);
        await page.waitForTimeout(200);
        const broken = await page.evaluate(() => [...document.querySelectorAll('#board img')].filter((im) => !(im.complete && im.naturalWidth > 0)).map((im) => im.src));
        assert.deepEqual(broken, []);
        assert.deepEqual(errorsOf(ctx), []);
        assert.deepEqual(external, []);
        await context.close();
    });

    test('reduced motion: no hop, no fade, no spinning boards', async () => {
        const ctx = await open({ reducedMotion: true });
        const { context, page } = ctx;
        const turning = await page.evaluate(() => [...document.querySelectorAll('.turn')].map((t) => getComputedStyle(t).animationName));
        for (const a of turning) assert.equal(a, 'none');
        await H.tap(page, 'Cow board');
        await H.tap(page, 'Begin with hole 01 empty');
        await H.tap(page, 'Jump from hole 04 over hole 02 into hole 01');
        const moving = await page.evaluate(() => document.querySelectorAll('#board .hop, #board .vanish').length);
        assert.equal(moving, 0);
        assert.deepEqual(errorsOf(ctx), []);
        await context.close();
    });

    test('Arcade menu: an inviting Play Peg Boards card, above the fold, with no label clash', async () => {
        for (const viewport of ['phone', 'narrow']) {
            const { context, page, consoleErrors } = await H.newPage(browser, srv.base, { viewport, time: T0 });
            await page.goto(srv.base + 'index.html');
            await page.waitForTimeout(200);
            const scr = await screenOf(page);
            assert.match(scr, /\[tap\] Play Peg Boards\n/);
            for (const l of ['Play Fox Wordle', 'Play Four Tails', 'Play Moon Garden']) assert.ok(scr.includes(`[tap] ${l}\n`), l);
            await hygiene(page, `index@${viewport}`);
            await H.tap(page, 'Play Peg Boards');
            await page.waitForURL('**/pegs.html');
            await ready(page);
            await settled(page);
            assert.match(await statusOf(page), /^Peg Boards\. Choose a board: /);
            await H.tap(page, 'Back to Fox Arcade');
            await page.waitForURL('**/index.html');
            await page.waitForTimeout(150);
            await settled(page);
            assert.equal(await page.textContent('#pegs-stat'), 'Cow best: 2 | Fox best: - | One-peg finishes: 0');
            assert.deepEqual(consoleErrors, []);
            await context.close();
        }
    });
});

// The rendered boards: each sprite sits exactly where the contract says, scaled to
// the shown view, stacked back to front, and a hopping peg rides above the rest.
describe('Peg Boards on the rendered contract', { skip: SKIP || (!HAS_CONTRACT && 'peg/boards.json not rendered yet') }, () => {
    for (const viewport of ['phone', 'narrow']) {
        test(`sprites, hole targets and stacking follow peg/boards.json (${viewport})`, async () => {
            const contract = JSON.parse(fs.readFileSync(CONTRACT_PATH, 'utf8'));
            const ctx = await open({ viewport });
            const { context, page } = ctx;
            assert.equal(await page.evaluate(() => assetsSource), 'contract');
            for (const key of ['cow', 'fox']) {
                const C = contract.boards[key];
                await H.tap(page, key === 'cow' ? 'Cow board' : 'Fox board');
                await H.tap(page, 'Begin with hole 01 empty');
                await H.tap(page, 'Jump from hole 04 over hole 02 into hole 01');
                const hop = await page.evaluate(() => { const p = document.querySelector('#board .peg[data-hole="1"]'); return { cls: p.className, z: getComputedStyle(p).zIndex }; });
                assert.match(hop.cls, /\bhop\b/);
                assert.equal(hop.z, '40', 'the hopping peg sits above every resting peg');
                await page.waitForTimeout(450);
                const got = await page.evaluate(() => {
                    const wrap = document.getElementById('board');
                    const w = wrap.getBoundingClientRect();
                    const B = BOARDS[wrap.dataset.board];
                    const rect = (e) => { const r = e.getBoundingClientRect(); return { x: r.x - w.x, y: r.y - w.y, w: r.width, h: r.height }; };
                    return {
                        view: B.view, s: Number(wrap.dataset.scale), image: document.querySelector('#board .board-img').getAttribute('src'),
                        imageRect: rect(document.querySelector('#board .board-img')),
                        pegs: [...document.querySelectorAll('#board .peg[data-hole]')].map((p) => ({ n: +p.dataset.hole, colour: p.dataset.colour, src: p.getAttribute('src'), z: +getComputedStyle(p).zIndex, cls: p.className, ...rect(p) })),
                        holes: [...document.querySelectorAll('#board .hole')].map((b) => ({ label: b.getAttribute('aria-label'), ...rect(b) })),
                    };
                });
                const { view, s } = got;
                const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1, `${what}: ${a} vs ${b}`);
                assert.equal(got.image, C.image);
                near(got.imageRect.x, -view.x * s, 'board image x'); near(got.imageRect.w, C.width * s, 'board image w');
                assert.equal(got.pegs.length, 13);
                for (const p of got.pegs) {
                    const sp = C.pegs[p.colour].find((e) => e.n === p.n);
                    assert.equal(p.src, sp.src, `hole ${p.n} sprite`);
                    near(p.x, (sp.x - view.x) * s, `hole ${p.n} x`); near(p.y, (sp.y - view.y) * s, `hole ${p.n} y`);
                    near(p.w, sp.w * s, `hole ${p.n} w`); near(p.h, sp.h * s, `hole ${p.n} h`);
                    assert.equal(p.z, 10 + p.n, 'stacked in hole order, back to front');
                    assert.doesNotMatch(p.cls, /\bhop\b/, 'the hop class is gone once it lands');
                }
                // Hole 1 now holds the peg that jumped from hole 4: black on the Cow board.
                const one = got.pegs.find((p) => p.n === 1);
                assert.equal(one.colour, key === 'cow' ? 'black' : 'orange');
                assert.equal(one.src, C.pegs[one.colour].find((e) => e.n === 1).src);
                assert.equal(got.holes.length, 15);
                for (const h of got.holes) {
                    const n = Number(h.label.match(/^Hole (\d\d)/)[1]);
                    const hc = C.holes.find((e) => e.n === n);
                    near(h.x + h.w / 2, (hc.x - view.x) * s, `hole ${n} target x`);
                    near(h.y + h.h / 2, (hc.y - view.y) * s, `hole ${n} target y`);
                    assert.ok(h.w >= 44 && h.h >= 44, `hole ${n} target is ${h.w}x${h.h}`);
                }
                await hygiene(page, `${key} rendered`);
                await H.tap(page, 'New game');
            }
            assert.deepEqual(errorsOf(ctx), []);
            await context.close();
        });
    }
});

// People tap what they see. On the rendered boards a peg stands up from its hole in
// perspective, so its head is drawn well above the hole, over the row behind. A real
// touch on any standing peg's head must act on that peg; a touch on an empty hole's
// centre must reach that hole's button. Heartbeat's labelled taps are unchanged.
describe('Tapping what you see on the rendered boards', { skip: SKIP || (!HAS_HEADS && 'peg/boards.json has no holes[].head yet') }, () => {
    // Screen points (CSS px) of every standing peg's head centre and every empty hole's centre.
    const points = (page) => page.evaluate(() => {
        const wrap = document.getElementById('board');
        const B = BOARDS[wrap.dataset.board];
        const r = wrap.getBoundingClientRect();
        const s = r.width / B.view.w;
        const at = (x, y) => [r.left + (x - B.view.x) * s, r.top + (y - B.view.y) * s];
        const standing = new Set([...wrap.querySelectorAll('.peg[data-hole]')].map((p) => +p.dataset.hole));
        const out = { heads: [], empty: [] };
        for (let n = 1; n <= 15; n++) {
            const h = B.holes[n];
            if (standing.has(n)) out.heads.push({ n, pt: at(h.head.x, h.head.y) });
            else out.empty.push({ n, pt: at(h.x, h.y) });
        }
        return out;
    });
    const hitLabel = (page, [x, y]) => page.evaluate(([x, y]) => {
        const b = document.elementFromPoint(x, y)?.closest('button');
        return b ? b.getAttribute('aria-label') : null;
    }, [x, y]);
    const touch = async (page, [x, y]) => { await page.touchscreen.tap(x, y); await page.waitForTimeout(40); };
    const p2 = (n) => String(n).padStart(2, '0');

    async function checkEveryPegAndHole(page, where) {
        const { heads, empty } = await points(page);
        for (const { n, pt } of heads) {
            await touch(page, pt);
            const st = await statusOf(page);
            assert.match(st, new RegExp(`^(Selected the peg in hole ${p2(n)}\\.|The peg in hole ${p2(n)} has no jump right now\\.)`), `${where}: head of peg ${n} -> ${st.slice(0, 60)}`);
            if (st.startsWith('Selected')) {
                await touch(page, pt);
                assert.match(await statusOf(page), new RegExp(`^Unselected the peg in hole ${p2(n)}\\.`), `${where}: second tap on head ${n}`);
            }
        }
        for (const { n, pt } of empty) {
            assert.match(await hitLabel(page, pt) || '', new RegExp(`^Hole ${p2(n)}, row \\d, empty`), `${where}: centre of empty hole ${n}`);
            await touch(page, pt);
            assert.match(await statusOf(page), new RegExp(`^Empty hole ${p2(n)}\\. `), `${where}: tap on empty hole ${n}`);
        }
        return heads.length;
    }

    for (const viewport of ['phone', 'narrow']) {
        for (const board of ['cow', 'fox']) {
            const Name = board === 'cow' ? 'Cow board' : 'Fox board';
            test(`every standing peg's head and every empty hole answers a real touch (${Name}, ${viewport})`, async () => {
                const ctx = await open({ viewport });
                const { context, page } = ctx;
                assert.equal(await page.evaluate(() => assetsSource), 'contract');
                // Start screen: touching a peg's head makes its hole the starting empty hole.
                await H.tap(page, Name);
                for (let n = 1; n <= 15; n++) {
                    const { heads } = await points(page);
                    assert.equal(heads.length, 15);
                    await touch(page, heads[n - 1].pt);
                    assert.match(await statusOf(page), new RegExp(`^Fresh board(, classic start)?: hole ${p2(n)} (is|starts) empty\\. ${Name}\\. Pegs left 14\\.`), `start screen head ${n}`);
                    await H.tap(page, 'New game');
                    await H.tap(page, Name);
                }
                await H.tap(page, 'Begin with hole 01 empty');
                let checked = await checkEveryPegAndHole(page, 'game start');
                assert.equal(checked, 14);
                // After several hint moves (made the Heartbeat way, by label), and again later.
                for (const [moves, pegsLeft] of [[3, 11], [4, 7], [4, 3]]) {
                    for (let i = 0; i < moves; i++) { const j = await askHint(page); await H.tap(page, j.label); }
                    await page.waitForTimeout(400); // let the hop land
                    assert.match(await statusOf(page), new RegExp(`Pegs left ${pegsLeft}\\.`));
                    checked = await checkEveryPegAndHole(page, `${pegsLeft} pegs left`);
                    assert.equal(checked, pegsLeft);
                }
                // A head tap plays a full jump too: select by head, land by touching the empty hole.
                const j = await askHint(page);
                const { heads, empty } = await points(page);
                await touch(page, heads.find((h) => h.n === Number(j.from)).pt);
                assert.match(await statusOf(page), new RegExp(`^Selected the peg in hole ${j.from}\\.`));
                await touch(page, empty.find((h) => h.n === Number(j.to)).pt);
                assert.match(await statusOf(page), new RegExp(`Pegs left 2\\. .*Last move: hole ${j.from} over ${j.over} into ${j.to}\\.`));
                // Heartbeat's labelled taps are untouched: hygiene holds and the hole labels still work.
                await hygiene(page, 'after touch play');
                assert.deepEqual(errorsOf(ctx), []);
                await context.close();
            });
        }
    }

    test('the head layer adds no labels and no tappable for Heartbeat, and the plain board has none', async () => {
        const ctx = await open({ viewport: 'narrow' });
        const { context, page } = ctx;
        await H.tap(page, 'Cow board');
        await H.tap(page, 'Begin with hole 01 empty');
        assert.equal(await page.evaluate(() => document.querySelectorAll('#board .heads[aria-hidden="true"]').length), 1);
        const nodes = await H.screenNodes(page);
        assert.equal(nodes.filter((n) => n.clickable).length, 15 + 2 + 4 + 1, '15 holes, 2 jumps, 4 dock buttons, Back');
        await context.close();
        const plain = await open({ viewport: 'narrow', plain: true });
        await H.tap(plain.page, 'Cow board');
        await H.tap(plain.page, 'Begin with hole 01 empty');
        assert.equal(await plain.page.evaluate(() => document.querySelectorAll('#board .heads').length), 0);
        await plain.context.close();
    });
});
