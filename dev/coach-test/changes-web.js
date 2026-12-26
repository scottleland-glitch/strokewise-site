/* v382 game changes on the coach site: the flag on every chart over time, for the right part of the game only.
 *   node dev/coach-test/changes-web.js <outDir>   (phone size 390x844; DESK=1 for 1280x900) */
const { chromium } = require('playwright-core'); const { spawn } = require('child_process'); const fs = require('fs'), path = require('path');
const F = require('./fakefirebase'), SEED = require('./seed'); const ROOT = path.join(__dirname, '..', '..');
const OUT = process.argv[2] || '/tmp/chgweb', W = process.env.DESK ? 1280 : 390, Hh = process.env.DESK ? 900 : 844; const assert = require('assert'); fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const srv = await F.start(18865), web = spawn('python3', ['-m', 'http.server', '18866', '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 700));
  process.env.CHANGE = '1'; const S = await SEED.load('http://127.0.0.1:18865', Date.now()); const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const mob = W < 600 && !process.env.DESK, ctx = await b.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: mob ? 2 : 1, isMobile: mob, hasTouch: mob, reducedMotion: 'no-preference' }), page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message, (e.stack || '').split('\n').slice(0, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|fonts\./.test(m.text())) console.log('CONSOLE', m.text().slice(0, 300)); });
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
  const proxy = (map) => async (route) => { const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS }); const u = new URL(req.url());
    const r = await fetch('http://127.0.0.1:18865' + map(u), { method: req.method(), headers: { 'content-type': req.headers()['content-type'] || 'application/json' }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() });
    route.fulfill({ status: r.status, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: await r.text() }); };
  await page.route('https://identitytoolkit.googleapis.com/v1/**', proxy((u) => '/auth' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://securetoken.googleapis.com/v1/**', proxy((u) => '/token' + u.pathname.replace('/v1', '') + u.search));
  await page.route('https://pin-high-live-default-rtdb.firebaseio.com/**', proxy((u) => '/db' + u.pathname + u.search));
  await page.goto('http://127.0.0.1:18866/coach/'); await page.waitForSelector('#loginform'); await page.fill('#em', S.coach.email); await page.fill('#pw', S.coach.pw); await page.click('#loginform button[type=submit]');
  await page.waitForSelector('.cards .acard, .tbl .tr', { timeout: 15000 }); await page.waitForTimeout(500);
  const uid = S.athletes[0].uid; let errs = 0; page.on('pageerror', () => errs++);
  const go = async (p, sel) => { await page.evaluate((h) => { location.hash = h; }, '#/a/' + encodeURIComponent(uid) + (p ? '/' + p : '')); await page.waitForSelector(sel); await page.waitForTimeout(350); };
  const flags = () => page.evaluate(() => [...document.querySelectorAll('svg')].filter((s) => /Left-hand low/.test(s.innerHTML)).map((s) => s.getAttribute('aria-label')));
  await go('rounds', '.minis'); let f = await flags(); assert.deepStrictEqual(f.map((x) => x.replace(' per round', '')), ['Score', 'Strokes gained', 'Putting']); await (await page.$('.charts')).scrollIntoViewIfNeeded(); await page.screenshot({ path: OUT + '/chg-rounds.png' }); console.log('PASS rounds page: ' + f.join(', '));
  await go('skill/putt', '.tilesm'); f = await flags(); assert.strictEqual(f.length, 1); await page.screenshot({ path: OUT + '/chg-skill.png' }); await go('skill/drive', '.tilesm'); assert.strictEqual((await flags()).length, 0); console.log('PASS skill pages: putting yes, driving no');
  await go('trends', '.trcard2'); const T = await page.evaluate(() => [...document.querySelectorAll('.trcard2')].filter((c) => c.querySelector('.chgln')).map((c) => c.dataset.k)); assert.deepStrictEqual(T.sort(), ['putt', 'total']); assert.strictEqual((await page.$$('.trcard2 .chgsay')).length, 2); assert.strictEqual(await page.$('#chgadd'), null); assert.strictEqual(await page.$('[data-act="chgedit"]'), null); assert.match(await page.textContent('.chglist'), /Left-hand low/); await (await page.$('.trcard2[data-k="putt"]')).scrollIntoViewIfNeeded(); await page.waitForTimeout(1200); await page.screenshot({ path: OUT + '/chg-trends.png' }); console.log('PASS Trends: read-only, ' + (await page.textContent('.trcard2[data-k="putt"] .chgsay')));
  await go('stats', '#stcats'); assert.ok(await page.evaluate(() => document.querySelectorAll('#stcat-putting .chgln').length) >= 5); assert.strictEqual(await page.evaluate(() => document.querySelectorAll('#stcat-driver .chgln').length), 0); console.log('PASS Stats');
  await go('tests/trend', '.sgttrend'); const tt = await page.evaluate(() => [...document.querySelectorAll('.sgtcard.trcard')].map((c) => c.dataset.cat + ' ' + c.querySelectorAll('.chgln').length)); console.log('PASS test trend: ' + tt.join(', '));
  assert.strictEqual(errs, 0); await b.close(); web.kill(); srv.close && srv.close(); console.log('PASS changes-web'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
