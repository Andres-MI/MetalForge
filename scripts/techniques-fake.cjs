// Plays Diana and Cohete deterministically with the fake input (window.__metalforge.fake.technique) and takes screenshots.
// Diana: level 1 (slides): a wrong pluck, a jump instead of a glide, the right slide, skip, a perfect round to the results;
// level 5 (legato): picks instead of legato (accepted, not clean); level 6 (bends): half a bend (waits), 20 cents flat (accepted,
// not clean), a perfect bend; level 8 (bend and release). Cohete: a perfect run through its three stretches, mistakes (wrong
// attempts halve the combo, crash when the time is over), a silent run (hearts -> slower restart -> results) and level 10 on
// the beat. Exits with code 1 if anything fails.
// Usage: node scripts/techniques-fake.cjs [url] [guitar|bass4|bass5] [diana|cohete|all]   (dev server running)
const { chromium } = require('playwright');
const { ev, pressUntil, waitScene } = require('./chords-lib.cjs');

const url = process.argv[2] ?? 'http://localhost:5195/';
const instrument = process.argv[3] ?? 'guitar';
const only = process.argv[4] ?? 'all';
const isBass = instrument !== 'guitar';
const failures = [];
const check = (cond, what) => {
  if (!cond) {
    failures.push(what);
    console.log('  FALLO:', what);
  }
};
const log = (...a) => console.log(...a);
const frames = (page, ms = 120) => page.waitForTimeout(ms);
const dianaHook = (page) => ev(page, () => window.__metalforge.diana);
const coheteHook = (page) => ev(page, () => window.__metalforge.cohete);
// The fake control disappears when the scene ends (the results screen): the helpers then do nothing.
const advance = async (page, s) => {
  await ev(page, (x) => window.__metalforge.fake?.advance(x), s);
  await frames(page, 40);
};
const advanceToBeat = async (page, b) => {
  await ev(page, (x) => window.__metalforge.fake?.advanceToBeat(x), b);
  await frames(page, 40);
};
const shot = (page, name) => page.screenshot({ path: `test-results/techniques-${name}-${instrument}.png` });
const results = (page) => ev(page, () => window.__metalforge.results);
const scene = (page) => ev(page, () => window.__metalforge.scene);
/** Plays the technique the session waits for (mistake: pitch | half | flat | pick | step) and advances the time it lasts. */
async function play(page, opts = {}, extra = 0.5) {
  // Between stretches the session is not waiting for a technique: nothing to play then.
  const d = await ev(page, (o) => { try { return window.__metalforge.fake.technique(o); } catch { return -1; } }, opts);
  await advance(page, d < 0 ? 0.5 : d + extra);
  return d;
}

async function until(page, pred, what, { tries = 60, ms = 100 } = {}) {
  for (let i = 0; i < tries; i++) {
    if (await pred()) return true;
    await frames(page, ms);
  }
  check(false, `timeout: ${what}`);
  return false;
}

/** Opens the page, picks the instrument and walks hall -> techniques cabinet -> mode -> level. */
async function openGame(browser, mode, level) {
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
  await ev(page, () => (window.__metalforge.useFakeInput = true));
  await waitScene(page, 'hub');
  await pressUntil(page, 'ArrowRight', 'techniques');
  await page.keyboard.press('Enter');
  await waitScene(page, 'modechoice');
  await pressUntil(page, 'ArrowRight', mode);
  await page.keyboard.press('Enter');
  await waitScene(page, 'levelselect');
  await pressUntil(page, 'ArrowRight', String(level));
  await page.keyboard.press('Enter');
  await waitScene(page, mode === 'learn' ? 'diana' : 'cohete');
  return { ctx, page, errors };
}

// ---------------------------------------------------------------- Diana
async function dianaSlides(browser) {
  log(`\n== Diana nivel 1: slides (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, 'learn', 1);
  await advance(page, 0.3);
  await frames(page, 400);
  await shot(page, 'diana-espera');
  let d = await dianaHook(page);
  check(d.total === 6 && d.index === 0 && d.technique === 'slide', `diana: estado inicial (${JSON.stringify(d)})`);
  check(d.goals.length === 2 && d.goals[0] === 0 && Math.abs(d.goals[1]) === 200, `diana: la meta del nivel 1 es un slide de dos trastes (${d.goals})`);

  // A wrong pluck: a hint, the target stays.
  await play(page, { mistake: 'pitch' }, 0.6);
  d = await dianaHook(page);
  log('  nota equivocada:', d.hint);
  check(d.index === 0 && d.hint.startsWith('Tocaste'), `diana: nota equivocada -> aviso y se queda (${d.hint}, index ${d.index})`);
  await shot(page, 'diana-nota-equivocada');

  // A jump where a glide was asked.
  await play(page, { mistake: 'step' }, 0.8);
  d = await dianaHook(page);
  log('  salto en vez de slide:', d.hint);
  check(d.index === 0 && d.hint.includes('Desliza'), `diana: salto en vez de slide -> aviso (${d.hint})`);

  // The right slide, with a mid-play screenshot.
  const dur = await ev(page, (o) => window.__metalforge.fake.technique(o), {});
  await advance(page, 0.6);
  d = await dianaHook(page);
  check(d.cents !== null && d.reached >= 1, `diana: durante el slide el tono se ve en la gráfica (${d.cents} cents, alcanzadas ${d.reached})`);
  await shot(page, 'diana-slide-a-medias');
  await advance(page, dur + 0.5 - 0.6);
  d = await dianaHook(page);
  check(d.index === 1 && d.caught === 1, `diana: slide bien hecho -> siguiente (index ${d.index}, caught ${d.caught})`);
  await frames(page, 250);
  await shot(page, 'diana-en-la-diana');

  // Skip one.
  await page.keyboard.press('s');
  await frames(page, 200);
  d = await dianaHook(page);
  check(d.skipped === 1 && d.index === 2, `diana: S salta (skipped ${d.skipped}, index ${d.index})`);

  // The rest, perfect.
  for (let i = 2; i < 6; i++) await play(page, {}, 0.4);
  await until(page, async () => (await scene(page)) === 'results', 'diana: resultados', { tries: 80 });
  const r = await results(page);
  log('  resultados:', JSON.stringify(r));
  check(r && r.hits === 5 && r.miss === 1, `diana: resultados 5 aciertos y 1 saltado (${JSON.stringify(r)})`);
  check(errors.length === 0, `diana: sin errores de consola (${errors.slice(0, 2).join(' | ')})`);
  await ctx.close();
}

async function dianaLegato(browser) {
  log(`\n== Diana nivel 5: ligados en serie (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, 'learn', 5);
  await advance(page, 0.3);
  let d = await dianaHook(page);
  check(d.technique === 'legato' && d.path.length >= 3, `diana: nivel 5 son ligados en serie (${d.technique}, ${d.path})`);
  // Picks instead of legato: accepted but the target is not clean (the summary shows it at the end).
  await play(page, { mistake: 'pick' }, 0.5);
  d = await dianaHook(page);
  check(d.index === 1 && d.caught === 1, `diana: con púa vale (index ${d.index})`);
  await frames(page, 300);
  await shot(page, 'diana-ligados-con-puas');
  await play(page, {}, 0.5);
  d = await dianaHook(page);
  check(d.index === 2 && d.caught === 2, `diana: ligados bien hechos (index ${d.index})`);
  for (let i = 2; i < 6; i++) await play(page, {}, 0.4);
  await until(page, async () => (await scene(page)) === 'results', 'diana ligados: resultados', { tries: 80 });
  const r = await results(page);
  check(r && r.hits === 6, `diana ligados: seis aciertos (${JSON.stringify(r)})`);
  check(r && r.stars <= 2, `diana ligados: con una púa no son tres estrellas (${r?.stars})`);
  check(errors.length === 0, `diana ligados: sin errores de consola (${errors.slice(0, 2).join(' | ')})`);
  await ctx.close();
}

async function dianaBends(browser) {
  log(`\n== Diana nivel 6: bends (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, 'learn', 6);
  await advance(page, 0.3);
  let d = await dianaHook(page);
  check(d.technique === 'bend' && d.goals.length === 2 && d.goals[1] === 100, `diana: nivel 6 es un bend de medio tono (${d.technique}, ${d.goals})`);
  // Half a bend: it never completes.
  await play(page, { mistake: 'half' }, 1);
  d = await dianaHook(page);
  check(d.index === 0 && d.caught === 0, `diana: medio bend no completa (index ${d.index})`);
  await shot(page, 'diana-bend-corto');
  // 20 cents flat: accepted (within 25) but not clean.
  await play(page, { mistake: 'flat' }, 0.6);
  d = await dianaHook(page);
  check(d.index === 1, `diana: bend 20 cents bajo vale (index ${d.index})`);
  // A good bend, with a mid-play screenshot.
  const dur = await ev(page, (o) => window.__metalforge.fake.technique(o), {});
  await advance(page, 0.55);
  await shot(page, 'diana-bend-a-medias');
  await advance(page, dur + 0.5 - 0.55);
  d = await dianaHook(page);
  check(d.index === 2, `diana: bend bien hecho (index ${d.index})`);
  for (let i = 2; i < 6; i++) await play(page, {}, 0.4);
  await until(page, async () => (await scene(page)) === 'results', 'diana bends: resultados', { tries: 80 });
  check(errors.length === 0, `diana bends: sin errores de consola (${errors.slice(0, 2).join(' | ')})`);
  await ctx.close();

  log(`\n== Diana nivel 8: bend y suelta (${instrument}) ==`);
  const o = await openGame(browser, 'learn', 8);
  await advance(o.page, 0.3);
  d = await dianaHook(o.page);
  check(d.technique === 'bend' && d.goals.length === 3 && d.goals[2] === 0, `diana: nivel 8 vuelve a la nota (${d.goals})`);
  const dur2 = await ev(o.page, (x) => window.__metalforge.fake.technique(x), {});
  await advance(o.page, 1.0);
  await shot(o.page, 'diana-bend-y-suelta-a-medias');
  await advance(o.page, dur2 + 0.5 - 1.0);
  d = await dianaHook(o.page);
  check(d.index === 1, `diana: bend y suelta (index ${d.index})`);
  check(o.errors.length === 0, `diana nivel 8: sin errores de consola (${o.errors.slice(0, 2).join(' | ')})`);
  await o.ctx.close();
}

// ---------------------------------------------------------------- Cohete
async function coheteRun(browser) {
  log(`\n== Cohete nivel 1: partida perfecta (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, 'practice', 1);
  await advance(page, 1.8);
  await frames(page, 400);
  await shot(page, 'cohete-inicio');
  let h = await coheteHook(page);
  check(h.wave === 1 && h.hearts === 3 && h.gate && h.gate.index === 0, `cohete: estado inicial (${JSON.stringify(h)})`);
  check(h.remaining > 0 && h.remaining < h.limit + 0.1, `cohete: cuenta atrás de la puerta (${h.remaining} de ${h.limit})`);
  const limit0 = h.limit;

  // A first gate: wrong pluck halves the combo (none yet) but costs cleanliness; then the right technique.
  await advance(page, 0.4);
  await play(page, { mistake: 'pitch' }, 0.5);
  h = await coheteHook(page);
  check(h.gate && h.gate.index === 0 && h.hearts === 3, `cohete: una nota equivocada no cuesta corazón (${h.hearts})`);
  const dur = await ev(page, (o) => window.__metalforge.fake.technique(o), {});
  await advance(page, 0.7);
  await shot(page, 'cohete-a-medias');
  await advance(page, dur + 0.5 - 0.7);
  h = await coheteHook(page);
  check(h.gate && h.gate.index === 1 && h.score > 0, `cohete: puerta superada con intento previo (score ${h.score}, gate ${h.gate?.index})`);
  const unclean = h.score;
  check(h.combo === 0, `cohete: pasar tras un fallo no sube la racha (${h.combo})`);

  // The rest of the stretch, clean: combo grows and a clean gate beats the unclean one.
  await advance(page, 0.6);
  for (let i = 1; i < 6; i++) await play(page, {}, 0.7);
  h = await coheteHook(page);
  check(h.combo >= 4, `cohete: racha de puertas limpias (${h.combo})`);
  check(h.score > unclean * 2, `cohete: una puerta limpia vale más que una sucia (${h.score} vs ${unclean})`);
  await until(page, async () => (await coheteHook(page))?.wave === 2 || (await scene(page)) !== 'cohete', 'cohete: tramo 2', { tries: 40 });
  await shot(page, 'cohete-tramo-2');
  h = await coheteHook(page);
  check(h.wave === 2, `cohete: pasa al tramo 2 (${h.wave})`);
  check(h.limit <= limit0, `cohete: el tiempo se adapta hacia abajo con juego limpio (${h.limit} <= ${limit0})`);

  // Let one gate crash: the heart is lost and the combo cleared.
  await advance(page, 2.5);
  h = await coheteHook(page);
  const t = h.remaining ?? 0;
  await advance(page, t + 0.8);
  h = await coheteHook(page);
  check(h.hearts === 2 && h.combo === 0, `cohete: una puerta que llega cuesta un corazón (${h.hearts}, racha ${h.combo})`);
  await shot(page, 'cohete-choque');

  // Finish: play every remaining gate until the results.
  for (let guard = 0; guard < 40 && (await scene(page)) === 'cohete'; guard++) {
    const g = await coheteHook(page);
    if (g && g.gate && g.remaining !== null) await play(page, {}, 0.7);
    else await advance(page, 0.6);
  }
  await until(page, async () => (await scene(page)) === 'results', 'cohete: resultados', { tries: 60 });
  const r = await results(page);
  log('  resultados:', JSON.stringify(r));
  check(r && r.arcade && r.arcade.score > 0, `cohete: resultados con puntos (${JSON.stringify(r?.arcade)})`);
  await shot(page, 'cohete-resultados');
  check(errors.length === 0, `cohete: sin errores de consola (${errors.slice(0, 2).join(' | ')})`);
  await ctx.close();
}

async function coheteSilent(browser) {
  log(`\n== Cohete nivel 1: en silencio (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, 'practice', 1);
  await advance(page, 1.8);
  let h = await coheteHook(page);
  const limit0 = h.limit;
  let sawRestart = false;
  let hearts = 3;
  for (let guard = 0; guard < 200 && (await scene(page)) === 'cohete'; guard++) {
    await advance(page, 2);
    h = await coheteHook(page);
    if (h && h.banner === 'Otra vez, más despacio' && !sawRestart) {
      sawRestart = true;
      check(h.restarts === 1 && h.hearts === 3, `cohete silencio: se reinicia con los corazones llenos (${h.restarts}, ${h.hearts})`);
      check(h.limit > limit0, `cohete silencio: el reinicio da más tiempo (${h.limit} > ${limit0})`);
      await shot(page, 'cohete-reinicio-mas-lento');
    }
    if (h) hearts = Math.min(hearts, h.hearts);
  }
  check(sawRestart, 'cohete silencio: hubo un reinicio más lento');
  check(hearts === 0 || sawRestart, 'cohete silencio: se perdieron los corazones');
  await until(page, async () => (await scene(page)) === 'results', 'cohete silencio: resultados', { tries: 80 });
  const r = await results(page);
  check(r && r.stars === 0, `cohete silencio: cero estrellas (${r?.stars})`);
  check(errors.length === 0, `cohete silencio: sin errores de consola (${errors.slice(0, 2).join(' | ')})`);
  await ctx.close();
}

async function coheteTimed(browser) {
  log(`\n== Cohete nivel 10: a tempo (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, 'practice', 10);
  await advanceToBeat(page, -2);
  let h = await coheteHook(page);
  check(h.remaining === null && h.gate && h.gate.index === 0, `cohete a tempo: las puertas llegan con el pulso (${JSON.stringify(h.gate)})`);
  await shot(page, 'cohete-a-tempo');
  for (let guard = 0; guard < 8 && (await scene(page)) === 'cohete'; guard++) {
    h = await coheteHook(page);
    if (!h || !h.gate) break;
    const beats = await ev(page, () => window.__metalforge.fake.targetBeats());
    const beat = beats[h.gate.index];
    await advanceToBeat(page, beat - 0.2);
    const d = await ev(page, () => { try { return window.__metalforge.fake.technique({}); } catch (e) { return String(e && e.stack); } });
    if (typeof d === 'string') { log('  technique falló:', d.slice(0, 400)); break; }
    await advanceToBeat(page, beat + 2.4);
    h = await coheteHook(page);
    log('  gate', beat, 'score', h?.score, 'hearts', h?.hearts);
  }
  h = await coheteHook(page);
  check(!h || (h.hearts === 3 && h.score > 0), `cohete a tempo: un tramo perfecto no pierde corazones (${JSON.stringify(h && { hearts: h.hearts, score: h.score })})`);
  check(errors.length === 0, `cohete a tempo: sin errores de consola (${errors.slice(0, 2).join(' | ')})`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    if (only === 'all' || only === 'diana') {
      await dianaSlides(browser);
      await dianaLegato(browser);
      await dianaBends(browser);
    }
    if (only === 'all' || only === 'cohete') {
      await coheteRun(browser);
      await coheteSilent(browser);
      await coheteTimed(browser);
    }
  } finally {
    await browser.close();
  }
  console.log(failures.length ? `\n${failures.length} fallos` : '\nTodo bien');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
