/*
 * Keyboard and screen reader test of linked nodes, in a real browser: node tests/links.mjs [out-dir]
 * Needs the library built (npm run build), playwright-core and a Chromium (CHROMIUM, default /usr/bin/chromium).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const find = () => { for (const p of ['playwright-core', process.env.PLAYWRIGHT_CORE]) { try { return require(p); } catch { /* try next */ } } throw new Error('playwright-core not found (set PLAYWRIGHT_CORE)'); };
const { chromium } = find();
const root = fileURLToPath(new URL('../../', import.meta.url));
const out = path.resolve(process.argv[2] ?? fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'cseen-links-')));
fs.mkdirSync(out, { recursive: true });
const lib = await import(pathToFileURL(path.join(root, 'dist', 'all.js')).href);
const css = fs.readFileSync(path.join(root, 'dist', 'cseen.css'), 'utf8');

/** the scene of the test: three nodes, two of them links, and a node that moves so the picture redraws */
const build = () => {
  const s = new lib.Scene({ view: 'front', size: [420, 200], title: 'Build steps' });
  const d = s.add(lib.diagram({ direction: 'right' }));
  d.node('a', 'compile', { href: '#went-a' });
  d.node('b', 'test', { shape: 'diamond', href: '#went-b' });
  d.node('c', 'ship');
  d.edge('a', 'b'); d.edge('b', 'c');
  return { s, d };
};
const { s: still } = build();
const page = (inner, script = '') => `<!doctype html><meta charset=utf-8><style>${css}body{font:16px sans-serif;margin:16px;--cn-ink:#222;--cn-bg:#fbfaf6;--cn-accent:#c8452d;background:#fbfaf6}.fig{width:420px}</style>
<button id=before>before</button>
<div class=fig id=fig>${inner}</div>
<div class=fig id=plain>${(() => { const p = new lib.Scene({ view: 'front', size: [200, 80], title: 'No links' }); p.add(lib.diagram().node('x', 'plain') && lib.box()); return p.svg(); })()}</div>
<button id=after>after</button>${script}`;

const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/static') { r.writeHead(200, { 'content-type': 'text/html' }); r.end(page(still.svg())); return; }
  if (u === '/mounted') {
    r.writeHead(200, { 'content-type': 'text/html' });
    r.end(page('', `<script type=module>
      import { Scene, diagram, mount, Timeline, tween } from '/dist/all.js';
      const s = new Scene({ view: 'front', size: [420, 200], title: 'Build steps' });
      const d = s.add(diagram({ direction: 'right' }));
      d.node('a', 'compile', { href: '#went-a' }); d.node('b', 'test', { shape: 'diamond', href: '#went-b' }); d.node('c', 'ship');
      d.edge('a', 'b'); d.edge('b', 'c');
      const tl = new Timeline().play(tween(d.nodes.get('c'), { pos: [0.4, 0, -0.4] }, { duration: 0.4 }));
      window.player = mount(document.getElementById('fig'), s, { timeline: tl, autoplay: false, loop: false });
      window.go = () => { window.player.play(); };
      window.ready = true;
    </script>`));
    return;
  }
  if (u === '/takeover') {
    r.writeHead(200, { 'content-type': 'text/html' });
    r.end(page(still.svg(), `<script type=module>
      import { Scene, diagram, mount } from '/dist/all.js';
      window.takeover = () => {
        const s = new Scene({ view: 'front', size: [420, 200], title: 'Build steps' });
        const d = s.add(diagram({ direction: 'right' }));
        d.node('a', 'compile', { href: '#went-a' }); d.node('b', 'test', { shape: 'diamond', href: '#went-b' }); d.node('c', 'ship');
        d.edge('a', 'b'); d.edge('b', 'c');
        mount(document.getElementById('fig'), s, { autoplay: false });
      };
      window.ready = true;
    </script>`));
    return;
  }
  if (u.startsWith('/dist/')) { fs.readFile(path.join(root, u), (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': 'text/javascript' }); r.end(d); } }); return; }
  r.writeHead(404); r.end();
}).listen(0);
const base = `http://127.0.0.1:${srv.address().port}`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined) });
const failures = [];
let checks = 0;
const ok = (c, m) => { checks++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) failures.push(m); };
const active = (pg) => pg.evaluate(() => { const a = document.activeElement; return a ? { tag: a.tagName.toLowerCase(), id: a.id, cls: a.getAttribute('class'), name: a.getAttribute('aria-label'), href: a.getAttribute('href') } : null; });

for (const mode of ['static', 'mounted']) {
  const pg = await browser.newPage({ viewport: { width: 520, height: 420 } });
  const errors = [];
  pg.on('pageerror', (e) => errors.push(String(e)));
  await pg.goto(`${base}/${mode}`);
  if (mode === 'mounted') await pg.waitForFunction('window.ready');
  const sel = '#fig svg.cseen';

  // what a screen reader gets: a named group with two links, not an image that hides them
  const tree = await pg.locator(sel).ariaSnapshot();
  ok(/link "compile"/.test(tree) && /link "test"/.test(tree), `${mode}: the accessibility tree has both links by name`);
  ok(!/link "ship"/.test(tree), `${mode}: a node without href is not a link`);
  ok((tree.match(/- link /g) ?? []).length === 2, `${mode}: two links for two linked nodes, not one per drawn piece`);
  ok(/Build steps/.test(tree), `${mode}: the picture keeps its name`);
  ok(!/- img/.test(tree), `${mode}: the picture is not an image that hides its links`);
  const plain = await pg.locator('#plain svg').ariaSnapshot().catch(() => '');
  ok((await pg.locator('#plain svg').getAttribute('role')) === 'img', `${mode}: a picture without links keeps role="img"`);

  // Tab order: before, link 1, link 2, after. One stop per linked node.
  await pg.locator('#before').focus();
  const stops = [];
  for (let i = 0; i < 4; i++) { await pg.keyboard.press('Tab'); stops.push(await active(pg)); }
  ok(stops[0].name === 'compile' && stops[1].name === 'test', `${mode}: Tab visits compile then test`);
  ok(stops[2].id === 'after', `${mode}: the third Tab leaves the picture, so each node is exactly one stop (${stops.map((x) => x.name ?? x.id).join(', ')})`);
  await pg.keyboard.press('Shift+Tab'); await pg.keyboard.press('Shift+Tab');
  ok((await active(pg)).name === 'test', `${mode}: Shift+Tab goes back`);

  // a visible focus outline
  await pg.locator('#before').focus(); await pg.keyboard.press('Tab');
  const outline = await pg.evaluate(() => { const a = document.activeElement; const p = a.querySelector('.cn-hit'); const cs = getComputedStyle(p); return { stroke: cs.stroke, width: cs.strokeWidth, focusVisible: a.matches(':focus-visible') }; });
  ok(outline.focusVisible && outline.stroke !== 'none' && parseFloat(outline.width) >= 2, `${mode}: focus shows an outline (${outline.stroke}, ${outline.width})`);
  await pg.locator(sel).screenshot({ path: path.join(out, `focus-${mode}.png`) });
  await pg.locator('#before').focus();
  await pg.locator(sel).screenshot({ path: path.join(out, `nofocus-${mode}.png`) });

  // Enter follows the link; so does a click
  await pg.locator('#before').focus(); await pg.keyboard.press('Tab'); await pg.keyboard.press('Enter');
  ok((await pg.evaluate(() => location.hash)) === '#went-a', `${mode}: Enter follows the link`);
  await pg.locator('#before').focus(); await pg.keyboard.press('Tab'); await pg.keyboard.press('Tab'); await pg.keyboard.press('Enter');
  ok((await pg.evaluate(() => location.hash)) === '#went-b', `${mode}: Enter on the second follows the second`);
  const box = await pg.locator('#fig a.cn-link').first().locator('path').boundingBox();
  await pg.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  ok((await pg.evaluate(() => location.hash)) === '#went-a', `${mode}: a click on the node follows the link`);

  if (mode === 'mounted') {
    // the picture redraws while a link has focus: the focus stays on the very same element
    await pg.locator('#before').focus(); await pg.keyboard.press('Tab'); await pg.keyboard.press('Tab');
    await pg.evaluate(() => { window.focused = document.activeElement; });
    const before = await pg.evaluate(() => document.querySelector('#fig svg').innerHTML.length);
    await pg.evaluate('window.go()');
    await pg.waitForFunction('!window.player.playing', null, { timeout: 5000 });
    const same = await pg.evaluate(() => document.activeElement === window.focused && document.body.contains(window.focused));
    ok(same, 'mounted: focus stays on the same link while the picture redraws');
    ok((await active(pg)).name === 'test', 'mounted: and it is still the one the reader was on');
    ok(await pg.evaluate(() => window.player.time > 0.3), 'mounted: the animation really played');
    await pg.keyboard.press('Enter');
    ok((await pg.evaluate(() => location.hash)) === '#went-b', 'mounted: Enter still works after the redraw');
    ok((await pg.locator('#fig a.cn-link').count()) === 2, 'mounted: still two links after the redraw');
    // seeking back and forth keeps them too
    await pg.evaluate('window.player.seek(0); window.player.seek(0.4)');
    ok((await pg.locator('#fig a.cn-link').count()) === 2 && (await pg.evaluate(() => document.activeElement === window.focused)), 'mounted: seeking keeps the links and the focus');
  }
  ok(errors.length === 0, `${mode}: no page errors ${errors.join(' | ')}`);
  await pg.close();
}

// a server-rendered picture that is then mounted: the reader's focus survives the takeover
{
  const pg = await browser.newPage({ viewport: { width: 520, height: 420 } });
  await pg.goto(`${base}/takeover`);
  await pg.waitForFunction('window.ready');
  await pg.locator('#before').focus(); await pg.keyboard.press('Tab'); await pg.keyboard.press('Tab');
  ok((await active(pg)).name === 'test', 'takeover: focus is on a link of the server-rendered picture');
  await pg.evaluate('window.takeover()');
  const a = await active(pg);
  ok(a.name === 'test' && a.tag === 'a', `takeover: after mount the focus is on the same link, rebuilt (${a.name})`);
  ok((await pg.locator('#fig a.cn-link').count()) === 2, 'takeover: still two links');
  await pg.keyboard.press('Enter');
  ok((await pg.evaluate(() => location.hash)) === '#went-b', 'takeover: Enter works on the rebuilt link');
  await pg.close();
}

await browser.close();
srv.close();
console.log(`${checks} checks, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
