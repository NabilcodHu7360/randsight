/*
 * Randsight — content script (isolated world).
 *
 * Glue: takes battle state from the page bridge, pulls the matching randbats
 * set data from the service worker, runs the inference engine, and hands a
 * view model to the renderer. Holds no page references and injects no script.
 */
(function () {
  'use strict';

  var TAG = '__randsight__';
  var E = globalThis.RSEngine;
  var F = globalThis.RSFormats;
  var UI = globalThis.RSUI;

  var settings = { enabled: true, side: 'far', refreshedAt: 0 };
  var latest = { rooms: [], at: 0 };
  var stalled = null;   // the bridge could not read the page this tick
  var setsCache = {};
  // Failures live here, separately, so they can be reported without ever
  // standing in for data. Retried on a short backoff rather than at poll rate.
  var lastFetchError = {};
  var FETCH_RETRY_MS = 4000;              // fileId -> { sets, index, fetchedAt, stale, error }
  var modelCache = {};             // fileId + '|' + speciesKey -> built model
  var pending = {};
  var lastRenderKey = '';
  var engagementReady = false;
  var engagementPrompt = null;
  var engagement = {
    completed: 0, nextAt: 4, countedRooms: [], suppressed: false
  };

  // Joint set tables (src/data/joint-*.json). Loaded lazily per format, since
  // most sessions only ever need one. Until a table arrives — or for a format
  // that has none — predictions come from the marginal model alone.
  var jointState = {};        // file -> 'loading' | 'ready' | 'none'

  // Two small, format-independent tables, both needed before the first render
  // rather than lazily: the cosmetic-forme map (so the damage calc can build
  // Vivillon-Modern) and the display-name map (so the protocol reader, which
  // has no client dex, can show "Volt Switch" instead of "Voltswitch").
  var sideTablesLoaded = false;
  var NAMES = null;
  function ensureCosmetic() {
    if (sideTablesLoaded) return;
    sideTablesLoaded = true;
    if (!chrome.runtime || typeof chrome.runtime.getURL !== 'function') return;
    var grab = function (file) {
      return fetch(chrome.runtime.getURL('src/data/' + file))
        .then(function (r) { if (!r.ok) throw new Error('no ' + file); return r.json(); });
    };
    grab('cosmetic-formes.json').then(function (d) {
      if (globalThis.RSDamage) globalThis.RSDamage.setCosmeticFormes(d && d.formes);
      lastRenderKey = ''; rerender();
    }).catch(function () { /* the calc degrades as it did before */ });
    grab('display-names.json').then(function (d) {
      NAMES = d || null;
      lastRenderKey = ''; rerender();
    }).catch(function () { /* ids stay title-cased */ });
  }

  /* A name the bridge could not resolve arrives title-cased from its id
     ('Voltswitch'). Lower-casing and stripping gets the id back exactly, so
     this is a lookup rather than a guess, and anything absent is left alone. */
  function displayName(kind, name) {
    if (!NAMES || !name) return name;
    var table = NAMES[kind];
    if (!table) return name;
    return table[String(name).toLowerCase().replace(/[^a-z0-9]/g, '')] || name;
  }

  function nameTeam(team) {
    return (team || []).map(function (m) {
      if (!m) return m;
      var c = Object.assign({}, m);
      c.item = displayName('items', c.item);
      c.ability = displayName('abilities', c.ability);
      c.moves = (c.moves || []).map(function (mv) { return displayName('moves', mv); });
      return c;
    });
  }

  function ensureJoint(file) {
    if (jointState[file]) return;
    if (!globalThis.RSJoint || !chrome.runtime || typeof chrome.runtime.getURL !== 'function') {
      jointState[file] = 'none';
      return;
    }
    jointState[file] = 'loading';
    var url = chrome.runtime.getURL('src/data/joint-' + file + '.json');
    fetch(url).then(function (r) {
      if (!r.ok) throw new Error('no table');
      return r.json();
    }).then(function (table) {
      jointState[file] = globalThis.RSJoint.register(file, table) ? 'ready' : 'none';
      lastRenderKey = '';
      rerender();
    }).catch(function () {
      jointState[file] = 'none';       // marginal model only; not an error
    });
  }

  // Descriptions live in the page's Dex, so we ask the bridge for the names
  // currently on screen and cache the answers. `asked` stops us re-requesting
  // names the page has no entry for.
  var descs = { items: {}, abilities: {}, moves: {} };
  var asked = { items: {}, abilities: {}, moves: {} };

  // -------------------------------------------------------------------
  // settings
  // -------------------------------------------------------------------

  chrome.storage.local.get(['rsSettings', 'rsUi', 'rsEngagement'], function (got) {
    if (got.rsSettings) settings = Object.assign(settings, got.rsSettings);
    if (got.rsEngagement) engagement = Object.assign(engagement, got.rsEngagement);
    if (!Array.isArray(engagement.countedRooms)) engagement.countedRooms = [];
    engagementReady = true;
    UI.applyState(got.rsUi || null);
    UI.setVisible(settings.enabled !== false);
    UI.onPersist(function (st) {
      chrome.storage.local.set({ rsUi: st });
      // Some UI state changes what has to be COMPUTED, not just what is drawn —
      // picking a different doubles pairing means a whole new calc. Drop the
      // memo so the next render actually redoes the work.
      lastRenderKey = null;
      rerender();
    });
    loadHistory();
    processCompletedBattles(latest.rooms || []);
    rerender();
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local') return;
    // The popup can reset the panel's saved geometry — apply it live rather
    // than making the user reload the page they're mid-battle on.
    if (changes.rsUi) {
      UI.applyState(changes.rsUi.newValue || {});
      lastRenderKey = '';
      rerender();
    }
    if (!changes.rsSettings) return;
    var next = changes.rsSettings.newValue || {};
    // The popup's "Refresh now" bumps refreshedAt after clearing the service
    // worker's cache; drop our in-page copies so the next render refetches.
    if ((next.refreshedAt || 0) > (settings.refreshedAt || 0)) {
      setsCache = {};
      modelCache = {};
      pending = {};
    }
    settings = Object.assign(settings, next);
    UI.setVisible(settings.enabled !== false);
    lastRenderKey = '';
    rerender();
  });

  // -------------------------------------------------------------------
  // data
  // -------------------------------------------------------------------

  function toId(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }

  function saveEngagement() {
    chrome.storage.local.set({ rsEngagement: engagement });
  }

  /* ---- battle history ---------------------------------------------------
     Kept on this machine, in chrome.storage.local, and never sent anywhere.
     It records the opponent's name, which is why it is capped and why
     PRIVACY.md names it: it is a log of people you played, however ordinary
     that is on a public ladder.

     Not a fourth tab. A tab costs width in the bar on every turn to hold
     something you want once, after the battle -- so it surfaces where the
     result already appears, at the only moment it is interesting. */
  var HISTORY_MAX = 50;
  var history = [];
  var historyReady = false;

  function loadHistory() {
    chrome.storage.local.get('rsHistory', function (got) {
      history = Array.isArray(got && got.rsHistory) ? got.rsHistory : [];
      historyReady = true;
    });
  }
  function saveHistory() {
    chrome.storage.local.set({ rsHistory: history.slice(0, HISTORY_MAX) });
  }

  function replayUrlFor(roomid) {
    var id = String(roomid || '').replace(/^battle-/, '');
    return id ? 'https://replay.pokemonshowdown.com/' + id : '';
  }

  function outcomeOf(room) {
    if (room.tie) return 'tie';
    if (room.forfeit) return room.won ? 'forfeitWon' : 'forfeitLost';
    if (room.won) return 'won';
    if (room.winner) return 'lost';
    return 'unknown';
  }

  function recordBattle(room) {
    if (!historyReady || !room.roomid) return;
    if (history.some(function (h) { return h.id === room.roomid; })) return;

    var mineName = (room.near && room.near.name) || '';
    var foeName = (room.far && room.far.name) || '';
    var alive = function (side) {
      var list = (side && side.pokemon) || [];
      var down = list.filter(function (x) { return x.fainted; }).length;
      // What is left of six. Their unrevealed Pokemon are alive by definition:
      // nothing has happened to them.
      return Math.max(0, ((side && side.totalPokemon) || 6) - down);
    };
    var r = room.ratings || {};
    history.unshift({
      id: room.roomid,
      at: Date.now(),
      format: lastFormatSeen || room.tier || '',
      me: mineName,
      opponent: foeName,
      result: outcomeOf(room),
      turns: room.turn > 0 ? room.turn : 0,
      // Margin as Pokemon left on each side -- "6-2" says more about how a
      // battle went than the result alone.
      left: [alive(room.near), alive(room.far)],
      myRating: (mineName && r[mineName]) || null,
      theirRating: (foeName && r[foeName]) || null,
      replay: replayUrlFor(room.roomid)
    });
    if (history.length > HISTORY_MAX) history.length = HISTORY_MAX;
    saveHistory();
  }

  // Ask rarely, only after battles this user played. At the fourth completed
  // match we prefer to wait for a win; after two more matches a neutral prompt
  // is allowed so the request does not disappear forever after a losing run.
  function processCompletedBattles(rooms) {
    if (!engagementReady || engagement.suppressed) return;
    var changed = false;
    (rooms || []).forEach(function (room) {
      if (!room || !room.ended || room.isReplay) return;
      if (!room.myTeam || !room.myTeam.length || !room.roomid) return;
      // Recorded on BOTH readers: a player whose client reader failed still
      // played the battle. The engagement counter below stays client-only,
      // because that is about asking at a good moment, not about the log.
      recordBattle(room);
      if (room.source !== 'client') return;
      if (engagement.countedRooms.indexOf(room.roomid) !== -1) return;
      engagement.countedRooms.push(room.roomid);
      if (engagement.countedRooms.length > 24) engagement.countedRooms.shift();
      engagement.completed++;
      changed = true;

      var due = engagement.completed >= engagement.nextAt;
      var overdue = engagement.completed >= engagement.nextAt + 2;
      if (!engagementPrompt && due && (room.won || overdue)) {
        engagementPrompt = { won: !!room.won };
        engagement.nextAt = engagement.completed + 4;
      }
    });
    if (changed) saveEngagement();
  }

  var lastFormatSeen = '';

  function engagementAction(action) {
    engagementPrompt = null;
    if (action === 'never' || action === 'rate' || action === 'recommend') {
      engagement.suppressed = true;
    }
    saveEngagement();
    lastRenderKey = '';
    rerender();

    /* All three URLs come from src/feedback.js, which the popup uses too, so
       the form id is pasted once rather than in two places that drift. */
    var F = globalThis.RSFeedback;
    if (!F) return;
    var fmt = lastFormatSeen || '';

    if (action === 'rate') {
      // Was chrome.google.com/webstore/detail/<id>/reviews -- the old domain,
      // still reachable only because it redirects. And the id alone is not
      // enough: an unpacked build has one too, belonging to no listing, so
      // this used to open a 404 for anyone running a dev copy. reviewUrl()
      // returns '' in that case and the button is not offered at all.
      var rev = F.reviewUrl();
      if (rev) window.open(rev, '_blank', 'noopener');
    } else if (action === 'feature') {
      window.open(F.reportUrl('Feature request', fmt), '_blank', 'noopener');
    } else if (action === 'report') {
      window.open(F.reportUrl('Bug', fmt), '_blank', 'noopener');
    } else if (action === 'recommend') {
      var share = {
        title: 'Randsight',
        text: 'Try Randsight for live Random Battle set predictions on Pokemon Showdown.',
        url: F.shareUrl()
      };
      if (navigator.share) navigator.share(share).catch(function () {});
      else window.open(share.url, '_blank', 'noopener');
    }
  }

  function renderView(view) {
    if (engagementPrompt && !engagement.suppressed) {
      // Each control is offered only when it has somewhere real to go: the
      // form for the two report choices, a store listing for the rating. No
      // fallbacks — a player who clicks "Report a problem" should not land on
      // something that wants an account.
      var FB = globalThis.RSFeedback;
      view.engagement = {
        won: engagementPrompt.won,
        canRate: !!(FB && FB.reviewUrl()),
        canReport: !!(FB && FB.reportUrl('Bug', '')),
        onAction: engagementAction
      };
    }
    UI.render(view);
  }

  function indexSets(sets) {
    var idx = {};
    Object.keys(sets).forEach(function (k) { idx[toId(k)] = k; });
    return idx;
  }

  function requestSets(format) {
    var info = F.resolve(format);
    if (!info.ok) return null;
    var file = info.file;
    if (setsCache[file]) return setsCache[file];
    if (pending[file]) return null;
    // A failure must not be cached. The service worker is torn down whenever
    // Chrome feels like it, so "the message port closed" is a routine, entirely
    // recoverable event — caching it left the panel dead until the extension
    // was reloaded. Back off instead, and let the next tick try again.
    if (lastFetchError[file] && Date.now() - lastFetchError[file].at < FETCH_RETRY_MS) return null;
    pending[file] = true;
    chrome.runtime.sendMessage({ __rs: true, type: 'getSets', format: format }, function (res) {
      delete pending[file];
      if (chrome.runtime.lastError || !res) {
        lastFetchError[file] = {
          at: Date.now(),
          error: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'no response'
        };
      } else if (!res.ok) {
        lastFetchError[file] = { at: Date.now(), error: res.error };
      } else {
        delete lastFetchError[file];
        setsCache[file] = {
          sets: res.sets, index: indexSets(res.sets),
          formes: F.formeIndex(Object.keys(res.sets)),
          formeGroups: F.formeGroups(Object.keys(res.sets)), fetchedAt: res.fetchedAt,
          stale: res.stale, error: res.error, species: res.species
        };
      }
      lastRenderKey = '';
      rerender();
    });
    return null;
  }

  /** exact forme -> id match -> base forme -> latent forme */
  function lookupSpecies(bundle, species) {
    if (!bundle || !bundle.sets) return null;
    if (bundle.sets[species]) return { key: species, entry: bundle.sets[species] };
    var id = toId(species);
    if (bundle.index[id]) return { key: bundle.index[id], entry: bundle.sets[bundle.index[id]] };
    var base = String(species).split('-')[0];
    var bid = toId(base);
    if (bundle.index[bid]) return { key: bundle.index[bid], entry: bundle.sets[bundle.index[bid]] };
    // The other direction: the field shows a base name the file only has as a
    // forme (Greninja -> Greninja-Bond). See RSFormats.formeIndex.
    var latent = bundle.formes && bundle.formes[id];
    if (latent && bundle.sets[latent]) return { key: latent, entry: bundle.sets[latent] };
    return null;
  }

  function getModel(file, key, entry) {
    var ck = file + '|' + key;
    if (!modelCache[ck]) modelCache[ck] = E.buildSpecies(entry);
    return modelCache[ck];
  }

  // -------------------------------------------------------------------
  // view model
  // -------------------------------------------------------------------

  /** Attach cached descriptions and note anything we still need to ask for. */
  function decorate(kind, arr, wanted) {
    (arr || []).forEach(function (row) {
      var have = descs[kind][row.name];
      if (have) { row.info = have; return; }
      if (!asked[kind][row.name]) { asked[kind][row.name] = true; wanted[kind].push(row.name); }
    });
  }

  function requestDescs(wanted) {
    if (!wanted.items.length && !wanted.abilities.length && !wanted.moves.length) return;
    window.postMessage({ __rs: TAG, type: 'describe', payload: wanted }, window.location.origin);
  }

  // Items that lock the holder into the move it just used.
  var CHOICE = ['Choice Band', 'Choice Specs', 'Choice Scarf'];

  /** Null rather than NaN when either side of the ratio is missing. */
  function hpPercent(hp, maxhp) {
    if (typeof hp !== 'number' || typeof maxhp !== 'number') return null;
    if (!isFinite(hp) || !isFinite(maxhp) || maxhp <= 0) return null;
    return Math.max(0, Math.min(100, Math.round((hp / maxhp) * 100)));
  }

  function spriteUrl(species) {
    return 'https://play.pokemonshowdown.com/sprites/gen5/' +
      String(species).toLowerCase().replace(/[^a-z0-9-]+/g, '') + '.png';
  }

  function buildMonVM(bundle, file, gen, p, side) {
    var found = lookupSpecies(bundle, p.species);
    var vm = {
      key: p.ident || p.species,
      species: p.species,
      level: p.level || (found ? found.entry.level : 0),
      active: !!p.active,
      fainted: !!p.fainted,
      status: p.fainted ? 'fnt' : (p.status || ''),
      tera: p.terastallized || '',
      icon: p.icon || '',
      spriteUrl: spriteUrl(p.species),
      hpPct: hpPercent(p.hp, p.maxhp),
      slotsKnown: (p.moves || []).length,
      slotsTotal: 4,
      moves: [], roles: [], items: [], abilities: [], teraTypes: [], notes: []
    };

    if (!found) {
      // Distinguish "this format genuinely has nothing for that species" from
      // "the format has several formes and the field does not say which one
      // this is". The second used to report the first, which reads as a gap in
      // the data rather than as the honest uncertainty it actually is.
      var torn = bundle.formeGroups && bundle.formeGroups[toId(p.species)];
      if (torn && torn.length) {
        vm.unsupported = p.species + ' could be ' + torn.join(' or ') +
          ' here, and nothing revealed yet says which. Sets differ between them.';
      } else {
        vm.unsupported = 'No set data for ' + p.species + ' in this format.';
      }
      // Degrade, do not give up. What the battle has actually SHOWN does not
      // depend on the set tables, and it is stronger evidence than anything the
      // model outputs: a revealed move is a fact, not an estimate. This path
      // used to return `moves: []`, which did more than blank the card --
      // advice.js reads vm.moves, so the Pokemon silently dropped out of the
      // Damage and Switch analysis entirely and stopped counting as a threat.
      vm.observedOnly = true;
      vm.moves = (p.moves || []).map(function (name) {
        return { name: name, prob: 1, revealed: true };
      });
      if (p.item && !p.itemLost) vm.items = [{ name: p.item, prob: 1, revealed: true }];
      if (p.ability) vm.abilities = [{ name: p.ability, prob: 1, revealed: true }];
      if (p.terastallized) vm.teraTypes = [{ name: p.terastallized, prob: 1, revealed: true }];
      return vm;
    }

    var obs = {
      moves: p.moves || [],
      item: p.itemLost ? null : (p.item || null),
      ability: p.ability || null,
      teraType: p.terastallized || null
    };

    // The marginal model is always computed: it's the prior the joint estimate
    // is shrunk toward, and the fallback when the table doesn't cover this
    // species or its published sets have changed since the table was built.
    var model = getModel(file, found.key, found.entry);
    var pred = E.predict(model, obs);

    var J = globalThis.RSJoint;
    if (J && J.has(file)) {
      var joint = J.predict(file, p.species, obs, found.entry);
      if (joint) pred = J.blend(joint, pred);
    }
    vm.modelSource = pred.source || 'marginal';

    vm.level = p.level || pred.level;
    vm.slotsTotal = pred.slotsTotal;
    vm.slotsKnown = pred.slotsKnown;
    vm.roles = pred.roles;
    vm.rolesTotal = pred.rolesTotal || pred.roles.length;
    vm.moves = pred.moves;
    vm.items = pred.items;
    vm.abilities = pred.abilities;
    vm.teraTypes = pred.teraTypes;
    vm.notes = pred.notes.slice();

    /* A knocked-off or consumed item is not an UNKNOWN item.
       obs.item was set to null, which the engine reads as "we have not seen
       it" and answers with the full prior -- so after Knock Off removed the
       Heavy-Duty Boots, Damage went on weighing Boots, Leftovers and the rest
       as live possibilities for a Pokemon holding nothing. The Sets card said
       it had been removed in the same breath.

       An empty list is the right shape: posteriorVariants() turns it into a
       single no-item variant, which is the certainty we actually have. */
    if (p.itemLost) {
      vm.items = [];
      if (p.item) vm.notes.push(p.item + ' already used or removed.');
    }

    // ---- evidence the battle gives away that the set data cannot ----------
    // A side may Terastallize once. Once it has, every OTHER Pokemon on that
    // side has a Tera type it will never get to use, so showing a distribution
    // for it is noise dressed up as information.
    if (side && side.teraUsed && !p.terastallized &&
        String(side.teraUsedBy || '') !== String(p.species)) {
      vm.teraSpent = side.teraUsedBy || '';
      vm.teraTypes = [];
    }

    // Choice lock. We never see their item directly, so this is stated as the
    // conditional it is: locked INTO that move IF the item is a Choice item.
    if (p.lastMove && (p.movesSinceSwitch || 0) >= 1) {
      var choiceProb = 0;
      (vm.items || []).forEach(function (it) {
        if (CHOICE.indexOf(it.name) !== -1) choiceProb += (it.revealed ? 1 : it.prob);
      });
      if (choiceProb >= 0.05) {
        vm.lock = { move: p.lastMove, prob: Math.min(choiceProb, 1) };
      }
    }

    // PP. Counts come off the wire; the maximum arrives with the description,
    // so buildCards() finishes this once descriptions are attached.
    var uses = p.moveUses || {};
    vm.moves.forEach(function (m) {
      if (uses[m.name]) m.uses = uses[m.name];
    });

    if (gen >= 3 && p.baseSpe) {
      var base = E.speedStat(p.baseSpe, vm.level, pred.evs, pred.ivs);
      if (base) {
        var scarf = (pred.items.find(function (i) { return i.name === 'Choice Scarf'; }) || null);
        vm.speed = {
          base: base,
          scarf: scarf ? Math.floor(base * 1.5) : null,
          scarfProb: scarf ? scarf.prob : 0
        };
      }
    }

    var evParts = [];
    if (pred.evs) Object.keys(pred.evs).forEach(function (k) { evParts.push(pred.evs[k] + ' ' + k.toUpperCase() + ' EV'); });
    if (pred.ivs) Object.keys(pred.ivs).forEach(function (k) { evParts.push(pred.ivs[k] + ' ' + k.toUpperCase() + ' IV'); });
    if (evParts.length) vm.evNote = evParts.join(' · ');

    return vm;
  }

  function chooseRoom(rooms) {
    if (!rooms.length) return null;
    var focused = rooms.filter(function (r) { return r.focused; });
    var pool = focused.length ? focused : rooms;
    // Prefer client-sourced state over the protocol fallback, then live over ended.
    pool = pool.slice().sort(function (a, b) {
      if ((a.source === 'client') !== (b.source === 'client')) return a.source === 'client' ? -1 : 1;
      if (a.ended !== b.ended) return a.ended ? 1 : -1;
      return (b.turn || 0) - (a.turn || 0);
    });
    return pool[0];
  }

  function ago(ts) {
    if (!ts) return '';
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + 'm ago';
    return Math.round(m / 60) + 'h ago';
  }

  // -------------------------------------------------------------------
  // render
  //
  // rerender() is deliberately a short pipeline of named steps:
  //   pick a room -> resolve the format -> get the set data -> pick the sides
  //   -> build a card per Pokemon -> add the damage matchup -> hand to the UI.
  // Each step that can't continue returns a "notice" view explaining why.
  // -------------------------------------------------------------------

  /** A whole-panel message: no battle, unsupported format, data still loading. */
  function notice(subtitle, title, bodyText) {
    return {
      subtitle: subtitle || '', mons: [], damage: null,
      emptyTitle: title, emptyBody: bodyText,
      footLeft: 'randsight', footRight: ''
    };
  }

  /**
   * Which sides count as "them"? Multi and Free-For-All have four sides, so the
   * opponent can be up to three separate players. Anything that isn't ours or
   * our ally's is a foe.
   */
  function pickSides(room, wantNear) {
    var all = room.sides && room.sides.length ? room.sides : null;
    var chosen = all
      ? all.filter(function (s) { return wantNear ? s.isNear : !s.isNear; })
      : [];
    if (!chosen.length) chosen = [wantNear ? room.near : room.far].filter(Boolean);
    return chosen;
  }

  /** One card per Pokemon on the chosen sides, active first and fainted last. */
  function buildCards(sides, bundle, file, gen) {
    var multiSide = sides.length > 1;
    var cards = [];

    sides.forEach(function (side) {
      (side.pokemon || []).forEach(function (p) {
        var vm = buildMonVM(bundle, file, gen, p, side);
        vm.key = (side.id || '') + '|' + vm.key;
        if (multiSide) vm.owner = side.name || side.id || '';
        vm.raw = p;                        // kept for the damage calculation
        cards.push(vm);
      });
    });

    var wanted = { items: [], abilities: [], moves: [] };
    cards.forEach(function (vm) {
      decorate('moves', vm.moves, wanted);
      decorate('items', vm.items, wanted);
      decorate('abilities', vm.abilities, wanted);
    });
    requestDescs(wanted);

    // Max PP only exists once the description has landed. A move used as many
    // times as it has PP cannot be used again — a hard fact, not a probability.
    cards.forEach(function (vm) {
      (vm.moves || []).forEach(function (m) {
        if (!m.uses || !m.info || !m.info.pp) return;
        if (m.uses >= m.info.pp) m.spent = true;
        else if (m.info.pp - m.uses <= 2) m.ppLeft = m.info.pp - m.uses;
      });
    });

    cards.sort(function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      if (a.fainted !== b.fainted) return a.fainted ? 1 : -1;
      return 0;
    });
    return cards;
  }

  /**
   * Every opposing Pokemon on the field, not just the leftmost. In doubles this
   * is two, and the panel used to analyse slot 0 without saying so.
   */
  function foeActivesOf(cards) {
    return cards.filter(function (m) { return m.active && !m.fainted; });
  }

  function foeActiveOf(cards) {
    return foeActivesOf(cards)[0] || null;
  }

  /* Foes were always filtered by `active && !fainted`; our own side never was.
     Between a faint and the replacement being sent in -- a real window, with a
     |request| in it asking the player to choose -- the Damage tab went on
     computing "Enamorus-Therian vs Carbink" against a Pokemon that was already
     dead, and the comparison did the same. */
  function myActivesOf(room) {
    // An EMPTY myActives is an answer, not a missing one: it is what "your
    // last Pokemon just fainted" looks like. Falling through to the singular
    // myActive on empty put the dead one straight back on screen, which is how
    // the Damage tab went on reading "Enamorus-Therian vs Carbink" after
    // Carbink had fainted -- with the array beside it correctly empty.
    var list = Array.isArray(room.myActives) ? room.myActives
      : (room.myActive ? [room.myActive] : []);
    return nameTeam(list.filter(function (p) { return p && !p.fainted; }));
  }

  /** Did we have an active that has just fainted, with nothing sent in yet? */
  function awaitingReplacement(room) {
    // myTeam is the one list that carries both flags and is refreshed with the
    // live protocol state. myActive is a stale singular snapshot and was the
    // source of the original bug, so it is not consulted here at all.
    var team = room.myTeam || [];
    var slots = team.filter(function (p) { return p && p.active; });
    if (!slots.length) return '';
    var dead = slots.filter(function (p) { return p.fainted; });
    if (!dead.length || dead.length < slots.length) return '';
    return dead[0].species || 'Your Pokemon';
  }

  /**
   * The matchup grid. Singles has one cell; doubles has up to four, and which
   * one is on screen is the user's choice, never an unstated default.
   */
  function buildDamage(room, cards, gen, pick) {
    if (!globalThis.RSDamage || !globalThis.RSDamage.ready()) {
      return { available: false, reason: 'Damage library did not load.' };
    }
    var foes = foeActivesOf(cards);
    var mine = myActivesOf(room);
    if (!mine.length) {
      var downed = awaitingReplacement(room);
      return {
        available: false,
        reason: downed
          ? downed + ' fainted. Send one in and the matchup comes back \u2014 ' +
            'the Switch tab ranks who survives.'
          : 'Waiting for your active Pokemon.'
      };
    }
    if (!foes.length) {
      var theirs = (cards || []).filter(function (c) { return c.active && c.fainted; })[0];
      var left = 6 - (cards || []).filter(function (c) { return c.fainted; }).length;
      return {
        available: false,
        reason: theirs
          ? theirs.species + ' fainted. The next one is coming in' +
            (left > 0 ? ' \u2014 they have ' + left + ' left.' : '.')
          : 'Waiting for an opposing Pokemon to switch in.'
      };
    }

    // Every pairing that is actually on the field, so the UI can offer them.
    var pairs = [];
    mine.forEach(function (me, mi) {
      foes.forEach(function (foe, fi) {
        pairs.push({ mineIdx: mi, foeIdx: fi, mine: me.species, foe: foe.species });
      });
    });
    var at = 0;
    for (var i = 0; i < pairs.length; i++) {
      if (pairs[i].mineIdx + ':' + pairs[i].foeIdx === pick) { at = i; break; }
    }
    var sel = pairs[at];

    var out = globalThis.RSDamage.matchup({
      gen: gen,
      gameType: room.gameType,
      field: room.field,
      mine: mine[sel.mineIdx],
      foeVM: foes[sel.foeIdx],
      foeRaw: foes[sel.foeIdx].raw
    });
    if (out) {
      out.pairs = pairs;
      out.pairKey = sel.mineIdx + ':' + sel.foeIdx;
      out.multi = pairs.length > 1;
    }
    return out;
  }

  function headerText(sides, room, wantNear) {
    var revealed = sides.reduce(function (a, s) { return a + (s.revealed || 0); }, 0);
    var total = sides.reduce(function (a, s) { return a + (s.totalPokemon || 6); }, 0);
    var names = sides.map(function (s) { return s.name; }).filter(Boolean);
    var who = names.length ? names.join(' + ') : (wantNear ? 'your team' : 'opponent');
    return who + ' \u00b7 ' + revealed + '/' + total + ' seen' +
      (room.turn > 0 ? ' \u00b7 turn ' + room.turn : '');
  }

  function footerText(bundle, info) {
    var right = (bundle.stale ? 'cached ' : 'data ') + ago(bundle.fetchedAt);
    return info.exact ? right : 'approx sets \u00b7 ' + right;
  }

  function rerender() {
    try { rerenderInner(); }
    catch (e) {
      // Never leave a half-drawn panel presenting itself as current.
      lastRenderKey = '';
      try {
        renderView(notice('', 'Something went wrong',
          'The panel stopped updating: ' + String((e && e.message) || e) +
          '. Reload the page to restart it.'));
      } catch (e2) { /* the UI itself is gone; nothing left to do */ }
      if (typeof console !== 'undefined') console.error('[randsight]', e);
    }
  }

  function rerenderInner() {
    if (settings.enabled === false) return;

    var room = chooseRoom(latest.rooms || []);
    if (!room) {
      return renderView(notice('', 'No battle open',
        'Join or spectate a Random Battle and the opposing team shows up here.'));
    }

    var info = F.resolve(room.roomid || room.tier, { gen: room.gen });
    // Remembered for the feedback links: the format is what makes a set-data
    // bug reproducible, and it is the only thing they carry beyond the
    // version. Last one seen, never a history.
    lastFormatSeen = info.file || lastFormatSeen;
    if (!info.ok) {
      return renderView(notice(room.tier || room.roomid, 'Unsupported format',
        (info.id || room.roomid) + ' has no published randbats set data.'));
    }

    if (stalled) {
      return renderView(notice(info.id, 'Lost track of the battle',
        'The page\u2019s battle data could not be read, so these numbers would be out of date. ' +
        'Reload the page to reconnect.'));
    }

    var bundle = requestSets(info.file);
    if (!bundle) {
      var failed = lastFetchError[info.file];
      if (failed) {
        return renderView(notice(info.id, 'Could not load set data',
          String(failed.error || 'unknown error') + ' \u2014 retrying.'));
      }
      return renderView(notice(info.id, 'Loading set data\u2026',
        'Fetching ' + info.file + ' from pkmn/randbats.'));
    }

    ensureJoint(info.file);
    ensureCosmetic();

    var wantNear = settings.side === 'near';
    var sides = pickSides(room, wantNear);
    var gen = room.gen || F.generation(info.file);
    var cards = buildCards(sides, bundle, info.file, gen);
    var uiState = (UI.getState && UI.getState()) || {};
    var damage = buildDamage(room, cards, gen, uiState.pair);

    // Tactical views: who moves first, and who to bring in.
    var A = globalThis.RSAdvice;
    var foes = foeActivesOf(cards);
    var mine = myActivesOf(room);
    var speedInfo = null, switchInfo = null;
    /* Switch is at its most useful in the one state that used to blank it: your
       active has fainted and the game is asking you to send something in. The
       whole tab hung off `mine.length`, so the ranking of who survives
       disappeared exactly when it was the only question on screen. It needs the
       team and their actives, not ours. */
    var myTeamNamed = nameTeam(room.myTeam || []);
    if (A && foes.length && myTeamNamed.length) {
      // The speed line belongs to the pairing the Damage tab is showing.
      var pairIdx = damage && damage.pairKey ? damage.pairKey.split(':') : ['0', '0'];
      var speedMine = mine[+pairIdx[0]] || mine[0];
      var speedFoe = foes[+pairIdx[1]] || foes[0];
      if (speedMine) speedInfo = A.speed({
        gen: gen, mine: speedMine, foeVM: speedFoe,
        foeRaw: speedFoe.raw, field: room.field
      });
      // Switching is a decision against the whole opposing field, so every
      // active threat counts — in doubles, being safe from one of them is not
      // being safe.
      switchInfo = A.switches({
        gen: gen, gameType: room.gameType, field: room.field,
        team: myTeamNamed,
        foes: foes.map(function (f) { return { vm: f, raw: f.raw }; }),
        foeVM: foes[0], foeRaw: foes[0].raw,
        damage: globalThis.RSDamage, speed: speedInfo
      });
    }

    // ---- the matchup, side by side ---------------------------------
    // PS Helper shows every base stat and every ability a species can have.
    // Randsight can do better on the second half: it knows the posterior, so
    // each ability carries how likely it is rather than being an undifferentiated
    // list. Computed stats rather than base ones, because Random Battles level-
    // balance -- a base-108 attacker at L77 and a base-80 one at L88 compare
    // very differently from their base rows.
    /* Built even with nobody opposite. When their active faints there is a
       real gap before the replacement arrives, and both tabs used to go blank
       through it -- at the exact moment you are deciding what to do next. Your
       own side is still worth showing: stats, item, ability, and the team. */
    var compare = null;
    compareBlock: if (globalThis.RSDamage && globalThis.RSDamage.ready()) {
      /* Which two are being compared is the user's choice, not slot A against
         slot A. Taking mine[0] vs foes[0] was fine in singles by accident and
         wrong in doubles by default: four actives, one pairing shown, nothing
         on screen saying which.

         Two rows, one per side, rather than a grid of pairings or two designs:
         singles is then the same control with one obvious pick on each side,
         and the rows reach the BENCH as well, so "can my Blissey come in on
         that" is answerable before it ever steps out. The Damage tab keeps its
         own actives-only pairing, because "if they attack" only has meaning
         between two Pokemon that are actually on the field. */
      var myTeamAll = nameTeam(room.myTeam || []);
      if (!myTeamAll.length) myTeamAll = mine;
      var theirAll = cards.slice();
      if (!myTeamAll.length) break compareBlock;

      var pIdx = (damage && damage.pairKey ? damage.pairKey.split(':') : ['0', '0']);
      var defN = (mine[+pIdx[0]] || mine[0] || null);
      var defF = (foes[+pIdx[1]] || foes[0] || null);
      /* Your active just fainted and you owe the game a replacement. Rather
         than compare nothing -- or worse, go on comparing the corpse -- default
         to the one the Switch tab is recommending, so the panel already shows
         the matchup you are about to choose. The picker still moves off it. */
      if (!defN) {
        var rec = (switchInfo && switchInfo.rows || []).filter(function (r) {
          return !r.fainted && r.survives;
        })[0] || (switchInfo && switchInfo.rows || []).filter(function (r) {
          return !r.fainted;
        })[0];
        var byName = rec && myTeamAll.filter(function (p) {
          return p.species === rec.species;
        })[0];
        defN = byName || myTeamAll.filter(function (p) { return !p.fainted; })[0] || null;
      }
      if (!defN) break compareBlock;
      var kOf = function (p) { return String(p.ident || p.key || p.species || ''); };

      function resolve(list, picked, fallback) {
        var want = String(picked || '');
        for (var i = 0; i < list.length; i++) {
          if (kOf(list[i]) === want && !list[i].fainted) return list[i];
        }
        for (var j = 0; j < list.length; j++) {
          if (kOf(list[j]) === kOf(fallback)) return list[j];
        }
        return fallback;
      }
      var myA = resolve(myTeamAll, uiState.cmpN, defN);
      // May be null: nobody is out opposite while they pick a replacement.
      var foeA = defF ? resolve(theirAll, uiState.cmpF, defF)
        : (theirAll.filter(function (c) { return !c.fainted; })[0] || null);

      function rosterOf(list, chosen, isMine) {
        return list.slice(0, isMine ? 6 : 6).map(function (p) {
          return {
            key: kOf(p),
            species: p.species || '?',
            level: p.level || 0,
            active: !!p.active,
            fainted: !!p.fainted,
            icon: p.icon || '',
            spriteUrl: p.spriteUrl || ('https://play.pokemonshowdown.com/sprites/gen5/' +
              String(p.species || '').toLowerCase().replace(/[^a-z0-9-]+/g, '') + '.png'),
            on: kOf(p) === kOf(chosen)
          };
        });
      }
      var wantC = { items: [], abilities: [], moves: [] };
      var myItem = myA.item ? [{ name: myA.item, prob: 1, revealed: true }] : [];
      var myAbil = myA.ability ? [{ name: myA.ability, prob: 1, revealed: true }] : [];
      // Your own set was never decorated: the panel only ever asked the page
      // what the OPPONENT's item and ability do.
      decorate('items', myItem, wantC);
      decorate('abilities', myAbil, wantC);
      requestDescs(wantC);

      /* What a Pokemon IS right now, which is not always what the dex says.
         Three things can move it, in this order of authority:
           - Terastallizing replaces the type line outright.
           - Protean, Libero, Soak and Forest's Curse rewrite it; the reader
             now carries the result as `types`.
           - Transform/Imposter swaps the whole species. Ditto keeps its own
             level and HP and takes everything else, so the stats have to be
             built from the copied species or Ditto reads as base 48s -- a
             free win against what is really a mirror of your own active.
         Resolved in one place so your side and theirs cannot drift apart,
         which is how your own tera came to be ignored while theirs was not. */
      function effective(p) {
        var raw = p.raw || p;
        var tera = raw.terastallized || p.terastallized || '';
        var asSpecies = raw.transformed || p.transformed || p.species;
        var types = tera ? [tera]
          : (raw.types && raw.types.length ? raw.types.slice()
            : globalThis.RSDamage.typesOf(gen, asSpecies));
        return {
          species: p.species,
          // Name the copy for what it is: "Ditto" alone, over Flygon's stats,
          // is the confusing half of the truth.
          shown: (raw.transformed || p.transformed)
            ? p.species + ' as ' + (raw.transformed || p.transformed)
            : p.species,
          asSpecies: asSpecies,
          level: p.level,
          types: types,
          tera: tera,
          transformed: (raw.transformed || p.transformed) || ''
        };
      }

      var meE = effective(myA), themE = foeA ? effective(foeA) : null;

      compare = {
        mine: {
          species: meE.shown, level: meE.level,
          stats: globalThis.RSDamage.statsOf(gen, meE.asSpecies, meE.level,
            meE.transformed ? null : myA.stats, myA.maxhp,
            (myA.raw && myA.raw.boosts) || myA.boosts),
          types: meE.types, tera: meE.tera, transformed: meE.transformed,
          items: myItem, abilities: myAbil
        },
        theirs: themE ? {
          species: themE.shown, level: themE.level,
          stats: globalThis.RSDamage.statsOf(gen, themE.asSpecies, themE.level, null,
            themE.transformed ? foeA.maxhp : null,
            (foeA.raw && foeA.raw.boosts) || foeA.boosts),
          types: themE.types, tera: themE.tera, transformed: themE.transformed,
          items: foeA.items || [], abilities: foeA.abilities || [],
          // Not on the field: shown for reference, not as a live matchup.
          offField: !foeA.active
        } : null,
        speed: speedInfo,
        /* What each side is weak to, as the matchup stands. Not a type chart:
           an 18x18 grid is reference data you go and consult, and the panel
           already knows which two Pokemon are in front of you. Tera is
           respected, so a terastallized target shows its NEW weaknesses. */
        effect: {
          mine: globalThis.RSDamage.defensiveProfile(gen, meE.asSpecies, meE.tera),
          theirs: themE
            ? globalThis.RSDamage.defensiveProfile(gen, themE.asSpecies, themE.tera)
            : null
        },
        /* The Speed row cannot be a raw stat. advice.js already resolves speed
           properly -- Choice Scarf, Tailwind, paralysis, Trick Room -- and the
           raw number disagreed with it inside the same panel: 226 vs 174 in the
           stat row, 226 vs 261 in the verdict, with the Scarf REVEALED. The row
           painted my number green as the winner while the engine said I lose.

           Only valid when the two being compared are the two on the field: pick
           a bench Pokemon and the speed analysis still belongs to the active
           pair, so it is withheld rather than misapplied. */
        speedAdj: (speedInfo && myA.active && foeA && foeA.active) ? {
          mine: speedInfo.you.value,
          theirs: speedInfo.them.value,
          scarfValue: speedInfo.them.scarfValue,
          scarfProb: speedInfo.them.scarfProb,
          scarfKnown: speedInfo.them.scarfKnown,
          trickRoom: speedInfo.trickRoom,
          mineParts: speedInfo.you.parts || [],
          theirParts: speedInfo.them.parts || []
        } : null,
        roster: {
          mine: rosterOf(myTeamAll, myA, true),
          theirs: rosterOf(theirAll, foeA || {}, false),
          // Doubles is the case the picker exists for, but it earns its place
          // in singles too by reaching the bench.
          doubles: room.gameType === 'doubles'
        }
      };
    }

    var sub = headerText(sides, room, wantNear);
    var footRight = footerText(bundle, info);

    // Skip the DOM work when nothing observable changed — the bridge polls
    // twice a second and most ticks are identical.
    var key = JSON.stringify([room.roomid, settings.side, cards, sub, footRight, damage, speedInfo, switchInfo, compare, engagementPrompt, room.ended, room.winner]);
    if (key === lastRenderKey) return;
    lastRenderKey = key;

    renderView({
      subtitle: sub,
      subtitleFull: sub + ' \u00b7 ' + info.id,
      // A finished battle is not a battle that has not started. Both ended up
      // on the same "waiting for..." screen, which told the reader to expect
      // something that was never going to arrive.
      ended: !!room.ended,
      // Which side is between Pokemon. "No team data yet" was shown while the
      // full team sat in memory -- the team was never the missing piece.
      lull: (function () {
        var mineDown = awaitingReplacement(room);
        if (mineDown) return { side: 'mine', species: mineDown };
        var t = (cards || []).filter(function (c) { return c.active && c.fainted; })[0];
        if (t && !foes.length) return { side: 'theirs', species: t.species };
        return null;
      }()),
      winner: room.winner || '',
      // An explicit fact now. Inferring it from "ended with nobody named" was
      // wrong three ways: a loss, a forfeit and a disconnect all look like that.
      tied: !!room.tie,
      won: !!room.won,
      forfeit: !!room.forfeit,
      // A stable seed so the sign-off is picked once per battle and does not
      // reshuffle itself on every re-render.
      resultSeed: String(room.roomid || ''),
      history: room.ended ? {
        match: history.filter(function (h) { return h.id === room.roomid; })[0] || null,
        past: history.filter(function (h) { return h.id !== room.roomid; }).slice(0, 6)
      } : null,
      mons: cards,
      damage: damage,
      speed: speedInfo,
      switches: switchInfo,
      compare: compare,
      // The footer answers one question: can I trust what is above? So it
      // names the format, then ONLY the things that are degraded. "joint" was
      // printed on every healthy panel, which is the state that needs no
      // words -- and it named an internal model rather than anything a player
      // could act on. Its absence is what matters, and that now says so.
      footLeft: info.file,
      footFlags: [].concat(
        jointState[info.file] === 'ready' ? [] : [{ t: 'approx sets', why: 'No joint table for this format: predictions come from the weaker marginal model.' }],
        room.source === 'protocol' ? [{ t: 'reading the battle log', why: 'The client reader is unavailable, so the panel is parsing the battle stream instead.' }] : []
      ),
      footRight: footRight
    });
  }

  // -------------------------------------------------------------------
  // bridge
  // -------------------------------------------------------------------

  window.addEventListener('message', function (ev) {
    if (ev.source !== window) return;
    var d = ev.data;
    if (!d || d.__rs !== TAG) return;
    if (d.type === 'battles') {
      latest = { rooms: d.payload || [], at: Date.now() };
      processCompletedBattles(latest.rooms);
      stalled = null;
      rerender();
      return;
    }
    if (d.type === 'stalled') {
      // The page's own objects threw while being read. The panel must stop
      // presenting stale numbers as if they were current.
      stalled = d.payload || { at: Date.now() };
      lastRenderKey = '';
      rerender();
      return;
    }
    if (d.type === 'descs') {
      var got = d.payload || {};
      ['items', 'abilities', 'moves'].forEach(function (kind) {
        var bag = got[kind] || {};
        Object.keys(bag).forEach(function (n) {
          if (bag[n] && bag[n].short) descs[kind][n] = bag[n];
        });
      });
      lastRenderKey = '';
      rerender();
    }
  });

  // Nudge the bridge in case it loaded before we did.
  window.postMessage({ __rs: TAG, type: 'resync' }, window.location.origin);
})();
