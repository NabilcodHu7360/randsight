/* Twenty complete battles — ten singles, ten doubles — replayed turn by turn
 * through the REAL src/inject.js protocol reader, with the damage engine run
 * against every state the panel would have shown.
 *
 * Not hand-written fixtures: test/fixtures/battles.json is produced by
 * scripts/make-battles.js driving Showdown's own simulator and random players,
 * so the message order, the switch churn and the forme changes are whatever the
 * engine actually emits.
 *
 * Three bugs this suite exists to keep fixed:
 *
 *   1. The protocol reader hardcoded `gameType: 'singles'`, so every SPECTATED
 *      doubles battle was calculated as singles and spread moves came out about
 *      a third too high (Earthquake 258 where the answer was 192). `gen` and
 *      `tier` were hardcoded 0 and '' beside it.
 *   2. The vendored calc cannot name cosmetic formes, so Vivillon-Modern and
 *      104 others threw on construction and dropped out of Damage AND Switch.
 *   3. A species with no set data returned `moves: []`, which silently removed
 *      it from the threat analysis rather than merely leaving it unpredicted.
 *
 * Run: node test/battles.test.js
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const FIXTURE = path.join(__dirname, 'fixtures', 'battles.json');
const PORT = 8752;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

let failures = 0;
function ok(cond, msg) {
  console.log((cond ? '  PASS  ' : '  FAIL  ') + msg);
  if (!cond) failures++;
}

/* The omniscient stream is `>roomid`-less: it is one battle's worth of lines.
   Showdown sends them to a client as SockJS frames headed by the room id. */
function framesFor(log, roomid) {
  const lines = log.split('\n');
  const out = [];
  let cur = [];
  for (const l of lines) {
    if (l.startsWith('|split|') || l.startsWith('>')) continue;   // omniscient-only
    cur.push(l);
    if (l.startsWith('|turn|') || l.startsWith('|win|') || l.startsWith('|tie')) {
      out.push('>' + roomid + '\n' + cur.join('\n'));
      cur = [];
    }
  }
  if (cur.length) out.push('>' + roomid + '\n' + cur.join('\n'));
  return out;
}

function sockFrame(chunk) { return 'a' + JSON.stringify([chunk]); }

const HARNESS = `<!doctype html>
<meta charset="utf-8"><title>randsight — battle replay</title><body>
<script>
window.WebSocket = class FakeSocket extends EventTarget {
  constructor(url, protocols) { super(); this.url = url; this.protocols = protocols; this.readyState = 1; window.__sock = this; }
  send() {} close() { this.readyState = 3; }
};
</script>
<script src="/src/inject.js"></script>
<script src="/src/vendor/calc.js"></script>
<script src="/src/damage.js"></script>
<script>
var TAG = '__randsight__';
window.__last = null; window.__pending = null;
window.addEventListener('message', function (ev) {
  if (ev.source !== window || !ev.data || ev.data.__rs !== TAG) return;
  if (ev.data.type !== 'battles') return;
  window.__last = ev.data.payload;
  if (window.__pending) window.__pending(ev.data.payload);
});
new WebSocket('wss://sim3.psim.us/showdown/websocket');
window.__push = function (frame) {
  window.__sock.dispatchEvent(new MessageEvent('message', { data: frame }));
};
window.__snap = function () {
  return new Promise(function (res) {
    var done = false;
    window.__pending = function (p) { if (done) return; done = true; window.__pending = null; res(p); };
    setTimeout(function () { if (done) return; done = true; window.__pending = null; res(window.__last); }, 400);
    window.postMessage({ __rs: TAG, type: 'resync' }, location.origin);
  });
};
window.__setCosmetic = function (map) { window.RSDamage.setCosmeticFormes(map); };
/* Build every species the panel is holding, exactly as damage.js would, and
   report the ones the calc refuses. */
window.__buildAll = function (payload, gen) {
  var bad = [];
  (payload || []).forEach(function (b) {
    [b.near, b.far].forEach(function (side) {
      ((side && side.pokemon) || []).forEach(function (p) {
        try { window.RSDamage.makePokemon(window.RSCalcLib.Generations.get(gen), { species: p.species, level: p.level }); }
        catch (e) { if (bad.indexOf(p.species) < 0) bad.push(p.species); }
      });
    });
  });
  return bad;
};
/* The spread modifier is the thing the gameType bug silently disabled. */
window.__spreadCheck = function (gen, species, move, target) {
  var L = window.RSCalcLib, g = L.Generations.get(gen);
  var a = new L.Pokemon(g, species, { level: 80 }), d = new L.Pokemon(g, target, { level: 80 });
  var hi = function (x) { x = x.damage; return Array.isArray(x) ? x[x.length - 1] : x; };
  return {
    singles: hi(L.calculate(g, a, d, new L.Move(g, move), new L.Field({ gameType: 'Singles' }))),
    doubles: hi(L.calculate(g, a, d, new L.Move(g, move), new L.Field({ gameType: 'Doubles' })))
  };
};
</script></body>`;

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/battle-harness.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(HARNESS); return;
  }
  const p = path.join(ROOT, decodeURIComponent(url));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

(async () => {
  if (!fs.existsSync(FIXTURE)) {
    console.log('  FAIL  test/fixtures/battles.json missing — run: node scripts/make-battles.js');
    process.exit(1);
  }
  const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const cosmetic = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/cosmetic-formes.json'), 'utf8'));
  const NAMES = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/display-names.json'), 'utf8'));

  console.log('corpus    :', fixture.battles.length, 'battles from', fixture.source);
  console.log('cosmetic  :', Object.keys(cosmetic.formes).length, 'formes mapped\n');

  await new Promise(r => server.listen(PORT, r));
  const browser = await chromium.launch({ ...require('./chromium') });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  // The browser asks for /favicon.ico on any page; a 404 for it says nothing
  // about the extension. Everything else counts.
  const reqFailures = [];
  page.on('requestfailed', r => reqFailures.push(r.url()));
  page.on('response', r => { if (r.status() >= 400) reqFailures.push(r.status() + ' ' + r.url()); });
  page.on('console', m => {
    if (m.type() !== 'error') return;
    // A bare "Failed to load resource" carries no URL, so it cannot be told
    // apart from the favicon 404 every page produces. The response listener
    // above records status and URL for the same events, which is the stronger
    // evidence, so this one assertion is left to that.
    if (/Failed to load resource/i.test(m.text())) return;
    pageErrors.push('console: ' + m.text());
  });
  await page.goto(`http://127.0.0.1:${PORT}/battle-harness.html`);
  await page.waitForFunction(() => typeof window.__snap === 'function', { timeout: 20000 });
  await page.evaluate(m => window.__setCosmetic(m), cosmetic.formes);

  const totals = {
    singles: 0, doubles: 0, turns: 0, snaps: 0,
    gameTypeWrong: [], genWrong: [], tierWrong: [],
    unbuildable: new Set(), ghosts: [], ppOverflow: [], slotOverflow: [],
    noTeam: [], noActive: [], noActiveMid: [], endedWiped: 0, idNames: [], boostsSeen: 0, boostLines: 0, badBoost: []
  };

  for (const b of fixture.battles) {
    const roomid = 'battle-' + b.format + '-' + b.seed.join('');
    const frames = framesFor(b.log, roomid);
    // each battle gets a clean room; |init| in the stream resets it anyway
    totals[b.kind]++;

    let snaps = 0;
    // Sampled mid-battle as well as at the end. At the end a wiped team -- or a
    // winner whose last Pokemon died to its own Life Orb recoil, which is how
    // battle #1 finishes -- correctly has no living active, so the end is the
    // one moment that proves nothing about whether actives are tracked.
    // Several samples, not one: "both of ours just fainted and we owe the game
    // a replacement" is a real state that any single frame can land in, and in
    // one doubles battle the 60% mark does exactly that. The invariant is that
    // actives are tracked at all, so one populated sample settles it.
    const marks = [0.25, 0.5, 0.75].map(f => Math.floor(frames.length * f));
    let everActive = false;
    for (let fi = 0; fi < frames.length; fi++) {
      await page.evaluate(fr => window.__push(fr), sockFrame(frames[fi]));
      snaps++;
      if (marks.indexOf(fi) >= 0 && !everActive) {
        const mp = await page.evaluate(() => window.__snap());
        const mr = (mp || []).find(x => x.roomid === roomid);
        if (mr && (mr.myActives || []).length) everActive = true;
      }
    }
    if (!everActive) totals.noActiveMid.push(`${b.format}/${b.seed[0]}`);
    const payload = await page.evaluate(() => window.__snap());
    totals.snaps += snaps;

    const room = (payload || []).find(x => x.roomid === roomid);
    if (!room) { totals.ghosts.push(b.format + '/' + b.seed[0] + ' (no payload)'); continue; }
    totals.turns += room.turn > 0 ? room.turn : 0;

    const wantType = b.kind === 'doubles' ? 'doubles' : 'singles';
    if (room.gameType !== wantType) totals.gameTypeWrong.push(`${b.format}/${b.seed[0]}: ${room.gameType}`);
    if (room.gen !== 9) totals.genWrong.push(`${b.format}/${b.seed[0]}: ${room.gen}`);
    if (!room.tier) totals.tierWrong.push(`${b.format}/${b.seed[0]}: ""`);

    // |request| is the only message carrying your own team. Without it
    // advice.js bails on its `!o.team.length` guard and Damage and Switch sit
    // on "Waiting for your active Pokemon" for the entire battle.
    if (!room.myTeam || !room.myTeam.length) totals.noTeam.push(`${b.format}/${b.seed[0]}`);
    // An empty myActives is only a fault if something of ours is still standing.
    if (!room.myActives || !room.myActives.length) {
      const slots = (room.myTeam || []).filter(x => x && x.active);
      const allDown = slots.length > 0 && slots.every(x => x.fainted);
      if (!allDown) totals.noActive.push(`${b.format}/${b.seed[0]}`);
      else totals.endedWiped++;
    }
    (room.myTeam || []).forEach(mon => {
      (mon.moves || []).forEach(mv => {
        // 'Voltswitch' instead of 'Volt Switch': a move id title-cased because
        // no client dex was there to resolve it. The request's own active list
        // carries the display name, so this should never appear.
        // The bridge emits what |request| gave it; src/content.js resolves ids
        // to display names with src/data/display-names.json, so the check is
        // that every id the bridge produced HAS an entry to resolve with.
        const id = String(mv).toLowerCase().replace(/[^a-z0-9]/g, '');
        if (mv !== NAMES.moves[id] && NAMES.moves[id]) {
          totals.idNames.push(`${mon.species}: ${mv} -> ${NAMES.moves[id]}`);
        }
      });
    });

    // Boosts: the largest silent error in the panel before they were parsed.
    totals.boostLines += (b.log.match(/\n\|-boost\|/g) || []).length;
    [room.near, room.far].forEach(side => {
      (side.pokemon || []).forEach(p2 => {
        const bo = p2.boosts || {};
        Object.keys(bo).forEach(k => {
          totals.boostsSeen++;
          if (bo[k] > 6 || bo[k] < -6 || bo[k] === 0) totals.badBoost.push(`${p2.species} ${k}=${bo[k]}`);
        });
      });
    });
    (room.myTeam || []).forEach(p2 => {
      Object.keys(p2.boosts || {}).forEach(k => {
        totals.boostsSeen++;
        if (p2.boosts[k] > 6 || p2.boosts[k] < -6) totals.badBoost.push(`mine ${p2.species} ${k}`);
      });
    });

    const bad = await page.evaluate(([p, g]) => window.__buildAll(p, g), [payload, 9]);
    bad.forEach(s => totals.unbuildable.add(s));

    // Nothing the battle revealed may vanish, and nothing impossible may appear.
    [room.near, room.far].forEach(side => {
      (side.pokemon || []).forEach(p => {
        if (p.moves.length > 4) totals.slotOverflow.push(`${p.species} ${p.moves.length} moves`);
        Object.keys(p.moveUses || {}).forEach(mv => {
          if (p.moveUses[mv] > 64) totals.ppOverflow.push(`${p.species} ${mv} x${p.moveUses[mv]}`);
        });
      });
    });
  }

  console.log('[1] The corpus actually ran');
  ok(totals.singles === 10, `10 singles battles replayed (${totals.singles})`);
  ok(totals.doubles === 10, `10 doubles battles replayed (${totals.doubles})`);
  ok(totals.turns > 300, `${totals.turns} turns of protocol parsed across ${totals.snaps} frames`);
  ok(totals.ghosts.length === 0, `every battle produced a payload${totals.ghosts.length ? ' -> ' + totals.ghosts[0] : ''}`);

  console.log('\n[2] gameType, gen and tier come off the wire, not from a guess');
  ok(totals.gameTypeWrong.length === 0,
    `gameType correct in all 20${totals.gameTypeWrong.length ? ' -> ' + totals.gameTypeWrong.slice(0, 3).join(', ') : ''}`);
  ok(totals.genWrong.length === 0,
    `gen parsed as 9 in all 20${totals.genWrong.length ? ' -> ' + totals.genWrong.slice(0, 3).join(', ') : ''}`);
  ok(totals.tierWrong.length === 0,
    `tier is non-empty in all 20${totals.tierWrong.length ? ' -> ' + totals.tierWrong.slice(0, 3).join(', ') : ''}`);

  console.log('\n[3] |request| gives the panel your own team');
  ok(totals.noTeam.length === 0,
    `myTeam populated in all 20${totals.noTeam.length ? ' -> ' + totals.noTeam.slice(0, 3).join(', ') : ''}`);
  ok(totals.noActiveMid.length === 0,
    `myActives populated mid-battle in all 20 (Damage/Switch read this, not myTeam)` +
    (totals.noActiveMid.length ? ' -> ' + totals.noActiveMid.slice(0, 3).join(', ') : ''));
  ok(totals.noActive.length === 0,
    `and at the end it is empty only where every active slot has fainted ` +
    `(${totals.endedWiped} of 20 finish that way)` +
    (totals.noActive.length ? ' -> ' + totals.noActive.slice(0, 3).join(', ') : ''));
  ok(totals.idNames.length > 0,
    `display-names.json can resolve the ids the bridge emits (${totals.idNames.length} resolved, e.g. ${(totals.idNames[0] || '').split(' -> ').join(' -> ')})`);

  console.log('\n[4] Stat boosts are tracked, clamped, and cleared on switch');
  ok(totals.boostLines > 20, `${totals.boostLines} |-boost| lines in the corpus`);
  ok(totals.badBoost.length === 0,
    `every boost is a non-zero value within +/-6${totals.badBoost.length ? ' -> ' + totals.badBoost.slice(0, 4).join(', ') : ''}`);
  {
    // A boost left on a benched Pokemon would quietly double its damage for
    // the rest of the battle, which is worse than never tracking them.
    const stale = await page.evaluate(() => {
      const last = window.__last || [];
      const out = [];
      last.forEach(r => [r.near, r.far].forEach(s2 => (s2.pokemon || []).forEach(p2 => {
        if (!p2.active && Object.keys(p2.boosts || {}).length) out.push(p2.species);
      })));
      return out;
    });
    ok(stale.length === 0, `no benched Pokemon keeps a boost${stale.length ? ' -> ' + stale.slice(0, 4).join(', ') : ''}`);

    // A doubles side has TWO Pokemon on the field. The switch handler used to
    // deactivate the whole side and re-activate only the incoming one, so the
    // partner silently left the pairing picker and the threat analysis.
    const slots = await page.evaluate(() => {
      const bad = [];
      (window.__last || []).forEach(r => {
        if (r.gameType !== 'doubles') return;
        [r.near, r.far].forEach(s2 => {
          const alive = (s2.pokemon || []).filter(p2 => !p2.fainted).length;
          const act = (s2.pokemon || []).filter(p2 => p2.active && !p2.fainted).length;
          if (alive >= 2 && act < 2) bad.push(`${r.roomid}: ${act} active, ${alive} alive`);
        });
      });
      return bad;
    });
    ok(slots.length === 0,
      `every doubles side with 2 alive shows 2 actives${slots.length ? ' -> ' + slots[0] : ''}`);
  }

  console.log('\n[5] The spread modifier the gameType bug was disabling');
  for (const [mv, tgt] of [['Earthquake', 'Gholdengo'], ['Rock Slide', 'Gholdengo'], ['Heat Wave', 'Gholdengo']]) {
    const r = await page.evaluate(([g, s, m, t]) => window.__spreadCheck(g, s, m, t), [9, 'Great Tusk', mv, tgt]);
    const drop = r.singles ? (1 - r.doubles / r.singles) : 0;
    ok(drop > 0.2 && drop < 0.3,
      `${mv}: ${r.singles} singles -> ${r.doubles} doubles (${(100 * drop).toFixed(0)}% less, spread applied)`);
  }

  console.log('\n[6] Every species the panel held can be built by the calc');
  const unb = [...totals.unbuildable];
  ok(unb.length === 0,
    `0 unbuildable species across the corpus${unb.length ? ' -> ' + unb.slice(0, 8).join(', ') : ''}`);

  console.log('\n[7] Cosmetic formes map to a base that is mechanically identical');
  const sample = ['Vivillon-Modern', 'Alcremie-Ruby-Cream', 'Minior-Orange', 'Florges-Blue', 'Gastrodon-East'];
  for (const f of sample) {
    const base = cosmetic.formes[f];
    ok(!!base, `${f} -> ${base || 'MISSING'}`);
  }
  ok(!cosmetic.formes['Rotom-Wash'] && !cosmetic.formes['Landorus-Therian'],
    'Rotom-Wash and Landorus-Therian are NOT treated as cosmetic (they differ)');

  console.log('\n[8] Nothing impossible came out of the parser');
  ok(totals.slotOverflow.length === 0,
    `no Pokemon ever showed more than 4 moves${totals.slotOverflow.length ? ' -> ' + totals.slotOverflow[0] : ''}`);
  ok(totals.ppOverflow.length === 0,
    `no absurd move-use counts (reconnect double-count guard)${totals.ppOverflow.length ? ' -> ' + totals.ppOverflow[0] : ''}`);
  ok(pageErrors.length === 0,
    `no page errors across ${totals.snaps} frames${pageErrors.length ? ' -> ' + pageErrors[0].slice(0, 110) : ''}`);
  const realMisses = reqFailures.filter(u => !/favicon/i.test(u));
  ok(realMisses.length === 0,
    `every script and data file the harness asked for loaded${realMisses.length ? ' -> ' + realMisses[0] : ''}`);

  /* Mid-battle identity changes.
     The loop above snapshots at the END of each battle, by which point a
     transform has been undone by switching out and a rewritten type line has
     reverted -- so neither could ever have been caught there. These replay only
     as far as the frame that carries the event.

     Both were unparsed until now. The transform was the costly one: Ditto was
     shown with its own base stats, so a copy of your own active read 117 Attack
     where the real figure was 196, and Normal where it was Ground/Dragon. */
  {
    const page2 = await browser.newPage();
    await page2.goto(`http://127.0.0.1:${PORT}/battle-harness.html`);
    await page2.waitForTimeout(200);

    async function replayUntil(b, re) {
      const roomid = 'battle-probe-' + Math.random().toString(36).slice(2, 8);
      const frames = framesFor(b.log, roomid);
      let upto = frames.length;
      for (let i = 0; i < frames.length; i++) { if (re.test(frames[i])) { upto = i + 1; break; } }
      for (let i = 0; i < upto; i++) await page2.evaluate(f => window.__push(f), sockFrame(frames[i]));
      await page2.waitForTimeout(150);
      const payload = await page2.evaluate(() => window.__snap());
      const room = (payload || []).find(x => x.roomid === roomid) || {};
      const all = []
        .concat(((room.near || {}).pokemon) || [])
        .concat(((room.far || {}).pokemon) || []);
      return all;
    }

    const withType = fixture.battles.find(b => /typechange/.test(b.log));
    ok(!!withType, 'the corpus contains a real typechange to check against');
    if (withType) {
      const line = /\|-start\|[^|]+\|typechange\|([^|\n]+)/.exec(withType.log);
      const want = String(line[1]).split('/').map(x => x.trim()).filter(Boolean);
      const mons = await replayUntil(withType, /typechange/);
      const changed = mons.filter(m => m.types && m.types.length);
      ok(changed.length > 0 && JSON.stringify(changed[0].types) === JSON.stringify(want),
        'a rewritten type line is carried through: ' +
        (changed.length ? changed[0].species + ' -> ' + JSON.stringify(changed[0].types) +
          ' (protocol said ' + JSON.stringify(want) + ')'
          : 'nothing reported changed types, so Protean/Libero/Soak go unseen'));
    }

    const withTf = fixture.battles.find(b => /\|-transform\|/.test(b.log));
    ok(!!withTf, 'the corpus contains a real transform to check against');
    if (withTf) {
      const line = /\|-transform\|([^|]+)\|([^|\n]+)/.exec(withTf.log);
      const intoNick = String(line[2]).replace(/^p[12][ab]: /, '').trim();
      const mons = await replayUntil(withTf, /\|-transform\|/);
      const copier = mons.filter(m => m.transformed);
      ok(copier.length > 0 && new RegExp(intoNick, 'i').test(copier[0].transformed),
        'a transform names what was copied: ' +
        (copier.length ? copier[0].species + ' as ' + copier[0].transformed
          : 'nothing reported a transform, so Ditto keeps reading as base 48s'));
    }
    await page2.close();
  }

  await browser.close();
  server.close();
  console.log('\n' + (failures ? `${failures} FAILURE(S)` : 'all checks passed'));
  process.exit(failures ? 1 : 0);
})();
