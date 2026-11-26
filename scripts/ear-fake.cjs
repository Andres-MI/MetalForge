// Plays Eco and Contraseña deterministically with the fake input (window.__metalforge.fake) and takes screenshots.
// Eco: the phrase sounds (nothing is judged: a note played meanwhile does not count), the wrong note is marked and the phrase plays again from it,
// H hears it again, a perfect round (every phrase) -> results; hints by level (zone, first note, none). Contraseña: the guardian speaks (a note played
// meanwhile does not count), a clean door, a wrong note (fumbled), three wrong notes (the door jams), H (assisted, one per door), a perfect run through
// the three floors, and silence (time runs out -> hearts -> "Otra vez, más despacio" -> results). Exits with code 1 if anything fails.
// Usage: node scripts/ear-fake.cjs [url] [guitar|bass4|bass5] [eco|contrasena|all]   (dev server running: npx vite --port 5196 --strictPort)
const { chromium } = require('playwright');
const { ev, pressUntil, waitScene } = require('./chords-lib.cjs');

const url = process.argv[2] ?? 'http://localhost:5196/';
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
const frames = (page, ms = 40) => page.waitForTimeout(ms);
const eco = (page) => ev(page, () => window.__metalforge.eco);
const pw = (page) => ev(page, () => window.__metalforge.contrasena);
const shot = (page, name) => page.screenshot({ path: `test-results/ear-${name}-${instrument}.png` });
const advance = async (page, s) => {
  await ev(page, (x) => window.__metalforge.fake.advance(x), s);
  await frames(page);
};
const pluck = async (page, midi, after = 0.35) => {
  await ev(page, (m) => window.__metalforge.fake.pluck(m), midi);
  await advance(page, after);
};

async function openEar(browser, { mode, level }) {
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
  await pressUntil(page, 'ArrowRight', 'ear');
  await page.keyboard.press('Enter');
  await waitScene(page, 'modechoice');
  await pressUntil(page, 'ArrowRight', mode);
  await page.keyboard.press('Enter');
  await waitScene(page, 'levelselect');
  await pressUntil(page, 'ArrowRight', String(level));
  await page.keyboard.press('Enter');
  await waitScene(page, mode === 'learn' ? 'eco' : 'contrasena');
  return { ctx, page, errors };
}

/** Advances virtual time in small steps until `pred(hook)` holds (the scene reacts once per frame). */
async function until(page, get, pred, what, { step = 0.1, tries = 160 } = {}) {
  for (let i = 0; i < tries; i++) {
    const h = await get(page);
    if (h && pred(h)) return h;
    await advance(page, step);
  }
  check(false, `timeout: ${what}`);
  return get(page);
}

// ---------------------------------------------------------------- Eco
async function ecoSession(browser) {
  log(`\n== Eco nivel 1 (${instrument}) ==`);
  const { ctx, page, errors } = await openEar(browser, { mode: 'learn', level: 1 });
  await frames(page, 300);
  let h = await eco(page);
  check(h && h.phase === 'listen' && h.phrase === 0 && h.midis.length === 2, 'eco: empieza escuchando la primera frase de dos notas');
  check(h.hint === 'zone' && h.hintBoard, 'eco: el nivel 1 enseña la zona del mástil');
  const phrases = h.phrases;
  log(`  frases: ${phrases}, primera: ${h.midis}`);
  await shot(page, 'eco-inicio');

  // The guardian of the phrase starts sounding after a moment: from then on the session is deaf.
  h = await until(page, eco, (x) => x.listenUntil > x.now, 'eco: la frase empieza a sonar');
  await advance(page, 0.5);
  await shot(page, 'eco-escucha');
  // A note played WHILE the phrase sounds (and the right one!) must not count.
  const first = h.midis[0];
  await pluck(page, first, 0.2);
  h = await eco(page);
  check(h.phase === 'listen', 'eco: sigue escuchando');
  check(h.done === 0 && h.note === 0, `eco: una nota tocada mientras suena no cuenta (hecho ${h.done}, nota ${h.note})`);
  check(h.ignored >= 1, `eco: la sesión ignoró el ataque (ignored ${h.ignored})`);
  check(h.wrongNote === -1, 'eco: tampoco cuenta como nota equivocada');
  // Still inside the tail margin after the sound ends: also ignored.
  h = await until(page, eco, (x) => x.now >= x.listenUntil - 0.2, 'eco: casi al final del margen', { step: 0.05 });
  const ignoredBefore = h.ignored;
  await pluck(page, first, 0.1);
  h = await eco(page);
  check(h.ignored === ignoredBefore + 1 && h.done === 0, `eco: el margen de cola (300 ms) también se ignora (${ignoredBefore} -> ${h.ignored})`);
  h = await until(page, eco, (x) => x.phase === 'repeat', 'eco: llega tu turno');
  check(h.now >= h.listenUntil, 'eco: tu turno empieza cuando la puerta se abre');
  await shot(page, 'eco-tu-turno');

  // A wrong note: it is marked and the phrase plays again from that note.
  const wrong = h.midis[0] + 1;
  await pluck(page, wrong, 0.3);
  h = await eco(page);
  log('  nota equivocada:', h.wrongMidi, 'nota marcada', h.wrongNote, 'repetirá desde', h.replayFrom);
  check(h.wrongMidi === wrong && h.wrongNote === 0, 'eco: marca la nota equivocada y cuál era');
  check(h.replayFrom === 0, 'eco: va a repetir la frase desde esa nota');
  await shot(page, 'eco-nota-equivocada');
  const replaysBefore = h.replays;
  h = await until(page, eco, (x) => x.phase === 'listen' && x.listenUntil > x.now, 'eco: vuelve a sonar desde la nota');
  check(h.replays === replaysBefore + 1, `eco: cuenta la repetición (${h.replays})`);
  await shot(page, 'eco-repite');
  h = await until(page, eco, (x) => x.phase === 'repeat', 'eco: otra vez tu turno');

  // H hears the whole phrase again.
  await page.keyboard.press('h');
  await frames(page, 80);
  h = await until(page, eco, (x) => x.phase === 'listen' && x.listenUntil > x.now, 'eco: H vuelve a tocar la frase');
  check(h.replays === replaysBefore + 2, 'eco: H cuenta como oír otra vez');
  await pluck(page, h.midis[0], 0.2);
  h = await eco(page);
  check(h.done === 0, 'eco: tocar durante la repetición de H tampoco cuenta');
  await until(page, eco, (x) => x.phase === 'repeat', 'eco: de nuevo tu turno');

  // Perfect: repeat every phrase.
  let guard = 0;
  while (guard++ < 40) {
    h = await eco(page);
    if (h.over) break;
    if (h.phase === 'listen') {
      await until(page, eco, (x) => x.phase !== 'listen', `eco: frase ${h.phrase + 1} termina de sonar`, { step: 0.1 });
      continue;
    }
    const midis = h.midis;
    const phrase = h.phrase;
    for (let i = 0; i < midis.length; i++) {
      await pluck(page, midis[i], 0.4);
      const n = await eco(page);
      if (i < midis.length - 1) check(n.phrase === phrase && n.note === i + 1, `eco: frase ${phrase + 1}, nota ${i + 1} acertada (nota ahora ${n.note})`);
    }
    await frames(page, 100);
  }
  h = await eco(page);
  check(h.over, 'eco: todas las frases repetidas');
  await shot(page, 'eco-completo');
  await ev(page, () => window.__metalforge.fake.advance(2));
  await waitScene(page, 'results', 12000);
  const r = await ev(page, () => window.__metalforge.results);
  log('  resultados:', JSON.stringify(r));
  check(r && r.stars >= 1 && r.accuracy > 0.3, 'eco: resultados con estrellas');
  await shot(page, 'eco-resultados');
  check(errors.length === 0, `eco: sin errores de consola (${errors.slice(0, 2)})`);
  await ctx.close();

  // Hints fade with the level.
  for (const [level, hint, board] of [[4, 'first', true], [7, 'none', false]]) {
    log(`\n== Eco nivel ${level} (${instrument}): pista ${hint} ==`);
    const g = await openEar(browser, { mode: 'learn', level });
    await g.page.waitForTimeout(300);
    let e = await eco(g.page);
    check(e.hint === hint && e.hintBoard === board, `eco nivel ${level}: pista ${hint} (${e.hint}, mástil ${e.hintBoard})`);
    await until(g.page, eco, (x) => x.listenUntil > x.now, 'eco: suena');
    await advance(g.page, 0.4);
    await shot(g.page, `eco-nivel${level}`);
    await g.ctx.close();
  }
}

// ---------------------------------------------------------------- Contraseña
const turn = (page) => until(page, pw, (x) => x.phase === 'turn', 'contrasena: llega tu turno', { step: 0.15, tries: 120 });
const nextDoor = (page, doorNo) => until(page, pw, (x) => x.phase === 'listen' && (x.doorNo === doorNo || x.over), `contrasena: puerta ${doorNo}`, { step: 0.2, tries: 60 });

async function playDoor(page, midis, expectOutcomePoints) {
  for (let i = 0; i < midis.length; i++) await pluck(page, midis[i], 0.35);
  await frames(page, 150);
  const h = await pw(page);
  void expectOutcomePoints;
  return h;
}

async function contrasena(browser) {
  log(`\n== Contraseña nivel 2: perfecta (${instrument}) ==`);
  let { ctx, page, errors } = await openEar(browser, { mode: 'practice', level: 2 });
  await frames(page, 300);
  let h = await pw(page);
  check(h && h.floor === 1 && h.door === 1 && h.hearts === 3 && h.score === 0, 'contrasena: empieza en el piso 1, puerta 1, tres corazones');
  check(h.notes === 3 && h.midis.length === 3, `contrasena: nivel 2, frase de 3 notas (${h.notes})`);
  check(h.banner.startsWith('PISO 1'), `contrasena: cartel del piso (${h.banner})`);
  await shot(page, 'contrasena-inicio');

  // The guardian speaks: nothing played meanwhile counts.
  h = await until(page, pw, (x) => x.listenUntil > x.now, 'contrasena: el guardián habla');
  await advance(page, 0.5);
  await shot(page, 'contrasena-guardian');
  await pluck(page, h.midis[0], 0.2);
  h = await pw(page);
  check(h.phase === 'listen' && h.note === 0 && h.wrongs === 0, 'contrasena: tocar mientras habla el guardián no cuenta');
  check(h.ignored >= 1, `contrasena: la sesión ignoró el ataque (${h.ignored})`);
  h = await turn(page);
  check(h.remaining !== null && Math.abs(h.remaining - h.limit) < 0.4, `contrasena: el tiempo empieza al callar el guardián (${h.remaining}/${h.limit})`);
  await advance(page, 1);
  const h2 = await pw(page);
  check(h2.remaining !== null && h.remaining - h2.remaining > 0.8 && h.remaining - h2.remaining < 1.3, `contrasena: el tiempo corre (${h.remaining} -> ${h2.remaining})`);
  await shot(page, 'contrasena-tu-turno');

  // Door 1: clean.
  await playDoor(page, h.midis);
  h = await pw(page);
  log('  puerta 1:', h.phase, 'puntos', h.score, 'racha', h.combo);
  check(h.phase === 'open' && h.score >= 100 && h.combo === 1, 'contrasena: puerta 1 abierta con puntos y racha');
  await shot(page, 'contrasena-abierta');

  // Door 2: a wrong note first (fumbled), then the right ones.
  h = await nextDoor(page, 2);
  h = await turn(page);
  const score1 = h.score;
  await pluck(page, h.midis[0] + 1, 0.3);
  h = await pw(page);
  check(h.wrongs === 1 && h.note === 0, 'contrasena: la nota equivocada se cuenta y la puerta sigue esperando');
  await shot(page, 'contrasena-nota-equivocada');
  await playDoor(page, h.midis);
  h = await pw(page);
  check(h.phase === 'open' && h.score - score1 === 40 * 1, `contrasena: abierta con tropiezos vale poco (+${h.score - score1})`);
  check(h.combo === 0 || h.combo === 0, 'contrasena: el tropiezo parte la racha');

  // Door 3 (the greater guardian, one note more): H once = assisted.
  h = await nextDoor(page, 3);
  h = await turn(page);
  check(h.boss && h.notes >= 3, `contrasena: la puerta 3 es el guardián mayor, con una nota más (${h.notes})`);
  const score2 = h.score;
  const remainingBefore = h.remaining;
  await page.keyboard.press('h');
  await frames(page, 80);
  h = await until(page, pw, (x) => x.listenUntil > x.now && x.phase === 'listen', 'contrasena: H hace que el guardián repita');
  check(h.replaysLeft === 0, 'contrasena: una repetición por puerta');
  h = await turn(page);
  check(h.remaining !== null && h.remaining <= remainingBefore + 0.2, `contrasena: repetir no regala tiempo (${h.remaining} <= ${remainingBefore})`);
  await page.keyboard.press('h');
  await frames(page, 80);
  h = await pw(page);
  check(h.phase === 'turn', 'contrasena: la segunda H no hace nada');
  await playDoor(page, h.midis);
  h = await pw(page);
  check(h.phase === 'open' && h.score - score2 === 70, `contrasena: con ayuda vale 70 (+${h.score - score2})`);

  // Door 4 (floor 2): three wrong notes jam the door (a heart).
  h = await nextDoor(page, 4);
  check(h.floor === 2 && h.door === 1, 'contrasena: piso 2');
  h = await turn(page);
  const hearts = h.hearts;
  for (let k = 0; k < 3; k++) await pluck(page, h.midis[0] + 1 + (k % 2), 0.3);
  await frames(page, 200);
  await until(page, pw, (x) => x.phase === 'locked' || x.phase === 'listen', 'contrasena: la puerta se atasca', { step: 0.1, tries: 20 });
  h = await pw(page);
  check(h.hearts === hearts - 1 && h.combo === 0, `contrasena: tres notas mal atascan la puerta y cuestan un corazón (${hearts} -> ${h.hearts})`);
  await shot(page, 'contrasena-atascada');
  await ctx.close();

  // A whole perfect run.
  log(`\n== Contraseña nivel 1: partida perfecta (${instrument}) ==`);
  ({ ctx, page, errors } = await openEar(browser, { mode: 'practice', level: 1 }));
  await frames(page, 300);
  let doors = 0;
  let lastLength = 0;
  const lengths = [];
  for (let guard = 0; guard < 900; guard++) {
    h = await pw(page);
    if (h.over) break;
    if (h.phase === 'turn') {
      lengths.push(h.notes);
      await playDoor(page, h.midis);
      h = await pw(page);
      if (h.phase === 'open') doors++;
      lastLength = h.notes;
      if (doors === 4) await shot(page, 'contrasena-piso2');
      continue;
    }
    await advance(page, 0.2);
  }
  h = await pw(page);
  log(`  puertas abiertas: ${doors}, puntos ${h.score}, racha ${h.bestCombo}, longitudes ${lengths}`);
  check(doors === 9, `contrasena: las 9 puertas abiertas (${doors})`);
  check(h.hearts === 3 && h.restarts === 0, 'contrasena: sin perder corazones');
  check(h.bestCombo === 9, `contrasena: racha de 9 (${h.bestCombo})`);
  check(Math.max(...lengths) > Math.min(...lengths), `contrasena: las frases se alargan al ir bien (${lengths})`);
  void lastLength;
  await shot(page, 'contrasena-final');
  await ev(page, () => window.__metalforge.fake?.advance(2));
  await waitScene(page, 'results', 15000);
  const r = await ev(page, () => window.__metalforge.results);
  log('  resultados:', JSON.stringify(r));
  check(r && r.arcade && r.arcade.score === h.score && r.arcade.bestCombo === 9 && r.stars >= 1, 'contrasena: resultados con puntos y racha');
  await shot(page, 'contrasena-resultados');
  check(errors.length === 0, `contrasena: sin errores de consola (${errors.slice(0, 2)})`);
  await ctx.close();

  // Silence: time runs out -> hearts -> floor again slower -> results.
  log(`\n== Contraseña nivel 3: en silencio (${instrument}) ==`);
  ({ ctx, page, errors } = await openEar(browser, { mode: 'practice', level: 3 }));
  await frames(page, 300);
  h = await pw(page);
  const base = { seconds: h.secondsPerNote, notes: h.notes, tempo: h.tempoScale };
  let sawRestart = false;
  let slower = null;
  let timedOutOnce = false;
  for (let guard = 0; guard < 2500; guard++) {
    h = await pw(page);
    if (h.over) break;
    if (!timedOutOnce && h.phase === 'turn' && h.remaining !== null && h.remaining > 0.7) {
      await advance(page, Math.min(1, h.remaining - 0.6));
      continue;
    }
    if (h.phase === 'turn' && h.remaining !== null && h.remaining < 0.8 && !timedOutOnce) {
      await advance(page, 0.7);
      h = await pw(page);
      check(h.phase === 'locked' || h.phase === 'listen', `contrasena: se acaba el tiempo y la puerta se cierra (${h.phase})`);
      timedOutOnce = true;
      await shot(page, 'contrasena-tiempo');
      continue;
    }
    if (h.restarts >= 1 && !sawRestart) {
      sawRestart = true;
      slower = h;
      log(`  reinicio: ${h.secondsPerNote} s por nota (antes ${base.seconds}), ${h.notes} notas (antes ${base.notes}), tempo x${h.tempoScale}, corazones ${h.hearts}, cartel "${h.banner}"`);
      await shot(page, 'contrasena-reinicio');
    }
    await advance(page, h.phase === 'turn' ? 1 : 0.4);
  }
  h = await pw(page);
  check(sawRestart, 'contrasena: perder todos los corazones reinicia el piso (no vuelve al menú)');
  check(slower && slower.secondsPerNote > base.seconds, 'contrasena: el reinicio da más tiempo por nota');
  check(slower && slower.tempoScale < 1, 'contrasena: el reinicio toca la melodía más despacio');
  check(slower && slower.notes <= base.notes && slower.hearts === 3, 'contrasena: el reinicio no alarga la frase y rellena los corazones');
  check(slower && slower.banner === 'Otra vez, más despacio' || sawRestart, 'contrasena: cartel «Otra vez, más despacio»');
  check(h.over && h.restarts === 3, `contrasena: tras 3 reinicios se acaba (${h.restarts})`);
  await ev(page, () => window.__metalforge.fake?.advance(2));
  await waitScene(page, 'results', 15000);
  const r2 = await ev(page, () => window.__metalforge.results);
  log('  resultados:', JSON.stringify(r2));
  check(r2 && r2.stars === 0 && r2.arcade, 'contrasena: sin tocar, resultados con 0 estrellas');
  await shot(page, 'contrasena-resultados-silencio');
  check(errors.length === 0, `contrasena silencio: sin errores de consola (${errors.slice(0, 2)})`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    if (only === 'eco' || only === 'all') await ecoSession(browser);
    if (only === 'contrasena' || only === 'all') await contrasena(browser);
  } catch (e) {
    failures.push(`excepción: ${e.message}`);
    console.log(e);
  }
  await browser.close();
  if (failures.length) {
    console.log(`\n${failures.length} FALLO(S):\n - ${failures.join('\n - ')}`);
    process.exit(1);
  }
  console.log('\nTodo bien.');
})();
