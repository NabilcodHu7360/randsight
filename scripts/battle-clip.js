/* Record the panel through a real battle, as frames, then encode.
 *
 * The panel half of a demo video does not need to be filmed: these frames come
 * from the same pipeline the tests use -- protocol frames from
 * test/fixtures/battles.json driven through inject.js -> content.js -> ui.js --
 * so every state shown is one the panel genuinely produced, and the exact turn
 * a feature fires can be chosen rather than waited for.
 *
 *   node scripts/battle-clip.js [singles|doubles] [tab]
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 8795;
const OUT = path.join(ROOT, 'docs', 'clip');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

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
  const tab = process.argv[3] || 'Sets';
  const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/battles.json'), 'utf8'));
  const b = fx.battles.filter(x => x.kind === kind).sort((p, q) => q.turns - p.turns)[0];
  const roomid = 'battle-' + b.format + '-' + b.seed.join('');
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  await new Promise(r => server.listen(PORT, r));
  const browser = await chromium.launch({ ...require('../test/chromium') });
  const W = 440, H = 1000;
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  await page.goto(`http://127.0.0.1:${PORT}/test/harness.html?socket=1&noclient=1`);
  // The harness prints its own status line ("harness ready -- mock battle...")
  // which has no business in a demo. Hide everything that is not the panel.
  await page.addStyleTag({ content:
    'html,body{background:#0c0f16!important;margin:0;overflow:hidden}' +
    'body > *:not(#rs-panel){display:none!important}' +
    '#rs-panel{position:static!important;margin:4px!important;' +
    'width:' + (W - 8) + 'px!important;max-height:' + (H - 8) + 'px!important}' });
  await page.waitForFunction(() => window.__harness && window.__harness.pushFrame, { timeout: 20000 });

  let n = 0, shot = 0;
  const HOLD = 6;                       // frames held per turn, ~0.5s at 12fps
  for (const f of framesFor(b.log, roomid)) {
    await page.evaluate(fr => window.__harness.pushFrame('a' + JSON.stringify([fr])), f.frame);
    if (!f.turn) continue;
    await page.evaluate(t => window.__harness.showTab(t), tab);
    if (tab === 'Sets') await page.evaluate(() => window.__harness.openAll());
    // Let the bars finish growing, or the clip is all stumps.
    await page.evaluate(() => Promise.all(
      (document.getAnimations ? document.getAnimations() : []).map(a => a.finished.catch(() => {}))));
    await page.waitForTimeout(90);
    // A FIXED region, not the element. The panel grows as cards open, and
    // ffmpeg's image2 input takes its stream size from the first frame -- so
    // element screenshots made every later frame get squashed to the height of
    // turn one, which crushed 10px text into an unreadable band.
    const buf = await page.screenshot({ clip: { x: 0, y: 0, width: W, height: H } });
    for (let k = 0; k < HOLD; k++) {
      fs.writeFileSync(path.join(OUT, String(++n).padStart(4, '0') + '.png'), buf);
    }
    shot++;
  }
  await browser.close(); server.close();

  // One size for the whole clip: the panel grows as cards open, and ffmpeg
  // needs every frame identical, so pad to the tallest rather than scaling
  // (scaling would soften text that is 10px to begin with).
  const mp4 = path.join(ROOT, 'docs', `randsight-${kind}-${tab.toLowerCase()}.mp4`);
  execFileSync('ffmpeg', ['-y', '-framerate', '12', '-i', path.join(OUT, '%04d.png'),
    '-vf', 'format=yuv420p',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', mp4], { stdio: 'pipe' });
  const gif = mp4.replace('.mp4', '.gif');
  execFileSync('ffmpeg', ['-y', '-i', mp4, '-vf',
    'fps=10,scale=440:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse', gif], { stdio: 'pipe' });

  console.log(`${b.format} seed ${b.seed[0]} · ${b.turns} turns · ${shot} states · ${n} frames`);
  console.log('mp4:', (fs.statSync(mp4).size / 1024).toFixed(0) + ' KB', path.relative(ROOT, mp4));
  console.log('gif:', (fs.statSync(gif).size / 1024).toFixed(0) + ' KB', path.relative(ROOT, gif));
})();
