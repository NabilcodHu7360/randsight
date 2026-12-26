/* Accessibility pass over the overlay panel, driven through the mock Showdown
 * page in real Chromium. Everything here asserts rendered behaviour: focus is
 * moved with real Tab / arrow presses, contrast is computed from
 * getComputedStyle on what actually painted, and a non-colour cue only counts
 * if the browser drew a glyph for it.
 * Run: node test/a11y.test.js  */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 8737;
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

// WCAG 2.1: 4.5:1 for body text, 3:1 for large text and for the boundaries of
// user interface components.
const AA_TEXT = 4.5;
const AA_UI = 3;

/* Injected into the page: colour maths plus the two things that are genuinely
   hard to get right from outside — what is actually painted behind a piece of
   text, and which elements a screen reader would treat as controls. */
const HELPERS = `
window.__a11y = (function () {
  function parse(s) {
    s = String(s).trim();
    // Hex first. getComputedStyle returns rgb() for real properties but hands
    // back custom properties verbatim, so --rs-edge arrives as '#6f7889'. The
    // numeric scan below reads that as ['6','7889'] -> NaN, and because
    // NaN < 3 is false every custom-property contrast check passed without
    // measuring anything. Worse, a value whose letters happen to fall right
    // ('#1f1a14' -> [1,1,14]) parses as a real but meaningless colour.
    var h = s.match(/^#([0-9a-f]{3,8})$/i);
    if (h) {
      var d = h[1];
      if (d.length === 3 || d.length === 4) {
        d = d.split('').map(function (c) { return c + c; }).join('');
      }
      var n = [];
      for (var i = 0; i + 1 < d.length && n.length < 4; i += 2) {
        n.push(parseInt(d.substr(i, 2), 16));
      }
      return [n[0], n[1], n[2], n.length > 3 ? n[3] / 255 : 1];
    }
    var m = s.match(/[-\\d.]+/g);
    if (!m) return [0, 0, 0, 0];
    return [+m[0], +m[1], +m[2], m.length > 3 ? +m[3] : 1];
  }
  function lin(c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function lum(c) { return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]); }
  function ratio(a, b) {
    var l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  // src over dst
  function over(src, dst) {
    var a = src[3];
    return [src[0] * a + dst[0] * (1 - a), src[1] * a + dst[1] * (1 - a), src[2] * a + dst[2] * (1 - a), 1];
  }

  /* The layers painted behind a piece of text, innermost first. A probability
     row's bar is a sibling <i> painted over the row and under the text, so it
     has to be spliced in at the row — checking against the card colour alone
     would flatter every number in the panel. */
  function layers(el) {
    var out = [], n = el;
    while (n && n.nodeType === 1) {
      var cs = getComputedStyle(n);
      if (n.classList && n.classList.contains('rs-row')) {
        var f = n.querySelector(':scope > .rs-fill');
        if (f) {
          var fs2 = getComputedStyle(f);
          var fc = parse(fs2.backgroundColor);
          fc[3] *= parseFloat(fs2.opacity || '1');
          if (fc[3] > 0.001) out.push(fc);
        }
      }
      var bc = parse(cs.backgroundColor);
      if (bc[3] > 0.001) out.push(bc);
      if (n.id === 'rs-panel') break;
      n = n.parentElement;
    }
    return out;
  }
  function bgOf(el) {
    var l = layers(el), base = [255, 255, 255, 1];
    for (var i = l.length - 1; i >= 0; i--) base = over(l[i], base);
    return base;
  }
  function opacityChain(el) {
    var o = 1, n = el;
    while (n && n.nodeType === 1) {
      o *= parseFloat(getComputedStyle(n).opacity || '1');
      if (n.id === 'rs-panel') break;
      n = n.parentElement;
    }
    return o;
  }
  function visible(el) {
    var cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    return el.getClientRects().length > 0;
  }
  function ownText(el) {
    var t = '';
    for (var i = 0; i < el.childNodes.length; i++) {
      if (el.childNodes[i].nodeType === 3) t += el.childNodes[i].nodeValue;
    }
    return t.trim();
  }
  function desc(el) {
    var c = el.className && el.className.baseVal !== undefined ? el.className.baseVal : (el.className || '');
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (c ? '.' + String(c).trim().split(/\\s+/).join('.') : '');
  }

  /* Every visible run of text in the panel, with the ratio it actually
     achieves against what is painted behind it. Pseudo-element cue glyphs
     inherit their colour from the element they hang off, so the element's own
     measurement covers them. */
  function textContrast() {
    var out = [];
    var all = document.querySelectorAll('#rs-panel, #rs-panel *');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      var text = ownText(el);
      if (!text || !visible(el)) continue;
      var cs = getComputedStyle(el);
      var fg = parse(cs.color);
      var bg = bgOf(el);
      var op = opacityChain(el);
      fg[3] *= op;
      var eff = over(fg, bg);
      var size = parseFloat(cs.fontSize);
      var weight = parseInt(cs.fontWeight, 10) || 400;
      var large = size >= 24 || (size >= 18.66 && weight >= 700);
      out.push({
        sel: desc(el), text: text.slice(0, 40), size: size, large: large,
        opacity: op, color: cs.color, ratio: ratio(eff, bg)
      });
    }
    return out;
  }

  function focusInfo() {
    var el = document.activeElement;
    if (!el || el === document.body) return null;
    var cs = getComputedStyle(el);
    var w = parseFloat(cs.outlineWidth) || 0;
    var oc = parse(cs.outlineColor);
    var bg = bgOf(el);
    return {
      sel: desc(el),
      inPanel: !!document.getElementById('rs-panel') &&
        document.getElementById('rs-panel').contains(el),
      role: el.getAttribute('role') || el.tagName.toLowerCase(),
      name: el.getAttribute('aria-label') || (el.textContent || '').trim().slice(0, 48),
      outlineStyle: cs.outlineStyle,
      outlineWidth: w,
      outlineRatio: oc[3] > 0 ? ratio(over(oc, bg), bg) : 0
    };
  }

  return {
    ratio: ratio, bgOf: bgOf, textContrast: textContrast, focusInfo: focusInfo,
    parse: parse, over: over, desc: desc, visible: visible
  };
})();
`;

(async () => {
  await new Promise(r => server.listen(PORT, r));
  const browser = await chromium.launch({ ...require('./chromium') });
  const page = await browser.newPage({ viewport: { width: 1180, height: 950 } });
  await page.addInitScript(HELPERS);

  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e)));

  // ?evidence=1 is the richer fixture: it renders PP-exhausted rows, a Choice
  // lock, a KO on the switch tab and an immune row on the damage tab, so every
  // colour-coded state the panel can paint is on screen at once.
  await page.goto(`http://127.0.0.1:${PORT}/test/harness.html?evidence=1`);
  await page.waitForFunction(() => window.__harness && window.__harness.ready(), { timeout: 15000 });
  await page.evaluate(() => window.__harness.openAll());
  await page.waitForTimeout(2400);   // let the Choice lock land

  // -----------------------------------------------------------------
  console.log('\n[1] Landmark, tablist and panel structure');
  {
    const s = await page.evaluate(() => {
      const p = document.getElementById('rs-panel');
      const bar = document.getElementById('rs-tabs');
      const body = document.getElementById('rs-body');
      const tabs = [...bar.querySelectorAll('.rs-tab')];
      return {
        panelRole: p.getAttribute('role'),
        panelName: p.getAttribute('aria-label'),
        barRole: bar.getAttribute('role'),
        tabs: tabs.map(t => ({
          role: t.getAttribute('role'), text: t.textContent,
          selected: t.getAttribute('aria-selected'), tabindex: t.tabIndex,
          controls: t.getAttribute('aria-controls')
        })),
        bodyRole: body.getAttribute('role'),
        labelledBy: body.getAttribute('aria-labelledby'),
        labelText: (document.getElementById(body.getAttribute('aria-labelledby')) || {}).textContent,
        themeName: document.querySelectorAll('#rs-head .rs-btn')[0].getAttribute('aria-label'),
        collapseExpanded: document.querySelectorAll('#rs-head .rs-btn')[1].getAttribute('aria-expanded'),
        headsAreButtons: [...document.querySelectorAll('.rs-mon-head')].every(h => h.tagName === 'BUTTON'),
        headsExpanded: [...document.querySelectorAll('.rs-mon-head')]
          .every(h => h.getAttribute('aria-expanded') ===
            String(h.closest('.rs-mon').classList.contains('rs-open')))
      };
    });
    ok(s.panelRole === 'complementary' && /Randsight/.test(s.panelName || ''),
      `panel is a landmark named "${s.panelName}"`);
    ok(s.barRole === 'tablist' && s.tabs.length === 3 && s.tabs.every(t => t.role === 'tab'),
      `three role=tab buttons in a tablist (${s.tabs.map(t => t.text).join(', ')})`);
    ok(s.tabs.filter(t => t.selected === 'true').length === 1,
      'exactly one tab is aria-selected');
    ok(s.tabs.filter(t => t.tabindex === 0).length === 1 &&
      s.tabs.find(t => t.selected === 'true').tabindex === 0,
      'roving tabindex: the tablist is one Tab stop, and it is the selected tab');
    ok(s.bodyRole === 'tabpanel' && s.labelText === 'Sets',
      `the body is a tabpanel labelled by its tab ("${s.labelText}")`);
    ok(s.tabs.every(t => t.controls === 'rs-body'), 'every tab points at the panel it controls');
    // Not aria-pressed: the button cycles five themes, and aria-pressed can
    // only say on or off. A cycling control carries the current value in its
    // accessible name instead, so a screen reader announces where you landed.
    ok(/^Theme: \w+/.test(s.themeName || ''),
      `theme button names the theme it is on ("${s.themeName}")`);
    ok(s.collapseExpanded === 'true', 'collapse reports aria-expanded');
    ok(s.headsAreButtons, 'Pokemon card headers are real buttons, not divs with click handlers');
    ok(s.headsExpanded, 'each card header reports aria-expanded matching whether it is open');
  }

  // -----------------------------------------------------------------
  console.log('\n[2] Everything interactive is reachable by Tab, with a visible ring');
  {
    const stops = [];
    await page.evaluate(() => { document.body.focus(); window.getSelection().removeAllRanges(); });
    // Walk the whole document; stop once focus has left the panel again.
    let seenPanel = false;
    for (let i = 0; i < 240; i++) {
      await page.keyboard.press('Tab');
      const f = await page.evaluate(() => window.__a11y.focusInfo());
      if (!f) break;
      if (f.inPanel) { seenPanel = true; stops.push(f); }
      else if (seenPanel) break;
    }

    const sels = stops.map(s => s.sel);
    const has = re => sels.some(s => re.test(s));
    ok(stops.length > 0, `${stops.length} Tab stops inside the panel`);
    ok(has(/rs-btn/) && sels.filter(s => /rs-btn/.test(s)).length === 2,
      'both header buttons (theme, collapse) are Tab stops');
    ok(sels.filter(s => /rs-tab\b/.test(s)).length === 1,
      'the tablist takes exactly one Tab stop (arrows move within it)');
    ok(has(/#rs-body/), 'the scrollable panel body is focusable, so it can be scrolled by keyboard');
    ok(sels.filter(s => /rs-mon-head/.test(s)).length >= 6,
      `every Pokemon card header is reachable (${sels.filter(s => /rs-mon-head/.test(s)).length})`);
    ok(has(/rs-row.*rs-has-tip/) || has(/rs-has-tip/),
      'rows and facts that carry a description are reachable, so their tooltip is too');
    ok(has(/rs-more/), 'the "+ N less likely" disclosure is a Tab stop');

    const noRing = stops.filter(s =>
      s.outlineStyle === 'none' || s.outlineWidth < 2 || s.outlineRatio < AA_UI);
    ok(noRing.length === 0,
      `every Tab stop paints a >=2px focus ring at >=3:1 against its own background` +
      (noRing.length ? ` -> ${noRing[0].sel} (${noRing[0].outlineStyle} ${noRing[0].outlineWidth}px, ${noRing[0].outlineRatio.toFixed(2)}:1)` : ''));

    const unnamed = stops.filter(s => !s.name || s.name.length < 2);
    ok(unnamed.length === 0,
      `every Tab stop has an accessible name` + (unnamed.length ? ` -> ${unnamed[0].sel}` : ''));
  }

  // -----------------------------------------------------------------
  console.log('\n[3] Arrow keys move between tabs and change the panel');
  {
    const read = () => page.evaluate(() => ({
      selected: (document.querySelector('#rs-tabs .rs-tab[aria-selected="true"]') || {}).textContent,
      focused: (document.activeElement || {}).textContent,
      labelledBy: document.getElementById('rs-body').getAttribute('aria-labelledby'),
      // something only the damage/switch views render
      matchup: !!document.querySelector('#rs-body .rs-matchup'),
      cards: document.querySelectorAll('#rs-body .rs-mon').length
    }));

    await page.evaluate(() => document.querySelector('#rs-tabs .rs-tab[aria-selected="true"]').focus());
    const before = await read();
    ok(before.selected === 'Sets' && before.cards > 0, `starts on Sets with ${before.cards} cards`);

    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(350);
    const right = await read();
    ok(right.selected === 'Damage' && right.focused === 'Damage',
      `ArrowRight selects and focuses Damage (got "${right.selected}")`);
    ok(right.cards === 0 && right.matchup,
      'and the panel actually re-renders: the cards are gone, a matchup line is there');
    ok(right.labelledBy === 'rs-tab-damage', 'the tabpanel renames itself after its new tab');

    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(350);
    ok((await read()).selected === 'Switch', 'ArrowRight again reaches Switch');

    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(350);
    ok((await read()).selected === 'Sets', 'and wraps round to Sets');

    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(350);
    ok((await read()).selected === 'Switch', 'ArrowLeft wraps the other way');

    await page.keyboard.press('Home');
    await page.waitForTimeout(350);
    ok((await read()).selected === 'Sets', 'Home jumps to the first tab');

    await page.keyboard.press('End');
    await page.waitForTimeout(350);
    ok((await read()).selected === 'Switch', 'End jumps to the last tab');

    await page.keyboard.press('Home');
    await page.waitForTimeout(350);
    await page.evaluate(() => window.__harness.openAll());
    await page.waitForTimeout(200);
  }

  // -----------------------------------------------------------------
  console.log('\n[4] Card headers and the disclosure work from the keyboard');
  {
    const r = await page.evaluate(async () => {
      const head = document.querySelector('.rs-mon-head');
      head.focus();
      const openBefore = head.closest('.rs-mon').classList.contains('rs-open');
      return { focused: document.activeElement === head, openBefore };
    });
    ok(r.focused, 'a card header takes focus');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(120);
    const afterEnter = await page.evaluate(() => {
      const head = document.querySelector('.rs-mon-head');
      return {
        open: head.closest('.rs-mon').classList.contains('rs-open'),
        expanded: head.getAttribute('aria-expanded')
      };
    });
    ok(afterEnter.open !== r.openBefore, 'Enter toggles it open/closed');
    ok(afterEnter.expanded === String(afterEnter.open),
      `and aria-expanded follows (${afterEnter.expanded})`);
    await page.keyboard.press('Space');
    await page.waitForTimeout(120);
    ok(await page.evaluate(() =>
      document.querySelector('.rs-mon-head').closest('.rs-mon').classList.contains('rs-open')) === r.openBefore,
      'Space toggles it back');

    const more = await page.evaluate(() => {
      // only a button inside an open card can actually take focus
      const b = [...document.querySelectorAll('.rs-mon.rs-open .rs-more')][0];
      if (!b) return null;
      b.focus();
      if (document.activeElement !== b) return null;
      return { expanded: b.getAttribute('aria-expanded'), controls: b.getAttribute('aria-controls'),
        targetHidden: document.getElementById(b.getAttribute('aria-controls')).hidden };
    });
    if (!more) {
      ok(false, 'no "+ N less likely" toggle rendered on this fixture');
    } else {
      ok(more.expanded === 'false' && more.targetHidden,
        'the disclosure starts collapsed and says so with aria-expanded');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      const after = await page.evaluate(() => {
        const b = document.querySelector('.rs-more');
        return { expanded: b.getAttribute('aria-expanded'),
          hidden: document.getElementById(b.getAttribute('aria-controls')).hidden };
      });
      ok(after.expanded === 'true' && !after.hidden,
        'Enter opens it and flips aria-expanded');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
    }
  }

  // -----------------------------------------------------------------
  console.log('\n[4b] Keyboard focus survives a re-render');
  {
    // The bridge polls twice a second and rebuilds the body whenever anything
    // visible changes. If that drops focus, keyboard use of the panel is over.
    await page.evaluate(() => window.__harness.openAll());
    await page.waitForTimeout(200);
    const before = await page.evaluate(() => {
      const heads = [...document.querySelectorAll('.rs-mon-head')];
      const h = heads[2] || heads[0];
      h.focus();
      return { sel: window.__a11y.desc(document.activeElement),
        name: document.activeElement.getAttribute('aria-label') };
    });
    // Force the panel to re-render by advancing the mock battle a turn.
    await page.evaluate(() => { window.app.curRoom.battle.turn += 1; });
    await page.waitForFunction(
      t => (document.getElementById('rs-sub').textContent || '').indexOf('turn ' + t) >= 0,
      await page.evaluate(() => window.app.curRoom.battle.turn), { timeout: 5000 });
    const after = await page.evaluate(() => ({
      sel: window.__a11y.desc(document.activeElement),
      name: document.activeElement.getAttribute && document.activeElement.getAttribute('aria-label'),
      inPanel: document.getElementById('rs-panel').contains(document.activeElement)
    }));
    ok(after.inPanel && after.name === before.name,
      `focus stays on the same control across a re-render ("${before.name}" -> "${after.name}")`);
  }

  // -----------------------------------------------------------------
  console.log('\n[5] Tooltips are reachable without a mouse');
  {
    await page.evaluate(() => window.__harness.openAll());
    await page.waitForTimeout(150);
    const focused = await page.evaluate(() => {
      const row = [...document.querySelectorAll('#rs-panel .rs-row.rs-has-tip')][0];
      if (!row) return null;
      row.focus();
      const t = document.getElementById('rs-tip');
      return {
        name: row.querySelector('.rs-row-name').textContent,
        shown: !!t && t.style.display === 'block',
        describedby: row.getAttribute('aria-describedby'),
        tipRole: t && t.getAttribute('role'),
        title: t && t.querySelector('.rs-tip-t') && t.querySelector('.rs-tip-t').textContent,
        desc: t && t.querySelector('.rs-tip-d') && t.querySelector('.rs-tip-d').textContent
      };
    });
    ok(focused && focused.shown,
      `focusing a described row opens its tooltip ("${focused && focused.name}")`);
    ok(focused && focused.describedby === 'rs-tip' && focused.tipRole === 'tooltip',
      'the row points at it with aria-describedby while it is on screen');
    ok(focused && focused.desc && focused.desc.length > 5,
      `so a keyboard user can read the description: "${focused && focused.desc}"`);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(60);
    const dismissed = await page.evaluate(() => ({
      shown: document.getElementById('rs-tip').style.display === 'block',
      describedby: document.querySelector('#rs-panel .rs-row.rs-has-tip').getAttribute('aria-describedby')
    }));
    ok(!dismissed.shown && !dismissed.describedby,
      'Escape dismisses it and drops the description reference (WCAG 1.4.13)');
  }

  // -----------------------------------------------------------------
  console.log('\n[6] Every colour-coded state carries a non-colour cue');
  {
    // A cue only counts if the browser actually painted a glyph for it.
    const census = async () => page.evaluate(() => {
      function glyph(el) {
        const c = getComputedStyle(el, '::before').content;
        return (c && c !== 'none' && c !== 'normal') ? c.replace(/^"|"$/g, '') : '';
      }
      function cueIn(el) {
        if (glyph(el)) return glyph(el);
        const kid = [...el.querySelectorAll('[data-cue]')].map(glyph).filter(Boolean);
        return kid[0] || '';
      }
      const out = {};
      document.querySelectorAll('#rs-panel [data-state]').forEach(el => {
        const k = el.getAttribute('data-state');
        (out[k] = out[k] || []).push({
          sel: window.__a11y.desc(el), cue: cueIn(el),
          text: (el.textContent || '').trim().slice(0, 34)
        });
      });
      return out;
    });

    const seenStates = {};
    for (const tab of ['Sets', 'Damage', 'Switch']) {
      await page.evaluate(l => window.__harness.showTab(l), tab);
      await page.waitForTimeout(400);
      if (tab === 'Sets') { await page.evaluate(() => window.__harness.openAll()); await page.waitForTimeout(200); }
      const c = await census();
      Object.keys(c).forEach(k => { seenStates[k] = (seenStates[k] || []).concat(c[k]); });
    }

    const want = {
      seen: 'a move / item the battle actually revealed (drawn in green)',
      spent: 'a move whose PP is gone (green name, struck through)',
      immune: 'a move that cannot touch you (faded, italic)',
      ko: 'a bench slot that gets knocked out (red bar, red word)',
      safe: 'a bench slot that survives (green word)',
      dead: 'a fainted slot (demoted)',
      good: 'a verdict in your favour (green)',
      bad: 'a verdict against you (red)'
    };
    Object.keys(want).forEach(k => {
      const got = seenStates[k] || [];
      ok(got.length > 0 && got.every(g => g.cue),
        got.length
          ? `${k}: ${got.length} element(s), all cued "${got[0].cue}" — ${want[k]}`
          : `${k} never rendered, so its cue could not be checked — ${want[k]}`);
    });

    // The states carried by words as well as a glyph must still say them.
    await page.evaluate(() => window.__harness.showTab('Switch'));
    await page.waitForTimeout(350);
    const koWords = await page.evaluate(() =>
      [...document.querySelectorAll('#rs-body .rs-ko-yes, #rs-body .rs-ko-no')]
        .map(x => x.className.replace(/rs-dmg-prob /, '') + '=' + x.textContent));
    ok(koWords.length > 0 && koWords.every(w => /=(yes|KO)$/.test(w)),
      `the survives column is words as well as colour: ${koWords.join(', ')}`);

    // Bars: the decorative ones are hidden, the one with no number is named.
    await page.evaluate(() => window.__harness.showTab('Sets'));
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__harness.openAll());
    const bars = await page.evaluate(() => ({
      fills: [...document.querySelectorAll('#rs-panel .rs-fill')]
        .filter(f => f.getAttribute('aria-hidden') !== 'true').length,
      totalFills: document.querySelectorAll('#rs-panel .rs-fill').length,
      hp: [...document.querySelectorAll('#rs-panel .rs-hp')]
        .map(b => ({ role: b.getAttribute('role'), name: b.getAttribute('aria-label') }))
    }));
    ok(bars.totalFills > 0 && bars.fills === 0,
      `all ${bars.totalFills} probability/damage bars are aria-hidden — the number beside them is the label`);
    ok(bars.hp.length > 0 && bars.hp.every(b => b.role === 'img' && /percent HP left/.test(b.name || '')),
      `the HP bar, the one with no number beside it, names itself: "${(bars.hp[0] || {}).name}"`);
  }

  // -----------------------------------------------------------------
  console.log('\n[7] Rows read as sentences');
  {
    await page.evaluate(() => window.__harness.openAll());
    await page.waitForTimeout(200);
    const rows = await page.evaluate(() => {
      const inList = el => !!el.closest('[role="list"]');
      return [...document.querySelectorAll('#rs-panel .rs-row')].map(r => ({
        role: r.getAttribute('role'), inList: inList(r),
        label: r.getAttribute('aria-label'),
        pct: (r.querySelector('.rs-row-pct') || {}).textContent
      }));
    });
    ok(rows.length > 0 && rows.every(r => r.role === 'listitem' && r.inList),
      `all ${rows.length} rows are list items inside a named list`);
    ok(rows.every(r => r.label && /,/.test(r.label)),
      'every row has an accessible label with more than one clause');
    const pctRow = rows.find(r => /\d+ percent$/.test(r.label || ''));
    ok(!!pctRow, `a predicted move reads as a sentence: "${pctRow && pctRow.label}"`);
    const seenRow = rows.find(r => / seen$/.test(r.label || ''));
    ok(!!seenRow, `a revealed move says why it is certain: "${seenRow && seenRow.label}"`);
    const ppRow = rows.find(r => /no PP left$/.test(r.label || ''));
    ok(!!ppRow, `a PP-exhausted move says so: "${ppRow && ppRow.label}"`);
    const sure = rows.find(r => /, certain$/.test(r.label || ''));
    ok(!!sure, `a settled move reads "certain", not "100 %": "${sure && sure.label}"`);

    const heads = await page.evaluate(() =>
      [...document.querySelectorAll('.rs-mon-head')].map(h => ({
        label: h.getAttribute('aria-label'),
        species: h.querySelector('.rs-name').firstChild.textContent.trim()
      })));
    ok(heads.every(h => h.label && /move slots known$/.test(h.label)),
      `card headers spell out the slot chip: "${heads[0].label}"`);
    ok(heads.every(h => h.label.indexOf(h.species) === 0),
      'and each begins with the species name shown on it, so the spoken name still matches the visible one');

    await page.evaluate(() => window.__harness.showTab('Switch'));
    await page.waitForTimeout(350);
    const swRows = await page.evaluate(() =>
      [...document.querySelectorAll('#rs-body .rs-row')].map(r => r.getAttribute('aria-label')));
    ok(swRows.every(l => l && /(survives|knocked out|fainted)/.test(l)),
      `switch rows say the outcome in words: "${swRows[0]}"`);
    await page.evaluate(() => window.__harness.showTab('Sets'));
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__harness.openAll());
    await page.waitForTimeout(200);
  }

  // -----------------------------------------------------------------
  // Every theme the ◐ button can reach, not just two. Five palettes shipped
  // means five chances to put unreadable text in front of someone, and the
  // only cheap defence is measuring all of them the way a user reaches them.
  // 'match' deliberately has no palette of its own -- it resolves to whatever
  // Showdown is set to -- so themes are identified by the id the panel records,
  // not by sniffing classes.
  const THEMES = ['match', 'dark', 'slate', 'ember', 'orchid', 'light', 'paper'];
  const LIGHT_THEMES = ['light', 'paper'];
  async function selectTheme(page, name) {
    for (let i = 0; i <= THEMES.length; i++) {
      const at = await page.evaluate(() =>
        document.getElementById('rs-panel').getAttribute('data-rs-theme'));
      if (at === name) return true;
      await page.evaluate(() => document.querySelectorAll('#rs-head .rs-btn')[0].click());
      await page.waitForTimeout(90);
    }
    return false;
  }

  console.log('\n[8] Contrast of the rendered text, every theme, every tab');
  {
    const worstPerTheme = {};
    const paletteSeen = new Map();
    for (const theme of THEMES) {
      const light = LIGHT_THEMES.includes(theme);
      ok(await selectTheme(page, theme), `${theme} theme reachable via the ◐ button`);
      // The panel records its theme in an attribute, which is a claim, not a
      // fact: a theme whose CSS block never landed still sets the attribute and
      // silently renders the previous palette. Orchid shipped that way for one
      // commit and this suite passed it. Fingerprint the tokens instead.
      const fp = await page.evaluate(() => {
        const cs = getComputedStyle(document.getElementById('rs-panel'));
        return ['--rs-bg', '--rs-bg-2', '--rs-accent', '--rs-fg']
          .map(k => cs.getPropertyValue(k).trim()).join('|');
      });
      // 'match' is exempt: it has no palette of its own by design, it borrows
      // the host's, so in this harness (a light host) it is meant to be a
      // twin of 'light'. Every other theme must be distinguishable.
      if (theme !== 'match') {
        const clash = paletteSeen.get(fp);
        ok(!clash || clash === 'match', clash === 'match'
          ? `${theme} has its own palette, and is what 'match' resolved to here`
          : `${theme} has a palette of its own` + (clash ? ` -- clashes with ${clash}` : ''));
      }
      paletteSeen.set(fp, theme);
      await page.waitForTimeout(150);

      let bad = [], worst = { ratio: 99 }, counted = 0, faded = [], cmp = 0;
      for (const tab of ['Sets', 'Damage', 'Switch']) {
        await page.evaluate(l => window.__harness.showTab(l), tab);
        await page.waitForTimeout(400);
        if (tab === 'Sets') {
          await page.evaluate(() => window.__harness.openAll());
          await page.waitForTimeout(200);
          // open the long tail too, so its rows get measured
          await page.evaluate(() => document.querySelectorAll('.rs-more').forEach(b => b.click()));
          await page.waitForTimeout(150);
        }
        const rows = await page.evaluate(() => window.__a11y.textContrast());
        counted += rows.length;
        rows.forEach(r => {
          const need = r.large ? 3 : 4.5;
          if (r.ratio + 0.005 < need) bad.push(Object.assign({ tab, need }, r));
          if (r.ratio < worst.ratio) worst = Object.assign({ tab }, r);
          if (r.opacity < 0.999) faded.push(Object.assign({ tab }, r));
          if (r.sel.indexOf('rs-cmp') >= 0) cmp++;
        });
      }
      worstPerTheme[theme] = worst;
      // This walker is generic, which is its strength and its trap: a view it
      // never navigates to measures as clean as one that passes. Twice now a
      // check here has gone green without looking at anything. So name the
      // newest view and require that it was actually reached.
      ok(cmp > 0, theme + ': the side-by-side comparison was reached and measured'
        + ' (' + cmp + ' runs of text)');
      ok(bad.length === 0,
        `${theme}: all ${counted} runs of visible text meet AA` +
        (bad.length ? ` -> ${bad.length} fail, e.g. ${bad[0].sel} "${bad[0].text}" ` +
          `${bad[0].ratio.toFixed(2)}:1 (needs ${bad[0].need})` : ''));
      ok(faded.length === 0,
        `${theme}: no text is faded by an ancestor opacity` +
        (faded.length ? ` -> ${faded[0].sel} at ${faded[0].opacity}` : ''));
      console.log(`        ${theme} worst: ${worst.sel} "${worst.text}" ` +
        `${worst.ratio.toFixed(2)}:1 at ${worst.size}px (${worst.tab})`);
    }
    // The floor is the WORST theme, not an average: a palette nobody checked
    // is exactly the one that ships unreadable.
    const floor = Object.entries(worstPerTheme)
      .reduce((a, [k, v]) => (v.ratio < a.ratio ? { name: k, ratio: v.ratio } : a),
              { name: '-', ratio: 99 });
    ok(floor.ratio >= AA_TEXT,
      `worst case across all ${Object.keys(worstPerTheme).length} themes: ` +
      `${floor.name} at ${floor.ratio.toFixed(2)}:1 (AA needs ${AA_TEXT})`);

    // Non-text contrast (WCAG 1.4.11): the marks that identify state without
    // any text next to them have their own 3:1 floor.
    for (const theme of THEMES) {
      const light = LIGHT_THEMES.includes(theme);
      await selectTheme(page, theme);
      await page.evaluate(() => window.__harness.showTab('Sets'));
      await page.waitForTimeout(350);
      await page.evaluate(() => window.__harness.openAll());
      await page.waitForTimeout(200);

      const edges = await page.evaluate(() => {
        const A = window.__a11y, out = [];
        const p = document.getElementById('rs-panel');
        const cs = getComputedStyle(p);
        const edge = A.parse(cs.getPropertyValue('--rs-edge').trim());
        // the token that all real control boundaries are drawn from
        ['--rs-bg', '--rs-bg-2', '--rs-bg-3'].forEach(v => {
          const bg = A.parse(cs.getPropertyValue(v).trim());
          out.push({ sel: '--rs-edge on ' + v, ratio: A.ratio(edge, bg) });
        });
        // the underline that says which tab you are on
        const on = document.querySelector('#rs-tabs .rs-tab.rs-tab-on');
        out.push({
          sel: 'selected tab underline',
          ratio: A.ratio(A.over(A.parse(getComputedStyle(on).borderBottomColor), A.bgOf(on)), A.bgOf(on))
        });
        // the "fainted" badge, which is a dashed outline and nothing else
        const out2 = document.querySelector('.rs-chip-out');
        if (out2) {
          const b = A.bgOf(out2.parentElement);
          out.push({
            sel: 'fainted badge outline',
            ratio: A.ratio(A.over(A.parse(getComputedStyle(out2).borderTopColor), b), b)
          });
        }
        // the HP bar, whose fill has to be distinguishable from its track
        const hp = document.querySelector('.rs-hp');
        if (hp) {
          const track = A.parse(getComputedStyle(hp).backgroundColor);
          const fill = A.parse(getComputedStyle(hp.firstElementChild).backgroundColor);
          out.push({ sel: 'HP fill vs track', ratio: A.ratio(fill, track) });
        }
        return out;
      });
      const weak = edges.filter(e => e.ratio + 0.005 < AA_UI);
      if (process.env.RS_EDGE_DUMP) {
        console.log('        ' + theme + ': ' +
          edges.map(e => e.sel + '=' + e.ratio.toFixed(2)).join('  '));
      }
      ok(edges.length >= 6 && weak.length === 0,
        `${theme}: ${edges.length} non-text boundaries meet the 3:1 minimum` +
        (weak.length ? ` -> ${weak[0].sel} at ${weak[0].ratio.toFixed(2)}:1` : ''));
    }
  }

  // -----------------------------------------------------------------
  console.log('\n[9] Reduced motion and forced contrast are honoured');
  {
    const rm = await browser.newPage({ viewport: { width: 1180, height: 900 }, reducedMotion: 'reduce' });
    await rm.addInitScript(HELPERS);
    await rm.goto(`http://127.0.0.1:${PORT}/test/harness.html`);
    await rm.waitForFunction(() => window.__harness && window.__harness.ready(), { timeout: 15000 });
    await rm.evaluate(() => window.__harness.openAll());
    await rm.waitForTimeout(250);
    const durations = await rm.evaluate(() =>
      [...document.querySelectorAll('#rs-panel, #rs-panel *')]
        .map(e => getComputedStyle(e).transitionDuration)
        .filter(d => d && !/^0s(,\s*0s)*$/.test(d)));
    ok(durations.length === 0,
      `prefers-reduced-motion: no element keeps a transition (${durations[0] || 'none'})`);

    const hc = await browser.newPage({ viewport: { width: 1180, height: 900 }, contrast: 'more' });
    await hc.addInitScript(HELPERS);
    await hc.goto(`http://127.0.0.1:${PORT}/test/harness.html`);
    await hc.waitForFunction(() => window.__harness && window.__harness.ready(), { timeout: 15000 });
    await hc.waitForTimeout(250);
    const hcEdges = await hc.evaluate(() => {
      const A = window.__a11y, p = document.getElementById('rs-panel');
      const card = document.querySelector('.rs-mon');
      const cs = getComputedStyle(card);
      const bg = A.bgOf(card.parentElement);
      return {
        line: getComputedStyle(p).getPropertyValue('--rs-line').trim(),
        edge: getComputedStyle(p).getPropertyValue('--rs-edge').trim(),
        cardBorder: A.ratio(A.over(A.parse(cs.borderTopColor), bg), bg)
      };
    });
    ok(hcEdges.cardBorder >= AA_UI,
      `prefers-contrast: more promotes the hairlines to a real edge (${hcEdges.cardBorder.toFixed(2)}:1)`);
    await rm.close(); await hc.close();
  }

  console.log('\n[9b] The default theme follows the Showdown client');
  {
    await selectTheme(page, 'match');
    const seen = [];
    for (const dark of [true, false, true]) {
      await page.evaluate(d => {
        // exactly what the client does: client.js toggles `dark` on <html>
        document.documentElement.classList.toggle('dark', d);
      }, dark);
      await page.waitForTimeout(120);
      seen.push(await page.evaluate(() => {
        const p = document.getElementById('rs-panel');
        return { light: p.classList.contains('rs-light'), id: p.getAttribute('data-rs-theme') };
      }));
    }
    ok(seen.every(s => s.id === 'match'), 'the panel stays on Match while the host flips');
    ok(seen[0].light === false && seen[1].light === true && seen[2].light === false,
      `it follows the host both ways (dark->${!seen[0].light} light->${seen[1].light} dark->${!seen[2].light})`);

    // and an explicit choice must NOT be dragged around by the host
    await selectTheme(page, 'ember');
    await page.evaluate(() => document.documentElement.classList.toggle('dark', false));
    await page.waitForTimeout(120);
    const stuck = await page.evaluate(() => {
      const p = document.getElementById('rs-panel');
      return p.classList.contains('rs-theme-ember') && !p.classList.contains('rs-light');
    });
    ok(stuck, 'an explicitly chosen theme ignores the host');
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
  }

  console.log('\n[10] No script errors');
  ok(pageErrors.filter(e => !/Failed to load resource/.test(e)).length === 0,
    `clean${pageErrors.length ? ' -> ' + pageErrors[0] : ''}`);

  await browser.close();
  server.close();
  console.log('\n' + (failures ? `${failures} FAILURE(S)` : 'all checks passed'));
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); server.close(); process.exit(1); });
