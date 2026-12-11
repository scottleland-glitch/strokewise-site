/* v307 (app v305/v307) on the website: a new athlete with a setup baseline and no rounds – My Game's spider shows the starting point,
 * Trends starts from the baseline diamond, My Practice opens filled from their typical week.
 *   node dev/coach-test/baseline-web.js <outDir>   (phone size 390x844) */
const { chromium } = require('playwright-core'); const { spawn } = require('child_process'); const fs = require('fs'), path = require('path');
const F = require('./fakefirebase'), SEED = require('./seed'); const ROOT = path.join(__dirname, '..', '..');
const OUT = process.argv[2] || '/tmp/blweb', W = 390, Hh = 844; const assert = require('assert'); fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const srv = await F.start(18845), web = spawn('python3', ['-m', 'http.server', '18846', '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 700));
  const BL = require(path.join(ROOT, 'coach', 'lib', 'baseline.js'));
  const S = await SEED.load('http://127.0.0.1:18845', Date.now()); const O = S.athletes.find((a) => a.name === 'Owen Fitzgerald'), rec = BL.make({ hcp: 6.5, sessions: 3, hours: 5, areas: ['range', 'putt', 'chip'] }, Date.now() - 2 * 864e5);
  const prof = Object.assign({}, O.profile, { baseline: { first: rec, cur: rec }, typical: { weekMin: 300, split: BL.practiceMin(rec), set: new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10), from: 'setup' } });
  { const r = await fetch('http://127.0.0.1:18845/db/data/' + O.uid + '.json?auth=' + O.tok, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profile: { j: JSON.stringify(prof) } }) }); if (!r.ok) throw new Error('profile ' + r.status); }
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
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
  const uid = O.uid; let errs = 0; page.on('pageerror', () => errs++);
  await page.evaluate((h) => { location.hash = h; }, '#/a/' + encodeURIComponent(uid) + '/mygame'); await page.waitForSelector('#mygame .radar');
  assert.ok(await page.$('#mygame .rstart'), 'the starting-point shape'); assert.match(await page.textContent('#mghead'), /Your starting point/); assert.match(await page.textContent('#mglede'), /6\.5 handicap/);
  assert.ok(!/no shots yet/.test(await page.$eval('#mygame .mgchart svg.radar', (e) => e.textContent)), 'each skill has its start value');
  await page.$eval('#mygame .mgchart', (e) => e.scrollIntoView()); await page.screenshot({ path: OUT + '/web-mg-start.png' }); console.log('PASS My Game: starting point from the baseline');
  if (await page.$('#prcard')) { await page.waitForTimeout(300); const pv = await page.$eval('#prpages', (c) => Math.round(c.scrollLeft / c.clientWidth)); assert.strictEqual(pv, 1, 'My Practice opens on the last 30 days');
    const sp = await page.$$eval('#prpages .prpage:nth-child(2) text.plv', (e) => e.map((t) => t.textContent)); assert.ok(sp.filter((t) => t !== '–').length >= 4, 'filled: ' + sp.join(' '));
    await page.$eval('#prcard', (e) => e.scrollIntoView()); await page.screenshot({ path: OUT + '/web-practice-start.png' }); console.log('PASS My Practice: filled from the typical week (' + sp.join(' ') + ')'); }
  await page.evaluate((h) => { location.hash = h; }, '#/a/' + encodeURIComponent(uid) + '/trends'); await page.waitForSelector('.trbase0', { timeout: 10000 });
  assert.ok(!(await page.$('.trearly, .trnone')), 'no "needs rounds" cards'); await page.screenshot({ path: OUT + '/web-trends-start.png' }); console.log('PASS Trends: every line starts from the baseline');
  // an athlete with plenty of rounds and no baseline: unchanged
  await page.evaluate((h) => { location.hash = h; }, '#/a/' + encodeURIComponent(S.athletes[0].uid) + '/mygame'); await page.waitForSelector('#mygame .rcur'); assert.strictEqual(await page.$('#mygame .rstart'), null); console.log('PASS no baseline → no starting point');
  assert.strictEqual(errs, 0, 'page errors'); console.log('PASS no page errors');
  await b.close(); srv.close && srv.close(); web.kill(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
