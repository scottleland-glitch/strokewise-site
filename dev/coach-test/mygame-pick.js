/* v291 My Game › Choose on the website: one round (its own SG spider), a tournament's rounds (tap the event), any set; Done → one line.
 *   node dev/coach-test/mygame-pick.js <outDir>   (phone size 390x844) */
const { chromium } = require('playwright-core'); const { spawn } = require('child_process'); const fs = require('fs'), path = require('path');
const F = require('./fakefirebase'), SEED = require('./seed'); const ROOT = path.join(__dirname, '..', '..');
const OUT = process.argv[2] || '/tmp/mgweb', W = 390, Hh = 844; const assert = require('assert'); fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const srv = await F.start(18835), web = spawn('python3', ['-m', 'http.server', '18836', '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 700));
  const S = await SEED.load('http://127.0.0.1:18835', Date.now()); const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const mob = W < 600 && !process.env.DESK, ctx = await b.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: mob ? 2 : 1, isMobile: mob, hasTouch: mob, reducedMotion: 'reduce' }), page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message, (e.stack || '').split('\n').slice(0, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|fonts\./.test(m.text())) console.log('CONSOLE', m.text().slice(0, 300)); });
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
  const proxy = (map) => async (route) => { const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS }); const u = new URL(req.url());
    const r = await fetch('http://127.0.0.1:18835' + map(u), { method: req.method(), headers: { 'content-type': req.headers()['content-type'] || 'application/json' }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() });
    route.fulfill({ status: r.status, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: await r.text() }); };
  await page.route('https://identitytoolkit.googleapis.com/v1/**', proxy((u) => '/auth' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://securetoken.googleapis.com/v1/**', proxy((u) => '/token' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://pin-high-live-default-rtdb.firebaseio.com/**', proxy((u) => '/db' + u.pathname + u.search));
  await page.goto('http://127.0.0.1:18836/coach/'); await page.waitForSelector('#loginform'); await page.fill('#em', S.coach.email); await page.fill('#pw', S.coach.pw); await page.click('#loginform button[type=submit]');
  await page.waitForSelector('.cards .acard, .tbl .tr', { timeout: 15000 }); await page.waitForTimeout(500);
  const uid = S.athletes[0].uid; let errs = 0; page.on('pageerror', () => errs++);
  await page.evaluate((h) => { location.hash = h; }, '#/a/' + encodeURIComponent(uid) + '/mygame'); await page.waitForSelector('#mygame #mgchoose');
  const head = () => page.textContent('#mgtilewrap .mgtileh');
  await page.click('#mgchoose'); await page.waitForSelector('#mgpickbox');
  const n = await page.$$eval('#mgpicklist .stpk', (e) => e.length); assert.ok(n > 1, 'the rounds listed'); assert.strictEqual(await page.$$eval('#mgpicklist .stpk.sel', (e) => e.length), 1, 'starts on the newest round');
  assert.match(await head(), / · 1 round/); assert.ok(await page.$('#mygame .rcur'), 'the spider for that round');
  await page.$eval('#mgpickbox', (e) => e.scrollIntoView()); await page.screenshot({ path: OUT + '/web-mg-pick.png' });
  console.log('PASS Choose → the newest round on its own (' + n + ' rounds listed)');
  const ev = await page.$$('#mgevents .stevent');
  if (ev.length) { const k = (await ev[0].getAttribute('data-v')).split(',').length; await ev[0].click(); await page.waitForFunction((k) => new RegExp(' · ' + k + ' rounds').test(document.querySelector('#mgtilewrap .mgtileh').textContent), k); console.log('PASS tap a tournament → its ' + k + ' rounds'); }
  else console.log('(no back-to-back event in the seed – event chips not shown)');
  await page.click('#mgpicklist .stpk >> nth=1'); await page.waitForTimeout(200);
  await page.click('#mgpickdone'); await page.waitForSelector('#mgpicksum'); assert.strictEqual(await page.$('#mgpickbox'), null);
  await page.click('#mgpickchange'); await page.waitForSelector('#mgpickbox'); console.log('PASS Done → one line; Change opens the list');
  assert.strictEqual(errs, 0, 'page errors'); console.log('PASS no page errors');
  await b.close(); srv.close && srv.close(); web.kill(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
