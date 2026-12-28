/* Differential accuracy: our predicted damage range against Showdown's own
 * engine.
 *
 * Not against @smogon/calc -- we USE that, so agreeing with it proves nothing.
 * The oracle here is `battle.actions.getDamage`, the function the real game
 * calls to decide how much a hit takes off, driven through the real sim with
 * real species, items, abilities and stat stages.
 *
 * What it asserts: the damage the engine actually deals falls inside the range
 * the panel shows. A range that excludes reality is the failure that matters --
 * it is what tells a player something survives when it does not.
 *
 * Needs the sim: RS_PS_DIST=/path/to/pokemon-showdown/dist node test/accuracy.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const DIST = process.env.RS_PS_DIST || '/home/claude/psm/dist';
const ROOT = path.resolve(__dirname, '..');
const ROLLS = 40;           // damage rolls per case; 16 distinct values exist
const CASES = Number(process.env.RS_CASES || 400);

let failures = 0;
function ok(cond, msg) {
  console.log((cond ? '  PASS  ' : '  FAIL  ') + msg);
  if (!cond) failures++;
}

if (!fs.existsSync(path.join(DIST, 'sim'))) {
  console.log('  SKIP  pokemon-showdown dist not found at ' + DIST);
  process.exit(0);
}
const Sim = require(path.join(DIST, 'sim'));

// --- our side, loaded headless ------------------------------------------
const g = {};
new Function('window', 'globalThis', 'self', fs.readFileSync(path.join(ROOT, 'src/vendor/calc.js'), 'utf8'))(g, g, g);
new Function('globalThis', 'window', fs.readFileSync(path.join(ROOT, 'src/damage.js'), 'utf8'))(g, g);
const L = g.RSCalcLib, RS = g.RSDamage;
const GEN = L.Generations.get(9);

// --- the pool: real randbats species, so the cases are ones that occur ----
const joint = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/joint-gen9randombattle.json'), 'utf8'));
const SPECIES = Object.keys(joint.species);

let seed = 20261228;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
const pick = a => a[Math.floor(rnd() * a.length)];
const pickInt = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));

const STAGES = [-2, -1, 0, 0, 0, 1, 2];

/* What this differential CANNOT judge, and why. Both lists are limits of the
   oracle, not areas known to be correct -- they are simply not covered here.

   getDamage is called directly rather than through useMove, so the hooks that
   rewrite a move's TYPE never run: the engine treats Judgment as Normal
   whatever plate is held, and Protean never changes anything. Our calc applies
   both correctly, so every such case reads as a disagreement when the engine
   is the one missing it. */
const TYPE_SHIFTING_MOVES = /^(judgment|technoblast|multiattack|weatherball|terrainpulse|terablast|revelationdance|ragingbull|naturalgift|aurawheel|ivycudgel)$/;
const TYPE_SHIFTING_ABILITIES = /^(Protean|Libero|Pixilate|Refrigerate|Aerilate|Galvanize|Normalize|Liquid Voice)$/;

/* These raise a stat the moment their holder switches in. The engine applies
   the boost to the Pokemon; our calc applies the ability as a modifier. Feed
   it both and the stage is counted twice -- so the case is excluded rather
   than scored against either side. */
const ENTRY_BOOST_ABILITIES = /^(Download|Intimidate|Intrepid Sword|Dauntless Shield|Supreme Overlord|Beast Boost|Protosynthesis|Quark Drive|Orichalcum Pulse|Hadron Engine)$/;

function damagingMoves(speciesName) {
  const e = joint.species[speciesName];
  return (e && e.m || []).filter(m => {
    try {
      const mv = GEN.moves.get(m.toLowerCase().replace(/[^a-z0-9]/g, ''));
      const id = m.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (TYPE_SHIFTING_MOVES.test(id)) return false;
      return mv && mv.category !== 'Status' && (mv.basePower || 0) > 0 &&
        // Moves whose damage is not a formula at all: fixed damage, OHKO,
        // counter-attacks. A range for those is a different question.
        !mv.ohko && !/^(seismictoss|nightshade|dragonrage|sonicboom|counter|mirrorcoat|metalburst|endeavor|finalgambit|naturesmadness|superfang|psywave|guardianofalola)$/
          .test(m.toLowerCase().replace(/[^a-z0-9]/g, ''));
    } catch (e2) { return false; }
  });
}

/** An ability the comparison can actually score. */
function ability(list) {
  const usable = (list || []).filter(a =>
    !TYPE_SHIFTING_ABILITIES.test(a) && !ENTRY_BOOST_ABILITIES.test(a));
  return usable.length ? pick(usable) : '';
}

/* Excluded by SPECIES, not just by the ability picked. Passing no ability does
   not mean no ability: both sides fall back to the species' own, so Zacian
   gets Intrepid Sword either way -- the engine as a stage on the Pokemon, our
   calc as a modifier -- and the case scores as a 1.5x disagreement that is
   really the same +1 counted twice.

   Imposter and Illusion go too: the engine's Ditto is a copy of whatever it
   faced before the first calculation, so there is no shared subject to
   compare. */
function scorable(name) {
  const e = joint.species[name];
  const abil = (e && e.a) || [];
  if (abil.some(a => ENTRY_BOOST_ABILITIES.test(a))) return false;
  if (abil.some(a => /^(Imposter|Illusion|Zero to Hero|Disguise|Ice Face|Shields Down|Tera Shift|Stance Change|Zen Mode|Hunger Switch)$/.test(a))) return false;
  return true;
}

function buildCase() {
  for (let tries = 0; tries < 40; tries++) {
    const an = pick(SPECIES), dn = pick(SPECIES);
    if (!scorable(an) || !scorable(dn)) continue;
    const moves = damagingMoves(an);
    if (!moves.length) continue;
    const ae = joint.species[an], de = joint.species[dn];
    return {
      atk: an, def: dn,
      atkLevel: ae.lv || 80, defLevel: de.lv || 80,
      move: pick(moves),
      atkItem: (ae.i && ae.i.length && rnd() < 0.7) ? pick(ae.i) : '',
      defItem: (de.i && de.i.length && rnd() < 0.7) ? pick(de.i) : '',
      atkAbility: ability(ae.a),
      defAbility: ability(de.a),
      boosts: {
        atk: pick(STAGES), spa: pick(STAGES),
        def: pick(STAGES), spd: pick(STAGES)
      }
    };
  }
  return null;
}

function simTeam(name, level, item, ability, moves) {
  return [{
    name: name, species: name, item: item || '', ability: ability || '',
    moves: moves.length ? moves : ['Tackle'],
    nature: 'Serious', evs: { hp: 85, atk: 85, def: 85, spa: 85, spd: 85, spe: 85 },
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    level: level, gender: 'N'
  }];
}

/* The engine's own answer: min and max over many rolls.
   One battle per case, not per roll -- the PRNG advances on each getDamage
   call, so repeated calls walk the damage spread. The move must come from
   getActiveMove: the frozen dex entry cannot carry the hit data getDamage
   writes to it. Team preview has to be answered first, or both actives are
   still null and nothing is on the field to calculate against. */
function simDamage(c) {
  const out = [];
  let battle;
  try {
    battle = new Sim.Battle({
      formatid: 'gen9customgame',
      seed: [7, 11, 13, 17],
      p1: { name: 'A', team: simTeam(c.atk, c.atkLevel, c.atkItem, c.atkAbility, [c.move]) },
      p2: { name: 'B', team: simTeam(c.def, c.defLevel, c.defItem, c.defAbility, ['Tackle']) }
    });
    if (!battle.p1.active[0]) battle.makeChoices('team 1', 'team 1');
  } catch (e) { return null; }

  const src = battle.p1.active[0], tgt = battle.p2.active[0];
  if (!src || !tgt) return null;
  /* Stat stages on BOTH sides -- the case the panel was getting wrong.
     ADDED to whatever switching in already did, not written over it. Download
     gives Porygon2 +1 Sp. Atk on entry and Intimidate drops your Attack;
     overwriting wiped those on the engine's side while our calc still applied
     the ability, and the gap came out at exactly the 1.5x of one stage. */
  const clamp = n => Math.max(-6, Math.min(6, n));
  src.boosts.atk = clamp((src.boosts.atk || 0) + c.boosts.atk);
  src.boosts.spa = clamp((src.boosts.spa || 0) + c.boosts.spa);
  tgt.boosts.def = clamp((tgt.boosts.def || 0) + c.boosts.def);
  tgt.boosts.spd = clamp((tgt.boosts.spd || 0) + c.boosts.spd);

  for (let i = 0; i < ROLLS; i++) {
    try {
      const am = battle.dex.getActiveMove(c.move);
      /* Crits OFF. A damage range excludes them by convention -- the panel's,
         the calc's, and every other tool's -- because a crit is a 1-in-24
         event you cannot plan around, not part of the expected spread.
         Leaving them on made the oracle disagree with the panel in 97% of
         cases, every one of them by about 1.5x at the top end, which is the
         crit multiplier and not a bug in the prediction. */
      am.willCrit = false;
      const d = battle.actions.getDamage(src, tgt, am);
      if (typeof d === 'number' && d > 0) out.push(d / tgt.maxhp * 100);
    } catch (e) { /* this roll is unusable; the others still count */ }
  }
  if (!out.length) return null;

  /* getDamage returns ONE HIT, not the total. Population Bomb came back
     exactly a tenth of our figure and Dual Wingbeat exactly a half -- which is
     the hit count, and is confirmation that the summing is right rather than a
     disagreement. Scaled by the same spread the panel uses: fewest hits on the
     low roll, most on the high one. */
  let minHits = 1, maxHits = 1;
  try {
    const md = battle.dex.moves.get(c.move);
    const mh = md && md.multihit;
    if (Array.isArray(mh)) { minHits = mh[0]; maxHits = mh[1]; }
    else if (mh && mh > 1) { minHits = maxHits = mh; }
    // Loaded Dice never rolls below four on a 2-5 move.
    if (Array.isArray(mh) && c.atkItem === 'Loaded Dice') minHits = Math.max(minHits, 4);
  } catch (e) { /* single hit */ }
  /* What was ACTUALLY on the field. Several abilities change forme the moment
     a Pokemon switches in -- Imposter copies you outright, Tera Shift and
     Shields Down swap stats -- and the sim applies them before the first
     calculation. Comparing our Ditto against the engine's Ditto-as-you is not
     a damage disagreement, it is two different Pokemon. So the species the
     engine settled on is the species we calculate for. */
  return {
    lo: Math.min.apply(null, out) * minHits, hi: Math.max.apply(null, out) * maxHits,
    n: out.length, hits: minHits === maxHits ? minHits : minHits + '-' + maxHits,
    atkSpecies: src.species.name, defSpecies: tgt.species.name,
    atkLevel: src.level, defLevel: tgt.level,
    // The stages that were actually in effect, ability included.
    atkBoosts: { atk: src.boosts.atk || 0, spa: src.boosts.spa || 0 },
    defBoosts: { def: tgt.boosts.def || 0, spd: tgt.boosts.spd || 0 },
    /* The field the engine is actually calculating in. Several abilities set
       terrain the moment they switch in -- Grassy Surge, Psychic Surge, Drizzle
       -- so the engine was applying a 1.3x the calc had never been told about.
       Every one of the "engine hit harder" misses was this. The real extension
       reads terrain and weather from the battle; the test simply was not
       passing them. */
    terrain: battle.field.terrain || '',
    weather: battle.field.weather || ''
  };
}

/** Our answer. */
function ourRange(c, actual) {
  try {
    const a = RS.makePokemon(GEN, {
      species: (actual && actual.atkSpecies) || c.atk,
      level: (actual && actual.atkLevel) || c.atkLevel,
      item: c.atkItem || undefined,
      ability: c.atkAbility || undefined,
      boosts: (actual && actual.atkBoosts) || { atk: c.boosts.atk, spa: c.boosts.spa }
    });
    const d = RS.makePokemon(GEN, {
      species: (actual && actual.defSpecies) || c.def,
      level: (actual && actual.defLevel) || c.defLevel,
      item: c.defItem || undefined,
      ability: c.defAbility || undefined,
      boosts: (actual && actual.defBoosts) || { def: c.boosts.def, spd: c.boosts.spd }
    });
    const TERRAIN = { electricterrain: 'Electric', grassyterrain: 'Grassy',
      mistyterrain: 'Misty', psychicterrain: 'Psychic' };
    const WEATHER = { sunnyday: 'Sun', raindance: 'Rain', sandstorm: 'Sand',
      snowscape: 'Snow', hail: 'Hail', desolateland: 'Harsh Sunshine',
      primordialsea: 'Heavy Rain' };
    const opts = { gameType: 'Singles' };
    if (actual && actual.terrain && TERRAIN[actual.terrain]) opts.terrain = TERRAIN[actual.terrain];
    if (actual && actual.weather && WEATHER[actual.weather]) opts.weather = WEATHER[actual.weather];
    const F = { opts: opts, nearSide: {}, farSide: {} };
    const r = RS.calcMove(GEN, a, d, c.move, F, true);
    return r && !r.immune ? { lo: r.loPct, hi: r.hiPct } : null;
  } catch (e) { return null; }
}

console.log('[1] Predicted range vs the engine\'s own damage');
console.log('    oracle: battle.actions.getDamage, ' + ROLLS + ' rolls a case\n');

let run = 0, both = 0, contained = 0, under = 0, over = 0;
const misses = [];
let boosted = 0, boostedContained = 0;

for (let i = 0; i < CASES; i++) {
  const c = buildCase();
  if (!c) continue;
  run++;
  const s = simDamage(c);
  const o = ourRange(c, s);
  if (!s || !o) continue;
  both++;
  const anyBoost = c.boosts.atk || c.boosts.spa || c.boosts.def || c.boosts.spd;
  if (anyBoost) boosted++;

  // Allow a rounding point at each end: both sides round, and the engine works
  // in whole HP while we report a percentage.
  const pad = 0.75;
  const okLo = s.lo >= o.lo - pad;
  const okHi = s.hi <= o.hi + pad;
  if (okLo && okHi) {
    contained++;
    if (anyBoost) boostedContained++;
  } else {
    if (!okHi) over++;           // engine hit HARDER than we said -- the dangerous way
    if (!okLo) under++;
    if (misses.length < 12) {
      misses.push(c.atk + ' ' + c.move + ' -> ' + c.def +
        '  engine ' + s.lo.toFixed(1) + '-' + s.hi.toFixed(1) +
        '%  panel ' + o.lo.toFixed(1) + '-' + o.hi.toFixed(1) + '%' +
        (anyBoost ? '  boosts ' + JSON.stringify(c.boosts) : '') +
        (c.atkItem ? '  [' + c.atkItem + ']' : '') +
        (c.defAbility ? '  [def ' + c.defAbility + ']' : ''));
    }
  }
}

const pct = (a, b) => b ? (a / b * 100).toFixed(1) + '%' : 'n/a';
console.log('    cases built      ' + run);
console.log('    both answered    ' + both);
console.log('    engine inside    ' + contained + '  (' + pct(contained, both) + ')');
console.log('    with stat stages ' + boostedContained + ' of ' + boosted + '  (' + pct(boostedContained, boosted) + ')');
console.log('    panel too LOW    ' + over + '   (engine hit harder than we said)');
console.log('    panel too HIGH   ' + under + '   (engine hit softer)');
if (misses.length) {
  console.log('\n    examples:');
  misses.forEach(m => console.log('      ' + m));
}
console.log('');

/* The residual, identified rather than waved at:

   Sheer Force. Every attacker in the "panel too high" group has it --
   Landorus, Feraligatr, Copperajah. The calc applies its 1.3x; the engine
   applies it through a hook that calling getDamage directly never runs. In a
   real battle the engine applies it too, so the calc is the one that is right.

   Fickle Beam, which randomly doubles. The engine's spread includes the
   doubled roll and ours does not -- a real gap, and a rare move.

   Arceus formes, whose type depends on a held plate the direct call does not
   resolve.

   So the floor is set at 95% rather than at whatever today's run happens to
   produce, and the under-statement check is the one that matters: a range that
   is too HIGH makes you switch when you did not need to, a range that is too
   LOW tells you something survives when it does not. */
ok(both >= run * 0.6,
  'most cases produce an answer from both sides (' + both + ' of ' + run + ')');
ok(contained / both >= 0.95,
  'the engine\'s damage falls inside the predicted range in ' + pct(contained, both) +
  ' of cases');
ok(over / both <= 0.02,
  'the panel under-states damage in at most 2% of cases (' + pct(over, both) +
  ') -- the direction that tells you something survives when it does not');
ok(boosted === 0 || boostedContained / boosted >= 0.95,
  'and stat stages on either side do not change that (' + pct(boostedContained, boosted) +
  ' across ' + boosted + ' boosted cases)');

console.log('\n' + (failures ? failures + ' FAILURE(S)' : 'all checks passed'));
process.exit(failures ? 1 : 0);
