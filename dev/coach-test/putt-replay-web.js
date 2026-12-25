/* v378 ▶ Putt replay on a round, on the coach site.
 *   node dev/coach-test/putt-replay-web.js <outDir>   (phone size 390x844; DESK=1 for 1280x900) */
const { chromium } = require('playwright-core'); const { spawn } = require('child_process'); const fs = require('fs'), path = require('path');
const F = require('./fakefirebase'), SEED = require('./seed'); const ROOT = path.join(__dirname, '..', '..');
const OUT = process.argv[2] || '/tmp/pprweb', W = process.env.DESK ? 1280 : 390, Hh = process.env.DESK ? 900 : 844; const assert = require('assert'); fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const srv = await F.start(18855), web = spawn('python3', ['-m', 'http.server', '18856', '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 700));
  const S = await SEED.load('http://127.0.0.1:18855', Date.now()); const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const mob = W < 600 && !process.env.DESK, ctx = await b.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: mob ? 2 : 1, isMobile: mob, hasTouch: mob, reducedMotion: 'no-preference' }), page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message, (e.stack || '').split('\n').slice(0, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|fonts\./.test(m.text())) console.log('CONSOLE', m.text().slice(0, 300)); });
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
  const proxy = (map) => async (route) => { const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS }); const u = new URL(req.url());
    const r = await fetch('http://127.0.0.1:18855' + map(u), { method: req.method(), headers: { 'content-type': req.headers()['content-type'] || 'application/json' }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() });
    route.fulfill({ status: r.status, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: await r.text() }); };
  await page.route('https://identitytoolkit.googleapis.com/v1/**', proxy((u) => '/auth' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://securetoken.googleapis.com/v1/**', proxy((u) => '/token' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://pin-high-live-default-rtdb.firebaseio.com/**', proxy((u) => '/db' + u.pathname + u.search));
  await page.goto('http://127.0.0.1:18856/coach/'); await page.waitForSelector('#loginform'); await page.fill('#em', S.coach.email); await page.fill('#pw', S.coach.pw); await page.click('#loginform button[type=submit]');
  await page.waitForSelector('.cards .acard, .tbl .tr', { timeout: 15000 }); await page.waitForTimeout(500);
  const uid = S.athletes[0].uid; let errs = 0; page.on('pageerror', () => errs++);
  await page.evaluate((h) => { location.hash = h; }, '#/a/' + encodeURIComponent(uid) + '/rounds'); await page.waitForSelector('a[href*="/round/"]');
  await page.evaluate(() => { location.hash = document.querySelector('a[href*="/round/"]').getAttribute('href'); }); await page.waitForSelector('#puttreplay'); await page.waitForTimeout(300);
  const putts = +(await page.evaluate(() => [...document.querySelectorAll('.tile')].find((t) => /^Putts/.test(t.textContent)).querySelector('.v').textContent));
  await (await page.$('#puttreplay')).scrollIntoViewIfNeeded(); await page.screenshot({ path: OUT + '/ppr-round.png' }); const y0 = await page.evaluate(() => scrollY);
  await page.click('#puttreplay'); await page.waitForSelector('#puttrp'); const st = () => page.evaluate(() => { const x = window.PUTTRP.current(); return x && { t: x.t, on: x.on, hi: x.hi, putts: x.R.putts, n: x.R.holes.length }; });
  const a = await st(); await page.waitForTimeout(500); const c = await st(); assert.ok(c.on && c.t > a.t + .2); assert.strictEqual(c.putts, putts, 'the same putts as the page'); console.log('PASS plays ' + c.putts + ' putts on ' + c.n + ' holes');
  const f = await page.evaluate(() => { const q = (s) => document.querySelector(s).getBoundingClientRect(); return { ctl: q('.ppr-ctl').bottom, st: q('.ppr-stage').height, sw: document.querySelector('#puttrp').scrollWidth, w: innerWidth, h: innerHeight }; }); assert.ok(f.ctl <= f.h + 1 && f.st > 300 && f.sw <= f.w, JSON.stringify(f));
  await page.keyboard.press('ArrowRight'); assert.strictEqual((await st()).hi, 1); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(60); assert.strictEqual((await st()).hi, 0); console.log('PASS arrow keys change the hole');
  const T = await page.evaluate(() => { const R = window.PUTTRP.current().R, h = R.holes.filter((x) => x.putts.length > 1 && x.tilt[0])[0] || R.holes.filter((x) => x.putts.length > 1)[0], p = h.putts; return [h.t0 + .1, p[0].t0 + (p[0].t1 - p[0].t0) * .75, p[1].t0 + .1, R.total]; });
  for (let i = 0; i < 4; i++) { await page.evaluate((t) => window.PUTTRP.current().seek(t), T[i]); await page.screenshot({ path: OUT + '/ppr-' + i + '.png' }); }
  assert.match(await page.textContent('#pprend'), /the athlete entered/); await page.keyboard.press('Escape'); assert.strictEqual(await page.$('#puttrp'), null); assert.ok(await page.$('#puttreplay')); assert.ok(Math.abs(await page.evaluate(() => scrollY) - y0) < 3); console.log('PASS Esc closes, same place on the page');
  await page.click('#puttreplay'); await page.goBack(); await page.waitForTimeout(300); assert.strictEqual(await page.$('#puttrp'), null); assert.strictEqual(await page.evaluate(() => document.body.classList.contains('noscroll')), false); console.log('PASS browser Back closes it');
  assert.strictEqual(errs, 0); await b.close(); web.kill(); srv.close && srv.close(); console.log('PASS putt-replay-web'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
