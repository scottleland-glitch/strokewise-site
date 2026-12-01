/* v289 Round › Every shot on a phone: compact – small type, tight rows, only a little sideways scroll.
 *   node dev/coach-test/shots-fit.js <outDir>   (phone size 390x844) */
const { chromium } = require('playwright-core'); const { spawn } = require('child_process'); const fs = require('fs'), path = require('path');
const F = require('./fakefirebase'), SEED = require('./seed'); const ROOT = path.join(__dirname, '..', '..');
const OUT = process.argv[2] || '/tmp/shots', W = 390, Hh = 844; const assert = require('assert'); fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const srv = await F.start(18815), web = spawn('python3', ['-m', 'http.server', '18816', '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 700));
  const S = await SEED.load('http://127.0.0.1:18815', Date.now()); const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const mob = W < 600 && !process.env.DESK, ctx = await b.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: mob ? 2 : 1, isMobile: mob, hasTouch: mob, reducedMotion: 'reduce' }), page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message, (e.stack || '').split('\n').slice(0, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|fonts\./.test(m.text())) console.log('CONSOLE', m.text().slice(0, 300)); });
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
  const proxy = (map) => async (route) => { const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS }); const u = new URL(req.url());
    const r = await fetch('http://127.0.0.1:18815' + map(u), { method: req.method(), headers: { 'content-type': req.headers()['content-type'] || 'application/json' }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() });
    route.fulfill({ status: r.status, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: await r.text() }); };
  await page.route('https://identitytoolkit.googleapis.com/v1/**', proxy((u) => '/auth' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://securetoken.googleapis.com/v1/**', proxy((u) => '/token' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://pin-high-live-default-rtdb.firebaseio.com/**', proxy((u) => '/db' + u.pathname + u.search));
  await page.goto('http://127.0.0.1:18816/coach/'); await page.waitForSelector('#loginform'); await page.fill('#em', S.coach.email); await page.fill('#pw', S.coach.pw); await page.click('#loginform button[type=submit]');
  await page.waitForSelector('.cards .acard, .tbl .tr', { timeout: 15000 }); await page.waitForTimeout(500);
  const uid = S.athletes[0].uid; let errs = 0; page.on('pageerror', () => errs++);
  await page.evaluate((h) => { location.hash = h; }, '#/a/' + encodeURIComponent(uid) + '/rounds'); await page.waitForSelector('tr.clk a'); await page.click('tr.clk a');
  await page.waitForSelector('table.shots'); await page.$eval('table.shots', (e) => e.scrollIntoView()); await page.waitForTimeout(300);
  const m = await page.evaluate(() => { const t = document.querySelector('table.shots'), w = t.parentElement, rows = t.querySelectorAll('tbody tr');
    return { table: Math.round(t.getBoundingClientRect().width), wrap: w.clientWidth, extra: w.scrollWidth - w.clientWidth, height: Math.round(t.getBoundingClientRect().height), rows: rows.length, font: getComputedStyle(t.querySelector('tbody tr.shot td')).fontSize }; });
  console.log('MEASURE', JSON.stringify(m)); assert.strictEqual(m.font, '12.5px'); assert.ok(m.extra < 140, 'only a little sideways scroll ' + m.extra);
  const sg = await page.evaluate(() => { const c = document.querySelector('table.shots tbody tr.shot td.sgc').getBoundingClientRect(), w = document.querySelector('table.shots').parentElement.getBoundingClientRect(); return Math.round(w.right - c.right); });
  assert.ok(Math.abs(sg) <= 2, 'SG pinned at the right edge ' + sg); console.log('PASS Every shot: 12.5px, ' + m.extra + 'px sideways, SG pinned on the right');
  await page.screenshot({ path: OUT + '/web-shots.png' });
  await page.click('[data-act="shotworst"]'); await page.waitForSelector('table.shots.worst');
  const cols = await page.evaluate(() => { const t = document.querySelector('table.shots.worst'); return [t.querySelectorAll('thead th').length, t.querySelector('tbody tr').children.length, t.querySelector('thead th').textContent]; });
  assert.deepStrictEqual(cols, [8, 8, 'Hole'], 'worst first: header lines up with the rows'); console.log('PASS worst shots first: 8 header columns = 8 cells, Hole first');
  await page.$eval('table.shots.worst', (e) => e.scrollIntoView()); await page.screenshot({ path: OUT + '/web-shots-worst.png' });
  assert.strictEqual(errs, 0, 'page errors'); console.log('PASS no page errors');
  await b.close(); srv.close && srv.close(); web.kill(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
