'use strict';

/* The most recently fetched format, used to pre-fill the feedback form.
   Declared HERE, not beside FEEDBACK at the foot of the file: renderCache can
   run before that point, and `var lastFormat = ''` executing afterwards wiped
   the value it had just set. */
var lastFormat = '';

var enabledEl = document.getElementById('enabled');
var sideEl = document.getElementById('side');
var cacheEl = document.querySelector('#cache tbody');
var refreshEl = document.getElementById('refresh');
var resetEl = document.getElementById('reset');

function ago(ts) {
  if (!ts) return '';
  var m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + 'm ago';
  var hr = Math.round(m / 60);
  return hr < 24 ? hr + 'h ago' : Math.round(hr / 24) + 'd ago';
}

var refreshedAt = 0;

function save() {
  chrome.storage.local.set({
    rsSettings: { enabled: enabledEl.checked, side: sideEl.value, refreshedAt: refreshedAt }
  });
}

function renderCache(entries) {
  cacheEl.textContent = '';
  if (!entries || !entries.length) {
    var tr = document.createElement('tr');
    var td = document.createElement('td');
    td.className = 'empty';
    td.textContent = 'nothing cached yet';
    tr.appendChild(td);
    cacheEl.appendChild(tr);
    return;
  }
  // Most recently fetched format: the closest thing to "what you were playing"
  // that this popup can know without asking for a tab permission.
  var newest = entries.reduce(function (a, b) {
    return (b && (b.fetchedAt || 0) > ((a && a.fetchedAt) || 0)) ? b : a;
  }, null);
  if (newest && newest.file) {
    lastFormat = newest.file;
    // FEEDBACK is declared further down the file, so it is hoisted-but-unset
    // until this script finishes. In the extension the message callback is
    // async and gets here after that; a synchronous one does not, and read
    // FEEDBACK.formId off undefined. Relying on the timing would have been
    // luck, so check rather than assume.
    if (typeof FEEDBACK !== 'undefined' && typeof wireFeedback === 'function') {
      wireFeedback();
    }
  }
  entries.slice(0, 6).forEach(function (e) {
    var row = document.createElement('tr');
    var a = document.createElement('td'); a.className = 'f'; a.textContent = e.file;
    var b = document.createElement('td'); b.className = 'r'; b.textContent = e.species + ' mons · ' + ago(e.fetchedAt);
    row.appendChild(a); row.appendChild(b);
    cacheEl.appendChild(row);
  });
}

function loadCache() {
  chrome.runtime.sendMessage({ __rs: true, type: 'cacheStatus' }, function (res) {
    if (chrome.runtime.lastError || !res || !res.ok) return;
    renderCache(res.entries);
  });
}

chrome.storage.local.get('rsSettings', function (got) {
  var s = got.rsSettings || {};
  enabledEl.checked = s.enabled !== false;
  sideEl.value = s.side === 'near' ? 'near' : 'far';
  refreshedAt = s.refreshedAt || 0;
});

enabledEl.addEventListener('change', save);
sideEl.addEventListener('change', save);

// Open tabs pick this up through chrome.storage.onChanged, so the popup needs
// no "tabs" permission and no host permission for pokemonshowdown.com.
refreshEl.addEventListener('click', function () {
  refreshEl.disabled = true;
  refreshEl.textContent = 'Refreshing…';
  chrome.runtime.sendMessage({ __rs: true, type: 'clearCache' }, function () {
    refreshedAt = Date.now();
    save();
    refreshEl.disabled = false;
    refreshEl.textContent = 'Refresh now';
    loadCache();
  });
});

loadCache();

// The panel remembers where you left it. Dragged to the edge of a big monitor
// and then opened on a laptop, it can end up somewhere you cannot grab it —
// and the drag handle goes with it. This is the way back.
resetEl.addEventListener('click', function () {
  chrome.storage.local.get('rsUi', function (got) {
    var ui = got.rsUi || {};
    ui.pos = null; ui.size = null; ui.collapsed = false;
    chrome.storage.local.set({ rsUi: ui }, function () {
      resetEl.textContent = 'Panel reset';
      setTimeout(function () { resetEl.textContent = 'Reset panel position'; }, 1400);
    });
  });
});

/* ---------------------------------------------------------------------------
 * Feedback links.
 *
 * LINKS, not submissions. The extension never posts anywhere, never batches a
 * report, never sends one on a timer. Clicking opens a form in a new tab; the
 * data leaves this machine only if the person fills it in and presses send
 * themselves. That is the whole reason this is an <a href> and not a fetch:
 * Randsight asks for `storage` and two data hosts, and a reporting feature is
 * not a reason to widen that.
 *
 * TO ENABLE: create the form (the questions are in docs/FEEDBACK-FORM.md),
 * open its "Get pre-filled link", fill the Kind/Version/Format fields with
 * anything, copy the generated link, and read the four values out of it:
 *
 *   https://docs.google.com/forms/d/e/<FORM_ID>/viewform?usp=pp_url
 *       &entry.<KIND>=Bug&entry.<VERSION>=1.9.0&entry.<FORMAT>=gen9randombattle
 *
 * Paste them below. Until FORM_ID is replaced the links fall back to the repo's
 * issue tracker, so the feature works either way rather than shipping a dead
 * link to whoever forgets this step.
 * ------------------------------------------------------------------------- */
var FEEDBACK = {
  formId: 'PASTE_FORM_ID_HERE',
  kindField: 'entry.PASTE_KIND_ID',
  versionField: 'entry.PASTE_VERSION_ID',
  formatField: 'entry.PASTE_FORMAT_ID',
  fallback: 'https://github.com/NabilcodHu7360/randsight/issues/new',
  // Optional. Normally left empty: a store-installed copy already knows its own
  // listing id, and hardcoding one is a thing that goes stale silently.
  storeId: ''
};

/* Where to leave a review.
 *
 * A published extension's chrome.runtime.id IS its listing id, so this needs no
 * configuration at all. What it does need is to tell a published copy from an
 * unpacked one -- `update_url` is present in the manifest Chrome hands back only
 * for an extension installed from the store -- because an unpacked build has no
 * listing, and a "Rate the extension" link that 404s is worse than no link.
 * So the link hides itself while you are developing and appears for real users.
 */
function storeReviewUrl() {
  var mf = {};
  try { mf = chrome.runtime.getManifest() || {}; } catch (e) { mf = {}; }
  var id = FEEDBACK.storeId;
  if (!id && mf.update_url) {
    try { id = chrome.runtime.id || ''; } catch (e) { id = ''; }
  }
  if (!id) return '';
  return 'https://chromewebstore.google.com/detail/' + id + '/reviews';
}

function feedbackUrl(kind) {
  var ver = '';
  try { ver = (chrome.runtime.getManifest() || {}).version || ''; } catch (e) { ver = ''; }
  if (!FEEDBACK.formId || FEEDBACK.formId.indexOf('PASTE_') === 0) {
    return FEEDBACK.fallback + '?title=' + encodeURIComponent('[' + kind + '] ') +
      '&body=' + encodeURIComponent('Randsight ' + ver + '\n\n');
  }
  var q = ['usp=pp_url'];
  function add(field, value) {
    if (field && field.indexOf('PASTE_') < 0 && value) {
      q.push(encodeURIComponent(field) + '=' + encodeURIComponent(value));
    }
  }
  add(FEEDBACK.kindField, kind);
  add(FEEDBACK.versionField, ver);
  // The format is the single most useful thing for reproducing a set-data bug.
  // Taken from the cache list this popup already loads -- NOT from localStorage,
  // which would have been silently useless: the popup runs on the extension's
  // own origin and the content script on Showdown's, so they do not share one.
  // No new permission, no new message, and only the most recent format, never
  // a history of them.
  add(FEEDBACK.formatField, lastFormat);
  return 'https://docs.google.com/forms/d/e/' + FEEDBACK.formId + '/viewform?' + q.join('&');
}

/* Wired LAST in this file, which means any earlier throw would leave these
   links dead. So the markup carries a working href already and this only
   upgrades it -- a broken popup still gets you to a place you can report the
   broken popup. */
function wireFeedback() {
  var r = document.getElementById('report');
  var s = document.getElementById('suggest');
  var note = document.getElementById('fbnote');
  if (r) r.href = feedbackUrl('Bug');
  if (s) s.href = feedbackUrl('Feature request');


  var rate = document.getElementById('rate');
  if (rate) {
    var url = storeReviewUrl();
    if (url) { rate.href = url; rate.hidden = false; }
    else { rate.hidden = true; rate.removeAttribute('href'); }
  }

  // Say where each link actually goes. "Opens a form" is not enough when the
  // form is hosted by a third party, and it stopped being true for all three
  // the moment a store link joined the two report links.
  if (note) {
    var where = (!FEEDBACK.formId || FEEDBACK.formId.indexOf('PASTE_') === 0)
      ? 'GitHub' : 'a Google Form';
    note.textContent = 'The first two open ' + where + ' in a new tab' +
      (rate && !rate.hidden ? ', the third the Chrome Web Store' : '') +
      '. Randsight sends nothing on its own.';
  }
}
wireFeedback();
