// Label snapshot: Heartbeat memorises labels, so polish must never remove or
// rename one. This test loads every page (deterministic clock + RNG, offline),
// records every interactive element's accessible name, every aria-label, and the
// data-fixed-primary set, and compares with tests/label-baseline.json.
//
//   Record a baseline:  UPDATE_LABEL_BASELINE=1 node --test tests/label-snapshot.test.js
//   Check:              node --test tests/label-snapshot.test.js
//
// A baseline label passes if it still exists exactly, or if tests/label-changes.json
// lists it with a detail-added replacement (the original text, then a separator,
// then the added detail) and a written reason. Nothing else may change.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const H = require('./heartbeat-harness');

const BASELINE = path.join(__dirname, 'label-baseline.json');
const CHANGES = path.join(__dirname, 'label-changes.json');
const UPDATE = process.env.UPDATE_LABEL_BASELINE === '1';
const FIXED_TIME = new Date('2026-11-03T09:00:00');

// Every page Heartbeat can reach, in the states she meets them in.
const STATES = [
    { id: 'index', url: 'index.html' },
    { id: 'index-multiplayer', url: 'index.html', act: async (p) => p.click('#multi-mode-btn') },
    { id: 'wordle', url: 'wordle.html' },
    { id: 'canvas', url: 'canvas.html' },
    { id: 'match', url: 'match.html' },
    { id: 'memory-redirect', url: 'memory.html' },
    { id: 'dungeon', url: 'dungeon.html' },
    { id: 'chess', url: 'chess.html' },
    { id: 'chess-multiplayer', url: 'chess.html?mode=multi' },
    { id: 'sudoku', url: 'sudoku.html' },
    { id: 'battleship', url: 'battleship.html' },
    { id: 'battleship-multiplayer', url: 'battleship.html?mode=multi' },
];
// New pages are added to the baseline (as their own entries) once they exist, so
// future polish is held to the same rule.
const NEW_STATES = [
    { id: 'four-tails', url: 'four-tails.html' },
    { id: 'moon-garden', url: 'moon-garden.html' },
];
const VIEWPORTS = ['phone', 'narrow'];

async function record(browser, base, state, viewport) {
    const { context, page } = await H.newPage(browser, base, { viewport, time: FIXED_TIME });
    await page.goto(base + state.url, { waitUntil: 'load' });
    await page.waitForTimeout(400);
    if (state.act) { await state.act(page); await page.waitForTimeout(200); }
    const nodes = await H.screenNodes(page);
    const fixed = await page.evaluate(() =>
        [...document.querySelectorAll('[data-fixed-primary]')].map((e) => e.getAttribute('data-fixed-primary')));
    await context.close();
    const uniq = (a) => [...new Set(a)].sort();
    return {
        interactive: uniq(nodes.filter((n) => n.clickable).map((n) => n.text)),
        labeled: uniq(nodes.filter((n) => n.label).map((n) => n.text)),
        fixedPrimary: uniq(fixed),
    };
}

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

test('label-changes.json entries only ever ADD detail after the original text', { skip: !fs.existsSync(CHANGES) }, () => {
    const changes = JSON.parse(fs.readFileSync(CHANGES, 'utf8')).changes || [];
    for (const c of changes) {
        assert.ok(c.reason && c.reason.length > 10, `change for "${c.from}" needs a written reason`);
        assert.ok(c.to.startsWith(c.from) && c.to.length > c.from.length, `"${c.to}" must start with "${c.from}"`);
        assert.match(c.to.slice(c.from.length, c.from.length + 1), /[,;:(\s—-]/, `detail for "${c.from}" must follow a separator`);
    }
});

test('every baseline label still exists (exactly, or with detail added after it)', { skip: !H.playwright && 'playwright not installed' }, async () => {
    const existing = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : { states: {} };
    const changes = fs.existsSync(CHANGES) ? (JSON.parse(fs.readFileSync(CHANGES, 'utf8')).changes || []) : [];
    const states = [...STATES, ...NEW_STATES.filter((s) => fs.existsSync(path.join(H.ROOT, s.url.split('?')[0])))];
    const current = {};
    for (const s of states) for (const v of VIEWPORTS) current[`${s.id}@${v}`] = await record(browser, srv.base, s, v);

    if (UPDATE) {
        // Only add states that are not in the baseline yet; never overwrite history.
        const out = { note: existing.note || 'Recorded before the 2026-11 polish pass. Every label here must survive.', recorded: existing.recorded || {}, states: existing.states || {} };
        for (const [k, v] of Object.entries(current)) {
            if (!out.states[k]) { out.states[k] = v; out.recorded[k] = new Date().toISOString().slice(0, 10); }
        }
        fs.writeFileSync(BASELINE, JSON.stringify(out, null, 2) + '\n');
        return;
    }

    const problems = [];
    for (const [key, base] of Object.entries(existing.states)) {
        const now = current[key];
        if (!now) { problems.push(`${key}: state no longer recorded`); continue; }
        const page = key.split('@')[0];
        for (const kind of ['interactive', 'labeled']) {
            const have = new Set(now[kind]);
            for (const label of base[kind]) {
                if (have.has(label)) continue;
                const ch = changes.find((c) => c.from === label && (!c.page || c.page === page));
                if (ch && have.has(ch.to)) continue;
                problems.push(`${key} ${kind}: missing "${label}"${ch ? ` (expected change to "${ch.to}")` : ''}`);
            }
        }
        const fixed = new Set(now.fixedPrimary);
        for (const f of base.fixedPrimary) if (!fixed.has(f)) problems.push(`${key}: data-fixed-primary "${f}" removed`);
    }
    assert.deepEqual(problems, [], problems.join('\n'));
});
