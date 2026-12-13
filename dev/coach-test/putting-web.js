/* v312 Putting tab on the website: the app's v325 Putting page, read-only, My Game's time frame.
 *   node dev/coach-test/putting-web.js <outDir>   (phone size 390x844; DESK=1 for 1280x900) */
const { chromium } = require('playwright-core'); const { spawn } = require('child_process'); const fs = require('fs'), path = require('path');
const F = require('./fakefirebase'), SEED = require('./seed'); const ROOT = path.join(__dirname, '..', '..');
const OUT = process.argv[2] || '/tmp/puaweb', W = process.env.DESK ? 1280 : 390, Hh = process.env.DESK ? 900 : 844; const assert = require('assert'); fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const srv = await F.start(18845), web = spawn('python3', ['-m', 'http.server', '18846', '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 700));
  const S = await SEED.load('http://127.0.0.1:18845', Date.now()); const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const mob = W < 600 && !process.env.DESK, ctx = await b.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: mob ? 2 : 1, isMobile: mob, hasTouch: mob, reducedMotion: 'reduce' }), page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message, (e.stack || '').split('\n').slice(0, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|fonts\./.test(m.text())) console.log('CONSOLE', m.text().slice(0, 300)); });
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
  const proxy = (map) => async (route) => { const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS }); const u = new URL(req.url());
    const r = await fetch('http://127.0.0.1:18845' + map(u), { method: req.method(), headers: { 'content-type': req.headers()['content-type'] || 'application/json' }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() });
    route.fulfill({ status: r.status, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: await r.text() }); };
  await page.route('https://identitytoolkit.googleapis.com/v1/**', proxy((u) => '/auth' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://securetoken.googleapis.com/v1/**', proxy((u) => '/token' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://pin-high-live-default-rtdb.firebaseio.com/**', proxy((u) => '/db' + u.pathname + u.search));
  await page.goto('http://127.0.0.1:18846/coach/'); await page.waitForSelector('#loginform'); await page.fill('#em', S.coach.email); await page.fill('#pw', S.coach.pw); await page.click('#loginform button[type=submit]');
  await page.waitForSelector('.cards .acard, .tbl .tr', { timeout: 15000 }); await page.waitForTimeout(500);
  const uid = S.athletes[0].uid; let errs = 0; page.on('pageerror', () => errs++);
  await page.evaluate((h) => { location.hash = h; }, '#/a/' + encodeURIComponent(uid) + '/putting'); await page.waitForSelector('#puapage');
  assert.ok(await page.$('.atabs a.on[href$="/putting"]'), 'the Putting tab is on');
  assert.strictEqual(await page.$eval('#puapage > .topbar', (e) => getComputedStyle(e).display).catch(() => 'none'), 'none', 'no phone top bar');
  const txt = await page.textContent('#puapage'); assert.ok(txt.length > 200, 'page has content'); console.log('PASS Putting tab shows the page (' + txt.length + ' chars)');
  const hid = await page.$$eval('#puapage [data-act]:not([data-na])', (e) => e.map((x) => x.getAttribute('data-act')));
  assert.ok(hid.every((a) => /^(pua|mgperiod|mgpick|info)/.test(a)), 'only view actions: ' + [...new Set(hid)].join(' '));
  await page.screenshot({ path: OUT + '/web-putting.png', fullPage: true });
  await page.click('#mgrounds button[data-v="r2"]'); await page.waitForFunction(() => document.querySelector('#mgrounds button[data-v="r2"]').classList.contains('sel'));
  console.log('PASS Last 2 rounds →', (await page.textContent('#puapage .puasub').catch(() => '')).slice(0, 90));
  const bands = await page.$$('#puapage [data-act="puaband"]'); if (bands.length > 1) { await bands[1].click(); await page.waitForTimeout(200); console.log('PASS speed range chip'); }
  await page.evaluate((h) => { location.hash = h; }, '#/a/' + encodeURIComponent(uid) + '/mygame'); await page.waitForSelector('#mygame');
  assert.ok(await page.$('#mgrounds button[data-v="r2"].sel'), 'My Game keeps the same time frame'); console.log('PASS My Game shares the time frame');
  assert.strictEqual(errs, 0, 'page errors'); console.log('PASS no page errors');
  await b.close(); srv.close && srv.close(); web.kill(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
