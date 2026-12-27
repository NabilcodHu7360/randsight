/* Where the feedback links point.
 *
 * ONE place, deliberately. The in-panel card and the browser-action popup both
 * offer the same three things, and holding the form id in each meant pasting it
 * twice and eventually fixing only one -- a half-working feedback feature that
 * looks fine from whichever side you happen to open.
 *
 * Nothing here submits anything. Every function returns a URL for a link or a
 * window.open; the extension posts nothing, queues nothing, and sends nothing
 * on a timer. That is why a reporting feature needs no new permission: an
 * address you open in a tab needs none, and the person reads the form before
 * sending it.
 *
 * REPORTS GO TO THE FORM, nowhere else. There is no issue-tracker fallback: a
 * player who clicks "Report a problem" should not land somewhere that wants a
 * GitHub account. Until the form id below is filled in, the two report controls
 * are HIDDEN rather than pointed at a second-best destination, the same way the
 * rate control hides when there is no listing to review.
 *
 * TO ENABLE: create it (questions in docs/FEEDBACK-FORM.md), open "Get
 * pre-filled link", fill the Kind / Version / Format fields with anything,
 * submit, and read the four values out of the URL it gives you:
 *
 *   https://docs.google.com/forms/d/e/<FORM_ID>/viewform?usp=pp_url
 *       &entry.<KIND>=Bug&entry.<VERSION>=1.9.0&entry.<FORMAT>=gen9randombattle
 *
 * Paste them below. The controls appear as soon as formId is real.
 */
(function (root) {
  'use strict';

  var CFG = {
    formId: '1FAIpQLSeyRRSYmoq2r4uKXTN0RDQuHpkNOsz7wGqHoP0di9Fu6U2o_w',
    kindField: 'entry.2040223249',    // was Bug in the pre-filled link
    versionField: 'entry.2118686447', // was VERSIONMARKER
    formatField: 'entry.1679279143',  // was FORMATMARKER
    site: 'https://nabilcodhu7360.github.io/randsight/',
    // Optional override. Normally empty: a published extension already knows
    // its own listing id, and a hardcoded one goes stale silently.
    storeId: ''
  };

  function unset(v) { return !v || String(v).indexOf('PASTE_') === 0; }

  function version() {
    try { return (chrome.runtime.getManifest() || {}).version || ''; }
    catch (e) { return ''; }
  }

  /**
   * A link for one report, or '' when the form has not been set up yet.
   *
   * Callers hide the control on ''. There is no second destination on purpose:
   * sending a player who wants to report a bug to a tracker that needs an
   * account is worse than not offering the button.
   *
   * @param kind   'Bug' or 'Feature request' — pre-filled.
   * @param format the battle format, when known. The single most useful thing
   *               for reproducing a set-data bug, and nothing more identifying
   *               than that: no username, no team, no log.
   */
  function reportUrl(kind, format) {
    if (unset(CFG.formId)) return '';
    var ver = version();
    var q = ['usp=pp_url'];
    function add(field, value) {
      if (!unset(field) && value) {
        q.push(encodeURIComponent(field) + '=' + encodeURIComponent(value));
      }
    }
    add(CFG.kindField, kind);
    add(CFG.versionField, ver);
    add(CFG.formatField, format);
    return 'https://docs.google.com/forms/d/e/' + CFG.formId + '/viewform?' + q.join('&');
  }

  /**
   * The listing's reviews page, or '' when there is no listing to review.
   *
   * A published extension's id IS its Web Store id, so this needs no config.
   * An UNPACKED build has an id too — a different one, belonging to no listing —
   * so the id alone cannot be trusted. `update_url` is present in the manifest
   * Chrome returns only for a store-installed extension, which is what tells
   * the two apart. Callers hide the control when this returns ''; a "Rate it"
   * button that 404s is worse than no button.
   */
  function reviewUrl() {
    var mf = {};
    try { mf = chrome.runtime.getManifest() || {}; } catch (e) { mf = {}; }
    var id = CFG.storeId;
    if (!id && mf.update_url) {
      try { id = chrome.runtime.id || ''; } catch (e) { id = ''; }
    }
    if (!id) return '';
    // chromewebstore.google.com, not the old chrome.google.com/webstore, which
    // only still works because it redirects.
    return 'https://chromewebstore.google.com/detail/' + id + '/reviews';
  }

  function shareUrl() { return CFG.site; }

  function usingForm() { return !unset(CFG.formId); }

  root.RSFeedback = {
    config: CFG,
    reportUrl: reportUrl,
    reviewUrl: reviewUrl,
    shareUrl: shareUrl,
    usingForm: usingForm
  };
}(typeof globalThis !== 'undefined' ? globalThis : window));
