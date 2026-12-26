/**
 * Cosmetic formes -> their base species.
 *
 * The vendored @smogon/calc does not carry cosmetic forme names, so
 * `new Pokemon(gen, 'Vivillon-Modern')` throws and Damage/Switch fall back to
 * the `unknown` state for ~7% of the gen 9 pool. Showdown's own dex declares
 * which formes are cosmetic, and for those the base species is mechanically
 * identical -- same baseStats, same types, same learnset -- so substituting it
 * is exact rather than approximate.
 *
 * Generated, never hand-edited: a hyphen-strip would collapse Rotom-Wash and
 * Landorus-Therian, which are real formes with different stats.
 *
 *   node scripts/build-cosmetic.js            (uses the resolved generator)
 */
const fs = require('fs');
const path = require('path');
const { lib, source } = require('../test/simulator');

const Dex = lib.Dex;
const out = {};
let checked = 0, rejected = [];

for (let g = 1; g <= 9; g++) {
  const dex = Dex.forGen(g);
  for (const s of dex.species.all()) {
    if (!s.cosmeticFormes || !s.cosmeticFormes.length) continue;
    for (const forme of s.cosmeticFormes) {
      const f = dex.species.get(forme);
      if (!f || !f.exists) continue;
      checked++;
      // Trust the declaration, but verify it: a forme that differs in any way
      // the calc cares about must not be substituted.
      const sameStats = JSON.stringify(f.baseStats) === JSON.stringify(s.baseStats);
      const sameTypes = JSON.stringify(f.types) === JSON.stringify(s.types);
      if (!sameStats || !sameTypes) { rejected.push(forme + ' (gen' + g + ')'); continue; }
      out[forme] = s.name;
    }
  }
}

const dest = path.join(__dirname, '..', 'src', 'data', 'cosmetic-formes.json');
fs.writeFileSync(dest, JSON.stringify({
  generated: new Date().toISOString().slice(0, 19) + 'Z',
  source: source,
  note: 'cosmetic forme -> base species; verified identical baseStats and types',
  formes: out
}, null, 0) + '\n');

console.log('generator        :', source);
console.log('cosmetic formes  :', checked, 'declared');
console.log('mapped           :', Object.keys(out).length);
console.log('rejected (differ):', rejected.length, rejected.slice(0, 6).join(', '));
console.log('written          :', path.relative(process.cwd(), dest));
