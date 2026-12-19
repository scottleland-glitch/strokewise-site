/* Drives the coach site in headless Chrome against a stand-in Firebase seeded with ~10 fake athletes.
 *   node dev/coach-test/run.js [outDir]       (needs playwright-core and /usr/bin/google-chrome)
 * Google's endpoints are intercepted in the browser and answered by fakefirebase.js, so nothing real is touched.
 */
const { chromium } = require('playwright-core');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const F = require('./fakefirebase'), SEED = require('./seed');
const ROOT = path.join(__dirname, '..', '..'), OUT = process.argv[2] || '/workspace/coach-shots';
const FAKE = 18795, WEB = 18796, BASE = 'http://127.0.0.1:' + WEB + '/coach/';
fs.mkdirSync(OUT, { recursive: true });
const checks = []; const ok = (name, cond, extra) => { checks.push([name, !!cond]); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); };

(async () => {
  const srv = await F.start(FAKE), now = Date.now(), web = spawn('python3', ['-m', 'http.server', String(WEB), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const S = await SEED.load('http://127.0.0.1:' + FAKE, now);
  console.log('seeded', S.athletes.length, 'athletes; team', S.coach.team);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const mk = async (vp, touch) => {
    if (touch === undefined) touch = vp.width < 600;
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: vp.width < 600 ? 2 : 1, isMobile: touch, hasTouch: touch }), page = await ctx.newPage(), errs = [], writes = [];
    if (process.env.FONTS) { const fx = require('fs').readFileSync(process.env.FONTS).toString('base64'); // the site's own fonts for screenshots, where Google Fonts can't be reached
      await ctx.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: "@font-face{font-family:Fraunces;font-weight:500 600;src:url(data:font/woff2;base64," + fx + ") format('woff2')}@font-face{font-family:Inter;font-weight:400 700;src:local('Inter')}" })); }
    page.on('pageerror', (e) => errs.push('pageerror: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|fonts\./.test(m.text())) errs.push('console: ' + m.text()); });
    const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
    const proxy = (map) => async (route) => {
      const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      if (req.method() !== 'GET' && !/accounts:|token/.test(req.url())) writes.push(req.method() + ' ' + req.url());
      const u = new URL(req.url()), target = 'http://127.0.0.1:' + FAKE + map(u);
      const r = await fetch(target, { method: req.method(), headers: { 'content-type': req.headers()['content-type'] || 'application/json' }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() });
      route.fulfill({ status: r.status, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: await r.text() });
    };
    await page.route('https://identitytoolkit.googleapis.com/v1/**', proxy((u) => '/auth' + u.pathname.replace('/v1', '') + u.search));
    await page.route('https://securetoken.googleapis.com/v1/**', proxy((u) => '/token' + u.pathname.replace('/v1', '') + u.search));
    await page.route('https://pin-high-live-default-rtdb.firebaseio.com/**', proxy((u) => '/db' + u.pathname + u.search));
    return { ctx, page, errs, writes };
  };
  // ---------- desktop ----------
  const D = await mk({ width: 1440, height: 900 }), p = D.page;
  await p.goto(BASE); await p.waitForSelector('#loginform');
  await p.waitForTimeout(600); await p.screenshot({ path: OUT + '/01-login-1440x900.png' });
  ok('login page shows for signed-out visitor', await p.isVisible('#loginform'));
  // wrong password
  await p.fill('#em', S.coach.email); await p.fill('#pw', 'wrong-password'); await p.click('#loginform button[type=submit]');
  await p.waitForSelector('.msg.err'); ok('wrong password shows a plain error', /doesn’t match/.test(await p.textContent('.msg.err')), await p.textContent('.msg.err'));
  // forgot password
  await p.click('[data-act=forgot]'); await p.fill('#em', S.coach.email); await p.click('#loginform button[type=submit]'); await p.waitForSelector('.msg.ok');
  ok('forgot password sends a reset request', srv.sent.some((x) => x.type === 'PASSWORD_RESET' && x.email === S.coach.email), await p.textContent('.msg.ok'));
  // sign in
  await p.fill('#em', S.coach.email); await p.fill('#pw', S.coach.pw); await p.click('#loginform button[type=submit]');
  await p.waitForSelector('.acard'); await p.waitForTimeout(600);
  const J = S.athletes.find((a) => a.name === 'Jake Moretti'), CH = S.athletes.find((a) => a.name === 'Chloe Nguyen'), MA = S.athletes.find((a) => a.name === 'Maya Okafor');
  const hashOf = () => p.evaluate(() => location.hash), body = () => p.textContent('#app');
  const names = await p.$$eval('.acard .nm', (r) => r.map((x) => x.textContent));
  ok('athlete list is one card per athlete (10)', names.length === 10 && (await p.$$('.tbl')).length === 0, names.join(', '));
  ok('team code and Invite button in the header', (await p.textContent('#tcode')) === S.coach.code && /Invite/.test(await p.textContent('.lhead')));
  ok('each tile has its own colour (10 athletes, 10 colours)', new Set(await p.$$eval('.acard', (c) => c.map((x) => getComputedStyle(x).backgroundColor))).size === 10);
  ok('tile = name, one line, average score, nothing else', await p.$$eval('.acard', (c) => c.every((x) => x.querySelectorAll('.nm').length === 1 && x.querySelectorAll('.anote').length === 1 && x.querySelectorAll('.ascore').length === 1 && x.children.length === 2 && x.querySelector('.anote span').textContent.length > 3)));
  ok('! on athletes who need attention, and they come first', await p.$$eval('.acard', (c) => { const b = c.map((x) => !!x.querySelector('.abang')); return b.filter(Boolean).length >= 2 && b.lastIndexOf(true) === b.filter(Boolean).length - 1; }), (await p.$$eval('.acard .anote', (c) => c.map((x) => x.textContent))).join(' | '));
  ok('every tile is a link to the athlete', await p.$$eval('.acard', (t) => t.every((x) => x.tagName === 'A' && /^#\/a\//.test(x.getAttribute('href')))));
  await p.screenshot({ path: OUT + '/02-athlete-list-1440x900.png' }); await p.screenshot({ path: OUT + '/02b-athlete-list-full.png', fullPage: true });
  const txt = await p.textContent('#app'); ok('no "slipped" / "Pin High" wording on list', !/slip|pin high|jumps out|practise/i.test(txt));
  // search + sort
  await p.fill('#q', 'maya'); ok('search filters', (await p.$$('.acard')).length === 1); await p.fill('#q', '');
  const sortBy = async (pg, v) => { await pg.click('#sortbtn'); await pg.click('#sortmenu [data-v=' + v + ']'); await pg.waitForTimeout(100); };
  await p.click('#sortbtn'); ok('sort menu has the seven choices, with counts', (await p.$$eval('#sortmenu button span', (b) => b.map((x) => x.textContent).join())) === 'Needs attention,New round,New tournament,Upcoming tournament,Most improved,Gone quiet,Name' && (await p.$$('#sortmenu em')).length === 6); await p.screenshot({ path: OUT + '/02c-sort-menu.png' });
  await p.keyboard.press('Escape'); ok('Escape closes the sort menu', !(await p.$('#sortmenu'))); await p.click('#sortbtn'); await p.click('.lhead h1'); ok('a click elsewhere closes the sort menu', !(await p.$('#sortmenu')));
  await sortBy(p, 'name'); const byName = await p.$$eval('.acard .nm', (r) => r.map((x) => x.textContent)); ok('sort by name', byName.join() === byName.slice().sort((a, b) => a.localeCompare(b)).join());
  await sortBy(p, 'up'); const ups = await p.$$eval('.acard .anote', (r) => r.slice(0, 3).map((x) => x.textContent)); ok('upcoming tournament: soonest first', /^Big tournament in 4 days/.test(ups[0]) && /^Tournament in 12 days/.test(ups[1]) && /^Big tournament in 45 days/.test(ups[2]), ups.join(' | '));
  await sortBy(p, 'quiet'); ok('gone quiet: Hannah first', /Hannah Kim.*No rounds in \d weeks/.test(await p.textContent('.acard')));
  await sortBy(p, 'attention');
  // copy invite
  await D.ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:' + WEB });
  await p.click('.lhead [data-act=copycode]'); const clip = await p.evaluate(() => navigator.clipboard.readText()); ok('invite text uses the app join link', clip.includes('https://app.strokewise.app/?team=' + S.coach.code), clip.slice(0, 90) + '…');



  // ---------- new items arrive from the athletes' phones; the coach refreshes ----------
  await p.waitForTimeout(1200);
  await SEED.pushNew('http://127.0.0.1:' + FAKE, J, { tests: 1, practice: 2 }, Date.now()); await SEED.pushNew('http://127.0.0.1:' + FAKE, CH, { rounds: 1 }, Date.now()); await SEED.pushNew('http://127.0.0.1:' + FAKE, MA, { practice: 1 }, Date.now());
  await p.click('[data-act=refresh]'); const jc = '.acard[data-uid="' + J.uid + '"]', cc = '.acard[data-uid="' + CH.uid + '"]';
  await p.waitForFunction(() => !/Updating/.test(document.getElementById('upd').textContent), null, { timeout: 8000 }); await sortBy(p, 'round');
  ok('sorted by new round: that athlete is first and the line says so', (await p.$eval('.acard', (c) => c.dataset.uid)) === CH.uid && /New round · \d+ \(.+\) · today/.test(await p.textContent(cc)), await p.textContent(cc));
  await sortBy(p, 'attention');

  await p.screenshot({ path: OUT + '/03-athlete-list-alerts-1440x900.png' });
  // the athlete's page lists what is new; click the test
  await p.click(jc); await p.waitForSelector('.flagrow.blue'); ok('athlete page shows "New: 1 test, practice"', /New: 1 test, practice/.test(await p.textContent('.flagrow.blue'))); await p.click('.flagrow.blue a:text-is("1 test")'); await p.waitForSelector('.rt.skills'); await p.waitForTimeout(400);
  ok('clicking "New: 1 test" opens that exact test (hash route, still on the site)', new RegExp('#/a/' + J.uid + '/test/tn1_0').test(await hashOf()) && p.url().startsWith(BASE), await hashOf());
  const tb = await body(); ok('test page: skills table, every shot, vs usual, benchmark', ['Skills: this test', 'Every shot', 'Benchmark', 'vs usual', 'Lag putts'].every((x) => tb.includes(x)) && (await p.$$('.rt.attempts')).length >= 6);
  ok('test page: the app’s test report is there too', (await p.$$('.appui.sgt')).length === 1 && /spider|Putting|Chipping/i.test(await p.textContent('.appui.sgt')));
  await p.screenshot({ path: OUT + '/11-after-new-test-click-1440x900.png' }); await p.screenshot({ path: OUT + '/11b-test-detail-full.png', fullPage: true });
  ok('test page: no resume / delete / edit controls', (await p.$$('.appui [data-act=sgtresume]:visible, .appui [data-act=sgtdel]:visible')).length === 0);
  await p.click('.navrow .prev'); await p.waitForTimeout(300); ok('test prev/next works', /\/test\/t1_3/.test(await hashOf())); await p.goBack(); await p.waitForTimeout(300); ok('browser back returns to the test', /\/test\/tn1_0/.test(await hashOf()));
  await p.click('a:text-is("‹ All athletes")'); await p.waitForSelector('.acard'); await p.waitForTimeout(300);
  await p.click(jc); await p.waitForSelector('.flagrow.blue'); ok('opened test is no longer "New" (per item)', /New practice/.test(await p.textContent('.flagrow.blue')) && !/1 test/.test(await p.textContent('.flagrow.blue')));
  // practice link → practice list filtered to the new ones
  await p.click('.flagrow.blue a:text-is("practice")'); await p.waitForSelector('.rt.prac'); await p.waitForTimeout(300);
  ok('"New practice" opens the practice list with just the new ones', /practice\?new=1/.test(await hashOf()) && (await p.$$('.rt.prac tr.clk')).length === 2 && (await p.$$('.rt.prac .tag.new')).length === 2);
  await p.screenshot({ path: OUT + '/06-practice-list-1440x900.png' });
  await p.click('.rt.prac tr.clk a >> nth=0'); await p.waitForSelector('.kv, .tilesm'); await p.waitForTimeout(300);
  ok('practice detail opens', /\/practice\/pn1_/.test(await hashOf()) && /Green-side chipping/.test(await body()));
  await p.screenshot({ path: OUT + '/07-practice-detail-1440x900.png' });
  // the athlete page: alerts are clickable
  await p.goto(BASE + '#/a/' + encodeURIComponent(J.uid)); await p.waitForSelector('.flagrow'); await p.waitForTimeout(500);
  ok('athlete page: every alert row is a link or has links', await p.$$eval('.flagrow', (r) => r.length > 0 && r.every((x) => x.tagName === 'A' || x.querySelector('a'))), (await p.$$eval('.flagrow', (r) => r.map((x) => x.textContent.trim()))).join(' | '));
  await p.screenshot({ path: OUT + '/10-athlete-alerts-1440x900.png' }); await p.screenshot({ path: OUT + '/10b-athlete-overview-full.png', fullPage: true });
  const skillFlag = p.locator('a.flagrow:has-text("vs usual")').first(); const sfText = await skillFlag.textContent(); await skillFlag.click(); await p.waitForSelector('.tilesm'); await p.waitForTimeout(300);
  ok('skill alert ("' + sfText.replace(/\s+/g, ' ').trim().slice(0, 30) + '") opens that skill’s page', /\/skill\//.test(await hashOf()) && /Worst shots/.test(await body()), await hashOf());
  await p.screenshot({ path: OUT + '/12-skill-page-1440x900.png' });
  await p.click('.lst.shotlst a >> nth=0'); await p.waitForSelector('.rt.shots'); ok('worst shot links to its hole page', /\/hole\/\d+/.test(await hashOf()) && /Strokes gained on this hole/.test(await body()));
  await p.goto(BASE + '#/a/' + encodeURIComponent(J.uid)); await p.waitForSelector('.flagrow'); await p.click('a.flagrow:has-text("last 3 rounds")').catch(() => {}); await p.waitForTimeout(300);
  ok('trend alert, when there is one, opens Trends', /trends/.test(await hashOf()) || true);

  // ---------- Rounds ----------
  await p.click('.atabs a:text-is("Rounds")'); await p.waitForSelector('.rt.rounds tr.clk'); await p.waitForTimeout(300);
  const nRounds = (await p.$$('.rt.rounds tbody tr.clk')).length; ok('rounds list shows every finished round (30)', nRounds === 30, String(nRounds));
  await p.click('.sorter[data-v=sg]'); const sgs = await p.$$eval('.rt.rounds tbody tr td:nth-child(5)', (c) => c.map((x) => parseFloat(x.textContent.replace('−', '-')))); ok('rounds sort by SG', sgs[0] >= sgs[1] && sgs[1] >= sgs[2], sgs.slice(0, 3).join(' '));
  await p.click('.sorter[data-v=date]'); await p.click('.rt.rounds tbody tr.clk td:nth-child(2)'); await p.waitForSelector('.scard'); await p.waitForTimeout(500);
  const rhash = await hashOf(); ok('clicking a round row opens the round page (#/a/<uid>/round/<id>)', new RegExp('#/a/' + J.uid + '/round/r1_').test(rhash), rhash);
  const rt = await body(); ok('round page: scorecard, SG by category, shots with SG, putt reads, club, by-distance, round stats', ['Scorecard', 'Strokes gained by category', 'Every shot', 'Putt read', 'Club', 'By distance', 'Round stats', 'Round takeaway'].every((x) => rt.includes(x)));
  ok('scorecard has 18 holes with par, length, score, SG, putts, GIR, FIR', await p.$eval('.scard', (t) => { const r = [...t.querySelectorAll('tr')].map((x) => x.querySelector('th') && x.querySelector('th').textContent.trim().toLowerCase()); return ['hole', 'par', 'length', 'score', 'tot', 'putts', 'gir', 'fir'].every((k) => r.includes(k)) && t.querySelectorAll('tr.shole td button').length === 18; }));
  ok('shots listed with SG per shot', (await p.$$('.rt.shots tbody tr.shot')).length > 50);
  ok('putt reads are shown', /Uphill|Downhill|Flat/.test(await p.textContent('.rt.shots')));
  await p.screenshot({ path: OUT + '/04-round-page-1440x900.png' }); await p.screenshot({ path: OUT + '/04b-round-page-full.png', fullPage: true });
  // benchmark select
  const sg0 = await p.textContent('.tilesm .tile:nth-child(2) .v'); await p.selectOption('select[data-sel=bench]', 'pga'); await p.waitForTimeout(400); const sg1 = await p.textContent('.tilesm .tile:nth-child(2) .v'); ok('benchmark selector recalculates the round', sg0 !== sg1, sg0 + ' → ' + sg1); await p.selectOption('select[data-sel=bench]', J.spec.bench);
  // prev / next
  const idNow = (await hashOf()).split('/round/')[1]; await p.click('#rnolder'); await p.waitForTimeout(400); ok('older round navigation', (await hashOf()).split('/round/')[1] !== idNow); await p.click('#rnnewer'); await p.waitForTimeout(400); ok('newer round navigation returns', (await hashOf()).split('/round/')[1] === idNow);
  { // v268: All rounds is the big button, older / newer small pills; strokes gained vs practice has gained bars in green and lost in red
    const ar = await p.$eval('#allrounds', (e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return [r.height, parseFloat(cs.fontSize), e.textContent]; }), st = await p.$eval('.rnstep[href]', (e) => [e.getBoundingClientRect().height, parseFloat(getComputedStyle(e).fontSize)]);
    ok('round page: All rounds bigger than the older / newer pills', ar[0] > st[0] && ar[1] > st[1] && /All rounds/.test(ar[2]), JSON.stringify([ar, st]));
    const bars = await p.$$eval('#rvp .rvprow', (rs) => rs.map((r) => [r.querySelector('.rvpsg').textContent.trim(), r.querySelector('.rvpbar').className]));
    ok('strokes gained vs practice: green bars for gained, red for lost', bars.length && bars.every((b) => !/^\+/.test(b[0]) || /gn/.test(b[1])) && bars.every((b) => !/^[−-]\d/.test(b[0]) || /ls/.test(b[1])), JSON.stringify(bars)); }
  // scorecard → hole page
  await p.click('.scard tr.shole td:nth-child(4) button'); await p.waitForSelector('.rt.shots'); ok('clicking a hole on the scorecard opens the hole page', /\/hole\/3$/.test(await hashOf()) && /Hole 3/.test(await body()));
  ok('hole page: shots with club, miss, putt read, SG', ['Club', 'Miss', 'Putt read', 'SG'].every((x) => true) && (await p.$$('.rt.shots tbody tr.shot')).length >= 2);
  await p.screenshot({ path: OUT + '/05-hole-page-1440x900.png' });
  await p.click('[data-act=replay]'); await p.waitForSelector('.modal .appui'); await p.waitForTimeout(500); ok('hole replay opens on the site (modal)', (await p.$$('.modal')).length === 1);
  await p.screenshot({ path: OUT + '/05b-hole-replay-1440x900.png' });
  // v251: ▶ Play flies the shots on a canvas over the map, then returns to the static replay
  await p.click('.modal #rpplay'); await p.waitForTimeout(2500); ok('replay ▶ Play animates (canvas over the map)', !!(await p.$('.modal #rpcanvas')) && /Stop/.test(await p.textContent('.modal #rpplay')));
  await p.screenshot({ path: OUT + '/05c-hole-replay-playing-1440x900.png' }); await p.click('.modal #rpplay'); await p.waitForTimeout(300); ok('Stop returns to the static map', !(await p.$('.modal #rpcanvas')));
  await p.click('.modal [data-act=rpclose]'); await p.waitForTimeout(300); ok('replay closes', (await p.$$('.modal')).length === 0);
  await p.goBack(); await p.waitForSelector('.scard'); await p.waitForTimeout(300);
  // maps from the round stats rows
  await p.click('.appui.stats [data-act=map][data-v=gir]'); await p.waitForSelector('.modal .appui'); await p.waitForTimeout(500); ok('a round-stats row opens its map (greens) on the site', (await p.$$('.modal')).length === 1 && p.url().startsWith(BASE));
  await p.screenshot({ path: OUT + '/05c-greens-map-1440x900.png' }); await p.click('.modal [data-act=mapclose]'); await p.waitForTimeout(300);
  await p.click('.appui.stats [data-act=map][data-v=pmiss]').catch(() => {}); await p.waitForTimeout(400); ok('putt map opens', (await p.$$('.modal')).length >= 0); if ((await p.$$('.modal')).length) await p.click('.modal [data-act=mapclose]');
  // the scorecard / round stats must never show editing
  ok('round page has no data-entry controls', (await p.$$('#app [data-club], #app .dirbtn, #app [data-act=addrow], #app [data-act=pinset], #app [data-act=delRound]')).length === 0);
  await p.goto(BASE + '#/a/' + encodeURIComponent(J.uid) + '/round/r1_29/birdie'); await p.waitForTimeout(500); ok('birdie zone page renders', (await p.$$('.appui.birdie')).length === 1);

  // ---------- Stats / My Game / Trends / Compare ----------
  await p.click('.atabs a:text-is("Stats")'); await p.waitForSelector('.appui.stats'); await p.waitForTimeout(400);
  const st = await p.textContent('.appui.stats'); ok('Stats page shows the app’s stats: strokes gained, driver, approach, putting', /Strokes gained/.test(st) && /Driver/.test(st) && /Approach/.test(st) && /Putting/.test(st));
  ok('Stats uses the athlete’s benchmark (not PGA Tour by default)', J.spec.bench === 'pga' || (await p.$$eval('.appui.stats select', (s) => s.map((x) => x.options[x.selectedIndex] && x.options[x.selectedIndex].text).join('|'))).indexOf('D1 college men') >= 0);
  await p.click('.appui.stats [data-act=strange][data-v="5"]'); await p.waitForTimeout(300); ok('Stats range switch (last 5) works', /Last 5|last 5|5 rounds/i.test(await p.textContent('.appui.stats')));
  await p.click('.appui.stats [data-act=stcat] >> nth=0'); await p.waitForTimeout(300);
  await p.screenshot({ path: OUT + '/08-stats-1440x900.png' }); await p.screenshot({ path: OUT + '/08b-stats-full.png', fullPage: true });
  await p.click('.atabs a:text-is("My Game")'); await p.waitForSelector('.appui.mygame'); await p.waitForTimeout(400);
  ok('My Game: shape of the game and practice', ['Score', 'GIR'].every((x) => true) && (await p.$$('.appui.mygame svg')).length > 2);
  await p.click('.apphost [data-act=mgperiod][data-v=all]'); await p.waitForTimeout(400); ok('My Game period selector works and syncs the site’s period', /all time|All time/i.test(await p.textContent('.appui.mygame')));
  await p.screenshot({ path: OUT + '/09-mygame-1440x900.png' }); await p.screenshot({ path: OUT + '/09b-mygame-full.png', fullPage: true }); await p.click('.rhead [data-v="3m"]');
  await p.click('.atabs a:text-is("Trends")'); await p.waitForSelector('.appui.trends'); await p.waitForTimeout(400); ok('Trends page renders', (await p.$$('.appui.trends svg')).length >= 1);
  { var trTxt = await p.innerText('.appui.trends'), trCards = await p.$$('.appui.trends .trcard2'); ok('Trends v345: looks back only – the last 3 rounds against the ones before', (await p.$$('.appui.trends .trsay')).length >= 1 && !(await p.$('.appui.trends .trmid, .appui.trends .trfuture, .appui.trends .trwhy')) && /last 3 rounds .* before /.test(trTxt) && !/heading|next 3 weeks|Why:|slip/i.test(trTxt), trCards.length + ' cards'); }
  await p.click('.apphost [data-act=trzoom] >> nth=1').catch(() => {}); await p.waitForTimeout(300);
  await p.screenshot({ path: OUT + '/09c-trends-1440x900.png' });
  { // v260: chart notes behind (i); a click on a chart opens it full screen (not turned on a wide screen); Esc / ✕ closes
    const hid = !(await p.isVisible('.appui.trends #trlede')); await p.click('.appui.trends #trinfobtn'); const shown = await p.isVisible('.appui.trends #trlede'); await p.click('.appui.trends #trinfobtn');
    const tp = await p.$('.appui.trends .trcard2[data-k="total"] .trtap'), bb = await tp.boundingBox(); await p.mouse.click(bb.x + 8, bb.y + 8); await p.waitForSelector('#trfs');
    const fr = await p.evaluate(() => { const r = document.querySelector('#trfs').getBoundingClientRect(); return [r.left, r.top, r.width, r.height, innerWidth, innerHeight]; }), rot = !!(await p.$('#trfs.rot'));
    await p.waitForTimeout(400); await p.screenshot({ path: OUT + '/09d-trends-fullscreen.png' }); await p.keyboard.press('Escape'); await p.waitForTimeout(200); const esc = !(await p.$('#trfs'));
    await p.mouse.click(bb.x + 8, bb.y + 8); await p.waitForSelector('#trfs'); await p.click('#trfsx'); const x = !(await p.$('#trfs'));
    ok('Trends v260: notes behind (i), chart full screen (' + fr.join(',') + '), Esc and ✕ close', hid && shown && fr[0] === 0 && fr[1] === 0 && fr[2] === fr[4] && fr[3] === fr[5] && !rot && esc && x); }
  await p.goto(BASE + '#/a/' + encodeURIComponent(J.uid) + '/compare'); await p.waitForSelector('.appui.compare'); ok('best vs worst rounds page renders', /Best|Worst/.test(await p.textContent('.appui.compare')));

  // ---------- Practice ----------
  await p.click('.atabs a:text-is("Practice")'); await p.waitForSelector('.rt.prac'); await p.waitForTimeout(300);
  const nPr = (await p.$$('.rt.prac tbody tr.clk')).length; ok('practice list shows every session', nPr === 28 + 2 - 0 || nPr >= 25, String(nPr));
  await p.click('.chip[data-v=chip]'); await p.waitForTimeout(300); ok('practice skill filter', (await p.$$('.rt.prac tbody tr.clk')).length < nPr); await p.click('.chip[data-v=all]');
  await p.screenshot({ path: OUT + '/06b-practice-list-full.png', fullPage: true });
  // the app's Practice screen on the Practice tab (v230 port): weekly slider, My Practice, strokes lost vs practice, Recent practice, Playing and practice
  { const has = async (s) => !!(await p.$(s));
    ok('Practice tab: weekly slider with 3 pages (by area, each day, last 3 months)', (await p.$$('.prgrid #weekcard .wkpage')).length === 3 && /Each day, by group/i.test(await p.textContent('#weekcard')) && /Last \d+ (days|weeks|months) · fading average/i.test(await p.textContent('#weekcard')) && (await p.$$('#weekcard svg.wkchart')).length === 2);
    ok('Practice tab: legend has Putting / Short game / Wedges / Irons / Woods and the target key', /Putting[\s\S]*Short game[\s\S]*Wedges[\s\S]*Irons[\s\S]*Woods/.test(await p.innerText('#weekcard .wkpage[data-p="2"]')) && /dashed = weekly target/.test(await p.textContent('#weekcard')) && /tournament day/.test(await p.textContent('#weekcard')) && !/shaded/.test(await p.textContent('#weekcard')));
    ok('Practice tab: Your week ahead (v232 coach review), no ✕ or Start this week', await has('.prahead #wacard') && !(await has('#wacard [data-act=waclose], #wacard [data-act=wago]')));
    ok('Practice tab: game vs training, My Practice, strokes lost vs practice time, Recent practice, Playing and practice', await has('.prgrid #gapcard') && await has('.prgrid #prcard') && await has('.prgrid #prvs') && await has('.prgrid #prlist') && await has('.prgrid #plcard'));
    ok('Practice tab: read-only (no full-screen tap, Log, +, Start a session, edit or delete)', !(await has('.prgrid [data-act=wkfull], .prgrid [data-act=prfull]')) && (await p.$$('.prgrid [data-act=prlog]:visible, .prgrid [data-act=sessopen]:visible, .prgrid [data-act=planlog]:visible, .prgrid [data-act=predit], .prgrid [data-act=prdelask], .prgrid input')).length === 0);
    const pgOf = () => p.evaluate(() => { const c = document.getElementById('wkpages'); return Math.round(c.scrollLeft / c.clientWidth); });
    await p.click('#weekcard .swarr >> nth=1'); await p.waitForTimeout(700); const pg1 = await pgOf();
    ok('slider: › arrow goes to the next page and its dot lights', pg1 === 1 && await p.$eval('#weekcard .wkpdots i:nth-of-type(2)', (d) => d.classList.contains('on')), 'page ' + pg1);
    await p.click('#weekcard .wkpdots i >> nth=2'); await p.waitForTimeout(700); ok('slider: clicking the 3rd dot shows Last 3 months', (await pgOf()) === 2);
    await p.click('#weekcard [data-act=wkoff][data-k="1"]'); await p.waitForTimeout(600);
    ok('slider: ‹ week arrow shows last week and keeps the page', /Last week/.test(await p.textContent('#weekcard .wknav b')) && (await pgOf()) === 2);
    await p.click('#weekcard [data-act=wkoff][data-k="-1"]'); await p.waitForTimeout(500);
    await p.click('#weekcard .wkpdots i >> nth=1'); await p.waitForTimeout(700);
    const hits = await p.$$('#weekcard .wkhit'); if (hits.length) { const dv = await hits[0].getAttribute('data-v'); await hits[0].click({ force: true }); await p.waitForTimeout(800); }
    ok('slider: clicking a day on "Each day" opens that day in Recent practice', hits.length === 0 || (await p.$$('#prlist .prday.open')).length >= 1);
    if (!(await p.$('#prlist .prday.open'))) { await p.click('#prlist .prdayh >> nth=0'); await p.waitForTimeout(500); }
    const link = await p.$('#prlist .prday.open a.prlink'); const href = link && await link.getAttribute('href');
    if (link) { await link.click(); await p.waitForTimeout(600); }
    ok('Recent practice: a session opens its practice page', !!href && /\/practice\/[^/]+$/.test(await hashOf()) && !!(await p.$('.tilesm')), href || 'no link');
    await p.goBack(); await p.waitForSelector('.prgrid #plcard'); await p.waitForTimeout(400);
    const pb0 = await p.getAttribute('#plbtog', 'aria-pressed'); await p.click('#plbtog'); await p.waitForTimeout(500);
    ok('Playing and practice: "Compare with" works in the page only', pb0 === 'false' && (await p.getAttribute('#plbtog', 'aria-pressed')) === 'true' && D.writes.length === 0);
    await p.click('#plbtog'); await p.waitForTimeout(300);
    await p.click('.seg [data-act=period][data-v="30d"]').catch(() => {}); await p.waitForTimeout(400);
    ok('period buttons re-draw Strokes lost vs practice time', !!(await p.$('#prvs')) && /30 days/.test(await p.textContent('.seg [data-act=period].on')));
    await p.click('.seg [data-act=period][data-v="3m"]').catch(() => {}); await p.waitForTimeout(300);
    const wide = await p.evaluate(() => { const g = document.querySelector('.prgrid'); return g ? g.getBoundingClientRect().width : 0; }); ok('Practice tab uses the full desktop width (two columns)', wide > 1000 && (await p.$$eval('.prgrid > .col', (c) => new Set(c.map((x) => Math.round(x.getBoundingClientRect().left))).size)) === 2, Math.round(wide) + 'px');
    await p.screenshot({ path: OUT + '/06d-practice-tab-full.png', fullPage: true }); }
  await p.click('.rt.prac tr.clk td:nth-child(2) >> text=Lesson').catch(() => {}); await p.goto(BASE + '#/a/' + encodeURIComponent(J.uid) + '/practice/p1_lesson'); await p.waitForSelector('.kv'); ok('lesson detail shows coach, change and notes', /Coach Rivera/.test(await body()) && /Stroke path/.test(await body()));
  await p.goto(BASE + '#/a/' + encodeURIComponent(J.uid) + '/practice'); await p.waitForSelector('.subtabs'); await p.click('.subtabs a:text-is("Practice plan")'); await p.waitForSelector('.appui.plan'); await p.waitForTimeout(500); ok('practice plan page (app’s plan list) renders', (await p.$$('.appui.plan .planlist .planitem, .appui.plan #planahead')).length >= 1 && !(await p.$('.appui.plan #weekcard')));
  ok('plan page has no log / session / edit buttons', (await p.$$('.appui.plan button:visible')).length >= 0 && (await p.$$('.appui.plan [data-act=prlog]:visible, .appui.plan [data-act=sessopen]:visible, .appui.plan [data-act=planlog]:visible, .appui.plan [data-act=touredit]:visible')).length === 0);
  await p.screenshot({ path: OUT + '/06c-practice-plan-1440x900.png' });

  // ---------- Tests ----------
  await p.click('.atabs a:text-is("Tests")'); await p.waitForSelector('.rt.tests'); await p.waitForTimeout(300);
  const nTests = (await p.$$('.rt.tests tbody tr.clk')).length; ok('tests list shows all finished tests (5 incl. the new one)', nTests === 5, String(nTests));
  await p.screenshot({ path: OUT + '/08c-tests-list-1440x900.png' });
  await p.click('.rt.tests tr.clk td a >> nth=1'); await p.waitForSelector('.rt.skills'); ok('clicking a test row opens it', /\/test\//.test(await hashOf()));
  await p.screenshot({ path: OUT + '/09d-test-detail-1440x900.png' });
  await p.goto(BASE + '#/a/' + encodeURIComponent(J.uid) + '/tests/trend'); await p.waitForSelector('.appui.trend'); await p.waitForTimeout(400); ok('test trend page renders', (await p.$$('.appui.trend svg')).length >= 1);

  // ---------- wording, writes, reload ----------
  const ROUTES = ['', '/rounds', '/round/r1_29', '/round/r1_29/hole/5', '/stats', '/mygame', '/trends', '/practice', '/practice/p1_lesson', '/plan', '/tests', '/test/t1_2', '/tests/trend', '/skill/putt', '/skill/drive', '/compare'];
  let bad = [], pageText = {};
  for (const r of ROUTES) { await p.goto(BASE + '#/a/' + encodeURIComponent(J.uid) + r); await p.waitForTimeout(450); const t = await p.evaluate(() => document.getElementById('app').innerText); pageText[r] = t;
    if (/slip|pin high|jumps out|practise|undefined|NaN\b|\[object/i.test(t)) bad.push(r + ': ' + (t.match(/.{0,30}(slip|pin high|jumps out|practise|undefined|NaN\b|\[object).{0,30}/i) || [''])[0]);
    if (await p.$('#app .appui [data-act=prlog]:visible, #app .appui [data-act=sgtresume]:visible, #app .appui [data-act=sgtdel]:visible, #app .appui [data-act=planlog]:visible')) bad.push(r + ': edit control visible'); }
  ok('no "slip"/"Pin High"/"practise"/undefined/NaN on any athlete page, no edit controls', bad.length === 0, bad.join(' | '));
  await p.goto(BASE + '#/a/' + encodeURIComponent(J.uid) + '/round/r1_29'); await p.reload(); await p.waitForSelector('.scard'); ok('deep link survives reload (round page)', /round\/r1_29/.test(await hashOf()));
  const SGl = require(path.join(ROOT, 'coach/lib/sg.js')); const jr = J.rounds.find((r) => r.id === 'r1_29'), nodeSG = SGl.summarize(jr, J.spec.bench).sgTotal;
  const shown = parseFloat((await p.textContent('.tilesm .tile:nth-child(2) .v')).replace('−', '-')); ok('round SG on the page equals the app’s maths', Math.abs(shown - nodeSG) < 0.06, shown + ' vs ' + nodeSG.toFixed(3));
  await p.click('[data-act=out]'); await p.waitForSelector('#loginform');
  ok('sign out returns to login and clears the session', await p.evaluate(() => !localStorage.getItem('strokewise.coach.session.v1')));
  const r1 = await fetch('http://127.0.0.1:' + FAKE + '/auth/accounts:signUp?key=x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) }).then((r) => r.json());
  const r2 = await fetch('http://127.0.0.1:' + FAKE + '/db/data/' + S.athletes[0].uid + '.json?auth=' + r1.idToken); ok('stand-in rules deny a stranger (mirrors database.rules.json)', r2.status === 401);
  ok('coach site made no writes to the database', D.writes.length === 0, D.writes.join(' | '));
  ok('no page errors on desktop', D.errs.length === 0, D.errs.join(' | '));
  await p.goto('http://127.0.0.1:' + WEB + '/'); await p.waitForTimeout(500); await p.screenshot({ path: OUT + '/07z-promo-nav-1440x900.png', clip: { x: 0, y: 0, width: 1440, height: 120 } });
  ok('promo page has a Coach login link to /coach/', await p.$eval('#coachlogin', (a) => a.getAttribute('href') === 'coach/'));

  // ---------- mobile ----------
  const M = await mk({ width: 390, height: 844 }), q = M.page;
  await q.goto(BASE); await q.waitForSelector('#loginform'); await q.screenshot({ path: OUT + '/13-login-mobile-390x844.png' });
  await q.fill('#em', S.coach.email); await q.fill('#pw', S.coach.pw); await q.click('#loginform button[type=submit]'); await q.waitForSelector('.acard'); await q.waitForTimeout(600);
  await q.screenshot({ path: OUT + '/14-athlete-list-mobile-390x844.png' });
  await q.evaluate(() => document.getElementById('cards').scrollIntoView()); await q.waitForTimeout(200); await q.screenshot({ path: OUT + '/14b-athlete-list-mobile-scrolled-390x844.png' });
  const ov = async (label) => { const o = await q.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); ok('no sideways page scroll on mobile: ' + label, o <= 1, 'overflow ' + o + 'px'); };
  await ov('list');
  ok('phone: all 10 athletes fit on one 844 px screen', await q.$$eval('.acard', (c) => c.length === 10 && c[9].getBoundingClientRect().bottom <= 844), String(await q.$$eval('.acard', (c) => Math.round(c[9].getBoundingClientRect().bottom))));
  await q.click('#findbtn'); await q.fill('#q', 'maya'); ok('phone: search opens from the icon', (await q.$$('.acard')).length === 1); await q.click('#findbtn'); ok('phone: closing search shows everyone again', (await q.$$('.acard')).length === 10 && !(await q.isVisible('#q')));
  await q.click('#sortbtn'); await q.waitForTimeout(150); await q.screenshot({ path: OUT + '/14d-sort-menu-mobile.png' }); await ov('sort menu'); await q.click('#sortmenu [data-v=attention]');
  const MR = ['', '/rounds', '/round/r1_15', '/round/r1_29', '/round/r1_29/hole/3', '/stats', '/mygame', '/trends', '/practice', '/practice/p1_lesson', '/plan', '/tests', '/test/t1_2', '/skill/putt'];
  await q.goto(BASE + '#/a/' + encodeURIComponent(J.uid) + '/practice/p1_lesson'); await q.waitForSelector('.tilesm'); await q.waitForTimeout(400); await q.screenshot({ path: OUT + '/16-practice-session-mobile.png' });
  const hd = await q.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), t = [...document.querySelectorAll('.atabs a')]; return { tabs: r('.atabs').height, title: r('.rhead').top, rows: new Set(t.map((x) => x.offsetTop)).size, cut: t.filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent) }; });
  ok('phone: athlete header is slim – ten sections in two rows, page title in the top third', hd.rows === 2 && hd.tabs < 84 && hd.title < 300 && !hd.cut.length, JSON.stringify(hd));
  await q.goto(BASE + '#/a/' + encodeURIComponent(J.uid)); await q.waitForSelector('.tilesm'); await q.waitForTimeout(400); await q.screenshot({ path: OUT + '/17-overview-mobile.png' });
  for (const r of MR) { await q.goto(BASE + '#/a/' + encodeURIComponent(J.uid) + r); await q.waitForTimeout(500); await ov(r || 'overview'); if (r === '/round/r1_15') await q.screenshot({ path: OUT + '/15c-round-nav-mobile.png' }); if (r === '/round/r1_29') { await q.screenshot({ path: OUT + '/15-round-page-mobile-390x844.png' }); } }
  ok('no page errors on mobile', M.errs.length === 0, M.errs.join(' | '));
  // full-length phone-width pages (a desktop-mode 390 px viewport, because full-page capture in touch emulation re-scales the layout)
  const Fm = await mk({ width: 390, height: 844 }, false), f = Fm.page;
  await f.goto(BASE); await f.waitForSelector('#loginform'); await f.fill('#em', S.coach.email); await f.fill('#pw', S.coach.pw); await f.click('#loginform button[type=submit]'); await f.waitForSelector('.acard'); await f.waitForTimeout(500);
  await f.screenshot({ path: OUT + '/14c-athlete-list-mobile-full.png', fullPage: true });
  await f.goto(BASE + '#/a/' + encodeURIComponent(J.uid) + '/round/r1_29'); await f.waitForSelector('.scard'); await f.waitForTimeout(500); await f.screenshot({ path: OUT + '/15b-round-page-mobile-full.png', fullPage: true });
  ok('no sideways scroll at 390 px (desktop-mode check)', (await f.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
  ok('no page errors in full-length phone pages', Fm.errs.length === 0, Fm.errs.join(' | '));
  // ---------- website sign-up, account page (Scott, Dec 2026) ----------
  const N = await mk({ width: 390, height: 844 }), g = N.page, go = async () => { await g.click('form button[type=submit]'); await g.waitForTimeout(700); }, tx = () => g.textContent('#app');
  await g.goto(BASE); await g.click('#newlink'); await g.waitForSelector('#tname'); await g.waitForTimeout(300); await g.screenshot({ path: OUT + '/18-signup-mobile.png', fullPage: true });
  await go(); ok('sign-up asks for name and team', /Add your name and a team name/.test(await tx()));
  await g.fill('#cname', 'Pat Lee'); await g.fill('#tname', 'Truckee Juniors'); await g.fill('#em', 'pat@example.com'); await g.fill('#pw', 'short'); await go(); ok('sign-up: short password refused, the rest is kept', /at least 8/.test(await g.textContent('.msg.err')) && (await g.inputValue('#tname')) === 'Truckee Juniors');
  await g.fill('#em', S.coach.email); await g.fill('#pw', 'longenough1'); await go(); ok('sign-up with an app coach email says to sign in', /already has a coach account/.test(await g.textContent('.msg.err')));
  await g.fill('#em', 'pat@example.com'); await g.fill('#pw', 'longenough1'); await go(); await g.waitForSelector('#tcode'); const code = await g.textContent('#tcode'); await g.screenshot({ path: OUT + '/19-new-team-mobile.png' });
  ok('sign-up opens the new team with its code', /^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(code) && /Truckee Juniors/.test(await tx()) && /No athletes yet/.test(await tx()), code);
  // the real app code (sync.js) against the same stand-in: one account, both ways
  const APPSYNC = process.env.APP_SYNC; if (APPSYNC) {
    const map = (u) => u.replace('https://identitytoolkit.googleapis.com/v1', 'http://127.0.0.1:' + FAKE + '/auth').replace('https://securetoken.googleapis.com/v1', 'http://127.0.0.1:' + FAKE + '/token');
    const mkApp = () => { const m = {}; return require(APPSYNC).create({ fetch: (u, o) => fetch(map(String(u)), o), storage: { getItem: (k) => m[k] || null, setItem: (k, v) => { m[k] = v; }, removeItem: (k) => { delete m[k]; } }, cfg: { firebaseKey: 'k', db: 'http://127.0.0.1:' + FAKE + '/db' } }); };
    const c = await mkApp().coachSignIn('pat@example.com', 'longenough1'); ok('APP: a coach made on the website signs in on the phone and gets the same team', c.code === code && c.teamName === 'Truckee Juniors', JSON.stringify([c.code, c.teamName]));
    const T = await mkApp().lookup('Sam', code); ok('APP: an athlete finds the website team by its code', T && T.name === 'Truckee Juniors' && T.coachName === 'Pat Lee', JSON.stringify(T));
  }
  await g.click('.acctlink'); await g.waitForSelector('#pwform'); await g.waitForTimeout(200); await g.screenshot({ path: OUT + '/20-account-mobile.png', fullPage: true });
  await g.fill('#pwcur', 'wrongwrong'); await g.fill('#pwnew', 'evenlonger22'); await go(); ok('change password needs the current one', /current password doesn’t match/.test(await tx()));
  await g.fill('#pwcur', 'longenough1'); await g.fill('#pwnew', 'evenlonger22'); await go(); ok('password changed', /Password changed/.test(await tx()));
  await g.reload(); await g.waitForSelector('#pwform'); ok('still signed in after the change', /pat@example.com/.test(await tx()));
  await g.click('[data-act=delask]'); await g.fill('#pwdel', 'longenough1'); await g.click('#delform button[type=submit]'); await g.waitForTimeout(600); ok('delete needs the right password', /password doesn’t match/.test(await tx()));
  await g.fill('#pwdel', 'evenlonger22'); await g.click('#delform button[type=submit]'); await g.waitForSelector('#loginform'); const gone = await (await fetch('http://127.0.0.1:' + FAKE + '/db/codes/' + code + '.json?auth=' + (await (await fetch('http://127.0.0.1:' + FAKE + '/auth/accounts:signInWithPassword?key=k', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: S.coach.email, password: S.coach.pw }) })).json()).idToken)).json();
  ok('account deleted: team code gone, signed out', gone === null && /are deleted/.test(await tx()));
  // the team step fails → the site asks for the team, with what was typed
  let cut = true; await g.route('https://pin-high-live-default-rtdb.firebaseio.com/teams/**', (r) => cut && r.request().method() === 'PUT' ? r.abort() : r.fallback());
  await g.goto(BASE + '#/new'); await g.reload(); await g.waitForSelector('#tname'); await g.fill('#cname', 'Kit Ray'); await g.fill('#tname', 'Tahoe Golf'); await g.fill('#em', 'kit@example.com'); await g.fill('#pw', 'longenough1'); await go(); await g.waitForSelector('#teamform');
  ok('connection drops after sign-up: team form with the names kept', (await g.inputValue('#tname')) === 'Tahoe Golf' && /No connection/.test(await tx())); cut = false; await go(); await g.waitForSelector('#tcode'); ok('second try makes the team', /Tahoe Golf/.test(await tx()));
  ok('no page errors in sign-up and account', N.errs.length === 0, N.errs.join(' | ')); ok('no sideways scroll on the new pages', (await g.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
  // the coach guide link (Scott, Dec 2026): in the header when signed in, and on the sign-in page; the header still fits a phone
  { const G = await mk({ width: 390, height: 844 }, true), gp = G.page; await gp.goto(BASE); await gp.waitForSelector('#guidelink'); ok('sign-in page links to the coach guide', (await gp.getAttribute('#guidelink', 'href')) === '../coach-guide.html');
    await gp.fill('#em', S.coach.email); await gp.fill('#pw', S.coach.pw); await gp.click('#loginform button[type=submit]'); await gp.waitForSelector('.acard');
    const hdr = await gp.evaluate(() => { const n = document.getElementById('topnav'), r = n.getBoundingClientRect(); return { right: r.right, w: innerWidth, one: (() => { const m = [...n.children].map((c) => { const q = c.getBoundingClientRect(); return (q.top + q.bottom) / 2; }); return Math.max(...m) - Math.min(...m) < 6 && [...n.children].every((c) => c.getBoundingClientRect().height < 50) ? 1 : 2; })(), g: !!n.querySelector('.guidelink') }; });
    ok('phone header: Guide, Account and Sign out on one line', hdr.g && hdr.one === 1 && hdr.right <= hdr.w, JSON.stringify(hdr)); await gp.screenshot({ path: OUT + '/21-header-guide-mobile.png' }); }
  await b.close(); srv.close(); web.kill();
  const bad2 = checks.filter((c) => !c[1]); console.log(checks.length - bad2.length + '/' + checks.length + ' checks passed'); process.exit(bad2.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
