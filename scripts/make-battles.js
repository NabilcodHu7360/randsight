/**
 * Generate complete battle logs with the real simulator, for test/battles.test.js.
 *
 * Not fixtures hand-written to match what the parser already does: these are
 * whole battles played out by Showdown's own engine, so the protocol stream has
 * the message order, the edge cases and the forme churn that real games have.
 */
const fs = require('fs');
const path = require('path');
const { lib, source } = require('../test/simulator');
const { BattleStream, getPlayerStreams } = lib;
// The random player lives under tools/ rather than the package root, in both
// the npm release and a built master checkout.
const RandomPlayerAI = (function () {
  const roots = [];
  if (process.env.RS_PS_DIST) roots.push(path.join(process.env.RS_PS_DIST, 'tools', 'random-player-ai.js'));
  roots.push('pokemon-showdown/dist/sim/tools/random-player-ai');
  roots.push('pokemon-showdown/sim/tools/random-player-ai');
  for (const r of roots) {
    try { return require(r).RandomPlayerAI; } catch (e) { /* try the next */ }
  }
  throw new Error('RandomPlayerAI not found; looked in: ' + roots.join(', '));
}());

const COUNT = +(process.env.RS_BATTLES || 10);
const out = { generated: new Date().toISOString().slice(0, 19) + 'Z', source, battles: [] };

async function play(format, seed) {
  const stream = new BattleStream();
  const streams = getPlayerStreams(stream);
  const spec = { formatid: format, seed: seed };
  // What p1's own client receives, |request| included. The omniscient stream
  // carries no |request| at all, and BattlePlayer.receiveLine deliberately
  // drops it from `this.log` before storing, so neither is usable as a corpus
  // for anything that needs "your team" -- which is to say Damage and Switch.
  // Recording in receiveLine is the only place the raw stream exists.
  const lines = [];
  class RecordingAI extends RandomPlayerAI {
    receiveLine(line) {
      if (line.startsWith('|')) lines.push(line);
      return super.receiveLine(line);
    }
  }

  const p1 = new RecordingAI(streams.p1, { seed: seed.map(n => n + 1) });
  const done = p1.start();
  void new RandomPlayerAI(streams.p2, { seed: seed.map(n => n + 2) }).start();

  await streams.omniscient.write(`>start ${JSON.stringify(spec)}
>player p1 ${JSON.stringify({ name: 'Alice' })}
>player p2 ${JSON.stringify({ name: 'Bob' })}`);
  await done;
  return lines.join('\n');
}

(async () => {
  const plan = [];
  for (let i = 0; i < COUNT; i++) plan.push(['gen9randombattle', 'singles', i]);
  for (let i = 0; i < COUNT; i++) plan.push(['gen9randomdoublesbattle', 'doubles', 100 + i]);

  for (const [format, kind, i] of plan) {
    const seed = [i, i * 7 + 1, i * 13 + 2, i * 19 + 3];
    const log = await play(format, seed);
    const turns = (log.match(/\n\|turn\|/g) || []).length;
    out.battles.push({ format, kind, seed, turns, log });
    process.stdout.write(`  ${format.padEnd(26)} seed ${i}  ${String(turns).padStart(3)} turns  ${log.length} bytes\n`);
  }

  const dest = path.join(__dirname, '..', 'test', 'fixtures', 'battles.json');
  fs.writeFileSync(dest, JSON.stringify(out));
  console.log('\ngenerator:', source);
  console.log('written  :', path.relative(process.cwd(), dest),
    '(' + (fs.statSync(dest).size / 1024 / 1024).toFixed(2) + ' MB)');
})();
