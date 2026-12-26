/* StrokeWise coach site – the screens. Sign in with the coach account made in the app, see every athlete on the team, open one for the detail.
 * Read-only: nothing here writes to the database. Hash routes: #/ (athletes) and #/a/<athlete id> (one athlete).
 */
(function () {
  'use strict';
  var CFG = window.COACH_CONFIG || {}, API = COACHAPI.create({ cfg: CFG }), CALC = COACHCALC, CH = COACHCHARTS, E = CH.esc;
  var LIBS = { SG: window.SG, MYGAME: window.MYGAME, TRENDS: window.TRENDS, SGTEST: window.SGTEST };
  var $app = document.getElementById('app'), $nav = document.getElementById('topnav');
  var LS = { period: 'strokewise.coach.period', mgPeriod: 'strokewise.coach.mgperiod', sort: 'strokewise.coach.sort', seen: 'strokewise.coach.seen.v1', seen2: 'strokewise.coach.seen.v2' };
  var ST = { team: null, athletes: {}, loaded: false, busy: false, err: '', last: 0, period: lsGet(LS.period) || '3m', mgPeriod: lsGet(LS.mgPeriod) || '', sort: lsGet(LS.sort) || 'attention', menu: false, find: false, q: '', login: { msg: '', err: '', busy: false, reset: false, email: '' }, team1: {}, acct: {}, sums: {}, showAll: false, bl: {} };
  // the athlete list's sort menu (Scott, Dec 2026)
  var SORTS = [['attention', 'Needs attention'], ['round', 'New round'], ['tour', 'New tournament'], ['up', 'Upcoming tournament'], ['best', 'Most improved'], ['quiet', 'Gone quiet'], ['name', 'Name']];
  if (!SORTS.some(function (o) { return o[0] === ST.sort; })) ST.sort = 'attention'; // a sort saved before the new menu
  if (!CALC.PERIODS.some(function (p) { return p.id === ST.period; })) ST.period = '3m';
  if (ST.mgPeriod && !CALC.PERIODS.some(function (p) { return p.id === ST.mgPeriod; }) && !/^r[1-4]$/.test(ST.mgPeriod)) ST.mgPeriod = '';
  var CUR = '';
  var DAY = 864e5, MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  // What is "New": an item that arrived after the coach first saw the athlete and has not been opened yet. { <coach uid>: { <athlete uid>: { base: time, ids: { <item id>: 1 } } } }
  function seenMap() { try { return JSON.parse(lsGet(LS.seen2) || '{}') || {}; } catch (e) { return {}; } }
  function seenKey() { var s = API.session(); return s ? s.uid : ''; }
  function seenSave(m) { lsSet(LS.seen2, JSON.stringify(m)); }
  function seenFor(uid) { var m = seenMap(), e = (m[seenKey()] || {})[uid]; if (e) return e;
    try { var old = JSON.parse(lsGet(LS.seen) || '{}') || {}, t = (old[seenKey()] || {})[uid]; if (t) return { base: t, ids: {} }; } catch (e2) {} return { base: 0, ids: {} }; }
  function seenPut(uid, f) { var m = seenMap(), k = seenKey(); m[k] = m[k] || {}; var e = m[k][uid] || seenFor(uid); f(e); e.ids = e.ids || {}; m[k][uid] = e; seenSave(m); ST.sums = {}; }
  function markItem(uid, id) { if (!id) return; var e = seenFor(uid); if (e.ids && e.ids[id]) return; seenPut(uid, function (x) { x.ids = x.ids || {}; x.ids[id] = 1; }); }
  function isNewItem(uid, kind, id) { var sn = seenFor(uid), it = (ST.athletes[uid][kind] || []).filter(function (x) { return x.id === id; })[0]; return !!(it && sn.base && CALC.itemT(it) > sn.base && !(sn.ids || {})[id]); }
  function markAll(uid) { seenPut(uid, function (x) { x.base = Date.now(); x.ids = {}; }); }

  // ---------- helpers ----------
  function fd(t, withYear) { if (!t) return '–'; var d = new Date(t); return MON[d.getMonth()] + ' ' + d.getDate() + (withYear || d.getFullYear() !== new Date().getFullYear() ? ', ' + d.getFullYear() : ''); }
  function ago(t) { var m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) === 1 ? 'yesterday' : Math.round(m / 1440) + ' days ago'; }
  function par(n) { return n === 0 ? 'E' : (n > 0 ? '+' : '−') + Math.abs(n); }
  function sgHTML(v, d) { if (v == null) return '<span class="muted">–</span>'; return '<span class="sgv ' + (v > 0.049 ? 'pos' : v < -0.049 ? 'neg' : '') + '">' + CALC.fmtSG(v, d) + '</span>'; }
  function H(uid, rest) { return '#/a/' + encodeURIComponent(uid) + (rest ? '/' + rest : ''); }
  function hm(min) { min = Math.round(min || 0); var h = Math.floor(min / 60), m = min % 60; return h ? h + 'h' + (m ? ' ' + m + 'm' : '') : m + 'm'; }
  // Scott: "New practice" when it's only practice (no count), "New: 1 round, practice" otherwise
  function newLead(f) { return f.parts.length === 1 && f.parts[0].kind === 'practice' ? 'New ' : 'New: '; }
  function flagsHTML(flags, uid) {
    return '<div class="flags">' + flags.map(function (f) { var ic = '<i>' + (f.tone === 'red' ? '!' : f.tone === 'amber' ? '•' : '+') + '</i>';
      if (f.parts) return '<div class="flagrow ' + f.tone + '">' + ic + newLead(f) + f.parts.map(function (p) { return '<a href="' + H(uid, p.to) + '">' + E(p.text) + '</a>'; }).join(', ') + '<span class="sp"></span><button class="linkbtn" data-act="markall" data-uid="' + E(uid) + '">Mark all as seen</button></div>';
      return '<a class="flagrow ' + f.tone + '" href="' + H(uid, f.to || '') + '">' + ic + E(f.text) + '<span class="go">View ›</span></a>'; }).join('') + '</div>'; }
  // each athlete's own tile colour: in the order they joined, so no two share one until there are more than 12, and it stays theirs. White text reads on all of them (4.5:1 or better).
  var TILES = ['#6b4aa3', '#2b66a6', '#85590a', '#2c7446', '#a3404c', '#1f7070', '#a34d1a', '#4a4fb0', '#8f3f86', '#5a6b1e', '#4d6275', '#7a4b3a'];
  function tileColors(S) { var C = {}; S.slice().sort(function (a, b) { return (a.joined || 0) - (b.joined || 0) || (a.uid < b.uid ? -1 : 1); }).forEach(function (s, i) { C[s.uid] = TILES[i % TILES.length]; }); return C; }
  function periodName(id) { return CALC.PERIODS.filter(function (p) { return p.id === id; })[0].name; }
  function authMsg(e) { var m = String(e && (e.message || e.code) || '');
    return /INVALID_LOGIN|INVALID_PASSWORD|EMAIL_NOT_FOUND|INVALID_CREDENTIAL/.test(m) ? 'Email or password doesn’t match.' : /INVALID_EMAIL|MISSING_EMAIL/.test(m) ? 'That email doesn’t look right.' : /MISSING_PASSWORD/.test(m) ? 'Type your password.' : /EMAIL_EXISTS/.test(m) ? 'That email already has a coach account. Sign in instead, with the same password as in the app.' : /WEAK_PASSWORD|PASSWORD_DOES_NOT_MEET/.test(m) ? 'Pick a longer password, at least 8 characters.' :
      /TOO_MANY/.test(m) ? 'Too many tries. Wait a few minutes and try again.' : /USER_DISABLED/.test(m) ? 'This account is disabled.' : e && e.code === 'offline' ? 'No connection. Try again with a signal.' : /API_KEY|referer|REFERER/i.test(m) ? 'Sign-in isn’t set up for this address yet.' : 'Something went wrong: ' + m; }

  // ---------- local copy of the athletes (IndexedDB), so a return visit shows data straight away ----------
  function idb() { return new Promise(function (ok, no) { try { var r = indexedDB.open('strokewise-coach', 1); r.onupgradeneeded = function () { r.result.createObjectStore('kv'); }; r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; } catch (e) { no(e); } }); }
  function idbGet(k) { return idb().then(function (d) { return new Promise(function (ok) { var q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = function () { ok(q.result || null); }; q.onerror = function () { ok(null); }; }); }).catch(function () { return null; }); }
  function idbSet(k, v) { return idb().then(function (d) { return new Promise(function (ok) { var t = d.transaction('kv', 'readwrite'); if (v == null) t.objectStore('kv').delete(k); else t.objectStore('kv').put(v, k); t.oncomplete = ok; t.onerror = ok; }); }).catch(function () {}); }
  function cacheKey() { var s = API.session(); return s ? 'athletes:' + s.uid : null; }

  // ---------- data ----------
  function signedOut(msg) { API.signOut(); var k = cacheKey(); ST.team = null; ST.athletes = {}; ST.sums = {}; ST.loaded = false; ST.login.err = msg || ''; ST.login.msg = ''; route(); }
  function start() {
    if (!API.session()) { route(); return; }
    ST.loaded = false; route();
    var key = cacheKey();
    API.team().then(function (team) {
      ST.team = team || false;
      if (!team) { ST.loaded = true; route(); return; }
      return idbGet(key).then(function (c) { if (c && c.team === team.team) { ST.athletes = c.athletes || {}; ST.last = c.at || 0; ST.loaded = true; route(); } return pull(); });
    }).catch(function (e) { if (e.code === 'signedout' || e.code === 'denied') signedOut('Please sign in again.'); else { ST.err = authMsg(e); ST.loaded = true; route(); } });
  }
  function pull(quiet) {
    if (ST.busy || !ST.team) return Promise.resolve(); ST.busy = true; if (!quiet) route();
    return API.pull(ST.team.team, ST.athletes).then(function (P) {
      ST.busy = false; ST.err = ''; ST.last = Date.now(); ST.athletes = P.athletes; ST.loaded = true; ST.sums = {};
      var m = seenMap(), k = seenKey(); m[k] = m[k] || {}; Object.keys(P.athletes).forEach(function (u) { if (!m[k][u]) { var o = seenFor(u); m[k][u] = o.base ? o : { base: Date.now(), ids: {} }; } }); seenSave(m); // "New" counts from the first look
      idbSet(cacheKey(), { team: ST.team.team, athletes: ST.athletes, at: ST.last }); route();
    }, function (e) { ST.busy = false; if (e.code === 'signedout' || e.code === 'denied') { signedOut('Please sign in again.'); return; } ST.err = e.code === 'offline' ? 'No signal. Showing what was here last time.' : authMsg(e); ST.loaded = true; route(); });
  }
  function sums() { // one summary per athlete for the chosen time frame
    return Object.keys(ST.athletes).map(function (u) { var key = u + '|' + ST.period, A = ST.athletes[u];
      if (!ST.sums[key]) { try { ST.sums[key] = CALC.summary(A, LIBS, { period: ST.period, seen: seenFor(u) }); } catch (e) { if (window.console) console.error(e); ST.sums[key] = { uid: u, name: A.name, bl: 'pga', blName: '', n: 0, last: null, flags: [], attention: 0, reds: 0, ambers: 0, trend: { dir: null }, sg: null, periodRounds: 0, lastAct: 0, joined: 0 }; } }
      return ST.sums[key]; });
  }
  function needs(s) { return s.reds > 0 || s.flags.some(function (f) { return f.kind === 'quiet'; }); } // red tags, or no rounds in 3+ weeks

  // ---------- views ----------
  function setNav() {
    var s = API.session();
    $nav.innerHTML = s ? '<a class="guidelink" href="../coach-guide.html">Guide</a><a class="acctlink" href="#/account" title="' + E(s.email) + '">Account</a><button class="btn sec sm" data-act="out">Sign out</button>' : '<a href="../">Home</a>';
  }
  function route() {
    setNav();
    if (!API.session()) { document.title = 'Coach sign in – Strokewise'; return loginView(); }
    if (!ST.loaded) { document.title = 'Coach dashboard – Strokewise'; $app.innerHTML = '<div class="wrap dash"><div class="skel" style="height:90px"></div><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>'; return; }
    if (location.hash === '#/account') return accountView();
    if (ST.team === false) return noTeamView();
    var m = /^#\/a\/([^/?]+)(?:\/([^?]*))?(?:\?(.*))?$/.exec(location.hash || '');
    if (m && ST.athletes[decodeURIComponent(m[1])]) { var uid = decodeURIComponent(m[1]), parts = (m[2] || '').split('/').filter(Boolean);
      if (!parts.length || parts[0] === 'overview') return athleteView(uid); return athletePage(uid, parts, m[3] || ''); }
    document.title = (ST.team ? ST.team.name + ' – ' : '') + 'Coach dashboard – Strokewise';
    return listView();
  }
  function field(id, label, type, val, extra) { return '<label for="' + id + '">' + label + '</label><input type="' + type + '" id="' + id + '" value="' + E(val || '') + '" ' + (extra || '') + ' required>'; }
  function msgs(o) { return (o.err ? '<p class="msg err" role="alert">' + E(o.err) + '</p>' : '') + (o.msg ? '<p class="msg ok" role="status">' + E(o.msg) + '</p>' : ''); }
  function teamFields(o) { return field('cname', 'Your name', 'text', o.name, 'autocomplete="name" maxlength="60" placeholder="Coach Rivera"') + field('tname', 'Team name', 'text', o.team, 'autocomplete="organization" maxlength="60" placeholder="Lakeridge High Golf"'); }
  function loginView() {
    var L = ST.login, nu = location.hash === '#/new' && !L.reset; document.title = (nu ? 'Create a coach account' : 'Coach sign in') + ' – Strokewise';
    $app.innerHTML = '<div class="login"><div class="wrap"><div>' +
      '<span class="eyebrow">For coaches</span><h1>Every athlete’s game, <em style="font-style:normal;color:var(--green)">in one place.</em></h1>' +
      '<p class="lede">See your whole team: strokes gained, rounds, trends and short game tests. Free for coaches.</p>' +
      '<ol class="flow"><li><b>Create</b> your coach account here or in the Strokewise app. It’s the same account in both.</li><li><b>Send</b> athletes your team code.</li><li><b>They join</b> in the app, and their rounds arrive on their own.</li></ol></div>' +
      '<form class="card signin" id="loginform" novalidate><h2>' + (L.reset ? 'Reset your password' : nu ? 'Create your coach account' : 'Coach sign in') + '</h2>' + msgs(L) +
      (nu ? teamFields(L) : '') + field('em', 'Email', 'email', L.email, 'autocomplete="username" inputmode="email"') +
      (L.reset ? '' : field('pw', nu ? 'Password <small>at least 8 characters</small>' : 'Password', 'password', '', 'autocomplete="' + (nu ? 'new' : 'current') + '-password"')) +
      '<button class="btn pri" type="submit"' + (L.busy ? ' disabled' : '') + '>' + (L.busy ? 'One moment…' : L.reset ? 'Send reset link' : nu ? 'Create account' : 'Sign in') + '</button>' +
      (nu ? '<p class="fine">By creating an account you agree to how we handle data in our <a href="../privacy.html">privacy policy</a>.</p>' : '<div class="alt">' + (L.reset ? '<button type="button" class="linkbtn" data-act="back">Back to sign in</button>' : '<button type="button" class="linkbtn" data-act="forgot">Forgot password?</button>') + '</div>') +
      '<p class="newcoach"><a href="../coach-guide.html" id="guidelink">How coaching works ›</a></p><p class="newcoach">' + (nu ? 'Already coach in the app, or have an account? <a href="#/">Sign in</a>' : 'New coach? <a href="#/new" id="newlink">Create a free account</a>') + '</p></form></div></div>';
    var f = [].slice.call(document.querySelectorAll('#loginform input')), e = f.filter(function (x) { return !x.value; })[0]; if (e) e.focus();
  }
  // signed in, but no team yet (the team step failed, or the team was deleted)
  function noTeamView() {
    var o = ST.team1; document.title = 'Create your team – Strokewise';
    $app.innerHTML = '<div class="wrap dash"><form class="card signin solo" id="teamform" novalidate><h2>Create your team</h2><p class="muted">Your account is ready. Name your team to get a team code.</p>' + msgs(o) + teamFields(o) +
      '<button class="btn pri" type="submit"' + (o.busy ? ' disabled' : '') + '>' + (o.busy ? 'One moment…' : 'Create team') + '</button></form></div>';
  }
  function accountView() {
    var o = ST.acct, T = ST.team || {}, s = API.session(); document.title = 'Account – Strokewise';
    $app.innerHTML = '<div class="wrap dash acct"><div class="navrow"><a class="up" href="#/">‹ All athletes</a></div><div class="head ahead1"><div class="t"><h1>Account</h1></div></div>' + msgs(o) +
      '<div class="card"><dl class="kv"><dt>Email</dt><dd>' + E(s.email) + '</dd>' + (T.team ? '<dt>Name</dt><dd>' + E(T.coachName || '–') + '</dd><dt>Team</dt><dd>' + E(T.name) + '</dd><dt>Code</dt><dd><b>' + E(T.code) + '</b></dd>' : '') + '</dl>' +
      '<p class="fine">To coach on your phone, open the Strokewise app, go to Settings, then “I’m a coach”, and sign in with this email and password. Your team and athletes are already there.</p></div>' +
      '<form class="card" id="pwform" novalidate><h3>Change password</h3><input type="email" autocomplete="username" value="' + E(s.email) + '" hidden>' + field('pwcur', 'Current password', 'password', '', 'autocomplete="current-password"') + field('pwnew', 'New password <small>at least 8 characters</small>', 'password', '', 'autocomplete="new-password"') +
      '<button class="btn sec sm" type="submit"' + (o.busy ? ' disabled' : '') + '>Change password</button><p class="fine">This also changes it for the app. You may need to sign in again there.</p></form>' +
      '<div class="card"><h3>Delete account</h3><p class="muted">Deletes your team, its code and your sign-in, here and in the app. Your athletes keep their rounds on their phones. This can’t be undone.</p>' +
      (o.del ? '<form id="delform" novalidate><input type="email" autocomplete="username" value="' + E(s.email) + '" hidden>' + field('pwdel', 'Type your password to delete the account', 'password', '', 'autocomplete="current-password"') + '<button class="btn danger sm" type="submit"' + (o.busy ? ' disabled' : '') + '>' + (o.busy ? 'Deleting…' : 'Delete account and team') + '</button> <button type="button" class="btn sec sm" data-act="delno">Keep account</button></form>'
        : '<button class="btn sec sm" data-act="delask">Delete account…</button>') + '</div></div>' + footer();
  }
  function copyTxt() { var T = ST.team; return 'Join ' + (T.name || 'my team') + ' on Strokewise so I can see your rounds: ' + (CFG.inviteBase || '') + encodeURIComponent(T.code) + ' (or open the app, go to Settings, Connect to a coach, and enter ' + T.code + ').'; }
  function footer() { return '<footer class="cf"><div class="wrap">Read-only view of what your athletes choose to share. An athlete can stop sharing any time in the app, and then disappears from this list. <a href="../privacy.html">Privacy</a> · <a href="../support.html">Support</a></div></footer>'; }

  function sorted(S) {
    var q = ST.q.trim().toLowerCase(); return CALC.sortList(S.filter(function (s) { return !q || s.name.toLowerCase().indexOf(q) >= 0; }), ST.sort);
  }
  // one athlete = one solid tile: name, one line for the coach, average score. Everything else is a tap away.
  function cardHTML(s, color) {
    var a5 = s.trend && s.trend.a5, note = CALC.noteFor(s, ST.sort), bang = note.kind === 'attention' || note.kind === 'quiet';
    return '<a class="acard" data-uid="' + E(s.uid) + '" href="' + H(s.uid) + '" style="background:' + color + '"><span class="amain"><span class="nm">' + E(s.name) + '</span>' +
      '<span class="anote" data-kind="' + note.kind + '">' + (bang ? '<i class="abang" role="img" aria-label="Needs attention">!</i>' : '') + '<span>' + E(note.text) + '</span></span></span>' +
      '<b class="ascore" aria-label="' + (a5 != null ? 'Average score ' + a5.toFixed(1) : 'No full rounds yet') + '">' + (a5 != null ? a5.toFixed(1) : '–') + '</b></a>';
  }
  function ico(d) { return '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; }
  function listView() {
    var T = ST.team, S = sums(), rows = sorted(S), n = S.length, colors = tileColors(S);
    var h = '<div class="wrap dash"><div class="lhead"><div><h1>' + E(T.name || 'My team') + '</h1><div class="sub">' + n + ' athlete' + (n === 1 ? '' : 's') + ' · Code <b id="tcode">' + E(T.code || '–') + '</b><span id="upd"' + (ST.busy || ST.err ? '' : ' class="calm"') + '> · ' + (ST.busy ? 'Updating…' : ST.err ? E(ST.err) : ST.last ? 'Updated ' + ago(ST.last) : '') + '</span></div></div>' +
      '<button class="btn sec sm" data-act="copycode">Invite</button></div>';
    if (!n) {
      h += '<div class="card empty"><h2>No athletes yet</h2><p class="muted">Athletes appear here after their first sync.</p><ol class="flow"><li><b>Send</b> athletes your invite: <b>' + E(T.code) + '</b></li><li><b>They join</b> in the app: Settings, then Connect to a coach.</li><li><b>Rounds arrive</b> on their own.</li></ol><p><button class="btn pri" data-act="copycode">Invite</button> <button class="btn sec" data-act="refresh">Refresh</button></p></div>';
    } else {
      h += '<div class="lbar' + (ST.find || ST.q ? ' find' : '') + '"><div class="sortbox"><button id="sortbtn" data-act="sortmenu" aria-expanded="' + ST.menu + '" aria-controls="sortmenu"><span>' + SORTS.filter(function (o) { return o[0] === ST.sort; })[0][1] + '</span>' + ico('M5 7l4 4 4-4') + '</button>' +
        (ST.menu ? '<div id="sortmenu" role="group" aria-label="Sort athletes by">' + SORTS.map(function (o) { var on = o[0] === ST.sort, c = S.filter(function (s) { return s.notes && s.notes[o[0]]; }).length;
          return '<button data-act="sortby" data-v="' + o[0] + '" aria-pressed="' + on + '"' + (on ? ' class="on"' : '') + '><span>' + o[1] + '</span>' + (o[0] === 'name' ? '' : '<em>' + c + '</em>') + '</button>'; }).join('') + '</div>' : '') + '</div>' +
        '<button class="icobtn" id="findbtn" data-act="find" aria-label="Search athletes" aria-expanded="' + !!(ST.find || ST.q) + '">' + ico('M13.5 8a5.5 5.5 0 1 1-11 0a5.5 5.5 0 0 1 11 0M12.2 12.2L16 16') + '</button>' +
        '<input type="search" id="q" placeholder="Search athletes" aria-label="Search athletes" value="' + E(ST.q) + '">' +
        '<button class="icobtn" data-act="refresh" aria-label="Refresh"' + (ST.busy ? ' disabled' : '') + '>' + ico('M15 9a6 6 0 1 1-1.8-4.3L15 6.5M15 2.5v4h-4') + '</button><button class="btn sec sm" data-act="csv">CSV</button></div>';
      h += '<div class="cards" id="cards">' + (rows.length ? rows.map(function (s) { return cardHTML(s, colors[s.uid]); }).join('') : '<p class="muted">No athlete matches “' + E(ST.q) + '”.</p>') + '</div>' +
        '<p class="note">Score = average of the last 5 full rounds.</p>';
    }
    $app.innerHTML = h + '</div>' + footer();
  }

  // ----- one athlete -----
  function catBars(D) {
    var max = Math.max(1.5, Math.max.apply(null, D.cats.map(function (c) { return c.value == null ? 0 : Math.abs(c.value); }))); max = Math.ceil(max * 2) / 2;
    var rows = D.cats.map(function (c) {
      var w = c.value == null ? 0 : Math.min(50, Math.abs(c.value) / max * 50), side = c.value != null && c.value < 0 ? 'right:50%;width:' + w + '%' : 'left:50%;width:' + w + '%';
      var bar = c.value == null ? '' : '<u class="' + (c.solid ? (c.value < 0 ? 'n' : 'p') : 'l') + '" style="' + side + '"></u>';
      var dl = c.delta == null ? '' : '<small class="' + (c.delta >= 0.25 ? 'pos' : c.delta <= -0.25 ? 'neg' : 'muted') + '">' + CALC.fmtSG(c.delta) + ' vs usual</small>';
      return '<a class="catrow" href="' + H(CUR, 'skill/' + c.k) + '"><div class="nm"><b>' + c.name + '</b><span>' + c.sub + '</span></div><div class="track" role="img" aria-label="' + c.name + ' ' + (c.value == null ? 'no shots' : CALC.fmtSG(c.value) + ' strokes per round') + '">' + bar + '</div>' +
        '<div class="val">' + (c.value == null ? '<span class="muted">no shots</span>' : sgHTML(c.value) + (c.solid ? '' : '<small class="muted">few shots</small>') + dl) + '</div></a>'; }).join('');
    return rows + '<div class="axis"><span>−' + max + '</span><span>benchmark</span><span>+' + max + '</span></div>';
  }
  function practiceHTML(D, A) {
    if (A.profile && A.profile.mode === 'stats') return '<p class="muted">This athlete turned practice logging off.</p>';
    if (!D.prac) return '<p class="muted">No practice logged in this time frame.</p><p class="note"><a href="' + H(CUR, 'practice') + '">Practice log ›</a></p>';
    var P = D.prac, h = '';
    if (!D.vs) return '<p class="headline">' + P.hm + ' in ' + P.sessions + ' session' + (P.sessions === 1 ? '' : 's') + '</p><p class="muted">No strokes lost to the benchmark in this time frame, so there is nothing to compare.</p>';
    var g = D.vs.gap;
    h += '<p class="headline">' + (g ? E(g.name) + ' is ' + Math.round(g.lostShare * 100) + '% of strokes lost but ' + Math.round(g.timeShare * 100) + '% of practice time.' : 'Practice time is close to where the strokes go.') + '</p>';
    h += '<p class="sub">' + P.hm + ' in ' + P.sessions + ' session' + (P.sessions === 1 ? '' : 's') + (P.lessons ? ' · ' + P.lessons + ' lesson' + (P.lessons === 1 ? '' : 's') + ' logged' : '') + '.</p>';
    h += D.vs.rows.map(function (r) { var l = Math.round(r.lostShare * 100), t = Math.round(r.timeShare * 100);
      return '<div class="pvrow' + (g && g.k === r.k ? ' gap' : '') + '"><span>' + r.name + '</span><div class="pvbars"><div class="pvb l"><u style="width:' + l + '%"></u></div><div class="pvb t"><u style="width:' + t + '%"></u></div></div><em><b class="lo">' + l + '%</b> · <b class="ti">' + t + '%</b></em></div>'; }).join('');
    return h + '<div class="radarwrap"><div class="legend"><span><i style="background:#e2705c"></i>Share of strokes lost</span><span><i style="background:#2f6fc9"></i>Share of practice time</span></div></div><p class="note"><a href="' + H(CUR, 'practice') + '">Practice log ›</a> · <a href="' + H(CUR, 'plan') + '">Practice plan ›</a></p>';
  }
  function testsHTML(D, A) {
    if (!D.tests.length) return '<p class="muted">No short game test finished yet.</p>';
    var T = D.tests.slice(0, 6), cols = CALC.TEST_CATS;
    var h = '<div class="scroll"><table class="rt tests"><thead><tr><th>Date</th>' + cols.map(function (c) { return '<th>' + c.name + '</th>'; }).join('') + '</tr></thead><tbody>';
    T.forEach(function (t, i) { var prev = D.tests[i + 1];
      var u = H(CUR, 'test/' + encodeURIComponent(t.id)); h += '<tr class="clk" data-href="' + u + '"><td><a href="' + u + '">' + fd(t.t, true) + '</a>' + (isNewItem(CUR, 'tests', t.id) ? '<span class="tag new">New</span>' : '') + '</td>' + cols.map(function (c) { var v = t.cats[c.k], p = prev && prev.cats[c.k], dv = v != null && p != null ? v - p : null;
        return '<td>' + (v == null ? '<span class="muted">–</span>' : sgHTML(v, 2) + (dv != null && Math.abs(dv) >= 0.03 ? ' <small class="' + (dv > 0 ? 'pos' : 'neg') + '">' + (dv > 0 ? '▲' : '▼') + '</small>' : '')) + '</td>'; }).join('') + '</tr>'; });
    return h + '</tbody></table></div><p class="note">Strokes gained per shot against the benchmark. The same shots every test. ▲ better and ▼ worse than the test before. <a href="' + H(CUR, 'tests') + '">All tests ›</a></p>';
  }
  function roundsHTML(D) {
    var all = D.allRounds, rows = ST.showAll ? all.slice(0, 40) : all.slice(0, 12), C = CALC.CATS;
    if (!all.length) return '<p class="muted">No finished rounds yet.</p>';
    var h = '<div class="scroll"><table class="rt"><thead><tr><th>Date</th><th class="l">Course</th><th>Score</th><th>To par</th><th>SG</th>' + C.map(function (c) { return '<th>' + c.name + '</th>'; }).join('') + '</tr></thead><tbody>';
    rows.forEach(function (r) { var u = H(CUR, 'round/' + encodeURIComponent(r.id)); h += '<tr class="clk" data-href="' + u + '"><td><a href="' + u + '">' + fd(r.t, true) + '</a></td><td class="l" title="' + E(r.course) + '">' + E(r.course) + (r.play === 'tournament' ? '<span class="tag">Tournament</span>' : '') + (isNewItem(CUR, 'rounds', r.id) ? '<span class="tag new">New</span>' : '') + '</td><td><b>' + r.strokes + '</b>' + (r.full ? '' : ' <small class="muted">' + r.holes + ' holes</small>') + '</td><td>' + par(r.toPar) + '</td><td>' + sgHTML(r.sg) + '</td>' +
      C.map(function (c) { return '<td>' + (r.cats[c.k].n ? sgHTML(r.cats[c.k].sg) : '<span class="muted">–</span>') + '</td>'; }).join('') + '</tr>'; });
    h += '</tbody></table></div>';
    h += '<p class="note"><a href="' + H(CUR, 'rounds') + '">Open all ' + all.length + ' rounds ›</a>' + (all.length > 12 ? ' · <button class="linkbtn" data-act="showall">' + (ST.showAll ? 'Show the latest 12' : 'Show 12 more') + '</button>' : '') + '</p>';
    return h + '<p class="note">Strokes gained per round, by skill. The six skills add up to the round’s total.</p>';
  }
  // v382: the athlete's game changes for a chart. pts = [{ t, v }], spokes = that chart's part of the game (null = all of it), low = lower is better
  function gameMarks(A, pts, spokes, low) { var C = window.CHANGES; if (!C || !A) return []; var L = C.forSpokes(C.list(A.profile && A.profile.changes || [], window.MYGAME.validPractice(A.practice || [])), spokes), P = pts.filter(function (p) { return p.v != null; });
    return L.map(function (c, i) { var E = C.effect(P, L, i); return { t: c.t, what: c.what, t0: E.t0, before: E.before, after: E.after, tone: E.d == null || E.steady ? '' : (low ? E.d < 0 : E.d > 0) ? 'up' : 'down' }; }); }
  function trendsHTML(D, uid) {
    var A = ST.athletes[uid], gm = function (f, sp, low) { return gameMarks(A, D.series.map(function (p) { return { t: p.t, v: f(p) }; }), sp, low); };
    var S = D.series; if (S.length < 2) return '<p class="muted">Charts start after two finished rounds.</p>';
    var tip = function (p, v) { return fd(p.t, true) + ' · ' + p.course + ' · ' + v; };
    var score = CH.line({ marks: gm(function (p) { return p.strokes; }, null, true), label: 'Score per round', yFmt: function (v) { return Math.round(v); }, series: [
      { pts: S.map(function (p) { return { t: p.t, v: p.strokes, tip: tip(p, p.strokes) }; }), dots: true, line: false, color: '#9bb7a5' },
      { pts: S.map(function (p, i) { return { t: p.t, v: D.scoreAvg[i] }; }), color: '#0b5d1e' }] });
    var sg = CH.line({ marks: gm(function (p) { return p.sg18; }, null), label: 'Strokes gained per round', zero: true, yFmt: function (v) { return CALC.fmtSG(v); }, series: [
      { pts: S.map(function (p) { return { t: p.t, v: p.sg18, tip: tip(p, CALC.fmtSG(p.sg18)) }; }), dots: true, line: false, color: '#9bb7a5' },
      { pts: S.map(function (p, i) { return { t: p.t, v: D.sgAvg[i] }; }), color: '#0b5d1e' }] });
    // v240 (Scott): every SG chart has the same line – dots are rounds, the line is the average of the last 3 rounds with shots in that skill
    var minis = CALC.CATS.map(function (c) {
      var pts = S.map(function (p) { return { t: p.t, v: p.cats[c.k], tip: tip(p, CALC.fmtSG(p.cats[c.k])) }; }), vals = pts.filter(function (p) { return p.v != null; }).slice(-D.lineN).map(function (p) { return p.v; });
      var avg = vals.length ? vals.reduce(function (t, x) { return t + x; }, 0) / vals.length : null;
      return '<div class="mini"><b>' + c.name + '</b><span>' + (avg == null ? '–' : sgHTML(avg)) + '</span>' + CH.line({ small: true, marks: gm(function (p) { return p.cats[c.k]; }, c.spokes), w: 300, h: 70, zero: true, label: c.name + ' per round', series: [
        { pts: pts, dots: true, line: false, color: '#9bb7a5' }, { pts: S.map(function (p, i) { return { t: p.t, v: D.catAvg[c.k][i] }; }), color: '#1f6f4a', width: 2 }] }) + '</div>'; }).join('');
    return '<div class="charts"><div><h3>Score</h3><p class="sub">Lower is better. Dots are rounds (18 holes), the line is the average of the last 3.</p>' + score + '</div><div><h3>Strokes gained</h3><p class="sub">Per 18 holes. Dots are rounds, the line is the average of the last 3. Above the dashed line beats the benchmark.</p>' + sg + '</div></div>' +
      '<h3 style="margin-top:22px">By skill</h3><p class="sub">Strokes gained per 18 holes. Dots are rounds; the line and the number are the average of the last 3 rounds with shots in that skill.</p><div class="minis">' + minis + '</div>';
  }
  var TABS = [['overview', 'Overview', ''], ['rounds', 'Rounds', 'rounds'], ['stats', 'Stats', 'stats'], ['mygame', 'My Game', 'mygame'], ['trends', 'Trends', 'trends'], ['practice', 'Practice', 'practice'], ['tests', 'Tests', 'tests'], ['reports', 'Reports', 'reports'], ['dispersion', 'Dispersion', 'dispersion'], ['putting', 'Putting', 'putting']];
  function chrome(uid, tab, s, extra) {
    var A = ST.athletes[uid], order = sorted(sums()).map(function (x) { return x.uid; }), i = order.indexOf(uid), prev = order[i - 1], next = order[i + 1], to = (TABS.filter(function (t) { return t[0] === tab; })[0] || [0, 0, ''])[2];
    var step = function (u, d) { return u ? '<a href="' + H(u, to) + '" aria-label="' + E(ST.athletes[u].name) + '">' + (d < 0 ? '‹ ' : '') + '<span>' + E(String(ST.athletes[u].name).split(' ')[0]) + '</span>' + (d > 0 ? ' ›' : '') + '</a>' : ''; };
    return '<div class="navrow"><a class="up" href="#/">‹ All athletes</a><span class="steps">' + step(prev, -1) + step(next, 1) + '</span></div>' +
      '<div class="head ahead1"><div class="t"><h1>' + E(A.name) + (needs(s) ? ' <span class="bang" title="Needs attention">!</span>' : '') + '</h1><div class="sub"><span>' + E(s.blName) + '</span><span>' + s.n + ' round' + (s.n === 1 ? '' : 's') + '</span>' + (s.last ? '<span>Last ' + fd(s.last.t) + '</span>' : '') + (s.trend.dir ? '<span title="Score trend, last ' + s.trend.used + ' full rounds: ' + CALC.trendWord(s.trend) + '"><span class="arrow ' + s.trend.dir + '">' + (s.trend.dir === 'better' ? '↓' : s.trend.dir === 'worse' ? '↑' : '→') + '</span> ' + CALC.trendRate(s.trend) + '</span>' : '') + '</div></div>' + (extra || '') + '</div>' +
      '<nav class="atabs" aria-label="Athlete sections">' + TABS.map(function (t) { return '<a href="' + H(uid, t[2]) + '" class="' + (t[0] === tab ? 'on' : '') + '"' + (t[0] === tab ? ' aria-current="page"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>';
  }
  var pages = null;
  function athletePage(uid, parts, query) {
    var A = ST.athletes[uid], s = sums().filter(function (x) { return x.uid === uid; })[0], R;
    if (!pages) pages = window.COACHPAGES({ gameMarks: gameMarks, ST: ST, toast: toast, rerender: rerender, CALC: CALC, CH: CH, E: E, LIBS: LIBS, fd: fd, par: par, sgHTML: sgHTML, hm: hm, seenFor: seenFor, markItem: markItem, detail: function (u) { return CALC.detail(ST.athletes[u], LIBS, { period: 'all', seen: seenFor(u) }); }, trendsHTML: trendsHTML });
    try { R = pages.render(uid, parts, query); } catch (e) { if (window.console) console.error(e); $app.innerHTML = '<div class="wrap dash"><p class="msg err">Couldn’t show this page.</p><p><a href="' + H(uid) + '">Back to ' + E(A.name) + '</a></p></div>'; return; }
    if (!R) { location.hash = H(uid); return; }
    var title = { rounds: 'Rounds', stats: 'Stats', mygame: 'My Game', trends: 'Trends', practice: 'Practice', tests: 'Tests', reports: 'Reports', dispersion: 'Dispersion', putting: 'Putting', overview: 'Overview' }[R.tab] || '';
    document.title = A.name + ' · ' + title + ' – ' + (ST.team.name || 'Coach dashboard') + ' – Strokewise';
    var y = ST.keepY; ST.keepY = null;
    $app.innerHTML = '<div class="wrap dash">' + chrome(uid, R.tab, s) + '<div class="apage" data-uid="' + E(uid) + '">' + R.html + '</div></div>' + pages.overlay(uid) + footer();
    pages.after($app, uid);
    if (y != null) window.scrollTo(0, y);
  }
  function athleteView(uid) {
    var A = ST.athletes[uid], D, s;
    try { D = CALC.detail(A, LIBS, { period: ST.period, seen: seenFor(uid) }); } catch (e) { if (window.console) console.error(e); $app.innerHTML = '<div class="wrap dash"><p class="msg err">Couldn’t read this athlete’s data.</p><p><a href="#/">Back to all athletes</a></p></div>'; return; }
    CUR = uid; s = D.summary; document.title = A.name + ' – ' + (ST.team.name || 'Coach dashboard') + ' – Strokewise';
    var T = D.tiles, h = '<div class="wrap dash">' + chrome(uid, 'overview', s, '<div class="seg" role="group" aria-label="Time frame">' + CALC.PERIODS.map(function (p) { return '<button data-act="period" data-v="' + p.id + '" class="' + (p.id === ST.period ? 'on' : '') + '" aria-pressed="' + (p.id === ST.period) + '">' + p.name + '</button>'; }).join('') + '</div>');
    if (s.flags.length) h += '<div class="sec">' + flagsHTML(s.flags, uid) + '</div>';
    h += '<div class="tilesm"><div class="tile"><div class="k">Average score</div><div class="v">' + (T.score == null ? '–' : T.score.toFixed(1)) + '</div><div class="n">18-hole rounds</div></div>' +
      '<div class="tile"><div class="k">Strokes gained</div><div class="v">' + (D.rounds ? sgHTML(T.sg) : '–') + '</div><div class="n">per 18 holes</div></div>' +
      '<div class="tile"><div class="k">Greens in regulation</div><div class="v">' + (T.gir == null ? '–' : Math.round(T.gir) + '%') + '</div><div class="n">of holes</div></div>' +
      '<div class="tile"><div class="k">Putts</div><div class="v">' + (T.putts == null ? '–' : T.putts.toFixed(1)) + '</div><div class="n">per 18 holes</div></div>' +
      '<div class="tile"><div class="k">Rounds</div><div class="v">' + D.rounds + '</div><div class="n">' + periodName(ST.period).toLowerCase() + '</div></div></div>';
    h += '<div class="grid2"><div class="card"><h3>Strokes gained by skill</h3><p class="sub">Per 18 holes, ' + periodName(ST.period).toLowerCase() + ', against ' + E(s.blName) + '.' + (D.usual ? ' Compared with ' + E(D.usual) + '.' : '') + '</p>' + (D.rounds ? catBars(D) : '<p class="muted">No finished rounds in this time frame.</p>') + '</div>' +
      '<div class="card"><h3>Shape of the game</h3><p class="sub">Further out is better. The dashed ring is the benchmark.</p><div class="radarwrap">' + (D.rounds ? LIBS.MYGAME.radarSVG(D.radar.cur, D.radar.prev, { R: 96, aria: 'Shape of ' + A.name + '’s game' }) : '<p class="muted">Needs a finished round.</p>') +
      '<div class="legend"><span><i style="background:#1f9d55"></i>Now</span>' + (D.radar.prev ? '<span><i style="background:#8a9a8f"></i>' + (D.radar.prev.usual ? 'Usual' : 'Year before') + '</span>' : '') + '</div></div></div></div>';
    h += '<div class="sec"><div class="card"><h3>Rounds</h3><p class="sub">Every finished round, newest first.</p>' + roundsHTML(D) + '</div></div>';
    h += '<div class="sec"><div class="card"><h3>Trends over time</h3><p class="sub">All finished rounds.</p>' + trendsHTML(D, uid) + '</div></div>';
    h += '<div class="grid2 even"><div class="card"><h3>Short game tests</h3><p class="sub">A fixed check of putting, chipping, bunker play and wedges.</p>' + testsHTML(D, A) + '</div>' +
      '<div class="card"><h3>Strokes lost vs practice time</h3><p class="sub">' + periodName(ST.period) + '. Where strokes are lost next to where the time goes.</p>' + practiceHTML(D, A) + '</div></div>';
    $app.innerHTML = h + '</div>' + footer();
  }

  // ---------- actions ----------
  function copy(text, done) { var ok = function () { toast(done); }; if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, function () { window.prompt('Copy this:', text); }); else window.prompt('Copy this:', text); }
  function toast(t) { var d = document.createElement('div'); d.setAttribute('role', 'status'); d.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#14271a;color:#fff;padding:10px 18px;border-radius:999px;font:600 14px Inter,sans-serif;z-index:50'; d.textContent = t; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 2200); }
  function csv() {
    var S = sorted(sums()), q = function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var rows = [['Athlete', 'Benchmark', 'Rounds', 'Last round', 'Last score', 'SG per round (' + periodName(ST.period) + ')', 'Score trend', 'Attention']].concat(S.map(function (s) {
      return [s.name, s.blName, s.n, s.last ? new Date(s.last.t).toISOString().slice(0, 10) : '', s.last ? s.last.strokes : '', s.sg == null ? '' : s.sg.toFixed(2), s.trend.dir ? CALC.trendWord(s.trend) + ' ' + CALC.trendRate(s.trend) : '', s.flags.map(function (f) { return f.text; }).join('; ')]; }));
    var blob = new Blob([rows.map(function (r) { return r.map(q).join(','); }).join('\n')], { type: 'text/csv' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'strokewise-athletes-' + new Date().toISOString().slice(0, 10) + '.csv'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function curUid() { var m = /^#\/a\/([^/?]+)/.exec(location.hash || ''); return m ? decodeURIComponent(m[1]) : null; }
  function curRound() { var m = /\/round\/([^/?]+)/.exec(location.hash || ''); return m ? decodeURIComponent(m[1]) : null; }
  function rerender() { ST.keepY = window.scrollY; route(); }
  if (window.APPVIEWS) { window.APPVIEWS.hooks.render = rerender; window.APPVIEWS.hooks.toast = function (t) { toast(t); }; }
  // the app's own screens hand their taps to the app's view-only code; anything that would edit is ignored
  function avAct(uid, act, v, b) {
    var AV = window.APPVIEWS, rid = curRound();
    pages.withAV(uid, function () { if (rid) AV.setRound(rid); var k = +b.getAttribute('data-k'); if (/^(wkday|wkdayclose|prday|prmoredays)$/.test(act)) AV.prDayAct(act, v); else AV.act(act, v, b, k); });
  }
  function appClick(ev, el, act, v) {
    var uid = curUid(), rid = curRound(); if (!uid || !pages) return;
    ev.preventDefault();
    if (el.hasAttribute('data-na') || el.disabled) return;
    // v278: ✕ Close on a hole replay that was opened from a ball on Dispersion goes back to Dispersion (browser Back), not to the round
    if (act === 'rpclose' && pages.fromDsp && pages.fromDsp()) { window.APPVIEWS.view.replay = null; window.APPVIEWS.view.rpGreen = false; history.back(); return; }
    if (act === 'goHole') { if (rid) location.hash = H(uid, 'round/' + encodeURIComponent(rid) + '/hole/' + (+el.getAttribute('data-i') + 1)); return; }
    if (act === 'setbl') { ST.bl[uid] = v; rerender(); return; }
    if (act === 'sgtview') { location.hash = H(uid, 'test/' + encodeURIComponent(v)); return; }
    if (act === 'sgttrend') { location.hash = H(uid, 'tests/trend'); return; }
    if (act === 'sgthub') { location.hash = H(uid, 'tests'); return; }
    if (act === 'sgtrow') { pages.withAV(uid, function () { window.APPVIEWS.sgt.act(act, v, el); }); return; }
    if (!pages.ALLOWED[act]) return;
    if (/^dsp/.test(act)) { pages.dspAct(uid, act, v, el); return; } // v246 dispersion: its own read-only screens
    if (/^pua/.test(act)) { pages.puaAct(uid, act, v, el); return; } // v312 putting: its own read-only screen
    if (act === 'wkday') { var dk = pages.openDay(uid, v); if (dk) { rerender(); var dh = document.querySelector('.appui .prdayh[data-v="' + dk + '"]'); if (dh) { dh.scrollIntoView({ block: 'center', behavior: 'smooth' }); dh.focus({ preventScroll: true }); } } return; } // a day on "Each day, by group" opens in Recent practice
    if (act === 'plbench') { var AVp = window.APPVIEWS; AVp.pref('golfsg.plbench.v1', AVp.pref('golfsg.plbench.v1') === '1' ? '0' : '1'); rerender(); return; } // in memory only
    if (act === 'mgperiod') { ST.mgPeriod = v; lsSet(LS.mgPeriod, v); if (CALC.PERIODS.some(function (p) { return p.id === v; })) { ST.period = v; lsSet(LS.period, v); } }
    avAct(uid, act, v, el);
  }
  function focusOn(id) { var e = document.getElementById(id); if (e) e.focus(); }
  document.addEventListener('click', function (ev) {
    if (ST.menu && !ev.target.closest('.sortbox')) { ST.menu = false; var sm = document.getElementById('sortmenu'), sb = document.getElementById('sortbtn'); if (sm) sm.remove(); if (sb) sb.setAttribute('aria-expanded', 'false'); } // a tap anywhere else closes the sort menu
    var row = ev.target.closest('tr.clk[data-href]'); if (row && !ev.target.closest('a, button, select, input, label')) { location.hash = row.getAttribute('data-href'); return; }
    var el = ev.target.closest('[data-act]'); if (!el) return; var act = el.getAttribute('data-act'), v = el.getAttribute('data-v');
    if (el.closest('.appui')) { appClick(ev, el, act, v); return; }
    var uid = curUid();
    if (act === 'period') { ST.period = v; lsSet(LS.period, v); route(); }
    else if (act === 'sortmenu') { ST.menu = !ST.menu; listView(); focusOn('sortbtn'); }
    else if (act === 'sortby') { ST.sort = v; ST.menu = false; lsSet(LS.sort, v); listView(); focusOn('sortbtn'); }
    else if (act === 'find') { ST.find = !(ST.find || ST.q); if (!ST.find) ST.q = ''; listView(); focusOn(ST.find ? 'q' : 'findbtn'); }
    else if (act === 'copycode') copy(copyTxt(), 'Invite copied');
    else if (act === 'refresh') pull();
    else if (act === 'reload') start();
    else if (act === 'csv') csv();
    else if (act === 'showall') { ST.showAll = !ST.showAll; route(); }
    else if (act === 'markall') { markAll(el.getAttribute('data-uid')); route(); }
    else if (act === 'rsort' && pages) { var R = pages.RS; if (R.sort === v) R.dir = -R.dir; else { R.sort = v; R.dir = v === 'course' ? 1 : -1; } rerender(); }
    else if (/^rep(per|for|pdf)$/.test(act) && uid && pages) pages.repAct(uid, act, v, el); // v352 reports
    else if (act === 'rsplay' && pages) { pages.RS.play = v; rerender(); }
    else if (act === 'prskill' && pages) { pages.PS.skill = v; rerender(); }
    else if (act === 'prnew' && pages) { pages.PS.fresh = false; location.hash = H(uid, 'practice'); rerender(); }
    else if (act === 'shotcat' && pages) { pages.SHOTS.cat = v; rerender(); }
    else if (act === 'shotworst' && pages) { pages.SHOTS.worst = !pages.SHOTS.worst; rerender(); }
    else if (act === 'setbl' && uid) { ST.bl[uid] = v; rerender(); }
    // v378 (Scott): every putt of the round, hole by hole, on its own full screen (lib/putt-replay.js)
    else if (act === 'puttrp' && uid && pages) { pages.withAV(uid, function (A, P, bl) { var row = P.rows.filter(function (x) { return x.id === curRound(); })[0]; if (!row || !window.PUTTRP.open(row.round, window.SG, bl, { from: el, who: 'the athlete' })) toast('No putts to play in this round'); }); }
    else if (act === 'replay' && uid && pages) { ev.preventDefault(); avAct(uid, act, v, el); }
    else if (act === 'out') { var k = cacheKey(); API.signOut(); if (k) idbSet(k, null); ST.team = null; ST.athletes = {}; ST.sums = {}; ST.loaded = false; ST.login = { msg: 'You’re signed out.', err: '', busy: false, reset: false, email: '' }; location.hash = ''; route(); }
    else if (act === 'delask') { ST.acct = { del: true }; accountView(); focusOn('pwdel'); }
    else if (act === 'delno') { ST.acct = {}; accountView(); }
    else if (act === 'forgot') { ST.login.reset = true; ST.login.err = ''; ST.login.msg = ''; ST.login.email = (document.getElementById('em') || {}).value || ST.login.email; route(); }
    else if (act === 'back') { ST.login.reset = false; ST.login.err = ''; ST.login.msg = ''; ST.login.email = (document.getElementById('em') || {}).value || ST.login.email; route(); }
  });
  document.addEventListener('keydown', function (ev) { // putt replay: Esc closes, ← → change the hole; Tab stays inside
    var x = window.PUTTRP && window.PUTTRP.current(); if (!x) return; var hit = { ArrowLeft: '#pprprev', ArrowRight: '#pprnext' }[ev.key];
    if (ev.key === 'Escape') window.PUTTRP.close(); else if (hit) x.el.querySelector(hit).click(); else if (ev.key === 'Tab') { var L = [].slice.call(x.el.querySelectorAll('button')), i = L.indexOf(document.activeElement); L[(i + (ev.shiftKey ? L.length - 1 : 1)) % L.length].focus(); } else return; ev.preventDefault(); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && ST.menu) { ST.menu = false; listView(); focusOn('sortbtn'); } });
  document.addEventListener('input', function (ev) { if (ev.target.id === 'q') { ST.q = ev.target.value; var pos = ev.target.selectionStart; listView(); var q = document.getElementById('q'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (e) {} } } });
  document.addEventListener('change', function (ev) {
    var t = ev.target;
    var uid = curUid(); if (!uid || !pages) return;
    if (t.getAttribute('data-sel') === 'bench') { ST.bl[uid] = t.value; rerender(); return; }
    if (t.closest && t.closest('.appui')) { var f = t.getAttribute('data-f'), AV = window.APPVIEWS;
      if (f === 'proxbench') AV.view.proxBench = t.value; else if (f === 'baseline' && t.id === 'stbl') { AV.view.stBl = t.value || ''; AV.view.stSel = null; } else if (f === 'baseline' && t.id === 'histbl') AV.view.histBl = t.value || ''; else if (f === 'baseline' && t.id === 'mgbl') ST.bl[uid] = t.value; else return;
      rerender(); }
  });
  document.addEventListener('input', function (ev) { if (ev.target.id === 'bzslider' && pages && curUid()) pages.withAV(curUid(), function () { window.APPVIEWS.data.bzUpdate(+ev.target.value); }); });
  document.addEventListener('submit', function (ev) {
    var id = ev.target.id, gv = function (x) { var e = document.getElementById(x); return e ? e.value : ''; }; if (!/^(login|team|pw|del)form$/.test(id)) return; ev.preventDefault();
    if (id === 'teamform') { var o = ST.team1 = { name: gv('cname').trim(), team: gv('tname').trim() }; if (!o.name || !o.team) { o.err = 'Add your name and a team name.'; route(); return; }
      o.busy = true; route(); API.makeTeam(o.team, o.name).then(function () { ST.team1 = {}; start(); }, function (e) { o.busy = false; o.err = authMsg(e); route(); }); return; }
    if (id === 'pwform') { var cur = gv('pwcur'), nw = gv('pwnew'); if (!cur || nw.length < 8) { ST.acct = { err: !cur ? 'Type your current password.' : 'Pick a longer password, at least 8 characters.' }; accountView(); return; }
      ST.acct = { busy: true }; accountView(); API.changePassword(cur, nw).then(function () { ST.acct = { msg: 'Password changed.' }; route(); }, function (e) { ST.acct = { err: /INVALID_(LOGIN|PASSWORD)/.test(e.message) ? 'Your current password doesn’t match.' : authMsg(e) }; route(); }); return; }
    if (id === 'delform') { var dp = gv('pwdel'), ck = cacheKey(); if (!dp) { ST.acct = { del: true, err: 'Type your password.' }; accountView(); return; }
      ST.acct = { del: true, busy: true }; accountView(); API.deleteAccount(dp).then(function () { if (ck) idbSet(ck, null); ST.acct = {}; ST.team = null; ST.athletes = {}; ST.sums = {}; ST.loaded = false; ST.login = { msg: 'Your coach account and team are deleted.', err: '', busy: false, reset: false, email: '' }; location.hash = '#/'; route(); },
        function (e) { ST.acct = { del: true, err: /INVALID_(LOGIN|PASSWORD)/.test(e.message) ? 'That password doesn’t match.' : authMsg(e) }; route(); }); return; }
    var L = ST.login, em = (document.getElementById('em').value || '').trim(), pwEl = document.getElementById('pw'), pw = pwEl ? pwEl.value : ''; L.email = em; L.err = ''; L.msg = '';
    var nu = location.hash === '#/new' && !L.reset; if (nu) { L.name = gv('cname').trim(); L.team = gv('tname').trim(); if (!L.name || !L.team) { L.err = 'Add your name and a team name.'; route(); return; } }
    if (!em) { L.err = 'Type your email.'; route(); return; }
    if (L.reset) { L.busy = true; route(); API.reset(em).then(function () { L.busy = false; L.reset = false; L.msg = 'If that email has a coach account, a link to set a new password is on its way.'; route(); }, function (e) { L.busy = false; L.err = authMsg(e); route(); }); return; }
    if (!pw) { L.err = 'Type your password.'; route(); return; }
    if (nu && pw.length < 8) { L.err = 'Pick a longer password, at least 8 characters.'; route(); return; }
    L.busy = true; route();
    if (nu) { API.signUp(em, pw).then(function () { ST.team1 = { name: L.name, team: L.team }; ST.athletes = {}; ST.sums = {}; ST.last = 0; ST.loaded = false;
        return API.makeTeam(L.team, L.name).then(function () { ST.team1 = {}; }, function (e) { ST.team1.err = authMsg(e); }); })
      .then(function () { ST.login = { msg: '', err: '', busy: false, reset: false, email: '' }; history.replaceState(null, '', '#/'); start(); }, function (e) { L.busy = false; L.err = authMsg(e); route(); }); return; }
    API.signIn(em, pw).then(function () { L.busy = false; L.email = ''; ST.loaded = false; start(); }, function (e) { L.busy = false; L.err = authMsg(e); route(); });
  });
  window.addEventListener('hashchange', function () { ST.keepY = null; ST.login.err = ''; ST.login.reset = false; if (!ST.acct.busy) ST.acct = {}; route(); if (!ST.keepY) window.scrollTo(0, 0); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && API.session() && ST.team && Date.now() - ST.last > 60000) pull(true); });
  setInterval(function () { if (document.visibilityState === 'visible' && API.session() && ST.team) { pull(true); var u = document.getElementById('upd'); if (u && ST.last) u.textContent = ' · Updated ' + ago(ST.last); } }, 120000);
  setInterval(function () { var u = document.getElementById('upd'); if (u && ST.last && !ST.busy && !ST.err) u.textContent = ' · Updated ' + ago(ST.last); }, 30000);
  if (!API.ready()) { $app.innerHTML = '<div class="wrap"><p class="pad">The coach dashboard isn’t set up yet.</p></div>'; return; }
  start();
})();
