// Four Tails and The Moon Garden, played the way Heartbeat plays: read the
// screen as text, tap one label, read again. Every action goes through the
// harness's !tap stand-in (label matching + fold-clamp check), never a selector.
//
//   node --test tests/new-games.test.js
'use strict';
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./heartbeat-harness');

const SKIP = !H.playwright && 'playwright not installed';
const DAY = 864e5;
const T0 = new Date('2026-11-03T09:00:00'); // Four Tails puzzle #1 day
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

async function open(url, opts = {}) {
    const ctx = await H.newPage(browser, srv.base, { viewport: opts.viewport || 'phone', time: opts.time || T0 });
    await ctx.page.goto(srv.base + url);
    await ctx.page.waitForTimeout(150);
    return ctx;
}
async function setTime(page, t) { await page.clock.setFixedTime(t); }
async function reload(page) { await page.reload(); await page.waitForTimeout(150); }
const statusOf = (page) => page.textContent('#status');
async function hygiene(page, where) {
    const probs = H.labelProblems(await H.screenNodes(page));
    assert.deepEqual(probs, [], `${where}: ${probs.join('\n')}`);
    const off = await H.offscreenTargets(page);
    assert.deepEqual(off, [], `${where}: tappable targets outside the viewport: ${off.join('; ')}`);
}

// ─── FOUR TAILS ──────────────────────────────────────────────────────────────
async function answer(page) {
    return page.evaluate(() => PUZZLES[game().index]);
}
async function tapGroup(page, words) {
    for (const w of words) await H.tap(page, `Tile ${w}`);
    await H.tap(page, 'Submit group');
    return statusOf(page);
}

describe('Four Tails', { skip: SKIP }, () => {
    for (const viewport of ['phone', 'narrow', 'literal']) {
        test(`a full daily puzzle can be played blind by labels (${viewport})`, async () => {
            const { context, page, consoleErrors, external } = await open('four-tails.html', { viewport });
            const p = await answer(page);
            const screen0 = await H.screen(page);
            assert.match(screen0, /Daily puzzle #1/);
            assert.match(screen0, /Groups found 0 of 4\. Mistakes left 4\./);
            await hygiene(page, 'start');

            // One deliberate near-miss: three of group A and one of group B.
            const [A, B, C, D] = p.groups;
            const near = [...A.words.slice(0, 3), B.words[0]];
            let st = await tapGroup(page, near);
            assert.match(st, /^One away\./);
            assert.match(st, /Mistakes left 3\./);
            assert.match(await H.screen(page), new RegExp(`Tile ${B.words[0]}, selected, 4 of 4`));
            await hygiene(page, 'after one away');
            // Swap one tile: unselect B's word, select A's last word.
            await H.tap(page, `Tile ${B.words[0]}`);
            await H.tap(page, `Tile ${A.words[3]}`);
            await H.tap(page, 'Submit group');
            st = await statusOf(page);
            assert.ok(st.startsWith(`Correct: ${A.name} — `), st);
            assert.match(await H.screen(page), new RegExp(`Found group: ${A.name} — ${A.words.join(', ')}`));
            for (const g of [B, C]) assert.match(await tapGroup(page, g.words), /^Correct: /);
            st = await tapGroup(page, D.words);
            assert.match(st, /Solved! Daily puzzle #1 complete with 1 mistake\./);
            for (const g of p.groups) assert.ok(st.includes(g.name), `final status names ${g.name}`);
            const end = await H.screen(page);
            assert.match(end, /\[tap\] New puzzle/);
            assert.doesNotMatch(end, /\[tap\] Submit group/);
            assert.doesNotMatch(end, /\[tap\] Tile /);
            await hygiene(page, 'end');
            assert.deepEqual(consoleErrors, []);
            assert.deepEqual(external, []);
            await context.close();
        });
    }

    test('progress saves mid-puzzle and resumes next session; daily completion shows once per day', async () => {
        const { context, page, consoleErrors } = await open('four-tails.html');
        const p = await answer(page);
        const [A, B, C, D] = p.groups;
        await tapGroup(page, A.words);
        await H.tap(page, `Tile ${B.words[0]}`);
        await H.tap(page, `Tile ${C.words[0]}`);
        await H.tap(page, 'Submit group'); // need 4: no mistake
        assert.match(await statusOf(page), /^Need 4 tiles to submit\..*Mistakes left 4\./);
        await H.tap(page, `Tile ${C.words[1]}`);
        await H.tap(page, `Tile ${D.words[0]}`);
        assert.match(await tapGroupNoTiles(page), /^Not a group\./);
        await H.tap(page, 'Submit group'); // the same four again costs nothing
        assert.match(await statusOf(page), /^Already tried .* No mistake used\..*Mistakes left 3\./);

        // Stop here: a new session an hour later picks up exactly where she left off.
        await setTime(page, new Date(T0.getTime() + 3600e3));
        await reload(page);
        let st = await statusOf(page);
        assert.match(st, /^Welcome back\. Resuming Daily puzzle #1/);
        assert.match(st, new RegExp(`Found so far: ${A.name}`));
        assert.match(st, /Groups found 1 of 4\. Mistakes left 3\./);
        const scr = await H.screen(page);
        assert.match(scr, new RegExp(`Found group: ${A.name}`));
        assert.match(scr, new RegExp(`Tile ${B.words[0]}, selected, 1 of 4`));
        assert.match(scr, /Wrong guesses so far: .*\(not a group\)/);

        await H.tap(page, 'Clear selection');
        for (const g of [B, C]) await tapGroup(page, g.words);
        assert.match(await tapGroup(page, D.words), /Solved!/);

        // Same day, later: completion state, not a replay.
        await setTime(page, new Date(T0.getTime() + 5 * 3600e3));
        await reload(page);
        st = await statusOf(page);
        assert.match(st, /^Welcome back\. Today's daily puzzle #1 is complete: solved with 1 mistake\./);
        let screenNow = await H.screen(page);
        assert.match(screenNow, /daily played 1, solved 1, current streak 1, best streak 1/);
        assert.match(screenNow, /\[tap\] New puzzle/);

        // Next morning: a new daily puzzle, streak carried.
        await setTime(page, new Date(T0.getTime() + DAY));
        await reload(page);
        st = await statusOf(page);
        assert.match(st, /^Daily puzzle #2: /);
        screenNow = await H.screen(page);
        assert.match(screenNow, /current streak 1/);
        assert.doesNotMatch(screenNow, /\[tap\] New puzzle/);
        assert.deepEqual(consoleErrors, []);
        await context.close();
    });

    test('four mistakes end the puzzle and reveal every group in text', async () => {
        const { context, page } = await open('four-tails.html', { time: new Date(T0.getTime() + 2 * DAY) });
        const p = await answer(page);
        const [A, B, C, D] = p.groups.map((g) => g.words);
        const wrongs = [[A[0], B[0], C[0], D[0]], [A[1], B[1], C[1], D[1]], [A[2], B[2], C[2], D[2]], [A[3], B[3], C[3], D[3]]];
        for (const w of wrongs) {
            await H.tap(page, 'Clear selection');
            for (const x of w) await H.tap(page, `Tile ${x}`);
            await H.tap(page, 'Submit group');
        }
        const st = await statusOf(page);
        assert.match(st, /Out of mistakes\. Daily puzzle #3 is over\./);
        const scr = await H.screen(page);
        for (const g of p.groups) {
            assert.ok(st.includes(`${g.name} — ${g.words.join(', ')}`), `status reveals ${g.name}`);
            assert.ok(scr.includes(`Revealed group: ${g.name} — ${g.words.join(', ')}`), `row reveals ${g.name}`);
        }
        assert.match(scr, /daily played 1, solved 0, current streak 0/);
        await context.close();
    });

    test('New puzzle appears only after the daily is finished, and practice leaves daily stats alone', async () => {
        const { context, page } = await open('four-tails.html');
        assert.doesNotMatch(await H.screen(page), /New puzzle/);
        const p = await answer(page);
        for (const g of p.groups) await tapGroup(page, g.words);
        await H.tap(page, 'New puzzle');
        const st = await statusOf(page);
        assert.match(st, /^Practice puzzle #\d+: .*Practice does not change your daily streak/);
        const q = await answer(page);
        assert.notEqual(q.id, p.id);
        for (const g of q.groups) await tapGroup(page, g.words);
        const scr = await H.screen(page);
        assert.match(scr, /daily played 1, solved 1, .*Practice solved 1\./);
        // A practice in progress resumes too.
        await H.tap(page, 'New puzzle');
        const r = await answer(page);
        await tapGroup(page, r.groups[0].words);
        await reload(page);
        assert.match(await statusOf(page), new RegExp(`^Welcome back\\. Resuming Practice puzzle #${r.id}`));
        await context.close();
    });

    test('every puzzle board obeys label hygiene on screen (unique stable prefixes, nothing below the fold)', async () => {
        const { context, page } = await open('four-tails.html');
        const n = await page.evaluate(() => PUZZLES.length);
        for (let i = 0; i < n; i++) {
            await page.evaluate(() => localStorage.clear());
            await setTime(page, new Date(T0.getTime() + i * DAY));
            await reload(page);
            const p = await answer(page);
            assert.equal(p.id, i + 1);
            // Select two tiles so ", selected, k of 4" labels are on screen too.
            await H.tap(page, `Tile ${p.groups[3].words[0]}`);
            await H.tap(page, `Tile ${p.groups[2].words[1]}`);
            await hygiene(page, `puzzle ${p.id}`);
        }
        await context.close();
    });

    test('plays offline once loaded', async () => {
        const { context, page, consoleErrors } = await open('four-tails.html');
        await context.setOffline(true);
        const p = await answer(page);
        for (const g of p.groups) await tapGroup(page, g.words);
        assert.match(await statusOf(page), /Solved!/);
        assert.deepEqual(consoleErrors, []);
        await context.close();
    });
});

async function tapGroupNoTiles(page) { await H.tap(page, 'Submit group'); return statusOf(page); }

// ─── THE MOON GARDEN ─────────────────────────────────────────────────────────
const G0 = new Date('2026-11-03T19:30:00');
const plotLine = async (page, n) => (await H.screen(page)).split('\n').find((l) => l.startsWith(`Plot ${n}: `));

describe('The Moon Garden', { skip: SKIP }, () => {
    test('first visit explains itself, and every plot states its full state in text', async () => {
        const { context, page, consoleErrors, external } = await open('moon-garden.html', { time: G0 });
        const scr = await H.screen(page);
        assert.match(scr, /Welcome to the Moon Garden/);
        assert.match(scr, /Nothing here ever dies/);
        assert.equal(await plotLine(page, 1), 'Plot 1: moon lily, sprouting, soil dry, about 2 nights to bloom if watered');
        assert.equal(await plotLine(page, 3), 'Plot 3: empty, soil dry');
        for (const l of ['Water plot 1', 'Plant moon lily in plot 3', 'Seed moon lily, chosen', 'Seed firefly fern', 'Read journal', 'Look at the shrine', 'Look at the shelf']) {
            assert.ok(scr.includes(`[tap] ${l}`), `label ${l}`);
        }
        await hygiene(page, 'first visit');
        assert.deepEqual(consoleErrors, []);
        assert.deepEqual(external, []);
        await context.close();
    });

    for (const viewport of ['phone', 'narrow', 'literal']) {
        test(`a short visit, then the next day, played by labels only (${viewport})`, async () => {
            const { context, page, consoleErrors } = await open('moon-garden.html', { time: G0, viewport });
            // Visit 1 (6 taps).
            await H.tap(page, 'Water plot 1');
            assert.match(await statusOf(page), /^You watered plot 1\. The moon lily will drink tonight/);
            assert.equal(await plotLine(page, 1), 'Plot 1: moon lily, sprouting, soil damp, about 2 nights to bloom');
            await H.tap(page, 'Plant moon lily in plot 3');
            assert.match(await statusOf(page), /^You planted moon lily in plot 3\. Tap Water plot 3 to help it\./);
            await H.tap(page, 'Water plot 3');
            await H.tap(page, 'Seed firefly fern');
            assert.match(await statusOf(page), /^Chosen seed: firefly fern\. Empty plots now offer Plant firefly fern in plot 4\./);
            await H.tap(page, 'Plant firefly fern in plot 4');
            await H.tap(page, 'Look at the shrine');
            assert.match(await H.screen(page), /The little shrine stands at the top of the garden/);
            await hygiene(page, 'visit 1');

            // Next evening: one night has passed.
            await setTime(page, new Date(G0.getTime() + DAY));
            await reload(page);
            const scr = await H.screen(page);
            assert.match(scr, /Since you were last here:/);
            assert.match(scr, /1 night passed \(last visit: evening of Tue 3 Nov\)\./);
            assert.match(scr, /Plot 1 moon lily budded\./);
            assert.match(await plotLine(page, 1), /^Plot 1: moon lily, budding, /);
            assert.match(await plotLine(page, 3), /^Plot 3: moon lily, sprouting, /);
            assert.match(scr, /Welcome back to the Moon Garden\. This is visit 2\./);
            await H.tap(page, 'Read journal');
            const j = await H.screen(page);
            assert.match(j, /Journal, newest first/);
            assert.match(j, /Tue 3 Nov: You planted moon lily in plot 3\./);
            await hygiene(page, 'visit 2');
            assert.deepEqual(consoleErrors, []);
            await context.close();
        });
    }

    test('growth follows real elapsed days; watering helps; nothing ever dies; blooms wait', async () => {
        const { context, page } = await open('moon-garden.html', { time: G0 });
        await H.tap(page, 'Plant moon lily in plot 3');     // left dry
        await H.tap(page, 'Plant moon lily in plot 4');
        await H.tap(page, 'Water plot 4');                  // watered
        await setTime(page, new Date(G0.getTime() + DAY));
        await reload(page);
        // Dry: +1 (or +2 if it rained); watered: +2. Rain only ever helps.
        const rained = /It rained in the night/.test(await H.screen(page));
        assert.match(await plotLine(page, 4), /^Plot 4: moon lily, sprouting, /);
        assert.match(await plotLine(page, 3), rained ? /^Plot 3: moon lily, sprouting, / : /^Plot 3: moon lily, just planted, /);

        // Away for 200 days: everything planted is in bloom and simply waiting.
        await setTime(page, new Date(G0.getTime() + 201 * DAY));
        await reload(page);
        const scr = await H.screen(page);
        assert.match(scr, /200 nights passed/);
        assert.match(scr, /Everything that could bloom has bloomed and is waiting for you/);
        for (const n of [1, 2, 3, 4]) assert.match(await plotLine(page, n), new RegExp(`^Plot ${n}: .*, in bloom, ready to harvest`));
        assert.doesNotMatch(scr.toLowerCase(), /\b(die|died|dies|dead|wither|withered|wilt|wilted|rot|rotten|failed)\b/);
        await H.tap(page, 'Harvest plot 1');
        const st = await statusOf(page);
        assert.match(st, /^You harvested a moon lily from plot 1 and set it at the shrine\./);
        assert.match(st, /A new seed is in your pouch: kitsune lantern\. Tap Seed kitsune lantern to choose it\./);
        assert.match(await H.screen(page), /\[tap\] Seed kitsune lantern/);
        assert.equal(await plotLine(page, 1), 'Plot 1: empty, soil dry');
        await context.close();
    });

    test('reloading within a visit keeps the arrival summary; a later visit counts again', async () => {
        const { context, page } = await open('moon-garden.html', { time: G0 });
        await setTime(page, new Date(G0.getTime() + DAY));
        await reload(page);
        const first = await page.textContent('#since');
        await H.tap(page, 'Water plot 1');
        await setTime(page, new Date(G0.getTime() + DAY + 5 * 60e3));
        await reload(page);
        assert.equal(await page.textContent('#since'), first);
        assert.match(await H.screen(page), /visit 2/);
        await setTime(page, new Date(G0.getTime() + DAY + 3 * 3600e3));
        await reload(page);
        const scr = await H.screen(page);
        assert.match(scr, /visit 3/);
        assert.match(scr, /3 hours passed .* No night has passed, so nothing grew yet/);
        await context.close();
    });

    test('visitors come and go, keepsakes reach the shelf, all seeds unlock: still tidy and above the fold', async () => {
        const { context, page, consoleErrors } = await open('moon-garden.html', { time: G0, viewport: 'narrow' });
        // Tend the garden daily for 40 days, harvesting whatever blooms.
        let keepsakesSeen = false;
        for (let d = 1; d <= 40; d++) {
            await setTime(page, new Date(G0.getTime() + d * DAY));
            await reload(page);
            for (let n = 1; n <= 6; n++) {
                const scr = await H.screen(page);
                if (scr.includes(`[tap] Harvest plot ${n}`)) await H.tap(page, `Harvest plot ${n}`);
                const s2 = await H.screen(page);
                const plantBtn = s2.split('\n').find((l) => l.startsWith('[tap] Plant ') && l.endsWith(` in plot ${n}`));
                if (plantBtn) await H.tap(page, plantBtn.slice(6));
                const s3 = await H.screen(page);
                if (s3.includes(`[tap] Water plot ${n}`) && /soil dry/.test((await plotLine(page, n)) || '')) await H.tap(page, `Water plot ${n}`);
            }
            const greet = (await H.screen(page)).split('\n').find((l) => l.startsWith('[tap] Greet the '));
            if (greet) await H.tap(page, greet.slice(6));
            await hygiene(page, `day ${d}`);
            if (/left .* on the shelf|left (a|an) /.test(await page.textContent('#since'))) keepsakesSeen = true;
        }
        const scr = await H.screen(page);
        for (const s of ['moon lily', 'firefly fern', 'kitsune lantern', 'bellflower', 'tea bush', 'silver grass']) assert.ok(scr.includes(`[tap] Seed ${s}`), `seed ${s} unlocked`);
        assert.ok(keepsakesSeen, 'some visitor left a keepsake within 40 days');
        await H.tap(page, 'Look at the shelf');
        assert.match(await H.screen(page), /The keepsake shelf holds \d+ keepsakes?:/);
        assert.deepEqual(consoleErrors, []);
        await context.close();
    });

    for (const viewport of ['phone', 'narrow']) {
        test(`a plant can be dug up to make room, put back the same day, and never from a bloom (${viewport})`, async () => {
            // Mu, 11/03: "I accidentally planted all of the same seed at first then I saw the other one".
            const { context, page, consoleErrors } = await open('moon-garden.html', { time: G0, viewport });
            const before1 = await plotLine(page, 1);
            await H.tap(page, 'Plant moon lily in plot 3');
            assert.match(await plotLine(page, 3), /^Plot 3: moon lily, just planted/);
            await hygiene(page, 'planted plot 3');
            await H.tap(page, 'Dig up plot 3');
            assert.match(await statusOf(page), /dug up the moon lily in plot 3 and tucked it back in your seed pouch/);
            assert.equal(await plotLine(page, 3), 'Plot 3: empty, soil dry');
            let scr = await H.screen(page);
            assert.ok(scr.includes('[tap] Put the moon lily back in plot 3'), 'put-back offered');
            await hygiene(page, 'after digging');
            // Choose the other seed and plant it instead; the put-back goes away.
            await H.tap(page, 'Seed firefly fern');
            await H.tap(page, 'Plant firefly fern in plot 3');
            assert.match(await plotLine(page, 3), /^Plot 3: firefly fern, just planted/);
            scr = await H.screen(page);
            assert.ok(!scr.includes('Put the moon lily back in plot 3'), 'put-back gone once replanted');
            // Put-back restores exactly what was there.
            await H.tap(page, 'Dig up plot 1');
            await H.tap(page, 'Put the moon lily back in plot 1');
            assert.equal(await plotLine(page, 1), before1);
            assert.match(await statusOf(page), /put the moon lily back in plot 1, just as it was: sprouting/);
            // The put-back lasts only the day it was dug.
            await H.tap(page, 'Dig up plot 1');
            await setTime(page, new Date(G0.getTime() + DAY));
            await reload(page);
            scr = await H.screen(page);
            assert.ok(!scr.includes('Put the moon lily back in plot 1'), 'put-back expires overnight');
            // A bloom offers Harvest, never Dig up.
            await H.tap(page, 'Plant firefly fern in plot 1');
            await setTime(page, new Date(G0.getTime() + 12 * DAY));
            await reload(page);
            assert.match(await plotLine(page, 1), /in bloom, ready to harvest/);
            scr = await H.screen(page);
            assert.ok(scr.includes('[tap] Harvest plot 1'));
            assert.ok(!scr.includes('Dig up plot 1'), 'no dig on a bloom');
            assert.ok(!/\b(died|dead|wither|wilt|rot|failed)\b/i.test(scr));
            await hygiene(page, 'bloom day');
            assert.deepEqual(consoleErrors, []);
            await context.close();
        });
    }

    test('plays offline once loaded', async () => {
        const { context, page, consoleErrors } = await open('moon-garden.html', { time: G0 });
        await context.setOffline(true);
        await H.tap(page, 'Water plot 1');
        await H.tap(page, 'Read journal');
        assert.match(await H.screen(page), /Journal, newest first/);
        assert.deepEqual(consoleErrors, []);
        await context.close();
    });
});
