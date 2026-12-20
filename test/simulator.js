/*
 * Where the Random Battle generator comes from.
 *
 * Everything that samples teams — the joint tables, the joint benchmark, the
 * rival benchmark, the calibration probe — needs the SAME generator the live
 * server runs, because the marginals we fetch from pkmn/randbats are produced
 * by exactly that. Use a different one and the two halves of the model
 * describe two different games.
 *
 * `pokemon-showdown` on npm is a release snapshot, and it lags master by
 * months. Measured on 2026-12-20 against a master checkout built the same day:
 *
 *     gen9randombattle                   77 species differ
 *     gen9championsrandomdoublesbattle  355 species differ
 *
 * That is not a rounding error — in Champions doubles the npm release and the
 * live server barely agree on which Pokemon the format contains. It is also
 * why test/rivals.test.js carries a `matchesPublishedSet` guard that skips
 * generated sets the live data no longer considers possible: a workaround for
 * this, from September 2026, which stops the benchmark grading honest
 * predictions as errors but cannot fix the tables themselves.
 *
 * So: prefer a built master checkout when one is available, and say which one
 * was used so a surprising benchmark number can be traced to its generator.
 * The npm package stays the fallback, because requiring every contributor to
 * build the simulator to run the tests would be worse than a stale table.
 *
 * To use master:
 *     git clone --depth 1 https://github.com/smogon/pokemon-showdown.git ps
 *     cd ps && npm install && node build
 *     RS_PS_DIST=$PWD/dist/sim node scripts/build-joint.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

function load() {
  const explicit = process.env.RS_PS_DIST;
  if (explicit) {
    const entry = path.join(explicit, 'index.js');
    if (!fs.existsSync(entry)) {
      throw new Error('RS_PS_DIST is set to ' + explicit +
        ' but there is no index.js there — was `node build` run in that checkout?');
    }
    return { lib: require(entry), source: 'master (' + explicit + ')', isMaster: true };
  }
  return { lib: require('pokemon-showdown'), source: 'npm release', isMaster: false };
}

let cached = null;
function sim() {
  if (!cached) cached = load();
  return cached;
}

module.exports = {
  /** The simulator library — same shape either way ({ Teams, Dex, ... }). */
  get lib() { return sim().lib; },
  get Teams() { return sim().lib.Teams; },
  get Dex() { return sim().lib.Dex; },
  /** Human-readable provenance, for a line in the output. */
  get source() { return sim().source; },
  get isMaster() { return sim().isMaster; },
  /** One line worth printing at the top of anything that samples teams. */
  banner: function () {
    const s = sim();
    return 'generator: ' + s.source +
      (s.isMaster ? '' : '  (set RS_PS_DIST to a built master checkout to match the live server)');
  }
};
