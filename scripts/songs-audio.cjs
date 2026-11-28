// Real-audio check of the song player: the WAV of scripts/make-songs-wav.ts (notes of the Intro of Faro) is the microphone, the band
// is rendered by alphaTab and played on the real AudioContext at beat 0 (the output goes to a null device in headless Chromium),
// and the detector + Judge score what the "player" does. The WAV starts when the capture opens, not on beat 0, so do not expect
// millisecond precision (see docs/JUEGOS.md): this checks the whole real chain runs, the band starts and notes are heard.
// Usage: npx tsx scripts/make-songs-wav.ts test-results/songs.wav [instrument] [lead] && node scripts/songs-audio.cjs test-results/songs.wav [url] [guitar|bass4|bass5]
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const wav = path.resolve(process.argv[2]);
const url = process.argv[3] ?? 'http://localhost:5199/';
const instrument = process.argv[4] ?? 'guitar';
const ev = (page, fn, a) => page.evaluate(fn, a);
const failures = [];
const check = (cond, msg) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!cond) failures.push(msg);
};

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'metalforge-songs-'));
  execFileSync('npx', ['tsx', 'scripts/make-songs.ts', dir], { stdio: 'ignore' });
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`, '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + (url.includes('?') ? '&' : '?') + 'curso=abierto');
  await page.waitForFunction(() => ['picker', 'hub'].includes(window.__metalforge?.scene), null, { timeout: 15000 });
  if ((await ev(page, () => window.__metalforge.scene)) === 'picker') {
    for (let i = 0; i < 4 && (await ev(page, () => window.__metalforge.selected)) !== instrument; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
  }
  await page.waitForFunction(() => window.__metalforge.scene === 'hub' && window.__metalforge.course && window.__metalforge.selected, null, { timeout: 8000 });
  for (let i = 0; i < 14 && (await ev(page, () => window.__metalforge.selected)) !== 'songs'; i++) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(120);
  }
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__metalforge.scene === 'songs');
  await page.waitForTimeout(300);
  await page.setInputFiles('#metalforge-song-file', { name: 'faro.gp', mimeType: 'application/octet-stream', buffer: fs.readFileSync(path.join(dir, 'faro.gp')) });
  await page.waitForFunction(() => window.__metalforge.songs.items.length === 1, null, { timeout: 20000 });
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__metalforge.song && window.__metalforge.song.stage === 'setup', null, { timeout: 20000 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight'); // Intro
  await page.waitForTimeout(200);
  const sec = await ev(page, () => window.__metalforge.song.sectionName);
  check(sec === 'Intro', `sección ${sec}`);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__metalforge.song.stage === 'play', null, { timeout: 30000 });
  await page.waitForTimeout(800);
  const audio = await ev(page, () => window.__metalforge.song.audio);
  check(audio && audio.started, 'la banda empezó en el AudioContext real');
  check(audio && audio.peak > 0.01, `la banda no está en silencio (pico ${audio && audio.peak.toFixed(2)})`);
  await page.screenshot({ path: `test-results/songs-audio-${instrument}-juego.png` });
  await page.waitForFunction(() => window.__metalforge.scene === 'results', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const r = await ev(page, () => window.__metalforge.results);
  const hooksAudio = await ev(page, () => window.__metalforge.audio);
  console.log('juzgado', JSON.stringify(await ev(page, () => window.__metalforge.judged.map((j) => `${j.index}:${j.judgement}:${j.deltaMs}:${j.heard}`))));
  console.log('resultados', JSON.stringify(r), 'audio', JSON.stringify(hooksAudio));
  check(r && r.hits + r.early + r.late >= 10, `se oyeron las notas del micrófono (${r && r.hits} a tiempo, ${r && r.early} pronto, ${r && r.late} tarde, ${r && r.miss} sin tocar de 16)`);
  await page.screenshot({ path: `test-results/songs-audio-${instrument}-resultados.png` });
  check(errors.length === 0, `sin errores de consola (${errors.slice(0, 3).join(' | ')})`);
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (failures.length) {
    console.log(`\n${failures.length} comprobaciones fallidas`);
    process.exit(1);
  }
  console.log('\nTodo bien.');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
