/**
 * id -> display name, for moves, items and abilities.
 *
 * The protocol reader has no client dex to ask. |request| carries your team's
 * moves, item and ability as IDS ('voltswitch', 'whiteherb'), and the best
 * nameOf() can do without a dex is title-case them, so the panel showed
 * "Voltswitch" and "Whiteherb". The request's own `active` list has display
 * names, but only for whatever is on the field -- a bench Pokemon that never
 * switches in is never learned.
 *
 * Only ids that do not round-trip are stored (toID(name) !== name.toLowerCase()),
 * which keeps the file to ~35 KB rather than listing every move in the game.
 */
const fs = require('fs');
const path = require('path');
const { lib, source } = require('../test/simulator');

const dex = lib.Dex.forGen(9);
const out = { moves: {}, items: {}, abilities: {} };

for (const m of dex.moves.all()) if (m.exists && m.name && m.id !== m.name.toLowerCase()) out.moves[m.id] = m.name;
for (const i of dex.items.all()) if (i.exists && i.name && i.id !== i.name.toLowerCase()) out.items[i.id] = i.name;
for (const a of dex.abilities.all()) if (a.exists && a.name && a.id !== a.name.toLowerCase()) out.abilities[a.id] = a.name;

const dest = path.join(__dirname, '..', 'src', 'data', 'display-names.json');
fs.writeFileSync(dest, JSON.stringify({
  generated: new Date().toISOString().slice(0, 19) + 'Z',
  source: source,
  note: 'id -> display name; only ids whose name is not just the id',
  moves: out.moves, items: out.items, abilities: out.abilities
}) + '\n');

console.log('generator :', source);
console.log('moves     :', Object.keys(out.moves).length);
console.log('items     :', Object.keys(out.items).length);
console.log('abilities :', Object.keys(out.abilities).length);
console.log('size      :', (fs.statSync(dest).size / 1024).toFixed(1) + ' KB');
