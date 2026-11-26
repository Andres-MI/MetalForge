// Plays Cartógrafo and Código deterministically with the fake input (window.__metalforge.fake) and takes screenshots.
// Cartógrafo: wrong note (it says which one you played, nothing is revealed), right note (the map reveals the cell), skip,
// perfect round to results; any octave (levels 6-8: another octave is right and reveals every cell of the name), exact octave
// (level 9: another octave is a wrong note), level 10 on tempo. Código: perfect run (three waves) and the same with another
// octave, wrong notes (combo falls, the enemy stays), a note of a higher enemy (it says to play the lowest first), silence
// (hearts -> "Otra vez, más despacio" with a slower fall -> after the retries, results). On bass the notes are the same ones
// (fake.pluckNote). Exits with code 1 if anything fails.
// Usage: node scripts/fretboard-fake.cjs [url] [guitar|bass4|bass5] [cartografo|codigo|all]   (dev server running)
const { chromium } = require('playwright');
const { ev, pressUntil, waitScene } = require('./chords-lib.cjs');

const url = process.argv[2] ?? 'http://localhost:5197/';
const instrument = process.argv[3] ?? 'guitar';
const only = process.argv[4] ?? 'all';
const failures = [];
const check = (cond, what) => {
  if (!cond) {
    failures.push(what);
    console.log('  FALLO:', what);
  }
};
const log = (...a) => console.log(...a);
const mapHook = (page) => ev(page, () => window.__metalforge.cartografo);
const codeHook = (page) => ev(page, () => window.__metalforge.codigo);
const frames = (page, ms = 120) => page.waitForTimeout(ms);
const advance = async (page, s) => {
  await ev(page, (x) => window.__metalforge.fake.advance(x), s);
  await frames(page, 40);
};
const pluck = async (page, midi, wait = 0.35) => {
  await ev(page, (n) => window.__metalforge.fake.pluckNote(n), midi);
  await advance(page, wait);
};
const shot = (page, name) => page.screenshot({ path: `test-results/fretboard-${name}-${instrument}.png` });
const results = (page) => ev(page, () => window.__metalforge.results);
const scene = (page) => ev(page, () => window.__metalforge.scene);

async function until(page, pred, what, { tries = 60, ms = 100 } = {}) {
  for (let i = 0; i < tries; i++) {
    if (await pred()) return true;
    await frames(page, ms);
  }
  check(false, `timeout: ${what}`);
  return false;
}

/**
 * Opens the page, picks the instrument and walks hall -> cabinet -> mode -> level.
 * The cabinet has no module in the course yet, so it is lit by `?curso=abierto` (see hub.ts).
 */
async function openGame(browser, { mode, level }) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + (url.includes('?') ? '&' : '?') + 'curso=abierto');
  await page.waitForFunction(() => ['picker', 'hub'].includes(window.__metalforge?.scene));
  if ((await scene(page)) === 'picker') {
    await pressUntil(page, 'ArrowRight', instrument);
    await page.keyboard.press('Enter');
  }
  await ev(page, () => (window.__metalforge.useFakeInput = true));
  await waitScene(page, 'hub');
  await pressUntil(page, 'ArrowRight', 'fretboard');
  await page.keyboard.press('Enter');
  await waitScene(page, 'modechoice');
  await pressUntil(page, 'ArrowRight', mode);
  await page.keyboard.press('Enter');
  await waitScene(page, 'levelselect');
  await pressUntil(page, 'ArrowRight', String(level));
  await page.keyboard.press('Enter');
  await waitScene(page, mode === 'learn' ? 'cartografo' : 'codigo');
  return { ctx, page, errors };
}

/** A MIDI note that is not any answer of the asked note (a semitone away from the lowest answer, never a right pitch). */
const wrongOf = (ask) => {
  let m = ask.answers[0] + 1;
  while (ask.answers.includes(m) || ask.answers.some((a) => (a - m) % 12 === 0)) m++;
  return m;
};

// ---------------------------------------------------------------- Cartógrafo
async function cartoLevel1(browser) {
  log(`\n== Cartógrafo nivel 1 (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, { mode: 'learn', level: 1 });
  await advance(page, 0.5);
  await frames(page, 400);
  let h = await mapHook(page);
  check(h.index === 0 && h.total === 12 && h.cells.length === 0 && h.ask, `cartógrafo: estado inicial (${JSON.stringify(h && { i: h.index, t: h.total, c: h.cells })})`);
  check(/^cuerda /.test(h.ask.detail) && h.ask.string === 0, `cartógrafo: nivel 1 pide la cuerda más grave (${h.ask.detail})`);
  await shot(page, 'cartografo-pregunta');

  // a wrong note: it says which note you played; nothing is revealed and the question stays
  const first = h.ask;
  await pluck(page, wrongOf(first));
  await frames(page, 250);
  h = await mapHook(page);
  log('  nota equivocada:', h.msg, '|', h.heard);
  check(h.index === 0 && h.cells.length === 0, 'cartógrafo: la nota equivocada no revela nada ni avanza');
  check(/^Tocaste /.test(h.msg) && h.heard.length >= 2, `cartógrafo: dice qué nota tocaste (${h.msg})`);
  await shot(page, 'cartografo-equivocada');

  // the right note (the exact pitch of the asked cell)
  await pluck(page, first.answers[0]);
  await frames(page, 300);
  h = await mapHook(page);
  check(h.caught === 1 && h.index === 1 && h.cells.length === 1, `cartógrafo: acierto revela una casilla (${h.caught}/${h.cells.length})`);
  check(h.cells[0] === `0:${first.answers[0] - ({ guitar: 40, bass4: 28, bass5: 23 }[instrument])}`, `cartógrafo: revela la casilla pedida (${h.cells})`);
  await shot(page, 'cartografo-acierto');

  // skip one (S): it shows where it was but does not reveal it
  await page.keyboard.press('s');
  await frames(page, 300);
  h = await mapHook(page);
  check(h.skipped === 1 && h.index === 2 && h.cells.length === 1, `cartógrafo: saltar no revela (${h.skipped}, ${h.cells.length})`);
  check(/^Era /.test(h.msg), `cartógrafo: al saltar dice cuál era (${h.msg})`);
  await shot(page, 'cartografo-saltar');

  // the rest, perfect
  for (let guard = 0; guard < 30; guard++) {
    h = await mapHook(page);
    if (!h || h.over || !h.ask) break;
    await pluck(page, h.ask.answers[0]);
  }
  await until(page, async () => (await scene(page)) === 'results', 'resultados de Cartógrafo', { tries: 80 });
  const r = await results(page);
  log('  resultados:', JSON.stringify(r));
  check(r && r.hits === 11 && r.miss === 1, `cartógrafo: 11 aciertos y 1 saltado (${r && r.hits}/${r && r.miss})`);
  check(errors.length === 0, `cartógrafo nivel 1: errores de consola ${errors.join(' | ')}`);
  await ctx.close();
}

async function cartoAnyOctave(browser) {
  log(`\n== Cartógrafo nivel 6: cualquier octava (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, { mode: 'learn', level: 6 });
  await advance(page, 0.5);
  let h = await mapHook(page);
  check(h.ask.string === null && h.ask.octave === null && h.ask.answers.length >= 2, `octava libre: sin cuerda ni octava (${JSON.stringify(h.ask)})`);
  const answers = h.ask.answers;
  // another octave (the highest one) is right, and it reveals every cell of that name
  await pluck(page, answers[answers.length - 1]);
  await frames(page, 300);
  h = await mapHook(page);
  check(h.caught === 1 && h.index === 1, 'octava libre: otra octava vale');
  check(h.cells.length >= answers.length, `octava libre: revela cada casilla de ese nombre (${h.cells.length} >= ${answers.length})`);
  await shot(page, 'cartografo-octava-libre');
  // every name in turn in whatever octave: the map fills in
  for (let guard = 0; guard < 30; guard++) {
    h = await mapHook(page);
    if (!h || h.over || !h.ask) break;
    await pluck(page, h.ask.answers[guard % h.ask.answers.length]);
  }
  await until(page, async () => (await scene(page)) === 'results', 'resultados nivel 6', { tries: 80 });
  const r = await results(page);
  check(r && r.hits === 12, `octava libre: 12 aciertos (${r && r.hits})`);
  check(errors.length === 0, `octava libre: errores de consola ${errors.join(' | ')}`);
  await ctx.close();
}

async function cartoExactOctave(browser) {
  log(`\n== Cartógrafo nivel 9: octava exacta (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, { mode: 'learn', level: 9 });
  await advance(page, 0.5);
  let h = await mapHook(page);
  check(h.ask.octave !== null && h.ask.answers.length === 1, `octava exacta: pide una octava (${h.ask.name}, ${h.ask.answers})`);
  check(/\d$/.test(h.ask.name), `octava exacta: el nombre lleva la octava (${h.ask.name})`);
  // the same name an octave up is NOT right here
  await pluck(page, h.ask.answers[0] + 12);
  await frames(page, 250);
  h = await mapHook(page);
  check(h.index === 0 && h.cells.length === 0 && /^Tocaste /.test(h.msg), `octava exacta: otra octava no vale (${h.msg})`);
  await shot(page, 'cartografo-octava-exacta');
  await pluck(page, h.ask.answers[0]);
  await frames(page, 250);
  h = await mapHook(page);
  check(h.caught === 1 && h.cells.length >= 1, 'octava exacta: la octava pedida vale y revela sus casillas');
  for (let guard = 0; guard < 30; guard++) {
    h = await mapHook(page);
    if (!h || h.over || !h.ask) break;
    await pluck(page, h.ask.answers[0]);
  }
  await until(page, async () => (await scene(page)) === 'results', 'resultados nivel 9', { tries: 80 });
  check(errors.length === 0, `octava exacta: errores de consola ${errors.join(' | ')}`);
  await ctx.close();
}

async function cartoTimed(browser) {
  log(`\n== Cartógrafo nivel 10: a tempo (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, { mode: 'learn', level: 10 });
  await advance(page, 0.2);
  let h = await mapHook(page);
  check(h.timed, 'a tempo: el nivel 10 tiene reloj');
  const beats = await ev(page, () => window.__metalforge.fake.targetBeats());
  await ev(page, (b) => window.__metalforge.fake.advanceToBeat(b), -2.5);
  await frames(page, 150);
  await shot(page, 'cartografo-cuenta');
  for (let i = 0; i < beats.length; i++) {
    await ev(page, (b) => window.__metalforge.fake.advanceToBeat(b - 1.5), beats[i]);
    await frames(page, 100);
    h = await mapHook(page);
    if (i === 1) await shot(page, 'cartografo-a-tiempo');
    await ev(page, (b) => window.__metalforge.fake.advanceToBeat(b), beats[i]);
    const late = i === 2; // one note 150 ms late
    if (late) await advance(page, 0.15);
    await ev(page, (n) => window.__metalforge.fake.pluckNote(n), h.ask.answers[0]);
    await advance(page, 0.3);
    await frames(page, 100);
  }
  await until(page, async () => (await scene(page)) === 'results', 'resultados de la ronda a tempo', { tries: 80 });
  const r = await results(page);
  log('  resultados:', JSON.stringify(r));
  check(r && r.hits >= beats.length - 2 && r.late >= 1, `a tempo: aciertos y una nota tarde (${r && r.hits}/${r && r.late})`);
  check(errors.length === 0, `a tempo: errores de consola ${errors.join(' | ')}`);
  await ctx.close();
}

// ---------------------------------------------------------------- Código
/** Waits (virtual time) until at least `n` enemies are falling. */
async function foes(page, n = 1, step = 0.25) {
  for (let i = 0; i < 200; i++) {
    const c = await codeHook(page);
    if (c.over) return c;
    if (c.foes.length >= n) return c;
    await advance(page, step);
  }
  check(false, `código: no aparecen ${n} enemigos`);
  return codeHook(page);
}

async function codigoPerfect(browser, level, { octave = false } = {}) {
  log(`\n== Código nivel ${level}: partida perfecta${octave ? ' con otra octava' : ''} (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, { mode: 'practice', level });
  await advance(page, 0.4);
  await frames(page, 300);
  let c = await codeHook(page);
  check(c.hearts === 3 && c.wave === 1 && c.waves === 3, `código: arranque (${JSON.stringify({ h: c.hearts, w: c.wave })})`);
  c = await foes(page, 1);
  await frames(page, 300);
  await shot(page, `codigo-primero-n${level}`);
  c = await foes(page, 2);
  await shot(page, `codigo-dos-n${level}`);
  const seen = { maxFoes: 0, banners: new Set(), best: 0 };
  for (let guard = 0; guard < 600; guard++) {
    if ((await scene(page)) === 'results') break;
    c = await codeHook(page);
    if (!c || c.over) {
      await frames(page, 250);
      continue;
    }
    seen.maxFoes = Math.max(seen.maxFoes, c.foes.length);
    if (c.banner) seen.banners.add(c.banner);
    if (!c.foes.length) {
      await advance(page, 0.25);
      continue;
    }
    if (c.wave === 2 && !seen.shot2) {
      seen.shot2 = true;
      await shot(page, `codigo-oleada-2-n${level}`);
    }
    const a = c.foes[0].ask.answers;
    await pluck(page, octave && a.length > 1 ? a[a.length - 1] : a[0], 0.3);
    await frames(page, 60);
  }
  await until(page, async () => (await scene(page)) === 'results', 'resultados de Código', { tries: 120 });
  const r = await results(page);
  log('  resultados:', JSON.stringify(r), '| enemigos a la vez:', seen.maxFoes, '| banners:', [...seen.banners].join(', '));
  check(r && r.arcade && r.arcade.score > 0, 'código: la partida perfecta puntúa');
  check(r && r.hits === 30 && r.miss === 0, `código: 3 oleadas de 10 sin fallos (${r && r.hits}/${r && r.miss})`);
  check(r && r.stars === 3, `código: tres estrellas con una partida perfecta (${r && r.stars})`);
  check(seen.maxFoes >= 2 && seen.maxFoes <= 3, `código: caen entre 2 y 3 enemigos a la vez (${seen.maxFoes})`);
  check(errors.length === 0, `código nivel ${level}: errores de consola ${errors.join(' | ')}`);
  await shot(page, `codigo-resultados-n${level}`);
  await ctx.close();
}

async function codigoWrong(browser, level) {
  log(`\n== Código nivel ${level}: notas equivocadas y el orden (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, { mode: 'practice', level });
  await advance(page, 0.4);
  let c = await foes(page, 2, 0.5);
  check(c.foes[0].index === 0 && c.foes[1].index === 1, 'código: el más bajo es el primero que apareció');
  check(c.foes[0].progress > c.foes[1].progress, 'código: el primero va más abajo');
  // clean kills first so the combo has something to lose
  for (let k = 0; k < 2; k++) {
    c = await foes(page, 1);
    await pluck(page, c.foes[0].ask.answers[0], 0.3);
  }
  c = await codeHook(page);
  check(c.combo === 2, `código: dos aciertos limpios = racha 2 (${c.combo})`);
  c = await foes(page, 2, 0.5);
  await advance(page, 0.4);
  // a note that belongs to the SECOND enemy while the first is the lowest: a wrong note, with the hint
  const lowest = c.foes[0].ask;
  const other = c.foes[1].ask;
  if (other.pc !== lowest.pc) {
    await pluck(page, other.answers[0]);
    await frames(page, 250);
    c = await codeHook(page);
    log('  nota del de arriba:', c.msg);
    check(c.foes[0].index === 2 && /^Esa es la de arriba: primero /.test(c.msg), `código: avisa de que se toca primero el de abajo (${c.msg})`);
    check(c.combo === 1, `código: la racha se parte a la mitad (${c.combo})`);
    await shot(page, `codigo-orden-n${level}`);
  } else log('  (las dos primeras llevan la misma nota: sin prueba de orden)');
  // a plain wrong note
  const w = wrongOf(c.foes[0].ask);
  await advance(page, 0.5);
  await pluck(page, w);
  await frames(page, 250);
  c = await codeHook(page);
  log('  nota equivocada:', c.msg);
  check(/^Tocaste /.test(c.msg) && c.foes[0].index === 2, `código: la nota equivocada no mata y dice cuál tocaste (${c.msg})`);
  await shot(page, `codigo-equivocada-n${level}`);
  const before = c.score;
  await pluck(page, c.foes[0].ask.answers[0], 0.3);
  c = await codeHook(page);
  check(c.score - before === 50 * c.multiplier || c.score - before > 0 && c.score - before <= 100, `código: matar tras equivocarte vale menos (${c.score - before})`);
  check(errors.length === 0, `código notas equivocadas: errores de consola ${errors.join(' | ')}`);
  await ctx.close();
}

async function codigoExactOctave(browser) {
  log(`\n== Código nivel 9: octava exacta (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, { mode: 'practice', level: 9 });
  await advance(page, 0.4);
  let c = await foes(page, 1);
  await advance(page, 0.4);
  const a = c.foes[0].ask;
  check(a.octave !== null && a.answers.length === 1 && /\d$/.test(a.name), `código octava exacta: el enemigo lleva la octava (${a.name})`);
  await pluck(page, a.answers[0] + 12);
  await frames(page, 250);
  c = await codeHook(page);
  log('  otra octava:', c.msg);
  check(c.foes[0].index === 0 && /^Tocaste .*: pide la octava \d+$/.test(c.msg), `código octava exacta: otra octava no mata y lo dice (${c.msg})`);
  await shot(page, 'codigo-octava-exacta');
  await pluck(page, a.answers[0], 0.3);
  c = await codeHook(page);
  check(c.foes.every((f) => f.index !== 0), 'código octava exacta: la octava pedida lo destruye');
  check(errors.length === 0, `código octava exacta: errores de consola ${errors.join(' | ')}`);
  await ctx.close();
}

async function codigoSilent(browser, level) {
  log(`\n== Código nivel ${level}: en silencio (${instrument}) ==`);
  const { ctx, page, errors } = await openGame(browser, { mode: 'practice', level });
  await advance(page, 0.4);
  let c = await codeHook(page);
  const baseFall = c.fall;
  const seenBanner = new Set();
  const falls = [baseFall];
  let lastRestarts = 0;
  let sawLoss = false;
  for (let guard = 0; guard < 400; guard++) {
    if ((await scene(page)) === 'results') break;
    c = await codeHook(page);
    if (!c) {
      await frames(page, 100);
      continue;
    }
    if (c.banner) seenBanner.add(c.banner);
    if (c.hearts < 3) sawLoss = true;
    if (c.restarts > lastRestarts) {
      lastRestarts = c.restarts;
      falls.push(c.fall);
      if (lastRestarts === 1) {
        await frames(page, 300);
        await shot(page, `codigo-reinicio-n${level}`);
      }
    }
    if (c.hearts === 1 && !c.shot) {
      c.shot = true;
      await shot(page, `codigo-ultimo-corazon-n${level}`);
    }
    await advance(page, 1);
  }
  await until(page, async () => (await scene(page)) === 'results', 'resultados tras perder (código)', { tries: 120 });
  const r = await results(page);
  log('  caídas:', falls.join(' -> '), '| banners:', [...seenBanner].join(', '));
  log('  resultados:', JSON.stringify(r));
  check(sawLoss, 'código: los enemigos que llegan quitan corazones');
  check(seenBanner.has('Otra vez, más despacio'), 'código: al perder repite la oleada más despacio, sin volver al menú');
  check(falls.length >= 2 && falls[1] > falls[0], `código: tras perder cae más despacio (${falls.join(' -> ')})`);
  check(lastRestarts === 3, `código: tres reinicios y fin (${lastRestarts})`);
  check(r && r.arcade && r.hits === 0, 'código: resultados tras los reinicios, sin aciertos');
  check(errors.length === 0, `código en silencio: errores de consola ${errors.join(' | ')}`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    if (only === 'all' || only === 'cartografo') {
      await cartoLevel1(browser);
      await cartoAnyOctave(browser);
      await cartoExactOctave(browser);
      await cartoTimed(browser);
    }
    if (only === 'all' || only === 'codigo') {
      await codigoPerfect(browser, 1);
      await codigoPerfect(browser, 6, { octave: true });
      await codigoWrong(browser, 6);
      await codigoExactOctave(browser);
      await codigoSilent(browser, 3);
    }
  } finally {
    await browser.close();
  }
  if (failures.length) {
    console.log(`\n${failures.length} fallo(s):`);
    failures.forEach((f) => console.log(' -', f));
    process.exit(1);
  }
  console.log('\nTodo bien.');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
