// Helpers of the browser scripts of Compás and Concierto (strumming-fake.cjs). Walks hall -> cabinet "strum" -> mode -> level.
const { ev, pressUntil, waitScene } = require('./chords-lib.cjs');

/** Opens the page, picks the instrument and enters Compás (learn) or Concierto (practice) at `level` with the virtual-time input. */
async function openStrumming(browser, { url, instrument, mode, level, fake = true }) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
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
  if (fake) await ev(page, () => (window.__metalforge.useFakeInput = true));
  await waitScene(page, 'hub');
  await pressUntil(page, 'ArrowRight', 'strum');
  await page.keyboard.press('Enter');
  await waitScene(page, 'modechoice');
  await pressUntil(page, 'ArrowRight', mode);
  await page.keyboard.press('Enter');
  await waitScene(page, 'levelselect');
  await pressUntil(page, 'ArrowRight', String(level));
  await page.keyboard.press('Enter');
  await waitScene(page, mode === 'learn' ? 'compas' : 'concierto');
  return { ctx, page, errors };
}

module.exports = { ev, openStrumming, waitScene };
