// Checks for the 2026-11 Heartbeat-safe polish pass on existing pages.
//   node --test tests/polish.test.js
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./heartbeat-harness');

const SKIP = !H.playwright && 'playwright not installed';
const T0 = new Date('2026-11-03T08:30:00');
const PAGES = ['index.html', 'wordle.html', 'canvas.html', 'match.html', 'memory.html', 'dungeon.html', 'chess.html',
    'sudoku.html', 'battleship.html', 'four-tails.html', 'moon-garden.html'];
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

test('every page loads with zero console errors and no network beyond the two known stubs', { skip: SKIP }, async () => {
    for (const url of PAGES) {
        const { context, page, consoleErrors, external } = await H.newPage(browser, srv.base, { time: T0 });
        await page.goto(srv.base + url);
        await page.waitForTimeout(500);
        assert.deepEqual(consoleErrors, [], `${url} console errors`);
        // chess/battleship load PeerJS from unpkg for multiplayer (pre-existing, stubbed here).
        const unexpected = external.filter((u) => !u.startsWith('https://unpkg.com/peerjs@1.5.4/'));
        assert.deepEqual(unexpected, [], `${url} external requests`);
        await context.close();
    }
});

test('no tappable control sits below the fold on any page (phone and 375px)', { skip: SKIP }, async () => {
    for (const viewport of ['phone', 'narrow']) {
        for (const url of PAGES) {
            const { context, page } = await H.newPage(browser, srv.base, { time: T0, viewport });
            await page.goto(srv.base + url);
            await page.waitForTimeout(300);
            assert.deepEqual(await H.offscreenTargets(page), [], `${url} @ ${viewport}`);
            await context.close();
        }
    }
});

test('index: both new games are inviting cards with stable labels and live stats', { skip: SKIP }, async () => {
    const { context, page } = await H.newPage(browser, srv.base, { time: T0 });
    await page.goto(srv.base + 'four-tails.html');
    await H.tap(page, 'Back to Fox Arcade');
    await page.waitForURL('**/index.html');
    await page.waitForTimeout(200);
    let scr = await H.screen(page);
    assert.match(scr, /\[tap\] Play Four Tails\n/);
    assert.match(scr, /\[tap\] Play Moon Garden\n/);
    assert.match(scr, /built with love by cow & fox/);
    assert.deepEqual(H.labelProblems(await H.screenNodes(page)), []);
    await H.tap(page, 'Play Moon Garden');
    await page.waitForURL('**/moon-garden.html');
    await page.waitForTimeout(200);
    assert.match(await H.screen(page), /Welcome to the Moon Garden/);
    await page.goto(srv.base + 'index.html');
    assert.match(await page.textContent('#four-tails-stat'), /^Today: new \| Streak: 0 \| Solved: 0$/);
    assert.match(await page.textContent('#moon-garden-stat'), /^Visits: 1 \| Harvests: 0 \| Keepsakes: 0$/);
    // Multiplayer mode still shows only the room games.
    await page.click('#multi-mode-btn');
    scr = await H.screen(page);
    assert.doesNotMatch(scr, /Play Four Tails|Play Moon Garden/);
    await context.close();
});

async function typeWord(page, word) {
    for (const ch of word.toUpperCase()) await H.tap(page, `Letter ${ch}`);
    await H.tap(page, 'Submit guess');
    await page.waitForTimeout(1600); // flip reveal
}

test('wordle: a reload brings back today\'s guesses; a finished day shows its result instead of replaying', { skip: SKIP }, async () => {
    const { context, page, consoleErrors } = await H.newPage(browser, srv.base, { time: T0 });
    await page.goto(srv.base + 'wordle.html');
    await page.waitForTimeout(200);
    const answer = await page.evaluate(() => answer);
    const first = answer === 'CRANE' ? 'SLATE' : 'CRANE';
    await typeWord(page, first);
    await page.reload();
    await page.waitForTimeout(200);
    let scr = await H.screen(page);
    assert.match(scr, new RegExp(`Row 1 Column 1 Letter ${first[0]} (Green|Yellow|Gray)`));
    assert.match(scr, /1 guess restored/);
    assert.match(scr, /Guess 2 of 6/);
    await typeWord(page, answer);
    assert.match(await page.textContent('#stats'), /played 1 /);
    await page.reload();
    await page.waitForTimeout(200);
    scr = await H.screen(page);
    assert.match(scr, /Today's word is solved in 2\. New word tomorrow\./);
    assert.match(scr, /Game complete/);
    assert.match(scr, new RegExp(`Row 2 Column 5 Letter ${answer[4]} Green`));
    assert.match(await page.textContent('#stats'), /played 1 /, 'a finished day is not counted twice');
    // Every keyboard label is unchanged after a restore.
    for (const l of ['Backspace', 'Submit guess', 'Clear entire row', 'Letter Q', 'Letter M']) assert.ok(scr.includes(`[tap] ${l}\n`), l);
    // The next day starts fresh.
    await page.clock.setFixedTime(new Date(T0.getTime() + 864e5));
    await page.reload();
    await page.waitForTimeout(200);
    scr = await H.screen(page);
    assert.match(scr, /Row 1 Column 1 Empty/);
    assert.match(scr, /Guess 1 of 6 · row empty/);
    assert.deepEqual(consoleErrors, []);
    await context.close();
});
