# Coach dashboard (strokewise.app/coach/)

Static, no build step. A coach signs in with email + password and sees the athletes on their team. The account can be made here (`#/new`) or in the app: both write the same records (`/teams/<id>/info`, `/codes/<CODE>`, `/coaches/<uid>`), so it is one account. Free for coaches. Athletes' data is read only.

- `index.html`, `coach.css` – page shell and styles (same look as the marketing site). v276: every css / js link carries `?v=<version>` so phones load new files right after an update – bump it with each release.
- `config.js` – Firebase web key + database URL (both public, same as the app's `config.js`) and the athlete invite link base.
- `api.js` – Firebase Auth + Realtime Database over plain REST (same calls as the app's `sync.js`); session kept in `localStorage`.
- `analyze.js` – per-athlete numbers (summary row, detail page) built on the app's own maths.
- `charts.js`, `app.js` – SVG charts and the screens (hash routes `#/` and `#/a/<athlete id>`).
- `lib/` – `sg.js`, `mygame.js`, `trends.js`, `shortgame.js` and the rest copied unchanged from the app repo (golf-shot-tracker v232, 612eb34). Re-copy them when the app's maths changes.

Data read: `/coaches/<uid>`, `/teams/<id>/info`, `/teams/<id>/members`, `/data/<athlete uid>`. Written: only the coach's own team, code and coach record, on create team and delete account (`#/account`).

## Trends looks back only (v345)

`lib/trends.js` is app v345 (no forecast). `trendsData` / `trendsHTML` / `trFsHTML` / `trendChartSVG` / `trWeekHTML` in `lib/appviews.js` were swapped in from app v345; the rest is the earlier cut. The "trend" alert and the plan's x1.3 use `TRENDS.look`: the last 3 rounds against up to 10 before them.

## Full read-only review (v2)

Everything a coach sees in the app's athlete review is on the site, with hash routes so back, forward and links work. Nothing opens the app.

Routes (after `#/a/<athlete id>`): *(overview)* · `rounds` · `round/<id>` · `round/<id>/hole/<n>` · `round/<id>/birdie` · `stats` · `mygame` · `trends` · `compare` · `skill/<drive|irons|wedges|chip|bunker|putt>` · `practice` · `practice/<id>` · `plan` · `tests` · `test/<id>` · `tests/trend`.

- `pages.js` – the athlete pages. Native desktop layouts for rounds, round, hole, practice, tests and skills. Stats, My Game, Trends, Practice plan, Compare and Birdie zone are the app's own panels inside `.appui`.
- `lib/appviews.js` – GENERATED. The app's view code (stats, my game, trends, plan, scorecard, maps, replay, test screens) cut out of the app's `app.js` with its dependencies, run against a read-only stand-in for the phone. Never edit by hand.
- `appui.css` – GENERATED. The app's CSS scoped under `.appui`.
- `lib/replay-anim.js` – the app's v251 hole replay ▶ Play animation, copied unchanged. `appviews.js` has only `replaySVG` / `replayHTML` swapped in from app v251 (the rest is still the v240 cut).
- `lib/changes.js` – the app's v382 game changes, copied unchanged. An athlete's own come in `profile.changes`; big-change lessons from the practice log. `charts.js` draws them with `marks`; the app's Trends, Stats and test trends draw their own.
- `lib/putt-replay.js` – the app's v378 Putt replay (▶ Putt replay on a round), copied unchanged. Its styles are at the end of `coach.css`; Esc and ← → are in `app.js`.
- `lib/*.js` – the app's pure modules, copied unchanged (`sg`, `mygame`, `trends`, `shortgame`, `shortgame-ui`, `bag`, `birdie`, `insights`, `plan`, `weekahead`).
- Regenerate after the app changes: `NODE_PATH=<dir with acorn, postcss, eslint-scope> node dev/port/extract-app.js <app>/app.js > coach/lib/appviews.js` and `node dev/port/scope-css.js <app>/styles.css > coach/appui.css`.
- Only view acts are allowed (`ALLOWED` in `pages.js`); anything that would edit, log, start a session or open a data-entry screen is dropped and its button hidden.
- "New" tags: an item is New if it is newer than the coach's first look at that athlete and not opened yet. Opening it clears it. Kept in the browser (`localStorage`), never written to the database. Every tag and alert links to its item.
- Benchmark: the athlete's own, changeable per page.

## Practice tab (app v230 Practice screen)

`#/a/<id>/practice` shows the app's Practice screen card by card, two columns on a computer, one on a phone, then the full session table. The cards are the app's own code, generated: `extract-app.js` now also roots `weekCardHTML`, `gapCardHTML`, `practiceCardHTML`, `playingCardHTML`, `recentDaysHTML`, `planCardHTML`, and `shim.js` exposes them as `APPVIEWS.practice.{week, gap, spider, vs, recent, playing, plan}`, built with the same arguments as the app's `practicePageHTML` (and `myGameHTML` for My Practice).

- **Your week ahead** (`ahead`, full width on top): v232 shows it to a coach, read-only (no ✕, no Start this week). v240: each target bar is as long as its target and fills with what is done this week ("45m of 1h 55m"); no black marks.
- **This week slider** (`week`): page 1 each area against its weekly target, page 2 "Each day, by group", page 3 the fading-average chart (v238: each day counts half as much 3 days later, minutes a week; tournament / practice-round days hold it flat; v239: the green shaded blocks are hidden), fitted to the practice logged (up to 3 months, header e.g. "Last 3 weeks · fading average") with 🏆, lessons and the dashed target; Fit (default) / 30d / 60d / 90d chips under its header (`wkspan`, view only). ‹ › in the header change the week.
- **Your game and your training** (`gap`): strokes lost per round against practice per week (v240: last 30 days, the same days as My Practice's 30-day page, so the two agree), by skill.
- **My Practice** (`spider`, from My Game): this week, 30 days and 3 months against the benchmark group. v240: logged practice from the first log on; the athlete's typical week only fills the days before it, and the line says "Includes your typical week before your first log (date)".
- **Strokes lost vs practice time** (`vs`): share of strokes lost against share of practice time (uses the page's period buttons).
- **Recent practice** (`recent`): one row per day; open a day, click a session for `practice/<id>`.
- **Playing and practice · by week** (`playing`): hours on the course against practice hours.
- The Practice plan sub-tab is now just the app's plan list (`plan`), since the rest lives on the Practice tab.
- v280 drills: each Practice next item shows its assigned drill (group, level, goal, last scores), read-only. `lib/drills.js` is the app's copy; `lib/plan.js` and `lib/mygame.js` carry only the v280 drill changes (plan items' `fam` / `sub`, drill fields kept on practice logs) – the rest of those copies is still older than the app. `appviews.js` has `planDrill` / `drillLineHTML` added and the drill in `prWords`, by hand; the drill styles are hand-scoped at the end of `appui.css` (postcss wasn't available). The athlete's Swap is kept on their phone only, so the coach sees the plan's own pick.

Hand-written on the web side (`pages.js` / `app.js`), not generated:
- `swipers()`: the app's `swipeCard()` without full screen – dots follow the swipe, the page survives a re-render (`view.wkPage` / `view.prPage`), and ‹ › plus clickable dots on a computer (the arrows hide on touch screens).
- `prCards()` tidy-up: removes the tap-for-full-screen on the two swipe cards and turns each Recent practice session into a link to its practice page.
- `openDay()`: clicking a day on "Each day, by group" opens that day in Recent practice and scrolls to it (the app opens a sheet instead).
- "Compare with …" on Playing and practice is kept in page memory only (`APPVIEWS.pref`), never saved.
- Left out: Log practice, +, Start a session, the typical-week card, the mode switches, and every edit or delete.

Not ported, on purpose: Bag, Wedges chart, Courses, Settings, PDF/story/backup, Drive/sync, hole data entry, session start/log, any edit or delete.

## Athlete list (Dec 2026)

One solid tile per athlete: name, one line, average of the last 5 full rounds. Colours go by joining order, so no two repeat until there are more than 12.

- The line: `CALC.noteFor(summary, sort)`. Whatever the list is sorted by when the athlete has it, else attention, new tournament, new round, new test, next tournament (within 30 days), smaller alerts, new practice, "Holding steady". Sorting: `CALC.sortList`.
- **Needs attention (!)**: a skill 0.75+ below usual over 3 months, a skill losing 2+ strokes in the latest round (7 days), scores rising 0.5+ a round, no rounds in 3+ weeks, or a bad short game test.
- **Bad test** (`badTest`): a part of the latest test loses 0.15+ strokes a shot more (bunker 0.25) than the average of up to six earlier tests, at least two. Shown for 14 days.
- **Upcoming tournament** is `profile.tour` ({ date, big }) from the athlete's practice plan. It has no name.

Athlete pages: one slim header (`chrome()`), the ten sections in one row (two on a phone), and `navrow()` for back / earlier / later.

Coach guide: `/coach-guide.html` (screenshots in `img/guide/`, taken with `FONTS=<fraunces woff2> node dev/coach-test/run.js` and `reports-web.js`). Linked from the header (Guide), the sign-in page, the home page and Support › For coaches. The app's coach tour (v366) links to it.

## Reports (app v354)

`#/a/<id>/reports` (tab after Tests) shows the app's coach report: a month or the last 3 months, three pages for a coach (playing, short game and putting, training), or the first two for a college coach. `#/a/<id>/round/<id>/report` (button on a round) shows the five-page round report. The coach report has the My Game spider and proximity to the pin (30–60, 60–100, 100+ yd). Both come from `lib/reports.js`, copied unchanged from the app: its pages are drawn on screen as SVG and saved as a PDF with `vendor/jspdf.umd.min.js` (loaded only when Save as PDF is clicked). `APPVIEWS.practice.planItems` was added to `lib/appviews.js` and `dev/port/shim.js` for the plan line; `lib/insights.js` is the app's v354 copy. Course rating isn't shared by athletes, so the round report leaves it out here. Test: `dev/coach-test/reports-web.js`.

## Tests (dev/coach-test)

- `node dev/coach-test/calc.test.js` – maths against the app's own modules, seen model, flag links, skill pages.
- `node dev/coach-test/run.js <out dir>` – seeded fake Firebase and Playwright (playwright-core, system Chrome). About 90 checks, screenshots into `<out dir>`.
- `node dev/coach-test/practice-shots.js <out dir>` – screenshots of the Practice tab: full page, each slider page, each card, phone width with an overflow check.
- `dev/coach-test/explore.js` – scratch helper to screenshot routes (`FULL=1`, `OVER=1`, `GREP=…`).
- v354: Tiger 5 is gone from the round page, Stats and the reports, and from `lib/sg.js` (the app's v354 copy).
- v291 My Game › Choose (the app's v288): `lib/mygame.js` copied unchanged again (`pickPeriod`); the picker (`mgPickOf` / `mgPickName` / `mgPickRows` / `mgPickHTML`, the Choose button, the `mgpick*` actions) ported into `lib/appviews.js`; styles in `coach.css`. Test: `dev/coach-test/mygame-pick.js`.
- v312 Putting tab (the app's v325 Putting page): `lib/putting.js` copied unchanged from the app (v330). `#/a/<id>/putting`, after Dispersion. Read-only; the phone top bar is hidden (`coach.css`). It shares My Game's time frame through `APPVIEWS.putt(who)` – a hand port of the app's `mgPeriodHTML` / `mgPer` / `mgRoundsIn` added to `lib/appviews.js`. Its styles are the app's "v325 Putting analysis" block, scoped under `.appui` by hand at the end of `appui.css`. Tempo (an app beta) is not shown. Test: `dev/coach-test/putting-web.js` (`DESK=1` for a computer).
