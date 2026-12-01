/* v290 Tiger 5 on the website: the round page card (count = lib/sg.js, holes link to their pages) and the Stats section.
 *   node dev/coach-test/tiger5-web.js <outDir>   (phone size 390x844) */
const { chromium } = require('playwright-core'); const { spawn } = require('child_process'); const fs = require('fs'), path = require('path');
const F = require('./fakefirebase'), SEED = require('./seed'); const ROOT = path.join(__dirname, '..', '..');
const OUT = process.argv[2] || '/tmp/t5web', W = 390, Hh = 844; const assert = require('assert'); fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const srv = await F.start(18825), web = spawn('python3', ['-m', 'http.server', '18826', '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 700));
  const S = await SEED.load('http://127.0.0.1:18825', Date.now()); const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const mob = W < 600 && !process.env.DESK, ctx = await b.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: mob ? 2 : 1, isMobile: mob, hasTouch: mob, reducedMotion: 'reduce' }), page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message, (e.stack || '').split('\n').slice(0, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|fonts\./.test(m.text())) console.log('CONSOLE', m.text().slice(0, 300)); });
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
  const proxy = (map) => async (route) => { const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS }); const u = new URL(req.url());
    const r = await fetch('http://127.0.0.1:18825' + map(u), { method: req.method(), headers: { 'content-type': req.headers()['content-type'] || 'application/json' }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() });
    route.fulfill({ status: r.status, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: await r.text() }); };
  await page.route('https://identitytoolkit.googleapis.com/v1/**', proxy((u) => '/auth' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://securetoken.googleapis.com/v1/**', proxy((u) => '/token' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://pin-high-live-default-rtdb.firebaseio.com/**', proxy((u) => '/db' + u.pathname + u.search));
  await page.goto('http://127.0.0.1:18826/coach/'); await page.waitForSelector('#loginform'); await page.fill('#em', S.coach.email); await page.fill('#pw', S.coach.pw); await page.click('#loginform button[type=submit]');
  await page.waitForSelector('.cards .acard, .tbl .tr', { timeout: 15000 }); await page.waitForTimeout(500);
  const uid = S.athletes[0].uid; let errs = 0; page.on('pageerror', () => errs++);
  await page.evaluate((h) => { location.hash = h; }, '#/a/' + encodeURIComponent(uid) + '/rounds'); await page.waitForSelector('tr.clk a'); await page.click('tr.clk a');
  await page.waitForSelector('.t5card'); const n = +(await page.textContent('.t5card .t5n'));
  const want = await page.evaluate(() => { const m = location.hash.match(/round\/([^/]+)/); return m ? decodeURIComponent(m[1]) : null; });
  assert.ok(want, 'on a round page'); assert.strictEqual(await page.$$eval('.rt.t5 tbody tr', (e) => e.length), 5);
  const sum = await page.$$eval('.rt.t5 tbody tr td:nth-child(2)', (e) => e.reduce((t, x) => t + (+x.textContent || 0), 0));
  assert.ok(sum >= n, 'rule counts add up to at least the total'); const tile = await page.evaluate(() => [...document.querySelectorAll('.tile')].find((t) => /Tiger 5/.test(t.textContent)));
  assert.ok(tile, 'Tiger 5 tile in the round tiles'); await page.$eval('.t5card', (e) => e.scrollIntoView()); await page.locator('.t5card').screenshot({ path: OUT + '/web-t5card.png' });
  const hd = await page.evaluate(() => { const a = document.querySelector('.t5card h3').getBoundingClientRect(), b = document.querySelector('.t5card .t5n').getBoundingClientRect(); return [Math.round(b.top - a.top), Math.round(b.left - a.right)]; });
  assert.ok(Math.abs(hd[0]) < 30 && hd[1] > 0, 'big number beside the heading ' + hd); console.log('PASS round page: Tiger 5 card (' + n + ') + tile, number beside the heading');
  const link = await page.$('.rt.t5 .t5h'); if (link) { await link.click(); await page.waitForFunction(() => /\/hole\//.test(location.hash)); console.log('PASS a hole chip opens that hole'); await page.goBack(); await page.waitForSelector('.t5card'); }
  await page.evaluate((h) => { location.hash = h; }, '#/a/' + encodeURIComponent(uid) + '/stats'); await page.waitForSelector('#stcat-tiger5 .stcath'); await page.click('#stcat-tiger5 .stcath'); await page.waitForSelector('#t5chart'); await page.waitForSelector('#t5brkchart');
  await page.locator('#stcat-tiger5').screenshot({ path: OUT + '/web-t5stats.png' }); console.log('PASS Stats: Tiger 5 section (trend + by rule)');
  assert.strictEqual(errs, 0, 'page errors'); console.log('PASS no page errors');
  await b.close(); srv.close && srv.close(); web.kill(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
