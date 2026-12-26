/* Screenshots of the panel at several points in one real battle, every tab.
   Drives the full pipeline — inject.js protocol reader -> content.js ->
   ui.js — with frames from test/fixtures/battles.json, so what is pictured is
   what the panel would actually have shown on that turn. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 8755;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const OUT = path.join(ROOT, 'docs', 'battle-shots');

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

function framesFor(log, roomid) {
  const out = []; let cur = [];
  for (const l of log.split('\n')) {
    if (l.startsWith('|split|') || l.startsWith('>')) continue;
    cur.push(l);
    if (l.startsWith('|turn|') || l.startsWith('|win|') || l.startsWith('|tie')) {
      out.push({ frame: '>' + roomid + '\n' + cur.join('\n'), turn: (l.match(/^\|turn\|(\d+)/) || [])[1] });
      cur = [];
    }
  }
  if (cur.length) out.push({ frame: '>' + roomid + '\n' + cur.join('\n'), turn: null });
  return out;
}

(async () => {
  const kind = process.argv[2] || 'singles';
  const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/battles.json'), 'utf8'));
  const b = fixture.battles.find(x => x.kind === kind && x.turns >= 18) || fixture.battles.find(x => x.kind === kind);
  const roomid = 'battle-' + b.format + '-' + b.seed.join('');
  const frames = framesFor(b.log, roomid);
  fs.mkdirSync(OUT, { recursive: true });

  await new Promise(r => server.listen(PORT, r));
  const browser = await chromium.launch({ ...require('../test/chromium') });
  const page = await browser.newPage({ viewport: { width: 520, height: 1000 }, deviceScaleFactor: 2 });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  // Protocol reader alone: the real battle advances, but |request| is never
  // parsed so there is no "your team" and Damage/Switch cannot compute. That
  // is correct for a spectator, and it is what the shots should show.
  await page.goto(`http://127.0.0.1:${PORT}/test/harness.html?socket=1&noclient=1`);
  await page.waitForFunction(() => window.__harness && typeof window.__harness.pushFrame === 'function', { timeout: 20000 });

  const TABS = (process.env.RS_TABS || 'Sets,Damage,Switch').split(',');
  const want = new Set(['1', '5', '10', '15', String(Math.max(1, b.turns - 1))]);
  const shots = [];
  for (const f of frames) {
    await page.evaluate(fr => window.__harness.pushFrame('a' + JSON.stringify([fr])), f.frame);
    if (!f.turn || !want.has(f.turn)) continue;
    await page.waitForTimeout(700);
    for (const tab of TABS) {
      await page.evaluate(t => window.__harness.showTab(t), tab);
      await page.waitForTimeout(350);
      if (tab === 'Sets') { await page.evaluate(() => window.__harness.openAll()); await page.waitForTimeout(300); }
      // The bars grow in with rs-grow (240ms) and a re-render restarts it, so
      // a fixed delay catches them part-grown: Make It Rain measured 113px
      // mid-flight against 368px settled, and every Damage screenshot produced
      // before this understated them. Wait on the animations themselves, the
      // same lesson the a11y suite learned when it measured the entrance fade
      // at opacity 0.
      await page.evaluate(() => Promise.all(
        (document.getAnimations ? document.getAnimations() : []).map(a => a.finished.catch(() => {}))
      ));
      await page.waitForTimeout(120);
      const el = await page.$('#rs-panel');
      if (!el) continue;
      const name = `${kind}-turn${String(f.turn).padStart(2, '0')}-${tab.toLowerCase()}.png`;
      await el.screenshot({ path: path.join(OUT, name) });
      const bx = await el.boundingBox();
      shots.push({ name, turn: f.turn, tab, h: Math.round(bx.height) });
    }
  }
  console.log(`${b.format}  seed ${b.seed[0]}  ${b.turns} turns`);
  shots.forEach(s => console.log(`  turn ${String(s.turn).padStart(3)}  ${s.tab.padEnd(7)} ${String(s.h).padStart(4)}px  ${s.name}`));
  console.log('page errors:', errs.length ? errs[0].slice(0, 120) : 'none');
  await browser.close(); server.close();
})();
