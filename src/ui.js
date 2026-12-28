/*
 * Randsight — overlay rendering.
 * Pure DOM construction (no innerHTML anywhere, so nothing from the battle log
 * can be interpreted as markup). Owns the panel element and its chrome;
 * content.js feeds it a view model.
 */
(function (root) {
  'use strict';

  var el, headSub, body, foot, tabBar, themeBtn, collapseBtn, state = {
    collapsed: false, light: false, theme: 'match', expanded: {}, pos: null, size: null, tab: 'sets'
  };
  var lastView = null;
  var onPersist = function () {};
  var uid = 0;
  function nextId(p) { uid += 1; return p + '-' + uid; }

  // "Switch", not "Survives?". The tab does answer a survival question, but
  // Showdown's own battle controls put a button labelled Switch in front of
  // the player every turn (oldclient: >Switch<, name="chooseSwitch"), so that
  // is already the word they hold for this decision. A more precise label that
  // nobody is looking for is worse than the game's own vocabulary.
  var TABS = [['sets', 'Sets'], ['damage', 'Damage'], ['switch', 'Switch']];

  // Themes are CSS-only: each id matches a block in overlay.css that sets the
  // semantic tokens, so adding one costs a block there and a row here. `light`
  // is carried because saved layouts from before themes existed only stored
  // that boolean, and those users should land somewhere sensible.
  var THEMES = [
    // First, and the default. Randsight renders INSIDE Showdown, and the
    // 80,000-user tool defaults to the host's scheme rather than imposing its
    // own (its setting is literally forcedColorScheme: 'showdown'). A dark
    // panel pinned to a light client looks like it belongs to someone else.
    // The client marks it on <html>, which the isolated world can read
    // directly -- no bridge to the page needed.
    { id: 'match', label: 'Adaptive', cls: null,    light: null  },
    { id: 'dark',  label: 'Obsidian',  cls: '',               light: false },
    { id: 'slate', label: 'Titanium', cls: 'rs-theme-slate', light: false },
    { id: 'ember', label: 'Cinder', cls: 'rs-theme-ember', light: false },
    { id: 'orchid', label: 'Anodize', cls: 'rs-theme-orchid', light: false },
    { id: 'light', label: 'Acrylate', cls: 'rs-light',       light: true  },
    { id: 'paper', label: 'Vellum', cls: 'rs-theme-paper', light: true  }
  ];

  function themeIndex() {
    for (var i = 0; i < THEMES.length; i++) {
      if (THEMES[i].id === state.theme) return i;
    }
    // A layout saved before themes existed has `light` but no `theme`; honour
    // the choice it recorded rather than silently moving the user to 'match'.
    return state.light ? indexOfId('light') : indexOfId('dark');
  }

  function indexOfId(id) {
    for (var i = 0; i < THEMES.length; i++) { if (THEMES[i].id === id) return i; }
    return 0;
  }

  // What the Showdown client is currently set to. It toggles `dark` on <html>
  // (client.js: $('html').toggleClass('dark', ...)), so this is a plain read.
  function hostIsDark() {
    try {
      return document.documentElement.classList.contains('dark');
    } catch (e) { return false; }
  }

  var hostWatch = null;
  // On 'match', a user flipping Showdown's own theme mid-battle should carry
  // the panel with it. Watching one attribute on one element is cheap; polling
  // or re-reading on every render would not be.
  function watchHost() {
    if (hostWatch || typeof MutationObserver !== 'function') return;
    hostWatch = new MutationObserver(function () {
      if (THEMES[themeIndex()].cls === null) applyTheme();
    });
    try {
      hostWatch.observe(document.documentElement,
        { attributes: true, attributeFilter: ['class'] });
    } catch (e) { hostWatch = null; }
  }

  function applyTheme() {
    watchHost();
    var t = THEMES[themeIndex()];
    for (var i = 0; i < THEMES.length; i++) {
      if (THEMES[i].cls) el.classList.remove(THEMES[i].cls);
    }
    // 'match' has no palette of its own; it resolves to the host's.
    var cls = t.cls === null ? (hostIsDark() ? '' : 'rs-light') : t.cls;
    if (cls) el.classList.add(cls);
    el.setAttribute('data-rs-theme', t.id);
    if (themeBtn) {
      themeBtn.title = 'Theme: ' + t.label + ' (click to change)';
      themeBtn.setAttribute('aria-label', 'Theme: ' + t.label);
    }
  }

  function h(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function pct(p) {
    if (p >= 0.9995) return '100%';
    if (p < 0.001) return '<0.1%';
    if (p < 0.0995) return (p * 100).toFixed(1) + '%';
    return Math.round(p * 100) + '%';
  }

  /* Percentages read aloud as "71 percent", not "71 %" or "71". A screen
     reader gets a sentence; the eye keeps the compact glyph. */
  function pctWords(p) {
    if (p >= 0.9995) return 'certain';
    if (p < 0.001) return 'under 0.1 percent';
    if (p < 0.0995) return (p * 100).toFixed(1) + ' percent';
    return Math.round(p * 100) + ' percent';
  }

  // Glyphs for the redundant non-colour cues. One vocabulary across the panel:
  // ✓ confirmed / safe, ✕ ruled out / lethal, ⊘ cannot happen, ⚠ bad news.
  var CUE = { yes: '✓', no: '✕', none: '⊘', warn: '⚠' };

  /* Redundant, non-colour cue. The glyph is painted from the attribute by CSS
     (`[data-cue]::before { content: attr(data-cue) }`) so it never lands in
     textContent — the panel's other suites read textContent directly, and a
     colour-blind user still gets a mark they can see. */
  function cue(node, glyph, stateName) {
    if (glyph) node.setAttribute('data-cue', glyph);
    if (stateName) node.setAttribute('data-state', stateName);
    return node;
  }

  function label(node, text) {
    if (text) node.setAttribute('aria-label', text);
    return node;
  }

  /** A middot between items. Punctuation, not content — and at the old
      --rs-line colour it was 1.4:1 text, so it now uses a real text token. */
  function sep() {
    var s = h('span', 'rs-sep', '·');
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  // -------------------------------------------------------------------
  // panel chrome
  // -------------------------------------------------------------------

  function build() {
    if (el) return el;
    el = h('div'); el.id = 'rs-panel';
    // A landmark with a name: the panel is findable, and everything below it is
    // announced as belonging to something rather than floating in the page.
    el.setAttribute('role', 'complementary');
    el.setAttribute('aria-label', 'Randsight — opponent set predictions');

    var head = h('div'); head.id = 'rs-head';
    var title = h('span', null, 'Randsight'); title.id = 'rs-title';
    headSub = h('span', null, ''); headSub.id = 'rs-sub';

    themeBtn = h('button', 'rs-btn', '◐');
    themeBtn.type = 'button';
    themeBtn.title = 'Theme: ' + THEMES[themeIndex()].label + ' (click to change)';
    themeBtn.setAttribute('aria-label', 'Theme: ' + THEMES[themeIndex()].label);
    themeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      // Cycles rather than toggles. People stare at this panel for hours and
      // ask for their own colour; a theme is one CSS block, so the only thing
      // that would make it expensive is hard-coding a scheme into components.
      var next = (themeIndex() + 1) % THEMES.length;
      state.theme = THEMES[next].id;
      state.light = !!THEMES[next].light;        // kept for saved layouts
      applyTheme();
      onPersist(state);
    });

    collapseBtn = h('button', 'rs-btn', '—');
    collapseBtn.type = 'button';
    collapseBtn.title = 'Collapse';
    collapseBtn.setAttribute('aria-label', 'Collapse panel');
    collapseBtn.setAttribute('aria-expanded', 'true');
    collapseBtn.setAttribute('aria-controls', 'rs-body');
    collapseBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      state.collapsed = !state.collapsed;
      el.classList.toggle('rs-collapsed', state.collapsed);
      collapseBtn.textContent = state.collapsed ? '+' : '—';
      syncCollapseBtn();
      onPersist(state);
    });

    head.appendChild(title);
    head.appendChild(headSub);
    head.appendChild(themeBtn);
    head.appendChild(collapseBtn);

    tabBar = h('div'); tabBar.id = 'rs-tabs';
    tabBar.setAttribute('role', 'tablist');
    tabBar.setAttribute('aria-label', 'Panel views');
    TABS.forEach(function (t) {
      var b = h('button', 'rs-tab', t[1]);
      b.type = 'button';
      b.id = 'rs-tab-' + t[0];
      b.dataset.tab = t[0];
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', 'rs-body');
      b.setAttribute('aria-selected', 'false');
      b.tabIndex = -1;
      b.addEventListener('click', function () { selectTab(t[0], false); });
      tabBar.appendChild(b);
    });
    // Standard tablist keyboard model: arrows move (and activate), Home/End jump.
    tabBar.addEventListener('keydown', function (e) {
      var keys = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 };
      var i = TABS.map(function (t) { return t[0]; }).indexOf(state.tab);
      var next = -1;
      if (e.key in keys) next = (i + keys[e.key] + TABS.length) % TABS.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = TABS.length - 1;
      if (next < 0) return;
      e.preventDefault();
      selectTab(TABS[next][0], true);
    });

    body = h('div'); body.id = 'rs-body';
    body.setAttribute('role', 'tabpanel');
    body.setAttribute('aria-labelledby', 'rs-tab-sets');
    // The panel is a scroll container, so it needs to be reachable by keyboard
    // for anyone who scrolls with the arrow keys rather than a wheel.
    body.tabIndex = 0;
    foot = h('div'); foot.id = 'rs-foot';

    el.appendChild(head);
    el.appendChild(tabBar);
    el.appendChild(body);
    el.appendChild(foot);
    document.body.appendChild(el);

    el.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && tip && tip.style.display !== 'none') hideTip(true);
    });

    makeDraggable(head);
    window.addEventListener('resize', function () {
      if (!state.pos || !state.pos.left) return;
      el.style.left = clampLeft(parseFloat(el.style.left)) + 'px';
      el.style.top = clampTop(parseFloat(el.style.top)) + 'px';
    });
    trackResize();
    syncTabs();
    return el;
  }

  function syncCollapseBtn() {
    if (!collapseBtn) return;
    collapseBtn.setAttribute('aria-expanded', state.collapsed ? 'false' : 'true');
    collapseBtn.setAttribute('aria-label', state.collapsed ? 'Expand panel' : 'Collapse panel');
    collapseBtn.title = state.collapsed ? 'Expand' : 'Collapse';
  }

  function selectTab(key, moveFocus) {
    state.tab = key;
    syncTabs();
    if (moveFocus) {
      var b = tabBar.querySelector('#rs-tab-' + key);
      if (b) b.focus();
    }
    // Render BEFORE persisting: the persist handler triggers a recompute, and
    // if that throws, the tab bar must not be left pointing at a tab whose body
    // never drew — that state was permanent.
    if (lastView) render(lastView);
    onPersist(state);
  }

  function syncTabs() {
    if (!tabBar) return;
    [].forEach.call(tabBar.children, function (b) {
      var on = b.dataset.tab === state.tab;
      b.classList.toggle('rs-tab-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      // Roving tabindex: the tablist is one Tab stop, arrows move within it.
      b.tabIndex = on ? 0 : -1;
    });
    if (body) body.setAttribute('aria-labelledby', 'rs-tab-' + state.tab);
  }

  // A saved position from a bigger screen must not put the panel — and its drag
  // handle — somewhere the user can never reach it again.
  function clampLeft(x) {
    if (!isFinite(x)) return 16;
    var w = el.offsetWidth || 340;
    return Math.min(Math.max(x, 0), Math.max(window.innerWidth - Math.min(w, 120), 0));
  }
  function clampTop(y) {
    if (!isFinite(y)) return 64;
    return Math.min(Math.max(y, 0), Math.max(window.innerHeight - 30, 0));
  }

  /** Put the panel back where it started. The popup offers this as an escape. */
  function resetLayout() {
    build();
    state.pos = null; state.size = null; state.collapsed = false;
    el.style.left = ''; el.style.top = ''; el.style.right = '';
    el.style.width = ''; el.style.height = '';
    el.classList.remove('rs-collapsed');
    onPersist(state);
  }

  function makeDraggable(handle) {
    var dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
    handle.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      // Dragging from a button swallowed its focus (mousedown preventDefault),
      // so the theme and collapse controls never showed a focus ring on click.
      if (e.target.closest && e.target.closest('button')) return;
      dragging = true;
      var r = el.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      el.style.right = 'auto';
      el.style.left = r.left + 'px';
      el.style.top = r.top + 'px';
      e.preventDefault();
    });
    window.addEventListener('mousemove', function (e) {
      if (!dragging) return;
      var w = el.offsetWidth, hgt = el.offsetHeight;
      var x = Math.min(Math.max(ox + e.clientX - sx, 0), window.innerWidth - Math.min(w, 120));
      var y = Math.min(Math.max(oy + e.clientY - sy, 0), window.innerHeight - 30);
      el.style.left = x + 'px';
      el.style.top = y + 'px';
    });
    window.addEventListener('mouseup', function () {
      if (!dragging) return;
      dragging = false;
      state.pos = { left: el.style.left, top: el.style.top };
      onPersist(state);
    });
  }

  function trackResize() {
    if (typeof ResizeObserver !== 'function') return;
    var t = null;
    new ResizeObserver(function () {
      if (state.collapsed) return;
      clearTimeout(t);
      t = setTimeout(function () {
        state.size = { width: el.style.width, height: el.style.height };
        onPersist(state);
      }, 400);
    }).observe(el);
  }

  function applyState(saved) {
    build();
    if (!saved) return;
    state = Object.assign(state, saved);
    el.classList.toggle('rs-collapsed', !!state.collapsed);
    applyTheme();
    syncCollapseBtn();
    if (state.pos && state.pos.left) {
      el.style.right = 'auto';
      el.style.left = clampLeft(parseFloat(state.pos.left)) + 'px';
      el.style.top = clampTop(parseFloat(state.pos.top)) + 'px';
    } else {
      // Cleared — go back to the stylesheet's corner. Without this the panel
      // keeps whatever inline offsets it already had, so a reset does nothing.
      el.style.left = ''; el.style.top = ''; el.style.right = '';
    }
    if (state.size && state.size.width) {
      el.style.width = state.size.width;
      if (state.size.height) el.style.height = state.size.height;
    } else {
      el.style.width = ''; el.style.height = '';
    }
    if (['damage', 'switch'].indexOf(state.tab) < 0) state.tab = 'sets';
    syncTabs();
    var cb = el.querySelectorAll('#rs-head .rs-btn');
    if (cb.length) cb[cb.length - 1].textContent = state.collapsed ? '+' : '—';
  }

  // -------------------------------------------------------------------
  // rows
  // -------------------------------------------------------------------

  // -------------------------------------------------------------------
  // tooltip — explains what a predicted move / item / ability actually does
  // -------------------------------------------------------------------

  var tip = null, tipHideTimer = null;

  function ensureTip() {
    if (tip) return tip;
    tip = h('div'); tip.id = 'rs-tip';
    tip.setAttribute('role', 'tooltip');
    el.appendChild(tip);
    return tip;
  }

  function moveMeta(info) {
    var bits = [];
    if (info.type) bits.push(info.type);
    if (info.category && info.category !== 'Status') bits.push(info.category);
    if (info.bp) bits.push(info.bp + ' BP');
    if (info.acc) bits.push(info.acc + '%');
    if (info.prio) bits.push((info.prio > 0 ? '+' : '') + info.prio + ' prio');
    return bits.join(' · ');
  }

  function showTip(row, name, info) {
    if (!info || !info.short) return;
    var t = ensureTip();
    t.textContent = '';
    t.appendChild(h('div', 'rs-tip-t', name));
    var meta = moveMeta(info);
    if (meta) t.appendChild(h('div', 'rs-tip-m', meta));
    t.appendChild(h('div', 'rs-tip-d', info.short));

    // Anchor to the row, flipping above when there isn't room below.
    var pr = el.getBoundingClientRect();
    var rr = row.getBoundingClientRect();
    t.style.visibility = 'hidden';
    t.style.display = 'block';
    var th = t.offsetHeight;
    var below = rr.bottom - pr.top + 6;
    var above = rr.top - pr.top - th - 6;
    var top = (rr.bottom + th + 10 < window.innerHeight || above < 0) ? below : above;
    t.style.top = top + 'px';
    t.style.visibility = '';
    clearTimeout(tipHideTimer);
    // The description only counts as an accessible description while it is
    // actually on screen, so the reference is attached and removed with it.
    if (tipOwner && tipOwner !== row) tipOwner.removeAttribute('aria-describedby');
    tipOwner = row;
    row.setAttribute('aria-describedby', 'rs-tip');
  }

  var tipOwner = null;

  function hideTip(now) {
    if (!tip) return;
    if (tipOwner) { tipOwner.removeAttribute('aria-describedby'); tipOwner = null; }
    clearTimeout(tipHideTimer);
    if (now) { tip.style.display = 'none'; return; }
    tipHideTimer = setTimeout(function () { tip.style.display = 'none'; }, 80);
  }

  /* A tooltip that only answers to the mouse is a tooltip a keyboard user can
     never read. Every hoverable thing is also a Tab stop that opens on focus,
     and Escape dismisses it (WCAG 1.4.13). */
  function attachTip(node, name, info) {
    if (!info || !info.short) return node;
    node.classList.add('rs-has-tip');
    if (!node.hasAttribute('tabindex')) node.tabIndex = 0;
    node.addEventListener('mouseenter', function () { showTip(node, name, info); });
    node.addEventListener('mouseleave', function () { hideTip(); });
    node.addEventListener('focus', function () { showTip(node, name, info); });
    node.addEventListener('blur', function () { hideTip(true); });
    node.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && tip && tip.style.display !== 'none') {
        e.stopPropagation();
        hideTip(true);
      }
    });
    return node;
  }

  /** The decorative bar behind a row. Its value is always spelled out in the
      text beside it, so the bar is hidden from assistive tech rather than read
      as a second, unlabelled copy of the same number. */
  function bar(cls, widthPct) {
    var fill = h('i', cls);
    fill.style.width = widthPct;
    fill.setAttribute('aria-hidden', 'true');
    return fill;
  }

  function probRow(name, prob, revealed, dead, info, pp) {
    var spent = pp && pp.spent;
    var row = h('div', 'rs-row' + (revealed ? ' rs-rev' : '') +
      (!revealed && prob >= 0.9995 ? ' rs-sure' : '') +
      (dead || spent ? ' rs-dead' : '') + (spent ? ' rs-spent' : ''));
    row.setAttribute('role', 'listitem');
    row.appendChild(bar('rs-fill', Math.max(prob * 100, 0).toFixed(1) + '%'));
    var nameEl = h('span', 'rs-row-name');
    nameEl.appendChild(h('span', 'rs-mv', name));
    // PP is a hard fact, so it outranks the probability in the right-hand slot.
    if (pp && (spent || pp.ppLeft !== undefined)) {
      nameEl.appendChild(h('span', 'rs-lv',
        spent ? ' \u00b7 no PP' : ' \u00b7 ' + pp.ppLeft + ' PP left'));
    }
    row.appendChild(nameEl);
    row.appendChild(h('span', 'rs-row-pct', revealed ? 'seen' : pct(prob)));

    // Colour says revealed / impossible / predicted; so now do a glyph, a
    // strike-through and the word in the right-hand column.
    if (spent) cue(row, CUE.no, 'spent');
    else if (revealed) cue(row, CUE.yes, 'seen');
    else if (dead) cue(row, CUE.no, 'dead');

    label(row, name + ', ' + (spent ? 'no PP left'
      : revealed ? 'seen'
        : pctWords(prob) +
          (pp && pp.ppLeft !== undefined ? ', ' + pp.ppLeft + ' PP left' : '')));

    attachTip(row, name, info);
    return row;
  }

  /** Small column labels under a section title — every number gets a name. */
  function colHeads(labels) {
    var row = h('div', 'rs-cols');
    // Hidden from assistive tech: every row repeats these words in its own
    // label, so read aloud they would be three orphan fragments per section.
    row.setAttribute('aria-hidden', 'true');
    labels.forEach(function (l) {
      var c = h('span', 'rs-col-' + l.k, l.t);
      row.appendChild(c);
    });
    return row;
  }

  var VERDICT_CUE = { good: CUE.yes, bad: CUE.warn, ok: '' };

  function verdictLine(text, tone) {
    var v = h('div', 'rs-verdict rs-v-' + (tone || 'ok'), text);
    cue(v, VERDICT_CUE[tone || 'ok'], tone || 'ok');
    return v;
  }

  function section(titleText, rightText) {
    var sec = h('div', 'rs-sec');
    sec.setAttribute('role', 'group');
    sec.setAttribute('aria-label', titleText + (rightText ? ', ' + rightText : ''));
    var t = h('div', 'rs-sec-t');
    t.appendChild(h('span', null, titleText));
    if (rightText) t.appendChild(h('span', null, rightText));
    sec.appendChild(t);
    return sec;
  }

  /** Rows carry role="listitem", so they need a list to sit in. A plain
      wrapper: every suite selects rows as descendants, not children. */
  function rowList(name) {
    var l = h('div', 'rs-rows');
    l.setAttribute('role', 'list');
    if (name) l.setAttribute('aria-label', name);
    return l;
  }

  // -------------------------------------------------------------------
  // pokemon card
  // -------------------------------------------------------------------

  function monCard(vm) {
    var key = vm.key;
    var open = state.expanded[key];
    if (open === undefined) open = vm.active;

    var card = h('div', 'rs-mon' + (vm.active ? ' rs-active' : '') +
      (vm.fainted ? ' rs-fainted' : '') + (open ? ' rs-open' : ''));

    var bodyId = nextId('rs-mon-body');
    // A real button, not a div with a click handler: Tab reaches it, Enter and
    // Space work, and the expanded/collapsed state is announced.
    var head = h('button', 'rs-mon-head');
    head.type = 'button';
    head.setAttribute('aria-expanded', open ? 'true' : 'false');
    head.setAttribute('aria-controls', bodyId);
    var icon = h('span', 'rs-icon');
    icon.setAttribute('aria-hidden', 'true');
    // The icon style comes from the page's own Dex function. It is the one
    // string the panel takes from the page and uses as CSS rather than text, so
    // allow only the shape Showdown actually returns and drop anything else.
    if (vm.icon && /^[-a-zA-Z0-9_:;.,#()%\/?&=+'"\s]*$/.test(vm.icon) && vm.icon.length < 400) {
      icon.setAttribute('style', vm.icon);
    }
    else if (vm.spriteUrl) {
      icon.style.backgroundImage = 'url(' + vm.spriteUrl + ')';
      icon.style.backgroundSize = 'contain';
      icon.style.backgroundPosition = 'center';
    }
    head.appendChild(icon);

    var nameWrap = h('span', 'rs-name', vm.species);
    if (vm.level) nameWrap.appendChild(h('span', 'rs-lv', ' L' + vm.level));
    head.appendChild(nameWrap);

    // In Multi / Free-For-All there is more than one opposing player, so each
    // card has to say whose Pokemon it is.
    if (vm.owner) head.appendChild(h('span', 'rs-chip rs-chip-owner', vm.owner));

    // "Fainted" used to be carried by a 45% opacity wash and an "FNT" chip.
    // One chip, in words: no extra row, and it survives any colour deficiency.
    if (vm.status && String(vm.status).toLowerCase() !== 'fnt') {
      head.appendChild(h('span', 'rs-chip rs-chip-status', vm.status));
    }
    if (vm.tera) head.appendChild(h('span', 'rs-chip rs-chip-tera', 'Tera ' + vm.tera));
    if (vm.fainted) head.appendChild(h('span', 'rs-chip rs-chip-out', 'fainted'));
    var slotChip = h('span', 'rs-chip' + (vm.slotsKnown >= vm.slotsTotal ? ' rs-chip-known' : ''),
      vm.slotsKnown + '/' + vm.slotsTotal);
    if (vm.slotsKnown >= vm.slotsTotal) cue(slotChip, CUE.yes);
    head.appendChild(slotChip);

    label(head, [
      vm.species,
      vm.level ? 'level ' + vm.level : '',
      vm.active ? 'on the field' : '',
      vm.fainted ? 'fainted' : '',
      vm.owner ? "on " + vm.owner + "'s team" : '',
      vm.status ? 'status ' + vm.status : '',
      vm.tera ? 'Terastallized to ' + vm.tera : '',
      vm.slotsKnown + ' of ' + vm.slotsTotal + ' move slots known'
    ].filter(Boolean).join(', '));

    head.addEventListener('click', function () {
      var nowOpen = !card.classList.contains('rs-open');
      card.classList.toggle('rs-open', nowOpen);
      head.setAttribute('aria-expanded', nowOpen ? 'true' : 'false');
      state.expanded[key] = nowOpen;
      onPersist(state);
    });
    card.appendChild(head);

    if (typeof vm.hpPct === 'number' && vm.hpPct < 100) {
      // The one bar with no number beside it, so it carries its own name.
      var hpBar = h('div', 'rs-hp' + (vm.hpPct <= 20 ? ' rs-hp-low' : vm.hpPct <= 50 ? ' rs-hp-mid' : ''));
      hpBar.setAttribute('role', 'img');
      label(hpBar, Math.max(Math.round(vm.hpPct), 0) + ' percent HP left' +
        (vm.hpPct <= 20 ? ', critical' : vm.hpPct <= 50 ? ', low' : ''));
      var hpFill = h('i'); hpFill.style.width = Math.max(vm.hpPct, 0) + '%';
      hpBar.appendChild(hpFill);
      card.appendChild(hpBar);
    }

    var b = h('div', 'rs-mon-body');
    b.id = bodyId;

    if (vm.unsupported) {
      b.appendChild(h('div', 'rs-note', vm.unsupported));
      // Fall through rather than return: with no set data there are no
      // predictions to draw, but anything the battle revealed is still worth
      // showing and is more certain than a prediction would have been.
      if (!(vm.moves && vm.moves.length)) {
        card.appendChild(b);
        return card;
      }
    }

    // Anything effectively settled becomes one muted line of plain text at the
    // bottom of the card. Only genuine uncertainty earns a section with bars.
    var facts = [];

    // Item, ability, Tera and role are one answer each, not a ranking to study.
    // Settled -> a word on the facts line. Unsettled -> one compact line of
    // "name pct" instead of a whole section of bars, which is what made a card
    // look like a spreadsheet.
    function attr(heading, arr, limit) {
      if (!arr || !arr.length) return null;
      var top = arr[0];
      // Collapsing to text must not cost the description — the fact keeps its
      // tooltip, so hovering "Choice Scarf" still explains what it does.
      if (top.revealed || top.prob >= 0.95) {
        facts.push({ text: top.name, info: top.info, revealed: top.revealed });
        return null;
      }
      var line = h('div', 'rs-line');
      line.setAttribute('role', 'group');
      line.setAttribute('aria-label', heading);
      line.appendChild(h('b', null, heading));
      arr.slice(0, limit).forEach(function (x, i) {
        if (x.prob < 0.01 && !x.revealed) return;
        if (i) line.appendChild(sep());
        var span = h('span', 'rs-opt' + (x.revealed ? ' rs-fact-seen' : ''),
          x.name + ' ' + pct(x.prob));
        if (x.revealed) cue(span, CUE.yes, 'seen');
        label(span, x.name + ', ' + (x.revealed ? 'seen' : pctWords(x.prob)));
        attachTip(span, x.name, x.info);
        line.appendChild(span);
      });
      return line;
    }
    function factOrSection(heading, arr, limit) {
      var line = attr(heading, arr, limit);
      if (line) b.appendChild(line);
    }

    // A species with only one possible role isn't telling you anything.
    if (vm.roles && vm.roles.length && (vm.rolesTotal || vm.roles.length) > 1) {
      factOrSection('Role', vm.roles, 3);
    }

    // ---- moves --------------------------------------------------------
    // A card used to print every option down to a fraction of a percent —
    // 8+ rows where 4 mattered. Show what's actually live; put the long tail
    // behind one click.
    var MINOR = 0.15;
    var primary = [], minor = [];
    vm.moves.forEach(function (m) {
      if (m.revealed || m.prob >= MINOR) primary.push(m);
      else if (m.prob >= 0.0005) minor.push(m);
    });

    var certain = vm.moves.filter(function (m) { return m.revealed || m.prob >= 0.9995; }).length;
    var unknown = vm.slotsTotal - vm.slotsKnown;
    var moveLabel = unknown <= 0 ? 'complete'
      : certain >= vm.slotsTotal ? 'set is fixed'
        : unknown + ' unknown';

    // Stated as the conditional it is: we never see their item directly.
    if (vm.lock) {
      var lockText = vm.lock.prob >= 0.995
        ? 'Locked into ' + vm.lock.move
        : 'Locked into ' + vm.lock.move + ' if Choice (' + pct(vm.lock.prob) + ')';
      var lockEl = h('div', 'rs-lock', lockText);
      lockEl.setAttribute('role', 'note');
      b.appendChild(lockEl);
    }

    var ms = section('Moves', moveLabel);
    var msList = rowList('Moves, ' + moveLabel);
    primary.forEach(function (m) {
      msList.appendChild(probRow(m.name, m.prob, m.revealed, false, m.info, m));
    });
    ms.appendChild(msList);

    if (minor.length) {
      var extraId = nextId('rs-extra');
      var more = h('button', 'rs-more', '+ ' + minor.length + ' less likely');
      more.type = 'button';
      more.setAttribute('aria-expanded', 'false');
      more.setAttribute('aria-controls', extraId);
      var extra = rowList('Less likely moves');
      extra.classList.add('rs-extra');
      extra.id = extraId;
      minor.forEach(function (m) {
        extra.appendChild(probRow(m.name, m.prob, false, false, m.info));
      });
      extra.hidden = true;
      more.addEventListener('click', function (ev) {
        ev.stopPropagation();
        extra.hidden = !extra.hidden;
        more.setAttribute('aria-expanded', extra.hidden ? 'false' : 'true');
        more.textContent = extra.hidden
          ? '+ ' + minor.length + ' less likely'
          : '\u2212 hide less likely';
      });
      ms.appendChild(extra);
      ms.appendChild(more);
    }
    b.appendChild(ms);

    // ---- everything else ----------------------------------------------
    factOrSection('Item', vm.items, 3);
    factOrSection('Ability', vm.abilities, 3);
    // A revealed Tera type is already a chip in the header \u2014 repeating it as a
    // fact says the same thing twice.
    if (!(vm.teraTypes && vm.teraTypes[0] && vm.teraTypes[0].revealed)) {
      factOrSection('Tera', vm.teraTypes, 3);
    }

    if (vm.speed) {
      var spd = 'Speed ' + vm.speed.base;
      if (vm.speed.scarf && vm.speed.scarfProb >= 0.995) {
        spd = 'Speed ' + vm.speed.scarf + ' (Scarf)';   // no "100%" on a fact
      } else if (vm.speed.scarf && vm.speed.scarfProb > 0.005) {
        spd += ' \u00b7 Scarf ' + vm.speed.scarf + ' (' + pct(vm.speed.scarfProb) + ')';
      }
      facts.push({ text: spd });
    }
    if (vm.evNote) facts.push({ text: vm.evNote });
    // Their side has already Terastallized, so this one never will. That kills
    // a whole distribution — say so rather than showing percentages for it.
    if (vm.teraSpent !== undefined) {
      facts.push({ text: 'no Tera left' + (vm.teraSpent ? ' (' + vm.teraSpent + ' used it)' : '') });
    }

    if (facts.length) {
      var meta = h('div', 'rs-meta');
      meta.setAttribute('role', 'group');
      meta.setAttribute('aria-label', 'What is already settled');
      facts.forEach(function (f) {
        var span = h('span', 'rs-fact' + (f.revealed ? ' rs-fact-seen' : ''), f.text);
        // A settled fact is green when it was actually observed; the tick is
        // what carries that when the green does not.
        if (f.revealed) { cue(span, CUE.yes, 'seen'); label(span, f.text + ', seen'); }
        attachTip(span, f.text, f.info);
        meta.appendChild(span);
      });
      b.appendChild(meta);
    }

    (vm.notes || []).forEach(function (n) {
      var note = h('div', 'rs-note', n);
      note.setAttribute('role', 'note');
      b.appendChild(note);
    });

    card.appendChild(b);
    return card;
  }

  // -------------------------------------------------------------------
  // render
  // -------------------------------------------------------------------

  // -------------------------------------------------------------------
  // damage tab
  // -------------------------------------------------------------------

  function dmgRow(r, showChance) {
    var row = h('div', 'rs-row rs-dmg' +
      (r.revealed ? ' rs-rev' : '') + (r.immune ? ' rs-immune' : ''));
    row.setAttribute('role', 'listitem');
    row.appendChild(bar('rs-fill', r.immune ? '0%' : Math.min(r.hiPct, 100).toFixed(1) + '%'));

    // Physical vs Special decides which of their defences the hit runs
    // through, so it is what makes Assault Vest or a Def drop matter. The calc
    // has carried it on every row all along; it was only ever reachable by
    // hovering, which is no help when you are scanning four rows mid-turn.
    //
    // Painted from an attribute, like every other cue here. A child <span>
    // inside the name joins textContent, which turned "Moonblast" into
    // "Moonblastspec" for the tests, the accessible name and anything else
    // reading the row as text.
    var nm = h('span', 'rs-row-name', r.move);
    if (r.category === 'Physical' || r.category === 'Special') {
      nm.setAttribute('data-cat', r.category === 'Physical' ? 'phys' : 'spec');
    }
    // A multi-hit move lands everything in one turn, and the percentage is the
    // sum. Saying how many strikes make it up matters twice over: a 2-5 move's
    // figure assumes three, so the real result swings either way; and Focus
    // Sash and Sturdy stop exactly one strike, so anything above 1 goes
    // straight through them.
    if (r.hitSpread) nm.setAttribute('data-hits', '\u00d7' + r.hitSpread);
    row.appendChild(nm);

    var pctText = r.immune ? 'immune'
      : (r.hiPct >= 100 ? r.loPct.toFixed(0) + '–' + r.hiPct.toFixed(0) + '%'
        : r.loPct.toFixed(0) + '–' + r.hiPct.toFixed(0) + '%');
    row.appendChild(h('span', 'rs-dmg-pct', pctText));

    var spoken = r.move + ', ';
    if (r.hitSpread) {
      spoken += (/\u2013/.test(r.hitSpread) ? 'two to five hits, ' : r.hitSpread + ' hits, ');
    }
    if (r.category === 'Physical' || r.category === 'Special') {
      spoken += r.category.toLowerCase() + ', ';
    }
    spoken += r.immune ? 'no effect, immune'
      : r.loPct.toFixed(0) + ' to ' + r.hiPct.toFixed(0) + ' percent';

    if (showChance) {
      // "seen" beats "100%" here: it says WHY we're certain.
      if (r.revealed) {
        row.appendChild(cue(h('span', 'rs-dmg-prob rs-dmg-seen', 'seen'), CUE.yes));
        spoken += ', move already seen';
      } else {
        row.appendChild(h('span', 'rs-dmg-prob', Math.round(r.prob * 100) + '%'));
        spoken += ', ' + Math.round(r.prob * 100) + ' percent likely they have it';
      }
    } else {
      var koShort = /OHKO/.test(r.ko || '') ? 'OHKO'
        : (/(\d)HKO/.exec(r.ko || '') || [])[0] || '';
      row.appendChild(h('span', 'rs-dmg-prob rs-dmg-ko', koShort));
      if (koShort) spoken += ', ' + koShort;
    }

    // Immunity was a 50%-opacity wash plus italics; now it carries a mark too.
    if (r.immune) cue(row, CUE.none, 'immune');
    // "seen" only means something for THEIR moves. On our own side every move
    // is known, so a tick on every row is a column of no information.
    else if (r.revealed && showChance) cue(row, CUE.yes, 'seen');

    if (r.swing) {
      var mark = h('span', 'rs-swing', '\u00b1');
      mark.title = 'Varies by up to ' + r.swing.pct.toFixed(0) +
        ' points with their item' + (r.swing.item ? ' (worst: ' + r.swing.item + ')' : '');
      mark.setAttribute('aria-hidden', 'true');
      spoken += ', varies with their item';
      row.appendChild(mark);
    }
    if (r.ko) row.title = r.desc || r.ko;
    label(row, spoken);
    return row;
  }

  function speedBlock(sp) {
    if (!sp) return null;
    var box = h('div', 'rs-speed');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Speed');

    var verdictText, cls;
    if (sp.verdict === 'you') { verdictText = 'You move first'; cls = ' rs-good'; }
    else if (sp.verdict === 'them') { verdictText = 'They move first'; cls = ' rs-bad'; }
    else if (sp.verdict === 'tie') { verdictText = 'Speed tie'; cls = ' rs-warn'; }
    else { verdictText = 'You move first \u2014 unless Choice Scarf'; cls = ' rs-warn'; }

    var head = h('div', 'rs-speed-v' + cls, verdictText);
    cue(head, cls === ' rs-good' ? CUE.yes : cls === ' rs-bad' ? CUE.no : CUE.warn,
      cls.trim().replace('rs-', ''));
    if (sp.trickRoom) head.appendChild(h('span', 'rs-chip rs-chip-tera', 'Trick Room'));
    box.appendChild(head);

    var line = h('div', 'rs-speed-n');
    line.appendChild(h('b', null, String(sp.you.value)));
    line.appendChild(h('span', null, sp.you.parts.length ? ' (' + sp.you.parts.join(', ') + ')' : ''));
    line.appendChild(h('span', null, '  vs  '));
    line.appendChild(h('b', null, String(sp.them.value)));
    line.appendChild(h('span', null, sp.them.parts.length ? ' (' + sp.them.parts.join(', ') + ')' : ''));
    box.appendChild(line);

    if (!sp.them.scarfKnown && sp.them.scarfProb > 0.005) {
      box.appendChild(h('div', 'rs-speed-s',
        'Choice Scarf would make them ' + sp.them.scarfValue +
        ' \u2014 ' + Math.round(sp.them.scarfProb * 100) + '% likely'));
    }
    return box;
  }

  /* The roster rail.
     Sprites are 40x30 -- the size Showdown authors its icons at -- and the
     reveal count rides in the corner of the icon rather than on its own line.
     Measured: name under a native-size icon with the count as a badge costs
     ~50px of rail, against 59px for a count on its own line and 71px for three
     stacked rows. Scaling the icon down to 28x21 also fits but resamples pixel
     art, which is the worse trade for 2px. */
  function renderRoster(view, into) {
    var mons = (view.mons || []).filter(function (m) { return !m.mine; });
    if (!mons.length) return null;
    var roster = h('div'); roster.id = 'rs-roster';
    roster.setAttribute('role', 'list');
    roster.setAttribute('aria-label', 'Opposing team');
    if (into) into.appendChild(roster);

    var TEAM = 6;
    for (var i = 0; i < TEAM; i++) {
      var vm = mons[i];
      if (!vm) {
        var blank = h('div', 'rs-rost rs-rost-unknown');
        blank.setAttribute('role', 'listitem');
        blank.setAttribute('aria-label', 'Slot ' + (i + 1) + ', not yet revealed');
        var bslot = h('span', 'rs-rost-slot');
        var bi = h('span', 'rs-rost-ico'); bi.setAttribute('aria-hidden', 'true');
        bslot.appendChild(bi);
        blank.appendChild(bslot);
        blank.appendChild(h('span', 'rs-rost-name', '\u2014'));
        roster.appendChild(blank);
        continue;
      }
      var b = h('button', 'rs-rost');
      b.type = 'button';
      b.setAttribute('role', 'listitem');
      if (vm.active) b.classList.add('rs-rost-on');
      if (vm.fainted) b.classList.add('rs-rost-out');

      var ico = h('span', 'rs-rost-ico');
      ico.setAttribute('aria-hidden', 'true');
      // Same two sources the cards use: the client's own icon CSS when the
      // page gave us one, else the sprite URL.
      if (vm.icon && /^[-a-zA-Z0-9_:;.,#()%\/?&=+'"\s]*$/.test(vm.icon) && vm.icon.length < 400) {
        ico.setAttribute('style', vm.icon);
      } else if (vm.spriteUrl) {
        ico.style.backgroundImage = 'url(' + vm.spriteUrl + ')';
        ico.style.backgroundSize = 'contain';
        ico.style.backgroundPosition = 'center';
        ico.style.backgroundRepeat = 'no-repeat';
      }
      var known = vm.slotsKnown || 0, total = vm.slotsTotal || 4;
      var count = h('span', 'rs-rost-n', known + '/' + total);
      count.setAttribute('aria-hidden', 'true');
      // The badge is a SIBLING of the sprite, not a child. A fainted entry
      // dims its sprite, and anything inside that inherits the opacity --
      // which dropped this text to 1.95:1 and tripped the suite's rule that
      // no text may be faded by an ancestor. Opacity carrying meaning is the
      // same thing the v1.5 a11y round replaced with colour demotion.
      var slot = h('span', 'rs-rost-slot');
      slot.appendChild(ico);
      slot.appendChild(count);
      b.appendChild(slot);
      b.appendChild(h('span', 'rs-rost-name', vm.species || '?'));
      b.setAttribute('aria-label', (vm.species || 'Unknown') +
        ', ' + known + ' of ' + total + ' moves known' +
        (vm.active ? ', on the field' : '') + (vm.fainted ? ', fainted' : ''));
      (function (species) {
        b.addEventListener('click', function () {
          // Open that card and bring it into view, rather than making the
          // reader find it in a list that can run past the panel.
          var card = [].slice.call(body.querySelectorAll('.rs-mon'))
            .filter(function (c) {
              var n = c.querySelector('.rs-name');
              return n && n.firstChild && n.firstChild.textContent.trim() === species;
            })[0];
          if (!card) return;
          var head2 = card.querySelector('.rs-mon-head');
          if (head2 && head2.getAttribute('aria-expanded') !== 'true') head2.click();
          card.scrollIntoView({ block: 'nearest' });
        });
      }(vm.species));
      roster.appendChild(b);
    }
    return roster;
  }

  var STAT_ROWS = [['hp', 'HP'], ['atk', 'Atk'], ['def', 'Def'],
    ['spa', 'Sp Atk'], ['spd', 'Sp Def'], ['spe', 'Speed']];

  /* The matchup, side by side.
     Every stat and a total, because a comparison that shows four of six makes
     the reader go and find the rest. Mirrored, so each side reads outward from
     its own column and the two numbers for one stat sit next to each other.
     Bars are scaled against the PAIR, not an absolute ceiling: the question is
     which of these two is bigger and by how much, and a 110-vs-65 gap says
     nothing useful plotted against 255. */
  var comparedKit = false;

  /* Eighteen original glyphs, drawn in currentColor.
     Not the game's own type symbols -- those are somebody else's artwork --
     and not coloured discs either: a type colour has to carry 4.5:1 against
     seven different panel grounds, which Electric and Ice do not. A
     monochrome mark inherits the panel's foreground, so it is legible
     everywhere by construction, prints, and survives a colourblind reader.
     The name is still written beside it; the glyph is recognition, not a
     replacement for reading. */
  var TYPE_ICON = {
    Normal:   'M3 8h10',
    Fire:     'M8 2c3 3 1 4 3 6a3 3 0 1 1-6 0c0-2 3-3 3-6z',
    Water:    'M8 2c3 4 4 5 4 7a4 4 0 1 1-8 0c0-2 1-3 4-7z',
    Electric: 'M9 2 4 9h3l-1 5 6-7H9l1-5z',
    Grass:    'M13 3c0 6-4 9-9 10 0-6 4-9 9-10zM4 13c2-3 4-4 6-5',
    Ice:      'M8 2v12M3 5l10 6M13 5 3 11',
    Fighting: 'M4 6h6a2 2 0 0 1 2 2v3H4zM5 6V4h4v2',
    Poison:   'M8 3a4 4 0 0 0-4 4c0 3 4 6 4 6s4-3 4-6a4 4 0 0 0-4-4zM6.5 7h3',
    Ground:   'M2 6h12M3 9h10M5 12h6',
    Flying:   'M2 7c3-2 6-2 7 1 1-3 4-3 5-1M4 10c2 1 4 1 5 0',
    Psychic:  'M8 4a4 3 0 1 0 0 6 4 3 0 1 0 0-6zM8 6a1.4 1.4 0 1 0 0 2 1.4 1.4 0 1 0 0-2z',
    Bug:      'M8 5a3 3 0 1 0 0 7 3 3 0 1 0 0-7zM6 4 5 2M10 4l1-2M4 8H2M12 8h2',
    Rock:     'M3 11 6 4h5l2 7z',
    Ghost:    'M4 12V8a4 4 0 0 1 8 0v4l-1.3-1.2L9.3 12 8 10.8 6.7 12 5.3 10.8z',
    Dragon:   'M2 9 8 3l6 6-3 1 1 3-4-3-4 3 1-3z',
    Dark:     'M11 3a5 5 0 1 0 1 9 4 4 0 0 1-1-9z',
    Steel:    'M8 2.5 13 5.5v5L8 13.5 3 10.5v-5z',
    Fairy:    'M8 2.5 9.4 6.6 13.5 8 9.4 9.4 8 13.5 6.6 9.4 2.5 8l4.1-1.4z'
  };
  // The few that are open strokes rather than closed shapes.
  var TYPE_STROKE = { Normal: 1, Ice: 1, Ground: 1, Flying: 1, Grass: 1, Bug: 1 };

  /* ONE thing worth knowing, derived rather than quoted.
     The dex sentence is on hover now; this line is the consequence you would
     otherwise have to work out -- that Sleep Powder will not land, that it
     survives one hit from full, that it is locked into whatever it opened
     with. Every entry here is a statement of fact about the named ability or
     item, so it stays true; nothing is guessed. */
  var ABILITY_NOTE = {
    'Good as Gold':   'No status move will land on it at all \u2014 no Will-O-Wisp, no Thunder Wave, no Toxic, and no Taunt either. Damaging moves and hazards still work normally.',
    'Magic Bounce':   'Status moves bounce straight back at you, so whatever you were about to inflict, you get instead. Hazards you set are reflected too.',
    'Purifying Salt': 'Cannot be given any status, and takes half damage from Ghost moves on top of that.',
    'Comatose':       'Counts as permanently asleep, so no other status can be inflicted on it.',
    'Sweet Veil':     'Cannot be put to sleep \u2014 and neither can its partner in doubles.',
    'Insomnia':       'Cannot be put to sleep. Spore, Hypnosis and Yawn are all wasted turns.',
    'Vital Spirit':   'Cannot be put to sleep. Spore, Hypnosis and Yawn are all wasted turns.',
    'Immunity':       'Cannot be poisoned, so Toxic stalling is off the table.',
    'Water Veil':     'Cannot be burned, so burn is not a way to blunt its Attack.',
    'Limber':         'Cannot be paralysed, so paralysis is not a way to fix the speed gap.',
    'Levitate':       'Ground moves do nothing to it at all. Earthquake and Spikes both miss it entirely.',
    'Flash Fire':     'Fire moves do nothing to it, and the first one it absorbs makes its own Fire moves hit half again as hard.',
    'Water Absorb':   'Water moves heal it for a quarter of its HP instead of hurting it.',
    'Volt Absorb':    'Electric moves heal it for a quarter of its HP instead of hurting it.',
    'Storm Drain':    'Water moves do nothing and raise its Sp. Atk a stage. In doubles it also pulls your Water moves away from your other target.',
    'Lightning Rod':  'Electric moves do nothing and raise its Sp. Atk a stage. In doubles it also pulls your Electric moves off your other target.',
    'Motor Drive':    'Electric moves do nothing and make it faster, which can flip the speed order against you.',
    'Sap Sipper':     'Grass moves do nothing and raise its Attack a stage.',
    'Earth Eater':    'Ground moves heal it for a quarter of its HP instead of hurting it.',
    'Well-Baked Body': 'Fire moves do nothing and raise its Defence two stages.',
    'Dry Skin':       'Water heals it, Fire hits it 25% harder, and it loses HP each turn in sun but gains it in rain.',
    'Magic Guard':    'Takes damage ONLY from direct attacks \u2014 no hazards, no poison, no burn, no recoil, no sandstorm. Chip strategies do nothing.',
    'Unaware':        'Ignores your stat boosts completely, so setting up before attacking it buys you nothing.',
    'Sturdy':         'Survives any one hit from full HP and is left on 1. A second hit, hazards or chip finishes it \u2014 and a multi-hit move goes straight through.',
    'Rough Skin':     'Every contact move you use costs you an eighth of your own max HP.',
    'Iron Barbs':     'Every contact move you use costs you an eighth of your own max HP.',
    'Illusion':       'This may not be the Pokemon it appears to be \u2014 Illusion copies a teammate\u2019s look until it takes a direct hit. Treat the whole card as provisional.',
    'Serene Grace':   'Secondary effects land twice as often, so flinches, burns and drops are far more likely than the move text suggests.',
    'Contrary':       'Stat drops raise it instead. Intimidate and Close Combat make it stronger, not weaker.',
    'Regenerator':    'Heals a third of its max HP every time it switches out, so chipping it down does not stick.',
    'Intimidate':     'Dropped your Attack a stage on the way in, so your physical numbers here are already one stage lower.',
    'Mold Breaker':   'Ignores your ability entirely \u2014 Levitate, Sturdy and the absorbing abilities all stop applying.',
    'Teravolt':       'Ignores your ability entirely \u2014 Levitate, Sturdy and the absorbing abilities all stop applying.',
    'Turboblaze':     'Ignores your ability entirely \u2014 Levitate, Sturdy and the absorbing abilities all stop applying.'
  };
  var ITEM_NOTE = {
    'Focus Sash':     'Survives any one hit from full HP and is left on 1. Chip damage, hazards or a second hit finish it \u2014 and a multi-hit move goes straight through, since only the first strike is blocked.',
    'Choice Scarf':   'Locked into whatever move it opened with until it switches out. If that move is one you resist or are immune to, you have a free turn to set up or pivot.',
    'Choice Band':    'Locked into whatever move it opened with until it switches out, at half again its Attack. A resisted lock is a free turn for you.',
    'Choice Specs':   'Locked into whatever move it opened with until it switches out, at half again its Sp. Atk. A resisted lock is a free turn for you.',
    'Rocky Helmet':   'Every contact move you use costs you a sixth of your own max HP, so a physical attacker wears itself down fighting it.',
    'Leftovers':      'Heals a sixteenth of its HP every turn, so slow chip damage never adds up. You need to out-pace it, not out-last it.',
    'Black Sludge':   'Heals it every turn if it is Poison-type, and hurts it every turn if it is not.',
    'Air Balloon':    'Ground moves miss it entirely until the balloon pops \u2014 which any other damaging hit will do.',
    'Assault Vest':   'Half again its Sp. Def, but it cannot use a status move at all, so it has four attacks and nothing else.',
    'Eviolite':       'Half again both defences, which makes it far bulkier than its stats on their own suggest.',
    'Heavy-Duty Boots': 'Hazards do nothing to it on the way in, so Stealth Rock and Spikes will not wear it down across switches.',
    'Weakness Policy': 'One super-effective hit doubles BOTH its attack stats. Hitting it with the obvious move may be what beats you.',
    'Covert Cloak':   'Immune to secondary effects \u2014 no flinch, no drop, no burn chance from your attacks.',
    'Clear Amulet':   'Its stats cannot be lowered, so Intimidate and stat-dropping moves do nothing.',
    'Safety Goggles': 'Immune to powder moves and to sand and hail chip \u2014 Spore and Sleep Powder are wasted.',
    "King's Rock":    'Its attacks gain a flinch chance, so a faster hit can cost you the turn outright.',
    'Life Orb':       'Hits about 30% harder and loses a tenth of its HP each time it attacks, so it is on a clock.',
    'Loaded Dice':    'Multi-hit moves land four or five times instead of rolling low \u2014 treat the top of any multi-hit range as the likely one.'
  };

  /* The single most decision-relevant fact, in this order. An immunity beats a
     bulk note because it changes which move you pick rather than how hard it
     lands; a disguise beats everything, since it means the card may be about
     the wrong Pokemon entirely. */
  var NOTE_RANK = ['Illusion', 'Good as Gold', 'Magic Bounce', 'Levitate', 'Focus Sash',
    'Sturdy', 'Choice Scarf', 'Choice Band', 'Choice Specs', 'Rocky Helmet',
    'Air Balloon', 'Unaware', 'Magic Guard', 'Heavy-Duty Boots', 'Assault Vest'];

  function keyNote(side) {
    if (!side) return null;
    var cands = [];
    (side.items || []).forEach(function (r) {
      if (r && ITEM_NOTE[r.name]) cands.push({ r: r, text: ITEM_NOTE[r.name] });
    });
    (side.abilities || []).forEach(function (r) {
      if (r && ABILITY_NOTE[r.name]) cands.push({ r: r, text: ABILITY_NOTE[r.name] });
    });
    if (!cands.length) return null;
    /* CERTAIN, not `revealed`. A species with one possible ability is a
       certainty at prob 1 even though nothing observed it -- Gholdengo can
       only have Good as Gold. Comparing the flag instead put a revealed
       Choice Scarf above a certain status immunity, which is the less useful
       of the two: a lock changes what it does, an immunity changes what YOU
       can do. */
    var certain = function (r) { return !!r.revealed || (r.prob || 0) >= 0.995; };
    /* Worth saying at all: certain, or likely enough to plan around. Sorting
       on certainty ALONE put a revealed Life Orb above a 50% Illusion, and
       "this card may be about the wrong Pokemon" outranks "hits harder". But
       importance alone would raise a 3% guess over a revealed fact, so the
       threshold sits between: above it, importance decides; below it, nothing
       outranks something known. */
    var strong = function (r) { return certain(r) || (r.prob || 0) >= 0.25; };
    cands.sort(function (a, b) {
      var ra = NOTE_RANK.indexOf(a.r.name), rb = NOTE_RANK.indexOf(b.r.name);
      if (ra < 0) ra = 99;
      if (rb < 0) rb = 99;
      if (strong(a.r) !== strong(b.r)) return strong(b.r) ? 1 : -1;
      return ra - rb || (b.r.prob || 0) - (a.r.prob || 0);
    });
    var top = cands[0];
    // Said as the conditional it is when the fact is not certain.
    if (certain(top.r)) return top.text;
    return 'If it has ' + top.r.name + ' (' + Math.round((top.r.prob || 0) * 100) +
      '%): ' + top.text.charAt(0).toLowerCase() + top.text.slice(1);
  }

  function typeIcon(t) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('class', 'rs-eff-i');
    svg.setAttribute('aria-hidden', 'true');
    var pth = document.createElementNS(ns, 'path');
    pth.setAttribute('d', TYPE_ICON[t] || TYPE_ICON.Normal);
    if (TYPE_STROKE[t] || !TYPE_ICON[t]) {
      pth.setAttribute('fill', 'none');
      pth.setAttribute('stroke', 'currentColor');
      pth.setAttribute('stroke-width', '1.5');
      pth.setAttribute('stroke-linecap', 'round');
      pth.setAttribute('stroke-linejoin', 'round');
    } else {
      pth.setAttribute('fill', 'currentColor');
    }
    svg.appendChild(pth);
    return svg;
  }

  /* The multiplier AND what it means. "x2" alone assumes the reader converts
     it; "x2 super effective" does not. */
  function xWord(x) {
    if (x === 0) return { sym: '\u00d70', word: 'no effect' };
    if (x === 4) return { sym: '\u00d74', word: 'doubly effective' };
    if (x === 2) return { sym: '\u00d72', word: 'super effective' };
    if (x === 0.5) return { sym: '\u00bd', word: 'resisted' };
    if (x === 0.25) return { sym: '\u00bc', word: 'barely scratches' };
    return { sym: '\u00d7' + x, word: '' };
  }

  function typeChip(t, x, kind) {
    var chip = h('span', 'rs-eff-chip rs-eff-' + kind);
    chip.appendChild(typeIcon(t));
    chip.appendChild(h('span', 'rs-eff-t', t));
    var w = xWord(x);
    chip.appendChild(h('span', 'rs-eff-x', w.sym));
    chip.title = t + ' \u2014 ' + w.sym + (w.word ? ', ' + w.word : '');
    chip.setAttribute('aria-label', chip.title);
    return chip;
  }

  /* Exactly three lines, each answering one question:
       what works on them, what hurts you, what does not work on them.
     Three chips a line, not four: four wraps at the default width and turns
     three labelled rows into five visual ones, which was the whole complaint.
     Three that matter is a decision; the full sixteen is a table, and a table
     is what this deliberately is not. */
  function effRow(label, note, entries, kind) {
    if (!entries || !entries.length) return null;
    var row = h('div', 'rs-eff-row');
    var who = h('span', 'rs-eff-who', label);
    if (note) who.title = note;
    row.appendChild(who);
    var box = h('span', 'rs-eff-box');
    entries.slice(0, 3).forEach(function (e) {
      box.appendChild(typeChip(e.type, e.x, kind));
    });
    row.appendChild(box);
    return row;
  }

  function renderEffect(c) {
    var e = c && c.effect;
    if (!e || (!e.mine && !e.theirs)) return null;
    var wrap = h('div', 'rs-eff');
    wrap.setAttribute('aria-label', 'Type effectiveness');
    var t = e.theirs, m = e.mine;

    var rows = [
      effRow('Hit them with', 'Types that are super effective against their active',
        t && t.weak, 'weak'),
      effRow('Watch out for', 'Types that are super effective against yours',
        m && m.weak, 'weak'),
      // Immunities first: a move that does nothing is a worse mistake than one
      // that does half.
      effRow('Will not work', 'Types their active resists or is immune to',
        t ? (t.immune || []).concat(t.resist || []) : null, 'dud')
    ];
    rows.forEach(function (r) { if (r) wrap.appendChild(r); });
    return wrap.children.length ? wrap : null;
  }

  function renderCompare(c) {
    comparedKit = false;
    if (!c || !c.mine || !c.mine.stats) return;
    // One-sided while they are choosing a replacement. Your own numbers are
    // still the thing you are deciding with, so they stay on screen instead
    // of the tab going blank at the moment of the decision.
    var solo = !c.theirs || !c.theirs.stats;
    var wrap = h('div', 'rs-cmp');

    /* The picker. One row per side, each a list of buttons, so a keyboard
       reaches it the same way it reaches the tabs. The chosen one is marked by
       colour AND a check, because colour alone carries meaning to nobody who
       cannot see it. */
    function pickRow(entries, label, stateKey) {
      if (!entries || entries.length < 2) return;
      // The tag sits ABOVE the row rather than beside it. Inline it cost 42px
      // of the 404 available, which is the difference between a name that fits
      // and one that truncates: at 64px a button holds every randbats name but
      // the longest few, at 60px it holds half of them.
      var tag = h('div', 'rs-pick-t', stateKey === 'cmpN' ? 'Yours' : 'Theirs');
      tag.setAttribute('aria-hidden', 'true');
      wrap.appendChild(tag);
      var row = h('div', 'rs-pick');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', label);
      entries.forEach(function (e) {
        var b = h('button', 'rs-pick-b' +
          (e.on ? ' rs-pick-on' : '') + (e.fainted ? ' rs-pick-out' : ''));
        b.type = 'button';
        b.setAttribute('aria-pressed', e.on ? 'true' : 'false');
        // An empty box names nothing. The abbreviation sits underneath and the
        // sprite covers it; if the sprite never arrives -- blocked host, slow
        // link, a forme with no image -- the letters are what is left, which
        // beats a row of identical blanks.
        // No abbreviation under the sprite. It existed only because nothing
        // else named the entry; the name below does that properly, and three
        // letters beside the full word is just the same thing said worse.
        var box = h('span', 'rs-pick-box');
        b.appendChild(box);
        if (e.icon && /^[-a-zA-Z0-9_:;.,#()%\/?&=+'"\s]*$/.test(e.icon) && e.icon.length < 400) {
          var ico = h('span', 'rs-pick-ico');
          ico.setAttribute('aria-hidden', 'true');
          ico.setAttribute('style', e.icon);
          box.appendChild(ico);
        } else if (e.spriteUrl) {
          var img = document.createElement('img');
          img.className = 'rs-pick-img';
          img.alt = '';
          img.setAttribute('aria-hidden', 'true');
          img.addEventListener('error', function () { img.remove(); });
          img.src = e.spriteUrl;
          box.appendChild(img);
        }
        // "in now" is worth saying out loud: with the bench reachable, which
        // of these is actually on the field stops being obvious.
        if (e.active) {
          var dot = h('span', 'rs-pick-live');
          dot.setAttribute('aria-hidden', 'true');
          box.appendChild(dot);
        }
        // A sprite is only recognisable if you already know the species, and
        // randbats draws on hundreds. The name is what makes the row readable
        // to someone who does not.
        var nm = h('span', 'rs-pick-nm', e.species || '?');
        nm.setAttribute('aria-hidden', 'true');
        b.appendChild(nm);
        b.setAttribute('aria-label', e.species +
          (e.level ? ' level ' + e.level : '') +
          (e.active ? ', on the field' : '') +
          (e.fainted ? ', fainted' : '') +
          (e.on ? ', being compared' : ''));
        b.title = e.species + (e.active ? ' (in now)' : '') + (e.fainted ? ' (fainted)' : '');
        b.addEventListener('click', function () {
          state[stateKey] = e.key;
          // content.js rebuilds from this: a different pick is a different
          // calculation, not a redraw of the same numbers.
          if (onPersist) onPersist(state);
        });
        row.appendChild(b);
      });
      wrap.appendChild(row);
    }
    if (c.roster) {
      pickRow(c.roster.mine, 'Your Pokemon to compare', 'cmpN');
      pickRow(c.roster.theirs, 'Their Pokemon to compare', 'cmpF');
    }

    var head = h('div', 'rs-cmp-head');
    head.appendChild(h('span', 'rs-cmp-who', c.mine.species +
      (c.mine.level ? ' L' + c.mine.level : '')));
    head.appendChild(h('span', 'rs-cmp-vs', solo ? '' : 'vs'));
    head.appendChild(h('span', 'rs-cmp-who rs-cmp-them' + (solo ? ' rs-cmp-wait' : ''),
      solo ? 'waiting for their next' : (c.theirs.species +
        (c.theirs.level ? ' L' + c.theirs.level : ''))));
    wrap.appendChild(head);

    // Both sides can terastallize, and the label was only ever on theirs, so
    // your own type line went stale the moment you used yours.
    function typeLine(side) {
      var t = (side.types || []).join(' / ');
      if (side.tera) t += ' (Tera)';
      else if (side.transformed) t += ' (copied)';
      return t;
    }
    var types = h('div', 'rs-cmp-head rs-cmp-types');
    types.appendChild(h('span', null, typeLine(c.mine)));
    types.appendChild(h('span', null, ''));
    types.appendChild(h('span', null, solo ? '' : typeLine(c.theirs)));
    wrap.appendChild(types);

    var sa = c.speedAdj;
    var soloTop = 0;
    if (solo) {
      STAT_ROWS.forEach(function (sr) {
        soloTop = Math.max(soloTop, c.mine.stats[sr[0]] || 0);
      });
    }
    var mt = 0, tt2 = 0;
    STAT_ROWS.forEach(function (sr) {
      var a = c.mine.stats[sr[0]] || 0;
      var b = solo ? 0 : (c.theirs.stats[sr[0]] || 0);
      // Speed is the one row where the raw stat is not the answer. Held items,
      // Tailwind and paralysis all move it, and turn order is decided on the
      // result -- so the row shows what advice.js resolved, or the panel would
      // contradict its own verdict.
      if (sr[0] === 'spe' && sa) { a = sa.mine || a; b = sa.theirs || b; }
      mt += a; tt2 += b;
      // Scaled against the pair; with nobody opposite, against your own best,
      // so the bars still say which of YOUR stats is the big one.
      var top = solo ? (soloTop || 1) : (Math.max(a, b) || 1);
      var row = h('div', 'rs-cmp-row');

      var la = h('span', 'rs-cmp-n' + (!solo && a > b ? ' rs-cmp-win' : ''), String(a));
      var lb = h('span', 'rs-cmp-bar rs-cmp-l');
      lb.appendChild(bar('rs-cmp-fill' + (!solo && a > b ? ' rs-cmp-fw' : ''),
        Math.round((a / top) * 100) + '%'));
      var k = h('span', 'rs-cmp-k', sr[1]);
      var rb = h('span', 'rs-cmp-bar rs-cmp-r');
      if (!solo) {
        rb.appendChild(bar('rs-cmp-fill' + (b > a ? ' rs-cmp-fw' : ''),
          Math.round((b / top) * 100) + '%'));
      }
      var rn = h('span', 'rs-cmp-n' + (!solo && b > a ? ' rs-cmp-win' : ''),
        solo ? '' : String(b));

      row.appendChild(la); row.appendChild(lb); row.appendChild(k);
      row.appendChild(rb); row.appendChild(rn);
      row.setAttribute('aria-label', sr[1] + ': yours ' + a + ', theirs ' + b +
        (a === b ? ', level' : (a > b ? ', yours higher' : ', theirs higher')));
      wrap.appendChild(row);

      // What an unrevealed Choice Scarf would do to that comparison. Said once,
      // under the row it belongs to, rather than left for the reader to guess
      // from a percentage somewhere else.
      if (sr[0] === 'spe' && sa && !sa.scarfKnown &&
          sa.scarfProb > 0.005 && sa.scarfValue !== sa.theirs) {
        var flips = sa.trickRoom
          ? (sa.mine > sa.theirs && sa.mine < sa.scarfValue)
          : (sa.mine > sa.theirs && sa.mine < sa.scarfValue);
        var note = h('div', 'rs-cmp-note',
          'With a Choice Scarf (' + Math.round(sa.scarfProb * 100) + '%) they reach ' +
          sa.scarfValue + (flips ? ' and move first.' : '.'));
        wrap.appendChild(note);
      }
    });

    var tot = h('div', 'rs-cmp-row rs-cmp-total');
    tot.appendChild(h('span', 'rs-cmp-n' + (!solo && mt > tt2 ? ' rs-cmp-win' : ''), String(mt)));
    tot.appendChild(h('span', 'rs-cmp-bar rs-cmp-l'));
    var totK = h('span', 'rs-cmp-k', 'Total');
    // Said, rather than left as a number whose purpose the reader has to
    // guess. It is a rough measure of overall bulk-and-power, not a ranking:
    // 1274 against 1284 is not a reason to stay in.
    totK.title = 'The six stats added up. A rough measure of how much Pokemon ' +
      'you are each holding \u2014 useful at a glance, but a close total means ' +
      'very little on its own, since where the points sit matters more than how ' +
      'many there are.';
    tot.appendChild(totK);
    tot.appendChild(h('span', 'rs-cmp-bar rs-cmp-r'));
    tot.appendChild(h('span', 'rs-cmp-n' + (!solo && tt2 > mt ? ' rs-cmp-win' : ''),
      solo ? '' : String(tt2)));
    wrap.appendChild(tot);

    // Between the stats and the kit: it answers "what do I hit it with",
    // which is the next question after "who is bigger".
    var eff = renderEffect(c);
    if (eff) wrap.appendChild(eff);

    // What each side's kit actually does. The names alone were already on the
    // cards; the text is the part that changes a decision, and it was only
    // ever reachable by hovering -- and never at all for your own Pokemon.
    [['Yours', c.mine], ['Theirs', solo ? null : c.theirs]].forEach(function (pair) {
      if (!pair[1]) return;
      var side = pair[1];
      var has = (side.items || []).concat(side.abilities || [])
        .filter(function (r) { return r && r.name; });
      if (!has.length) return;
      var box = h('div', 'rs-cmp-kit' + (pair[0] === 'Theirs' ? ' rs-cmp-kit-them' : ''));
      box.appendChild(h('div', 'rs-cmp-kit-t', pair[0]));
      /* Two labelled slots on one line, then ONE sentence of consequence
         underneath. Four descriptions at full length were the largest block
         on this tab -- about 150px standing between you and the bench table
         you came for -- and most of each one was restating the name. */
      var kit = h('div', 'rs-cmp-kv');
      function slot(word, r) {
        var cell = h('span', 'rs-cmp-slot');
        cell.appendChild(h('span', 'rs-cmp-k2', word));
        if (!r) { cell.appendChild(h('span', 'rs-cmp-v rs-cmp-none', '\u2014')); return cell; }
        var v = h('span', 'rs-cmp-v', r.name);
        // The meaning hangs off the NAME, which is the thing you point at.
        if (r.info && r.info.short) {
          v.title = r.name + ' \u2014 ' + r.info.short;
          v.classList.add('rs-cmp-v-d');
          v.tabIndex = 0;
        }
        cell.appendChild(v);
        if (!r.revealed && typeof r.prob === 'number' && r.prob < 1) {
          cell.appendChild(h('span', 'rs-cmp-fact-p', Math.round(r.prob * 100) + '%'));
        }
        return cell;
      }
      kit.appendChild(slot('Item', (side.items || [])[0]));
      kit.appendChild(slot('Ability', (side.abilities || [])[0]));
      box.appendChild(kit);

      /* ONE derived line, not the dex text -- that is on the names above now.
         This is the consequence you would otherwise have to work out: that
         Sleep Powder will not land, that it survives one hit from full, that
         it is locked into whatever it opened with. */
      var note = keyNote(side);
      if (note) box.appendChild(h('div', 'rs-cmp-why', note));

      // Anything beyond the most likely item and ability still deserves a
      // mention, because a 46/31/23 spread is not a single answer.
      var extra = (side.items || []).slice(1).concat((side.abilities || []).slice(1))
        .filter(function (r) { return r && r.name && r.prob >= 0.15; });
      if (extra.length) {
        box.appendChild(h('div', 'rs-cmp-alt', 'or ' + extra.map(function (r) {
          return r.name + ' ' + Math.round(r.prob * 100) + '%';
        }).join(', ')));
      }
      wrap.appendChild(box);
      if (pair[0] === 'Theirs') comparedKit = true;
    });

    body.appendChild(wrap);
  }

  function renderSwitch(view) {
    // Compare absorbs Switch: "who wins this matchup" and "who should come in"
    // are the same decision at two depths, and splitting them meant checking
    // two tabs to make one choice.
    var sw = view.switches;
    // Once the battle is decided, "who should come in" has no answer worth
    // giving. It kept being answered in the five of twenty battles we LOSE,
    // because their Pokemon is still standing and the ranking still computes.
    // The Sets tab keeps everything learned, which is what review needs.
    if (view.ended) { sw = null; }

    // The comparison goes up FIRST and independently of the ranking. While
    // they pick a replacement there is no ranking to give -- nothing is on the
    // field to be ranked against -- and the tab used to blank entirely at that
    // moment. Your own Pokemon's numbers are still what you are deciding with.
    if (!view.ended) renderCompare(view.compare);

    if (!sw || !sw.rows || !sw.rows.length) {
      var e = h('div', 'rs-empty');
      var over = overLine(view);
      if (over) {
        e.className = 'rs-empty rs-result rs-result-' + over.bucket;
        e.appendChild(h('b', null, over.line));
        renderHistory(view, e);
      } else {
        // Between Pokemon is not the same as knowing nothing. The team is in
        // memory either way, so the heading says what is happening.
        var lull = view.lull;
        e.appendChild(h('b', null, lull
          ? (lull.side === 'mine' ? 'Choose a replacement' : 'They are switching')
          : 'No team data yet'));
        e.appendChild(document.createTextNode(
          (view.damage && view.damage.reason) || 'Your team appears once the battle starts.'));
      }
      // Quieter when it is a footnote under a comparison than when it is the
      // whole screen.
      if (!over && body.querySelector('.rs-cmp')) e.className = 'rs-empty rs-empty-note';
      body.appendChild(e);
      return;
    }

    var multiFoe = sw.foes && sw.foes.length > 1;
    body.appendChild(h('div', 'rs-matchup', multiFoe
      ? 'Worst hit on each, from ' + sw.foes.join(' or ')
      : 'If ' + sw.foe + ' attacks, worst hit on each'));

    var bench = sw.rows.filter(function (r) {
      return !r.fainted && !r.active && !r.unknown;
    });
    var safest = bench[0];
    if (safest && safest.survives) {
      body.appendChild(verdictLine(
        'Safest switch: ' + safest.species +
        (safest.endured
          ? ' — only ' + safest.endured + ' keeps it alive, at 1 HP'
          : (safest.worstPct > 0
            ? ' — takes about ' + Math.round(safest.worstPct) + '%, leaving ' +
              Math.round(safest.left) + '%'
            : ' — takes nothing')),
        safest.endured ? 'ok' : 'good'));
    } else if (safest) {
      // Saying "safest" about something that dies is worse than saying nothing.
      body.appendChild(verdictLine(
        'Nothing on your bench survives ' + sw.foe + '’s best hit.', 'bad'));
    }

    var sec = section('Your team');
    sec.appendChild(colHeads([
      { k: 'name', t: 'pokemon' },
      { k: 'dmg', t: 'worst hit' },
      { k: 'prob', t: 'survives?' }
    ]));

    var list = rowList('Your team, worst hit on each');
    sw.rows.forEach(function (r) {
      var row = h('div', 'rs-row rs-dmg' + (r.fainted ? ' rs-dead' : '') +
        (r.active ? ' rs-rev' : ''));
      row.setAttribute('role', 'listitem');
      var fill = bar('rs-fill', Math.min(r.worstPct, 100).toFixed(1) + '%');
      if (!r.fainted && !r.survives) fill.classList.add('rs-fill-ko');
      row.appendChild(fill);

      var name = h('span', 'rs-row-name', r.species);
      if (r.active) name.appendChild(h('span', 'rs-lv', ' \u00b7 in now'));
      // Without this, "68% \u2014 KO" reads as a mistake. It isn't: the slot is
      // already chipped, and the damage figure is a share of full HP.
      else if (!r.fainted && r.hpPct < 100) {
        name.appendChild(h('span', 'rs-lv', ' \u00b7 at ' + r.hpPct + '%'));
      }
      row.appendChild(name);

      if (r.speed) {
        var m = h('span', 'rs-spd-mark', r.speed.faster ? '\u25b2' : '\u25bc');
        m.title = r.speed.faster
          ? 'Outspeeds their active (' + r.speed.value + ')'
          : 'Slower than their active (' + r.speed.value + ')';
        m.setAttribute('aria-hidden', 'true');   // folded into the row label
        row.appendChild(m);
      }
      // Slower on raw Speed but holding priority — the case where the bare
      // triangle was not just unhelpful but actively wrong.
      if (r.firstVia) {
        var pr = h('span', 'rs-prio', '+' + r.firstVia.priority);
        pr.title = r.firstVia.name + ' moves first (priority +' +
          r.firstVia.priority + ') despite the Speed tier';
        row.appendChild(pr);
      }

      row.appendChild(h('span', 'rs-dmg-pct',
        r.fainted ? '\u2014' : (r.worstPct > 0 ? Math.round(r.worstPct) + '%' : 'nothing')));

      // "KO" red vs "yes" green was the only difference on the busiest column.
      // Now the glyph, the row's inset edge and the words all say it.
      var verdict;
      if (r.fainted) { verdict = h('span', 'rs-dmg-prob', 'fainted'); cue(row, CUE.no, 'dead'); }
      else if (r.unknown) {
        // The calc could not build this Pokemon — a species newer than the
        // pinned library. Say we don't know; never imply it dies.
        verdict = h('span', 'rs-dmg-prob', 'unknown');
      } else if (!r.survives) {
        verdict = cue(h('span', 'rs-dmg-prob rs-ko-yes', 'KO'), CUE.no);
        cue(row, null, 'ko');
      } else if (r.endured) {
        // Plain "yes" would hide that this is a one-shot reprieve at 1 HP.
        verdict = cue(h('span', 'rs-dmg-prob rs-ko-no', '1 HP'), CUE.yes);
        verdict.title = r.endured + ' holds it at 1 HP';
        cue(row, null, 'safe');
      } else {
        verdict = cue(h('span', 'rs-dmg-prob rs-ko-no', 'yes'), CUE.yes);
        cue(row, null, 'safe');
      }
      row.appendChild(verdict);

      label(row, r.species +
        (r.active ? ', in now' : r.fainted ? '' : r.hpPct < 100 ? ', at ' + r.hpPct + ' percent' : '') +
        (r.fainted ? ', fainted'
          : r.unknown ? ', cannot be calculated'
            : ', worst hit ' + (r.worstPct > 0 ? Math.round(r.worstPct) + ' percent' : 'nothing') +
              (r.survives ? ', survives' : ', gets knocked out')) +
        (r.speed ? (r.speed.faster ? ', outspeeds their active' : ', slower than their active') : ''));

      if (r.worstMove) {
        row.title = (multiFoe && r.worstFrom ? r.worstFrom + '\u2019s ' : '') +
          r.worstMove + ': ' + Math.round(r.worstLo || 0) + '-' + Math.round(r.worstPct) + '%' +
          ' of its HP' + (r.ko ? ' \u2014 ' + r.ko : '') +
          (r.worstProb < 1 ? '  (' + Math.round(r.worstProb * 100) + '% likely they have it)' : '');
      }
      list.appendChild(row);
    });
    sec.appendChild(list);
    body.appendChild(sec);

    var legend = h('div', 'rs-assumes');
    legend.appendChild(h('div', null,
      '\u25b2 outspeeds their active \u00b7 \u25bc slower. "Worst hit" is the biggest ' +
      'damage they can realistically do to that Pokemon.'));
    // The comparison above now names their item and ability in full, with what
    // each one does, so repeating them here as a bare "Assumes X · Y" is
    // strictly less than what the reader has already been shown.
    if (sw.assumes && !comparedKit) {
      legend.appendChild(h('div', null, 'Assumes ' + sw.assumes));
    }
    body.appendChild(legend);
  }

  /* "Waiting for an opposing Pokemon to switch in" after the last one fainted
     is an instruction to wait for something that is never coming. A finished
     battle gets its own words, and the heading stops claiming the team data is
     missing when the whole team is known. */
  /* One line, and not the same line every time.
     A fixed "You won / Nice." is wallpaper by the third battle. These are
     picked by hashing the battle id, so a given battle always shows the same
     sign-off -- the panel re-renders twice a second and a reshuffling message
     would be unreadable. */
  var SIGNOFF = {
    won: ['Nice \u2014 you won.', 'Aced it.', 'Smashed it.', 'Clean win.',
          'That is the one.', 'Took it.'],
    // Nothing chirpy and nothing consoling. You just lost; the panel should
    // not perform about it.
    lost: ['Lost that one.', 'Close run.', 'Not this time.',
           'Next one is yours.', 'That got away.'],
    forfeitWon: ['They forfeited \u2014 yours.', 'Forfeit. Take it.',
                 'They bailed out.'],
    forfeitLost: ['You forfeited.', 'Forfeited that one.'],
    tie: ['A draw.', 'Dead even.'],
    unknown: ['Battle over.']
  };

  function pick(list, seed) {
    if (!list || !list.length) return '';
    var hash = 0, str = String(seed || '');
    for (var i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    return list[hash % list.length];
  }

  var OUTCOME_WORD = { won: 'Won', lost: 'Lost', forfeitWon: 'Won', forfeitLost: 'Forfeited',
    tie: 'Tie', unknown: '\u2014' };

  function ago(ts) {
    var m = Math.max(0, Math.round((Date.now() - ts) / 60000));
    if (m < 1) return 'just now';
    if (m < 60) return m + 'm ago';
    var hr = Math.round(m / 60);
    if (hr < 24) return hr + 'h ago';
    return Math.round(hr / 24) + 'd ago';
  }

  function ratingBit(r) {
    if (!r || typeof r.after !== 'number') return null;
    var d = r.after - r.before;
    var el = h('span', 'rs-h-rate' + (d > 0 ? ' rs-h-up' : (d < 0 ? ' rs-h-down' : '')));
    el.appendChild(h('span', null, String(r.after)));
    if (d) el.appendChild(h('span', 'rs-h-delta', (d > 0 ? '+' : '') + d));
    return el;
  }

  /* The match just finished, then the ones before it.
     Shown under the result rather than behind a fourth tab: a tab would cost
     width in the bar on every turn of every battle to hold something you look
     at once, afterwards. */
  function renderHistory(view, into) {
    var H = view.history;
    if (!H || (!H.match && !(H.past && H.past.length))) return;

    if (H.match) {
      var m = H.match;
      var sum = h('div', 'rs-h-sum');
      var l1 = h('div', 'rs-h-line');
      l1.appendChild(h('span', 'rs-h-vs', m.opponent ? 'vs ' + m.opponent : 'This battle'));
      if (m.turns) l1.appendChild(h('span', 'rs-h-dim', m.turns + ' turns'));
      if (m.left && (m.left[0] || m.left[1])) {
        l1.appendChild(h('span', 'rs-h-dim', m.left[0] + '\u2013' + m.left[1] + ' left'));
      }
      sum.appendChild(l1);

      var rr = h('div', 'rs-h-line');
      var mine = ratingBit(m.myRating), theirs = ratingBit(m.theirRating);
      if (mine) { rr.appendChild(h('span', 'rs-h-dim', 'you')); rr.appendChild(mine); }
      if (theirs) { rr.appendChild(h('span', 'rs-h-dim', 'them')); rr.appendChild(theirs); }
      if (rr.children.length) sum.appendChild(rr);

      if (m.replay) {
        var a = h('a', 'rs-h-replay', 'Open replay');
        a.href = m.replay; a.target = '_blank'; a.rel = 'noopener';
        // Only resolves if the replay was uploaded, which Showdown does not do
        // on its own. Said here rather than letting a dead link say it.
        a.title = 'Works once the replay has been uploaded from the battle screen';
        sum.appendChild(a);
      }
      into.appendChild(sum);
    }

    if (H.past && H.past.length) {
      var list = h('div', 'rs-h-past');
      list.appendChild(h('div', 'rs-h-t', 'Earlier battles'));
      H.past.forEach(function (p) {
        var row = h('div', 'rs-h-row rs-h-' + (p.result || 'unknown'));
        row.appendChild(h('span', 'rs-h-res', OUTCOME_WORD[p.result] || '\u2014'));
        row.appendChild(h('span', 'rs-h-opp', p.opponent || 'unknown'));
        var rb = ratingBit(p.myRating);
        if (rb) row.appendChild(rb);
        row.appendChild(h('span', 'rs-h-when', ago(p.at)));
        list.appendChild(row);
      });
      into.appendChild(list);
    }
  }

  function overLine(view) {
    if (!view || !view.ended) return null;
    var bucket;
    if (view.tied) bucket = 'tie';
    else if (view.forfeit) bucket = view.won ? 'forfeitWon' : 'forfeitLost';
    else if (view.won) bucket = 'won';
    else if (view.winner) bucket = 'lost';
    // Ended and we do not know who took it. Say that and claim nothing --
    // guessing here is what made every loss read as a draw.
    else bucket = 'unknown';
    return { line: pick(SIGNOFF[bucket], view.resultSeed), bucket: bucket };
  }

  function renderDamage(view) {
    var d = view.ended ? null : view.damage;
    if (!d || !d.available) {
      var e = h('div', 'rs-empty');
      var overD = overLine(view);
      if (overD) {
        e.className = 'rs-empty rs-result rs-result-' + overD.bucket;
        e.appendChild(h('b', null, overD.line));
        renderHistory(view, e);
      } else {
        var lullD = view.lull;
        e.appendChild(h('b', null, lullD
          ? (lullD.side === 'mine' ? 'Choose a replacement' : 'They are switching')
          : 'No matchup yet'));
        e.appendChild(document.createTextNode(
          (d && d.reason) || 'Waiting for both active Pokemon.'));
      }
      body.appendChild(e);
      return;
    }

    // Doubles has up to four pairings. Analysing one of them silently — which
    // is what this did — is worse than analysing none.
    if (d.multi && d.pairs && d.pairs.length > 1) {
      var picker = h('div', 'rs-pairs');
      picker.setAttribute('role', 'group');
      picker.setAttribute('aria-label', 'Which matchup to analyse');
      d.pairs.forEach(function (pr) {
        var key = pr.mineIdx + ':' + pr.foeIdx;
        var on = key === d.pairKey;
        // Same order as the matchup header directly beneath it. These used to
        // disagree \u2014 the button said "Dipplin \u2192 Glaceon" over a header reading
        // "Glaceon vs Dipplin", which is the same matchup written backwards.
        var b = h('button', 'rs-pair' + (on ? ' rs-pair-on' : ''),
          pr.foe + ' vs ' + pr.mine);
        b.type = 'button';
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        // Selected is otherwise only an accent border and accent text.
        if (on) cue(b, CUE.yes, 'on');
        b.addEventListener('click', function () {
          state.pair = key;
          onPersist(state);   // content.js recomputes the matchup and re-renders
        });
        picker.appendChild(b);
      });
      body.appendChild(picker);
    }

    var head2 = h('div', 'rs-matchup');
    head2.appendChild(h('b', null, d.foe.species));
    head2.appendChild(h('span', null, ' vs '));
    head2.appendChild(h('b', null, d.mine.species));
    body.appendChild(head2);

    var sb = speedBlock(view.speed);
    if (sb) body.appendChild(sb);

    if (d.warning) {
      var warn = h('div', 'rs-note', d.warning);
      warn.setAttribute('role', 'note');
      body.appendChild(warn);
    }

    // ---- what they do to us -----------------------------------------
    var inc = section('They hit you');
    inc.appendChild(verdictLine(d.incomingVerdict || '',
      /KOs you|can KO you/.test(d.incomingVerdict || '') ? 'bad' : 'ok'));
    inc.appendChild(colHeads([
      { k: 'name', t: 'move' },
      { k: 'dmg', t: 'of your HP' },
      { k: 'prob', t: 'they have it' }
    ]));
    if (!d.incoming.length) inc.appendChild(h('div', 'rs-quiet', 'No damaging moves found.'));
    var incList = rowList('Their moves, damage to you');
    d.incoming.forEach(function (r) { incList.appendChild(dmgRow(r, true)); });
    inc.appendChild(incList);
    body.appendChild(inc);

    // ---- what we do to them -----------------------------------------
    var out = section('You hit them');
    out.appendChild(verdictLine(d.outgoingVerdict || '',
      /KOs them|can KO them/.test(d.outgoingVerdict || '') ? 'good' : 'ok'));
    out.appendChild(colHeads([
      { k: 'name', t: 'your move' },
      { k: 'dmg', t: 'of their HP' },
      { k: 'prob', t: '' }
    ]));
    if (!d.outgoing.length) out.appendChild(h('div', 'rs-quiet', 'No damaging moves found.'));
    var outList = rowList('Your moves, damage to them');
    d.outgoing.forEach(function (r) { outList.appendChild(dmgRow(r, false)); });
    out.appendChild(outList);

    // The coverage line. Only worth the row when your own moves are all
    // middling -- if something already hits hard, what WOULD hit hard is
    // noise. 45% of their HP is roughly "this is a real answer".
    if (d.foeProfile && d.foeProfile.weak.length) {
      var best = 0;
      d.outgoing.forEach(function (r) { if (!r.immune && r.hiPct > best) best = r.hiPct; });
      if (best < 45) {
        var pf = d.foeProfile;
        var line = h('div', 'rs-cover');
        var lead = pf.tera ? 'Tera ' + pf.types[0] + ' \u2014 weak to ' : 'Weak to ';
        line.appendChild(h('span', 'rs-cover-k', lead));
        line.appendChild(h('span', 'rs-cover-v', pf.weak.map(function (w) {
          return w.type + (w.x > 2 ? ' \u00d7' + w.x : '');
        }).join(', ')));
        if (pf.immune.length) {
          line.appendChild(h('span', 'rs-cover-k', ' \u00b7 immune to '));
          line.appendChild(h('span', 'rs-cover-v', pf.immune.map(function (i) { return i.type; }).join(', ')));
        }
        line.setAttribute('aria-label',
          (pf.tera ? 'Terastallized to ' + pf.types[0] + '. ' : '') +
          'Weak to ' + pf.weak.map(function (w) { return w.type; }).join(', ') +
          (pf.immune.length ? '. Immune to ' + pf.immune.map(function (i) { return i.type; }).join(', ') : ''));
        out.appendChild(line);
      }
    }
    body.appendChild(out);

    var legend = h('div', 'rs-assumes');

    // What the numbers rest on. A sentence, because it has to name whose set
    // it is -- a bare "ITEM / ABILITY" table reads the same for your Pokemon
    // and theirs, and this panel shows both.
    if (d.basisLine) {
      var note = h('div', 'rs-legend-note', d.basisLine);
      if (d.basisUncertain &&
          (d.incoming || []).concat(d.outgoing || []).some(function (r) { return r.swing; })) {
        // The key sits with the sentence it belongs to, and only when a row
        // actually carries the marker: damage.js sets `swing` past 8%, so a
        // split that moves no number earns none.
        note.appendChild(h('span', 'rs-swing-key', ' \u00b1'));
        note.appendChild(h('span', null, ' marks moves it changes.'));
      }
      legend.appendChild(note);
    }

    legend.appendChild(h('div', 'rs-legend-hint',
      'Bars show damage \u00b7 hover a row for the KO chance'));

    body.appendChild(legend);
  }

  /* The bridge polls twice a second and re-renders whenever anything visible
     changes, which used to wipe out whatever the keyboard was on — Tab into a
     card, wait for the next turn, and focus was back at the top of the page.
     The body is rebuilt from scratch, so the only stable address a focused
     node has is its position; re-focus the node at the same position when it
     is still recognisably the same thing. */
  function focusMark() {
    var a = document.activeElement;
    if (!a || a === body || !body.contains(a)) return null;
    var path = [], n = a;
    while (n && n !== body && n.parentNode) {
      path.push([].indexOf.call(n.parentNode.children, n));
      n = n.parentNode;
    }
    if (n !== body) return null;
    return { path: path.reverse(), tag: a.tagName, cls: a.className };
  }

  function restoreFocus(mark) {
    if (!mark) return;
    var n = body;
    for (var i = 0; i < mark.path.length; i++) {
      n = n.children[mark.path[i]];
      if (!n) return;
    }
    if (n.tagName !== mark.tag || n.className !== mark.cls) return;
    if (typeof n.focus === 'function') n.focus({ preventScroll: true });
  }

  function renderEngagement(prompt) {
    if (!prompt || typeof prompt.onAction !== 'function') return;
    var card = h('section', 'rs-engagement');
    card.setAttribute('aria-label', 'Help improve Randsight');
    card.appendChild(h('b', null, prompt.won ? 'Nice win! Enjoying Randsight?' : 'Help improve Randsight'));
    var says = prompt.canRate && prompt.canReport
      ? 'A rating, a bug report or a feature idea all help shape what comes next.'
      : (prompt.canReport ? 'A bug report or a feature idea helps shape what comes next.'
        : (prompt.canRate ? 'A rating helps more people find it.'
          : 'Telling someone about it helps more than you would think.'));
    card.appendChild(h('p', null, says));

    var primary = h('div', 'rs-engagement-actions');
    // "Report a problem" was missing entirely: the card asked for a rating, a
    // recommendation and a feature idea, and offered nowhere to say the thing
    // was broken -- which is the feedback worth having most.
    var actions = [];
    if (prompt.canRate) actions.push(['rate', 'Rate']);
    // The two report choices need the feedback form to exist. Without it they
    // have nowhere to go, and an inert button is worse than no button.
    if (prompt.canReport) {
      actions.push(['report', 'Report a problem']);
      actions.push(['feature', 'Request a feature']);
    }
    actions.push(['recommend', 'Recommend']);
    actions.forEach(function (item) {
      var button = h('button', 'rs-engagement-action', item[1]);
      button.type = 'button';
      button.addEventListener('click', function () { prompt.onAction(item[0]); });
      primary.appendChild(button);
    });
    card.appendChild(primary);

    var quiet = h('div', 'rs-engagement-quiet');
    [['later', 'Not now'], ['never', "Don't ask again"]].forEach(function (item) {
      var button = h('button', null, item[1]);
      button.type = 'button';
      button.addEventListener('click', function () { prompt.onAction(item[0]); });
      quiet.appendChild(button);
    });
    card.appendChild(quiet);
    body.appendChild(card);
  }

  function render(view) {
    build();
    lastView = view;
    headSub.textContent = view.subtitle || '';
    headSub.title = view.subtitleFull || view.subtitle || '';
    syncTabs();

    var mark = focusMark();
    if (tip) hideTip(true);
    body.textContent = '';

    if (view.emptyTitle && (!view.mons || !view.mons.length)) {
      // A notice outranks the tab. Whatever it says — no battle, unsupported
      // format, lost the thread, something went wrong — it is the reason there
      // is nothing else to show, so it must be what the user reads.
      var n = h('div', 'rs-empty');
      n.appendChild(h('b', null, view.emptyTitle));
      n.appendChild(document.createTextNode(view.emptyBody || ''));
      body.appendChild(n);
    }
    else if (state.tab === 'damage') { renderDamage(view); }
    else if (state.tab === 'switch') { renderSwitch(view); }
    else if (!view.mons || !view.mons.length) {
      var e = h('div', 'rs-empty');
      e.appendChild(h('b', null, view.emptyTitle || 'Waiting for a battle'));
      e.appendChild(document.createTextNode(view.emptyBody || 'Start or spectate a Random Battle.'));
      body.appendChild(e);
    } else {
      view.mons.forEach(function (vm) { body.appendChild(monCard(vm)); });
    }

    renderEngagement(view.engagement);

    foot.textContent = '';
    var fl = h('span', null, view.footLeft || '');
    // Degraded states earn a colour. Everything in this footer used to be the
    // same grey, so "reading the battle log" -- which explains why two tabs
    // may be quiet -- looked exactly like the format name beside it.
    (view.footFlags || []).forEach(function (f) {
      fl.appendChild(h('span', 'rs-foot-sep', ' \u00b7 '));
      var b = h('span', 'rs-foot-flag', f.t);
      if (f.why) b.setAttribute('title', f.why);
      fl.appendChild(b);
    });
    foot.appendChild(fl);
    var right = h('span', null, view.footRight || '');
    foot.appendChild(right);

    restoreFocus(mark);
  }

  function setVisible(v) { build(); el.style.display = v ? 'flex' : 'none'; }

  root.RSUI = {
    render: render,
    applyState: applyState,
    setVisible: setVisible,
    onPersist: function (fn) { onPersist = fn; },
    getState: function () { return state; },
    resetLayout: resetLayout
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
