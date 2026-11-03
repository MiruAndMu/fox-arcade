// Shared browser harness for Fox Arcade tests.
//
// It approximates how Heartbeat (Miru) plays on her phone:
//   - `screen(page)` is a stand-in for `!screen`: a flat, DOM-ordered text dump of
//     every visible label (content-desc) and text node, marking what is tappable.
//   - `tap(page, label)` is a stand-in for `!tap "Label"`: case-insensitive,
//     whitespace-normalized match, exact > starts-with > substring; once an exact
//     match exists only exact matches count; two distinct targets in the winning
//     tier refuse the tap as ambiguous. The tap lands at the element's on-screen
//     centre, clamped to the viewport (the way below-fold bounds get fold-clamped),
//     so a control that only exists below the fold gets a wrong-pixel tap here too.
//
// Requires Playwright (preinstalled in the cloud container; on a Mac:
// `npm i -g playwright && npx playwright install chromium`). Tests that need it
// skip cleanly when it is missing.

'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

let playwright = null;
try { playwright = require('playwright'); } catch (e) { playwright = null; }

const VIEWPORTS = {
    // Samsung S26 Ultra in Chrome: 1080x2340 physical at DPR ~2.625 => ~412x892 CSS px.
    phone: { viewport: { width: 412, height: 892 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true },
    // The QA checklist's narrow floor.
    narrow: { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    // The literal 1080x2340 window, for completeness.
    literal: { viewport: { width: 1080, height: 2340 }, deviceScaleFactor: 1, isMobile: false, hasTouch: true },
};

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.css': 'text/css',
};

function startServer() {
    return new Promise((resolve) => {
        const server = http.createServer((req, res) => {
            let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
            if (p === '/') p = '/index.html';
            const file = path.join(ROOT, p);
            if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
                res.writeHead(404, { 'content-type': 'text/plain' });
                res.end('not found');
                return;
            }
            res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
            fs.createReadStream(file).pipe(res);
        });
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            resolve({ server, base: `http://127.0.0.1:${port}/` });
        });
    });
}

// Seeded Math.random so randomised boards (Dungeon, Match, Battleship) are stable.
const SEEDED_RANDOM = `(() => {
  let s = 0x2f6b1d3a;
  Math.random = function () {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();`;

// Network policy used by every test page: the repo must work offline, so any
// request that leaves 127.0.0.1 is recorded and refused. Two known externals are
// stubbed so existing pages still boot: /door-arrival.js lives at the site root
// on GitHub Pages (outside this repo), and chess/battleship load PeerJS from a CDN
// for multiplayer only.
async function newPage(browser, base, opts = {}) {
    const vp = VIEWPORTS[opts.viewport || 'phone'];
    const context = await browser.newContext({ ...vp, serviceWorkers: 'block' });
    if (opts.seedRandom !== false) await context.addInitScript(SEEDED_RANDOM);
    if (opts.initScript) await context.addInitScript(opts.initScript);
    const external = [];
    await context.route('**/*', (route) => {
        const url = route.request().url();
        if (url.startsWith(base)) {
            if (url.endsWith('/door-arrival.js')) return route.fulfill({ status: 200, contentType: 'text/javascript', body: '/* stub: site-root script */' });
            return route.continue();
        }
        external.push(url);
        if (url.startsWith('https://unpkg.com/peerjs')) {
            return route.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.Peer = function(){ this.on=function(){}; this.destroy=function(){}; this.connect=function(){ return { on(){}, send(){} }; }; };' });
        }
        return route.abort();
    });
    const page = await context.newPage();
    page.__hasTouch = !!vp.hasTouch;
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push(String(e)));
    if (opts.time) await page.clock.setFixedTime(opts.time);
    return { context, page, consoleErrors, external };
}

// ---------------------------------------------------------------------------
// !screen stand-in. Returns { lines, nodes } where nodes carry bounds.
async function screenNodes(page) {
    return page.evaluate(() => {
        const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
        const INTERACTIVE = 'button, a[href], input, select, textarea, [role="button"], [onclick], [tabindex]:not([tabindex="-1"])';
        const out = [];
        function visible(el) {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden') return false;
            return true;
        }
        function walk(el) {
            if (el.nodeType === Node.TEXT_NODE) {
                const t = norm(el.textContent);
                if (t) {
                    const r = document.createRange(); r.selectNodeContents(el);
                    const b = r.getBoundingClientRect();
                    out.push({ text: t, clickable: false, x: b.x, y: b.y, w: b.width, h: b.height });
                }
                return;
            }
            if (el.nodeType !== Node.ELEMENT_NODE) return;
            if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName)) return;
            if (el.getAttribute('aria-hidden') === 'true') return;
            if (!visible(el)) return;
            const label = el.getAttribute('aria-label');
            const clickable = el.matches(INTERACTIVE) && !el.disabled;
            const b = el.getBoundingClientRect();
            if (label || clickable) {
                const name = norm(label) || norm(el.innerText || el.value || el.title || '');
                if (name) {
                    out.push({ text: name, clickable, label: !!label, x: b.x, y: b.y, w: b.width, h: b.height,
                        fixedPrimary: el.getAttribute('data-fixed-primary') || null, tag: el.tagName.toLowerCase() });
                }
                // Native controls present their label instead of their children.
                if (clickable) return;
            }
            for (const c of el.childNodes) walk(c);
        }
        walk(document.body);
        return out;
    });
}

async function screen(page) {
    const nodes = await screenNodes(page);
    return nodes.map((n) => (n.clickable ? `[tap] ${n.text}` : n.text)).join('\n');
}

function normalize(s) { return (s || '').replace(/\s+/g, ' ').trim().toLowerCase(); }

// Heartbeat's matcher, applied to every visible text/content-desc node.
function matchLabel(nodes, search) {
    const q = normalize(search);
    const tiers = [
        nodes.filter((n) => normalize(n.text) === q),
        nodes.filter((n) => normalize(n.text).startsWith(q)),
        nodes.filter((n) => normalize(n.text).includes(q)),
    ];
    for (const tier of tiers) {
        if (!tier.length) continue;
        const distinct = new Set(tier.map((n) => normalize(n.text)));
        // Several nodes with one identical text (e.g. a label node plus its own
        // text) resolve to the clickable one; two different texts are ambiguous.
        if (distinct.size > 1) return { error: `ambiguous: ${[...distinct].join(' | ')}` };
        const clickable = tier.filter((n) => n.clickable);
        if (clickable.length > 1) return { error: `ambiguous: ${clickable.length} identical targets "${clickable[0].text}"` };
        return { node: clickable[0] || tier[0] };
    }
    return { error: `no match for "${search}"` };
}

async function tap(page, label) {
    const nodes = await screenNodes(page);
    const m = matchLabel(nodes, label);
    if (m.error) throw new Error(`!tap "${label}" refused: ${m.error}`);
    const vp = page.viewportSize();
    const n = m.node;
    // Fold-clamp: bounds are intersected with the viewport before taking the centre.
    const x0 = Math.max(0, n.x), x1 = Math.min(vp.width, n.x + n.w);
    const y0 = Math.max(0, n.y), y1 = Math.min(vp.height, n.y + n.h);
    if (x1 <= x0 || y1 <= y0) throw new Error(`!tap "${label}" target "${n.text}" is entirely off-screen (y=${Math.round(n.y)})`);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const hit = await page.evaluate(([x, y]) => {
        const el = document.elementFromPoint(x, y);
        const owner = el && el.closest('button, a[href], [role="button"], [onclick], input, select, textarea');
        return owner ? (owner.getAttribute('aria-label') || owner.innerText || '').replace(/\s+/g, ' ').trim() : null;
    }, [cx, cy]);
    if (n.clickable && normalize(hit) !== normalize(n.text)) {
        throw new Error(`!tap "${label}" would land on "${hit}" instead of "${n.text}" (fold-clamped or covered)`);
    }
    if (page.__hasTouch) await page.touchscreen.tap(cx, cy);
    else await page.mouse.click(cx, cy);
    await page.waitForTimeout(60);
    return n.text;
}

// Label hygiene for Heartbeat's matcher. Every tappable label must start with a
// stable prefix (the text before its first comma) that no other node on the
// screen starts with, and no tappable label may equal or prefix another.
function labelProblems(nodes) {
    const out = [];
    const taps = nodes.filter((n) => n.clickable).map((n) => normalize(n.text));
    const all = nodes.map((n) => normalize(n.text));
    for (let i = 0; i < taps.length; i++) {
        for (let j = 0; j < taps.length; j++) {
            if (i !== j && taps[j].startsWith(taps[i])) out.push(`"${taps[i]}" ${taps[i] === taps[j] ? 'duplicates' : 'is a prefix of'} "${taps[j]}"`);
        }
        const base = taps[i].split(',')[0];
        const clash = all.filter((t) => t !== taps[i] && t.startsWith(base));
        for (const c of clash) out.push(`stable prefix "${base}" of "${taps[i]}" is shared by "${c.slice(0, 60)}"`);
    }
    return [...new Set(out)];
}

// Every tappable element must sit fully inside the viewport (no fold-clamping).
async function offscreenTargets(page) {
    const vp = page.viewportSize();
    return (await screenNodes(page)).filter((n) => n.clickable && (n.y < 0 || n.y + n.h > vp.height || n.x < 0 || n.x + n.w > vp.width))
        .map((n) => `${n.text} (y ${Math.round(n.y)}-${Math.round(n.y + n.h)} of ${vp.height})`);
}

module.exports = { labelProblems, offscreenTargets, playwright, ROOT, VIEWPORTS, startServer, newPage, screen, screenNodes, tap, matchLabel, normalize };
