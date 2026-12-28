/* End-to-end check of bridge -> engine -> overlay, driven through a mock
 * Showdown page in real Chromium. Run: node test/ui.test.js  */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 8731;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

let failures = 0;
function ok(cond, msg) {
  console.log((cond ? '  PASS  ' : '  FAIL  ') + msg);
  if (!cond) failures++;
}

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    res.writeHead(404); res.end('nope'); return;
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

(async () => {
  await new Promise(r => server.listen(PORT, r));
  const browser = await chromium.launch({ ...require('./chromium') });
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });

  const pageErrors = [];
  const blockedSprites = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') pageErrors.push('console: ' + m.text()); });
  // The sandbox can't reach play.pokemonshowdown.com, so sprite requests fail
  // here. Record them separately instead of counting them as script errors.
  page.on('requestfailed', r => blockedSprites.push(r.url()));
  page.on('response', r => { if (r.status() >= 400) blockedSprites.push(r.url()); });

  await page.goto(`http://127.0.0.1:${PORT}/test/harness.html`);
  await page.waitForFunction(() => window.__harness && window.__harness.ready(), { timeout: 15000 });
  await page.evaluate(() => window.__harness.openAll());
  await page.waitForTimeout(300);

  const cards = await page.evaluate(() => window.__harness.dump());
  const subtitle = await page.evaluate(() => window.__harness.subtitle());
  const foot = await page.evaluate(() => window.__harness.foot());

  console.log('\n[1] Wiring');
  const realErrors = pageErrors.filter(e => !/Failed to load resource/.test(e));
  const offsite = blockedSprites.filter(u => !u.startsWith(`http://127.0.0.1:${PORT}/`));
  ok(realErrors.length === 0, `no script errors${realErrors.length ? ' -> ' + realErrors[0] : ''}`);
  ok(blockedSprites.length === offsite.length,
    `every local asset loaded; ${offsite.length} offsite sprite request(s) blocked by the sandbox` +
    (offsite.length ? ` (e.g. ${offsite[0]})` : ''));
  ok(cards.length === 6, `6 opposing Pokemon rendered (got ${cards.length})`);
  ok(/RandomLadderer/.test(subtitle) && /6\/6 seen/.test(subtitle) && /turn 14/.test(subtitle),
    `header reads "${subtitle}"`);
  ok(/gen9randombattle/.test(foot), `footer names the data file: "${foot}"`);

  const by = {};
  cards.forEach(c => { by[c.name] = c; });
  const sec = (c, t) => (c.sections || []).find(s => s.title === t);
  const row = (c, t, n) => (sec(c, t)?.rows || []).find(r => r.name === n);
  // Anything settled collapses out of its section into the muted facts line,
  // so a lookup has to check both places.
  const fact = (c, n) => (c.facts || []).find(f => f.name === n);
  const pick = (c, t, n) => row(c, t, n) || fact(c, n);

  console.log('\n[2] Dragapult: Dragon Darts + U-turn rules out Fast Attacker');
  {
    const c = by['Dragapult'];
    ok(!sec(c, 'Role'), 'the role is settled, so it drops the bar section');
    ok(!!fact(c, 'Fast Support'),
      `role reads "Fast Support" (the only role with both) -> ${(c.facts || []).map(f => f.name).join(', ')}`);
    ok(!fact(c, 'Fast Attacker'), 'Fast Attacker eliminated (it has no Dragon Darts)');
    ok(row(c, 'Moves', 'Hex')?.pct === '100%', 'Hex is now certain');
    ok(row(c, 'Moves', 'Will-O-Wisp')?.pct === '100%', 'Will-O-Wisp is now certain');
    ok(row(c, 'Moves', 'Dragon Darts')?.revealed === true, 'revealed moves flagged as seen');
    ok(c.chips.includes('2/4'), `slot chip shows 2/4 (${c.chips.join(',')})`);
  }

  console.log('\n[3] Great Tusk: three revealed moves collapse to one role');
  {
    const c = by['Great Tusk'];
    ok(!!fact(c, 'Bulky Support'),
      'role collapses to "Bulky Support" (the only role with Headlong Rush)');
    const moves = sec(c, 'Moves').rows.filter(r => !r.revealed);
    ok(moves.length >= 3, `${moves.length} candidate 4th moves still live`);
    const sum = sec(c, 'Moves').rows.reduce((a, r) =>
      a + (r.pct === 'seen' ? 1 : parseFloat(r.pct) / 100), 0);
    ok(Math.abs(sum - 4) < 0.02, `move probabilities still sum to ~4 (${sum.toFixed(3)})`);
    ok(c.chips.includes('3/4'), 'slot chip shows 3/4');
  }

  console.log('\n[4] Gholdengo: a revealed item and tera type feed the posterior');
  {
    const c = by['Gholdengo'];
    const item = pick(c, 'Item', 'Choice Scarf');
    ok(item && item.revealed, 'Choice Scarf shown as revealed');
    ok(c.chips.some(x => /Tera Ghost/.test(x)), `tera chip present (${c.chips.join(',')})`);
    ok((c.notes || []).length === 0, 'a consistent reveal produces no warning note');
    ok(row(c, 'Moves', 'Shadow Ball')?.pct === '100%', 'Shadow Ball certain (in both roles)');
    const speed = (c.meta || []).find(m => /Speed/.test(m));
    ok(!!speed && /Scarf/.test(speed) && !/100%/.test(speed),
      `speed line names the Scarf figure without a redundant 100%: "${speed}"`);
  }

  console.log('\n[5] Slowking-Galar: full set known, fainted');
  {
    const c = by['Slowking-Galar'];
    ok(c.chips.includes('4/4'), 'slot chip shows 4/4');
    const uncertain = sec(c, 'Moves').rows.filter(r => r.pct !== 'seen' && r.pct !== '100%');
    ok(uncertain.length === 0, `no residual move uncertainty (${uncertain.length} rows)`);
    ok(!!fact(c, 'AV Pivot'), 'AV Pivot pinned');
  }

  console.log('\n[6] Kingambit: nothing revealed yet, single role, priors shown');
  {
    const c = by['Kingambit'];
    ok(!sec(c, 'Role'), 'no role section for a single-role species');
    const rows = sec(c, 'Moves').rows;
    ok(rows.length === 4 && rows.every(r => r.pct === '100%'),
      `all four moves certain from the prior (${rows.map(r => r.name).join(', ')})`);
    ok(c.chips.some(x => /BRN/i.test(x)), 'status chip rendered');
    ok(sec(c, 'Moves').title === 'Moves', 'moves section present');
    const label = await page.evaluate(() => {
      const card = [...document.querySelectorAll('#rs-panel .rs-mon')]
        .find(x => /Kingambit/.test(x.querySelector('.rs-name').textContent));
      const s = [...card.querySelectorAll('.rs-sec')]
        .find(x => x.querySelector('.rs-sec-t span').textContent === 'Moves');
      return s.querySelectorAll('.rs-sec-t span')[1].textContent;
    });
    ok(label === 'set is fixed', `header reads "${label}", not "4 unknown"`);
  }

  console.log('\n[7] Corviknight: partial reveal keeps fractional probabilities');
  {
    const c = by['Corviknight'];
    const defog = row(c, 'Moves', 'Defog');
    const uturn = row(c, 'Moves', 'U-turn');
    ok(defog && /%$/.test(defog.pct) && defog.pct !== '100%', `Defog uncertain at ${defog && defog.pct}`);
    ok(uturn && /%$/.test(uturn.pct), `U-turn uncertain at ${uturn && uturn.pct}`);
    ok(row(c, 'Moves', 'Roost')?.pct === '100%', 'guaranteed moves still read 100%');
  }

  console.log('\n[8] Density: only live options on screen');
  {
    // The complaint was that a card showed everything at once. Settled facts
    // are one muted line, long-tail moves sit behind a click, and nothing that
    // mattered got lost.
    const rows = {};
    for (const n of Object.keys(by)) rows[n] = await page.evaluate(
      x => window.__harness.cardRowCount(x), n);
    const worst = Math.max(...Object.values(rows));
    ok(worst <= 8, `busiest card shows ${worst} rows up front (was 12+ before)`);

    const settled = Object.values(by).filter(c => (c.facts || []).length);
    ok(settled.length >= 4, `${settled.length} cards collapsed a settled distribution to text`);
    ok(Object.values(by).every(c => !sec(c, 'Tera')),
      'no card spends a bar section on a Tera type it already knows');

    // Secondary attributes are one line each now, not a section of bars.
    const lines = await page.evaluate(() => [...document.querySelectorAll('#rs-panel .rs-mon')]
      .map(c => [...c.querySelectorAll('.rs-line')].map(l => l.textContent)));
    ok(lines.some(l => l.length), 'uncertain item/ability/Tera render as compact lines');
    ok(Object.values(by).every(c => !sec(c, 'Item') && !sec(c, 'Ability')),
      'no card spends a bar section on an item or ability');

    // Corviknight has genuinely uncertain moves, so they must stay visible.
    ok(sec(by['Corviknight'], 'Moves').rows.some(r => r.name === 'U-turn'),
      'a 29% move is still shown up front, not hidden as a long tail');

    const hidden = await page.evaluate(() => {
      const card = [...document.querySelectorAll('#rs-panel .rs-mon')]
        .find(c => c.querySelector('.rs-more'));
      if (!card) return 'none';
      const name = card.querySelector('.rs-name').firstChild.textContent.trim();
      const vis = () => [...card.querySelectorAll('.rs-row')]
        .filter(r => !r.closest('[hidden]')).length;
      const before = vis();
      card.querySelector('.rs-more').click();
      const after = [...card.querySelectorAll('.rs-row')]
        .filter(r => !r.closest('[hidden]')).length;
      const label = card.querySelector('.rs-more').textContent;
      return { name, before, after, label };
    });
    if (hidden === 'none') {
      ok(true, 'no card needed a long-tail toggle on this fixture');
    } else {
      ok(hidden.after > hidden.before,
        `${hidden.name}: clicking the toggle reveals ${hidden.after - hidden.before} more (${hidden.before} -> ${hidden.after})`);
      ok(/hide/.test(hidden.label), `toggle flips to "${hidden.label}"`);
    }
  }

  console.log('\n[9] Description tooltips');
  {
    const tipRows = await page.evaluate(() => window.__harness.tipRows());
    ok(tipRows.length > 0, `${tipRows.length} rows offer a description`);

    const item = await page.evaluate(() => window.__harness.hover('Choice Scarf'));
    ok(item && /Speed is 1\.5x/.test(item.desc), `item tooltip: "${item && item.desc}"`);
    ok(item && item.title === 'Choice Scarf', 'tooltip is titled with the item name');
    ok(item && item.meta === '', 'items get no stat line');

    const abil = await page.evaluate(() => window.__harness.hover('Good as Gold'));
    ok(abil && /immune to Status moves/.test(abil.desc), `ability tooltip: "${abil && abil.desc}"`);

    const move = await page.evaluate(() => window.__harness.hover('Knock Off'));
    ok(move && /Removes item/.test(move.desc), `move tooltip: "${move && move.desc}"`);
    ok(move && /Dark/.test(move.meta) && /65 BP/.test(move.meta) && /100%/.test(move.meta),
      `move stat line: "${move && move.meta}"`);

    const prio = await page.evaluate(() => window.__harness.hover('Sucker Punch'));
    ok(prio && /\+1 prio/.test(prio.meta), `priority surfaced: "${prio && prio.meta}"`);

    const status = await page.evaluate(() => window.__harness.hover('Will-O-Wisp'));
    ok(status && !/Status/.test(status.meta) && /85%/.test(status.meta),
      `status move omits BP/category: "${status && status.meta}"`);

    const unknown = await page.evaluate(() => window.__harness.hover('Stealth Rock'));
    ok(unknown === null, 'a name with no dex entry gets no tooltip rather than an empty one');

    ok(item.inPanel, 'tooltip lives inside the panel, so it inherits the theme');
  }

  console.log('\n[9b] Evidence the battle gives away');
  {
    const page2 = await browser.newPage({ viewport: { width: 1180, height: 900 } });
    await page2.goto(`http://127.0.0.1:${PORT}/test/harness.html?evidence=1`);
    await page2.waitForFunction(() => window.__harness && window.__harness.ready(), { timeout: 15000 });
    await page2.evaluate(() => window.__harness.openAll());

    // Their side has already Terastallized, so nobody else on it can.
    const facts = await page2.evaluate(() => [...document.querySelectorAll('#rs-panel .rs-mon')]
      .map(c => ({
        name: c.querySelector('.rs-name').firstChild.textContent.trim(),
        facts: [...c.querySelectorAll('.rs-fact')].map(f => f.textContent),
        tera: [...c.querySelectorAll('.rs-line')].some(l => /^TERA/i.test(l.textContent))
      })));
    const others = facts.filter(f => f.name !== 'Gholdengo');
    ok(others.every(f => f.facts.some(x => /no Tera left/.test(x))),
      'every other Pokemon on that side is marked as having no Tera left');
    ok(others.every(f => !f.tera),
      'and none of them wastes a line on a Tera type it can never use');
    ok(facts.find(f => f.name === 'Gholdengo').facts.every(x => !/no Tera left/.test(x)),
      'the Pokemon that actually Terastallized is not told it has none left');

    // A move with no PP left cannot happen, whatever the posterior says.
    const spent = await page2.evaluate(() => [...document.querySelectorAll('#rs-panel .rs-row.rs-spent')]
      .map(r => r.querySelector('.rs-row-name').textContent));
    ok(spent.some(x => /Hex/.test(x) && /no PP/.test(x)),
      `a move used to its PP limit is struck through and labelled (${spent.join(', ') || 'none'})`);

    // The lock appears only once they have actually committed to a move.
    const before = await page2.evaluate(() => !!document.querySelector('#rs-panel .rs-lock'));
    ok(!before, 'no lock is claimed on the first sighting — the bridge has no baseline yet');
    await page2.waitForTimeout(2200);
    const lock = await page2.evaluate(() =>
      document.querySelector('#rs-panel .rs-lock')?.textContent || null);
    ok(lock && /Locked into Make It Rain/.test(lock),
      `once they commit, the Choice lock is stated: "${lock}"`);
    ok(lock && !/if Choice/.test(lock),
      'a revealed Choice item states the lock outright rather than hedging');
    await page2.close();
  }

  console.log('\n[10] Ordering and screenshots');
  {
    ok(cards[0].name === 'Dragapult', `active Pokemon sorts first (${cards[0].name})`);
    ok(cards[cards.length - 1].name === 'Slowking-Galar',
      `fainted Pokemon sorts last (${cards[cards.length - 1].name})`);
  }

  console.log('\n[11] Respectful feedback prompt');
  {
    /* Four distinct completed battles, each marked a win so the prompt appears
       at the preferred moment rather than the neutral two-match fallback.

       The win is declared the way the real client declares one: a |win| line
       in the step queue. Setting battle.winner, which is what this test used
       to do, declares nothing -- `winner` is a METHOD on the client, so the
       property never existed and the reader that trusted it saw every
       finished battle as a tie. A test that fakes a shape the client does not
       produce is how that survived. */
    for (let i = 1; i <= 4; i++) {
      await page.evaluate(i => {
        const id = 'battle-gen9randombattle-feedback-' + i;
        const me = (battle.mySide && battle.mySide.name) || 'You';
        battle.id = id;
        battle.ended = true;
        battle.stepQueue = (battle.stepQueue || []).concat(['|win|' + me]);
        roomObj.id = id;
        window.app.rooms = { [id]: roomObj };
        window.app.curRoom = roomObj;
      }, i);
      await page.waitForTimeout(650);
    }
    const prompt = page.locator('#rs-panel .rs-engagement');
    ok(await prompt.count() === 1, 'one prompt appears after four completed battles');
    ok(/Nice win/.test(await prompt.textContent()), 'the preferred post-win message is used');
    const labels = await prompt.locator('button').allTextContents();
    // "Report a problem" was missing from this card entirely -- it asked for a
    // rating, a recommendation and a feature idea, with nowhere to say the
    // thing was broken. Rate is absent in the harness on purpose: it is
    // offered only where a store listing exists to review, and an unpacked
    // build has none.
    /* The rule, not today's configuration: a control is offered exactly when it
       has somewhere real to go. Asserting "the report buttons are absent" was
       true only while the form did not exist, and broke the hour it did. */
    const cfg = await page.evaluate(() => ({
      form: !!(globalThis.RSFeedback && globalThis.RSFeedback.usingForm()),
      listing: !!(globalThis.RSFeedback && globalThis.RSFeedback.reviewUrl())
    }));
    ok(['Recommend', 'Not now', "Don't ask again"].every(l => labels.includes(l)),
      'the card always offers what needs no setup -> ' + labels.join(', '));
    ok(labels.includes('Report a problem') === cfg.form &&
       labels.includes('Request a feature') === cfg.form,
      cfg.form
        ? 'the report choices are offered, because the feedback form is configured'
        : 'the report choices are withheld, because no feedback form is configured');
    ok(labels.includes('Rate') === cfg.listing,
      cfg.listing
        ? 'Rate is offered, because there is a listing to review'
        : 'Rate is withheld, because an unpacked build has no listing and the link would 404');
    await prompt.getByRole('button', { name: 'Not now' }).click();
    ok(await prompt.count() === 0, 'Not now dismisses the card without blocking the panel');
  }

  const panel = page.locator('#rs-panel');
  await page.evaluate(() => {
    const p = document.getElementById('rs-panel');
    p.style.height = 'auto'; p.style.maxHeight = 'none';
  });
  await panel.screenshot({ path: path.join(ROOT, 'test', 'shot-dark.png') });
  await page.evaluate(() => window.__harness.setLight(true));
  await page.waitForTimeout(150);
  await panel.screenshot({ path: path.join(ROOT, 'test', 'shot-light.png') });
  ok(fs.existsSync(path.join(ROOT, 'test', 'shot-dark.png')), 'dark screenshot written');
  ok(fs.existsSync(path.join(ROOT, 'test', 'shot-light.png')), 'light screenshot written');


  /* The comparison names their item and ability in full, so the legend's bare
     "Assumes X · Y" is redundant beside it -- but only while the comparison is
     actually there. Both halves get checked: suppressing the line
     unconditionally would quietly drop the assumption note on every degraded
     path, where it is the only thing telling you the numbers rest on a guess. */
  {
    const page3 = await browser.newPage({ viewport: { width: 430, height: 1000 } });
    await page3.addInitScript(() => {
      const iv = setInterval(() => {
        if (window.RSUI && window.RSUI.render && !window.RSUI.__capture) {
          const orig = window.RSUI.render;
          window.RSUI.render = function (v) { window.__lastView = v; return orig.apply(this, arguments); };
          window.RSUI.__capture = true;
          clearInterval(iv);
        }
      }, 15);
    });
    await page3.goto(`http://127.0.0.1:${PORT}/test/harness.html?evidence=1`);
    await page3.waitForFunction(() => window.__harness && window.__harness.ready(), { timeout: 15000 });
    await page3.evaluate(() => window.__harness.showTab('Switch'));
    await page3.waitForTimeout(500);

    const withCmp = await page3.evaluate(() => ({
      captured: !!window.__lastView,
      hasCompare: !!(window.__lastView && window.__lastView.compare),
      block: !!document.querySelector('.rs-cmp'),
      assumes: /Assumes /.test(document.getElementById('rs-body').textContent)
    }));
    ok(withCmp.captured && withCmp.hasCompare,
      'the Switch view carries a compare payload' +
      (withCmp.captured ? '' : ' -- render was never captured, so nothing below was measured'));
    ok(withCmp.block, 'the comparison renders on the Switch tab');
    ok(!withCmp.assumes,
      'with the comparison present, the redundant "Assumes ..." line is dropped' +
      (withCmp.assumes ? ' -- it is still there' : ''));

    const noCmp = await page3.evaluate(() => {
      // The capture wrapper records EVERY render, this synthetic one included,
      // so keep the real view before overwriting it.
      window.__goodView = JSON.parse(JSON.stringify(window.__lastView));
      window.RSUI.render(Object.assign({}, window.__lastView, { compare: null }));
      return {
        block: !!document.querySelector('.rs-cmp'),
        assumes: /Assumes /.test(document.getElementById('rs-body').textContent)
      };
    });
    ok(!noCmp.block, 'with no compare payload, the comparison is absent');
    ok(noCmp.assumes,
      'and the "Assumes ..." line comes back, so degraded paths still say what they guessed' +
      (noCmp.assumes ? '' : ' -- it was lost'));
    /* The picker's whole contract: a click has to RECOMPUTE, not just move a
       ring. The pick is read by content.js, so a bench Pokemon's stats have to
       be built fresh -- which is also why this cannot be checked by looking at
       the button's class. */
    {
      // The check above deliberately rendered with compare:null; put the real
      // view back before measuring the picker.
      await page3.evaluate(() => window.RSUI.render(window.__goodView));
      await page3.waitForTimeout(400);
      const readHead = () => page3.evaluate(() => {
        const h = document.querySelector('.rs-cmp-head');
        const rows = [...document.querySelectorAll('.rs-cmp-row')];
        return {
          mine: h.children[0].textContent,
          theirs: h.children[2].textContent,
          hp: rows.length ? rows[0].children[0].textContent : '',
          types: document.querySelector('.rs-cmp-types').children[0].textContent
        };
      });
      const rows = await page3.evaluate(() => document.querySelectorAll('.rs-pick').length);
      ok(rows === 2, 'the comparison offers a row of your side and a row of theirs (' + rows + ')');

      const before = await readHead();
      const mineCount = await page3.evaluate(
        () => document.querySelectorAll('.rs-pick')[0].querySelectorAll('.rs-pick-b').length);
      ok(mineCount > 1, 'your row reaches past the active Pokemon (' + mineCount + ' entries)');

      await page3.evaluate(() =>
        document.querySelectorAll('.rs-pick')[0].querySelectorAll('.rs-pick-b')[1].click());
      await page3.waitForTimeout(700);
      const after = await readHead();
      ok(after.mine !== before.mine,
        'picking a different Pokemon of yours changes who is compared: ' +
        before.mine + ' -> ' + after.mine);
      ok(after.hp !== before.hp && after.hp !== '',
        'and its stats are recomputed, not carried over: HP ' +
        before.hp + ' -> ' + after.hp);

      /* The panel must not contradict itself. advice.js resolves speed with the
         item, Tailwind, paralysis and Trick Room applied, and the stat row used
         the raw figure: 226 vs 174 in the row against 226 vs 261 in the
         verdict, with the Choice Scarf REVEALED -- and the row painted the
         wrong side green. */
      const spd = await page3.evaluate(() => {
        // Put the ACTIVE pair back: a bench pick correctly withholds speedAdj
        // (the analysis belongs to the two on the field), so comparing a bench
        // row against the active pair's engine values tests nothing.
        window.RSUI.render(window.__goodView);
        const rows = [...document.querySelectorAll('.rs-cmp-row')];
        const row = rows.find(r => /SPEED/i.test(r.children[2].textContent));
        const adj = (window.__goodView.compare || {}).speedAdj;
        const eng = (window.__goodView.compare || {}).speed;
        if (!row || !adj || !eng) return null;
        return {
          shownMine: row.children[0].textContent,
          shownTheirs: row.children[4].textContent,
          engMine: String(eng.you.value),
          engTheirs: String(eng.them.value),
          greenOnMine: row.children[0].className.indexOf('rs-cmp-win') >= 0,
          mineFaster: eng.you.value > eng.them.value
        };
      });
      if (spd) {
        ok(spd.shownMine === spd.engMine && spd.shownTheirs === spd.engTheirs,
          'the Speed row agrees with the speed engine: row ' + spd.shownMine + '/' +
          spd.shownTheirs + ' vs engine ' + spd.engMine + '/' + spd.engTheirs);
        ok(spd.greenOnMine === spd.mineFaster,
          'and the faster side is the one marked, not the bigger raw stat');
      }

      // The panel is resizable, and the row is six buttons wide whatever the
      // width. Narrow is where it breaks: names ellipsize, but nothing may
      // spill past the edge or force the body to scroll sideways.
      for (const w of [320, 420, 560]) {
        await page3.evaluate(ww => { document.getElementById('rs-panel').style.width = ww + 'px'; }, w);
        await page3.waitForTimeout(220);
        const fit = await page3.evaluate(() => {
          const panel = document.getElementById('rs-panel').getBoundingClientRect();
          const body = document.getElementById('rs-body');
          let spill = 0;
          document.querySelectorAll('.rs-pick .rs-pick-b').forEach(x => {
            const q = x.getBoundingClientRect();
            if (q.right > panel.right + 0.5 || q.left < panel.left - 0.5) spill++;
          });
          return { spill, hScroll: body.scrollWidth > body.clientWidth + 1 };
        });
        ok(fit.spill === 0 && !fit.hScroll,
          'at ' + w + 'px the picker stays inside the panel' +
          (fit.spill ? ' -- ' + fit.spill + ' button(s) spill' : '') +
          (fit.hScroll ? ' -- body scrolls sideways' : ''));
      }
      await page3.evaluate(() => { document.getElementById('rs-panel').style.width = ''; });
      await page3.waitForTimeout(200);

      const beforeF = after;
      const theirCount = await page3.evaluate(
        () => document.querySelectorAll('.rs-pick')[1].querySelectorAll('.rs-pick-b').length);
      if (theirCount > 2) {
        await page3.evaluate(() =>
          document.querySelectorAll('.rs-pick')[1].querySelectorAll('.rs-pick-b')[2].click());
        await page3.waitForTimeout(700);
        const afterF = await readHead();
        ok(afterF.theirs !== beforeF.theirs,
          'and the same on their side, including Pokemon not currently out: ' +
          beforeF.theirs + ' -> ' + afterF.theirs);
      }
    }

    /* A finished battle is not a battle that has not started. Both landed on
       "No team data yet / Waiting for an opposing Pokemon to switch in" -- an
       instruction to wait for something that was never coming, under a heading
       claiming the team was unknown when the whole team was known. */
    {
      const over = await page3.evaluate(() => {
        // Every flag reset each time: Object.assign over a base that still
        // carries the previous case's `won` is how a "loss" quietly tests a win.
        const CLEAN = { switches: null, damage: { available: false, reason: 'x' },
          ended: true, won: false, tied: false, forfeit: false, winner: '' };
        const body = () => document.getElementById('rs-body');
        function show(patch, tab) {
          const v = Object.assign(JSON.parse(JSON.stringify(window.__goodView)), CLEAN, patch);
          if (tab) window.__harness.showTab(tab);   // re-renders live state...
          window.RSUI.render(v);                     // ...so render after it
          const el = body().querySelector('.rs-result');
          return { cls: el ? el.className : '', text: body().textContent.replace(/\s+/g, ' ') };
        }
        const L = show({ winner: 'Alice' });
        const LD = show({ winner: 'Alice' }, 'Damage');
        const W = show({ winner: 'me', won: true }, 'Switch');
        const T = show({ tied: true });
        const U = show({});
        const FW = show({ won: true, forfeit: true });
        const FL = show({ winner: 'Alice', forfeit: true });
        return {
          lost: L.cls, lostText: L.text, lostDmg: LD.cls + ' ' + LD.text,
          won: W.cls, wonText: W.text, tie: T.cls, tieText: T.text,
          unknown: U.cls, unknownText: U.text,
          forfeitWon: FW.cls, forfeitWonText: FW.text,
          forfeitLost: FL.cls, forfeitLostText: FL.text
        };
      });
      /* Every one of these used to read "It was a tie": the client stores no
         winner property, so "ended and nobody named" was taken as a draw --
         and that is also what a loss, a forfeit and a disconnect look like.

         Checked by BUCKET, not by exact words. The sign-off is one of several
         per outcome, picked by hashing the battle id, so asserting a sentence
         would break every time one is reworded while testing nothing real. */
      const bucket = t => (/rs-result-([a-zA-Z]+)/.exec(t) || [])[1] || '';
      ok(bucket(over.lost) === 'lost' && !/tie/i.test(over.lost),
        'a loss is marked a loss instead of claiming a tie -> ' + over.lostText);
      ok(bucket(over.lostDmg) === 'lost' && !/Waiting for/.test(over.lostDmg),
        'and Damage says the same rather than waiting for both actives');
      ok(bucket(over.won) === 'won', 'a win is marked a win -> ' + over.wonText);
      ok(bucket(over.tie) === 'tie' && /tie|draw|even/i.test(over.tieText),
        'a real tie is still named as a tie -> ' + over.tieText);
      ok(bucket(over.unknown) === 'unknown' && !/tie|draw/i.test(over.unknownText),
        'an undecided result claims nothing -> ' + over.unknownText);
      ok(bucket(over.forfeitWon) === 'forfeitWon' && bucket(over.forfeitLost) === 'forfeitLost',
        'a forfeit is its own outcome on both sides -> "' +
        over.forfeitWonText + '" / "' + over.forfeitLostText + '"');
    }

    /* The one derived line under the kit. It is a ranking with judgment in
       it, so the judgment is what gets asserted -- not the wording. */
    {
      await page3.evaluate(() => window.RSUI.render(window.__goodView));
      await page3.waitForTimeout(250);
      const notes = await page3.evaluate(() => {
        const out = {};
        const run = (name, items, abilities) => {
          const v = JSON.parse(JSON.stringify(window.__goodView));
          v.compare.theirs.items = items;
          v.compare.theirs.abilities = abilities;
          window.RSUI.render(v);
          const w = [...document.querySelectorAll('.rs-cmp-why')];
          out[name] = w.length ? w[w.length - 1].textContent : '';
        };
        // prob 1 but revealed:false -- a species with ONE possible ability is
        // certain even though nothing observed it.
        run('certainAbility', [{ name: 'Choice Scarf', prob: 1, revealed: true }],
          [{ name: 'Good as Gold', prob: 1, revealed: false }]);
        run('illusion', [{ name: 'Life Orb', prob: 1, revealed: true }],
          [{ name: 'Illusion', prob: 0.5 }, { name: 'Technician', prob: 0.5 }]);
        run('longShot', [{ name: 'Choice Scarf', prob: 1, revealed: true }],
          [{ name: 'Good as Gold', prob: 0.03 }, { name: 'Levitate', prob: 0.97 }]);
        run('nothing', [{ name: 'Mystic Water', prob: 1, revealed: true }],
          [{ name: 'Torrent', prob: 1 }]);
        return out;
      });

      // Matched on the FACT, not the sentence. Pinning wording is how the
      // previous version of this check broke the moment the note was rewritten.
      ok(/status/i.test(notes.certainAbility) && !/Choice/.test(notes.certainAbility),
        'a certain ability outranks a revealed item, because revealed is not the ' +
        'same as certain -- a one-ability species is certain at prob 1 -> "' +
        notes.certainAbility + '"');
      ok(/Illusion/.test(notes.illusion),
        'a 50% Illusion outranks a revealed Life Orb: the card may be about the ' +
        'wrong Pokemon -> "' + notes.illusion + '"');
      ok(!/Good as Gold/.test(notes.longShot),
        'but a 3% guess does not outrank something known -> "' + notes.longShot + '"');
      ok(/\(\d+%\)/.test(notes.longShot),
        'and an uncertain note is phrased as the conditional it is');
      ok(notes.nothing === '',
        'nothing notable means no line, rather than filler');
    }

    await page3.close();
  }

  await browser.close();
  server.close();
  console.log('\n' + (failures ? `${failures} FAILURE(S)` : 'all checks passed'));
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); server.close(); process.exit(1); });
