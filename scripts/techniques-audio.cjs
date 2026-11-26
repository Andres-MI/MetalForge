// Real-audio check of Diana: the WAV from scripts/make-techniques-wav.ts is the microphone (the whole chain: AudioWorklet ->
// Web Worker detector with the fast pitch track -> Judge). Diana is untimed, so every technique should be caught. Math.random is
// fixed so the game's seed is 424242 (floor(0.424242 * 1e6)).
// Usage: node scripts/techniques-audio.cjs <wav> [url] [guitar|bass4|bass5] [level]
const { chromium } = require('playwright');
const { resolve } = require('node:path');

const wav = resolve(process.argv[2]);
const url = process.argv[3] ?? 'http://localhost:5195/';
const instrument = process.argv[4] ?? 'guitar';
const level = process.argv[5] ?? '3';
const ev = (page, fn, a) => page.evaluate(fn, a);

async function pressUntil(page, key, id) {
  for (let i = 0; i < 14 && (await ev(page, () => window.__metalforge.selected)) !== id; i++) {
    await page.keyboard.press(key);
    await page.waitForTimeout(150);
  }
}
async function waitScene(page, name, t = 8000) {
  await page.waitForFunction((n) => window.__metalforge.scene === n, name, { timeout: t });
  await page.waitForTimeout(250);
}

(async () => {
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`],
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    Math.random = () => 0.424242;
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + (url.includes('?') ? '&' : '?') + 'curso=abierto');
  await page.waitForFunction(() => ['picker', 'hub'].includes(window.__metalforge?.scene));
  if ((await ev(page, () => window.__metalforge.scene)) === 'picker') {
    await pressUntil(page, 'ArrowRight', instrument);
    await page.keyboard.press('Enter');
  }
  await waitScene(page, 'hub');
  await pressUntil(page, 'ArrowRight', 'techniques');
  await page.keyboard.press('Enter');
  await waitScene(page, 'modechoice');
  await pressUntil(page, 'ArrowRight', 'learn');
  await page.keyboard.press('Enter');
  await waitScene(page, 'levelselect');
  await pressUntil(page, 'ArrowRight', level);
  await page.keyboard.press('Enter');
  await waitScene(page, 'diana');
  const progress = [];
  let last = null;
  for (let i = 0; i < 80; i++) {
    await page.waitForTimeout(500);
    const d = await ev(page, () => window.__metalforge.diana);
    const sc = await ev(page, () => window.__metalforge.scene);
    if (sc === 'results') break;
    if (d && (!last || d.caught !== last.caught || d.index !== last.index || d.hint !== last.hint)) progress.push({ t: (i + 1) / 2, index: d.index, caught: d.caught, skipped: d.skipped, hint: d.hint, reached: d.reached });
    last = d;
    if (i === 12) await page.screenshot({ path: `test-results/techniques-audio-${instrument}-${level}.png` });
  }
  await page.waitForTimeout(1500);
  const results = await ev(page, () => window.__metalforge.results);
  console.log(JSON.stringify({ instrument, level, progress, results, errors }, null, 1));
  await browser.close();
})();
