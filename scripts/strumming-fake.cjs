// Plays Compás and Concierto deterministically with the fake input (window.__metalforge.fake) and takes screenshots.
// Compás (learn): a perfect round (every stroke judged, chord strokes first, results with 3 stars), 150 ms late (everything "tarde"),
// a wrong chord on one first stroke (its message; guitar: the neighbouring chord, bass: a wrong note), and silence (all misses,
// results with 0 stars). Concierto (arcade): a perfect gig through the three songs (the crowd fills, the lights fire on clean
// changes, the venue grows), 150 ms late (slower growth, the tempo drops), wrong chords (the energy falls), silence (the crowd
// leaves -> restart slower -> ... -> results) and a level-10 song at its tempo. Down/up arrows are only a guide: nothing here
// plays a direction. Exits with code 1 if anything fails.
// Usage: node scripts/strumming-fake.cjs [url] [guitar|bass4|bass5] [compas|concierto|all] [nivelCompas] [nivelConcierto]   (dev server running)
const fs = require('fs');
const { chromium } = require('playwright');
const { ev, openStrumming, waitScene } = require('./strumming-lib.cjs');

const url = process.argv[2] ?? 'http://localhost:5194/';
const instrument = process.argv[3] ?? 'guitar';
const only = process.argv[4] ?? 'all';
const levelC = Number(process.argv[5] ?? 4);
const levelK = Number(process.argv[6] ?? 4);
const isBass = instrument !== 'guitar';
const failures = [];
const check = (cond, what) => {
  if (!cond) {
    failures.push(what);
    console.log('  FALLO:', what);
  }
};
const log = (...a) => console.log(...a);
fs.mkdirSync('test-results', { recursive: true });
const shot = (page, name) => page.screenshot({ path: `test-results/strumming-${name}-${instrument}.png` });
const frames = (page, ms = 80) => page.waitForTimeout(ms);
const advance = async (page, s) => {
  await ev(page, (x) => window.__metalforge.fake?.advance(x), s);
  await frames(page, 40);
};
const advanceToBeat = async (page, b) => {
  await ev(page, (x) => window.__metalforge.fake?.advanceToBeat(x), b);
  await frames(page, 30);
};
const compasHook = (page) => ev(page, () => window.__metalforge.compas);
const conciertoHook = (page) => ev(page, () => window.__metalforge.concierto);
const scene = (page) => ev(page, () => window.__metalforge.scene);
const results = (page) => ev(page, () => window.__metalforge.results);
const judged = (page) => ev(page, () => window.__metalforge.judged);
/** A neighbouring chord for the guitar's wrong-chord test (the one the detector would confuse it with). */
const WRONG = { Em: 'E', Am: 'A', E: 'Em', A: 'Am', D: 'A', G: 'C', C: 'G' };

async function until(page, pred, what, { tries = 120, ms = 100 } = {}) {
  for (let i = 0; i < tries; i++) {
    if (await pred()) return true;
    await frames(page, ms);
  }
  check(false, `timeout: ${what}`);
  return false;
}

/** Advances virtual time in steps until `pred()` holds (or the step budget ends). */
async function advanceUntil(page, pred, what, { step = 0.5, tries = 400 } = {}) {
  for (let i = 0; i < tries; i++) {
    if (await pred()) return true;
    await advance(page, step);
  }
  check(false, `timeout (tiempo virtual): ${what}`);
  return false;
}

/** Plays the strokes of the exercise one by one at their beat: `wrongAt` = set of stroke indices played wrongly (first strokes only). */
async function playStrokes(page, strokes, { wrongAt = new Set(), skipAt = new Set(), offsetMs = 0, upToIndex = Infinity, after } = {}) {
  for (const s of strokes) {
    if (s.index > upToIndex) break;
    await advanceToBeat(page, s.beat);
    if (skipAt.has(s.index)) continue;
    const wrong = wrongAt.has(s.index);
    if (offsetMs) await advance(page, offsetMs / 1000);
    if (isBass) {
      await ev(page, (m) => window.__metalforge.fake.pluckNote(m), s.midi + (wrong ? 1 : 0));
    } else if (s.kind === 'chord') {
      await ev(page, (o) => window.__metalforge.fake.strum(o), wrong ? { name: WRONG[s.chord] ?? 'E' } : {});
    } else {
      await ev(page, () => window.__metalforge.fake.pluck());
    }
    if (after) await after(s);
  }
}

// ---------------------------------------------------------------- Compás
async function compasPerfect(browser) {
  log(`\n== Compás nivel ${levelC} perfecto (${instrument}) ==`);
  const { ctx, page, errors } = await openStrumming(browser, { url, instrument, mode: 'learn', level: levelC });
  await advance(page, 1.2);
  await frames(page, 400);
  await shot(page, 'compas-espera');
  let h = await compasHook(page);
  check(h && h.strokes.length > 8, `compás: hay golpes (${h?.strokes.length})`);
  check(h.strokes[0].beat === 0, 'compás: el primer golpe está en el pulso 0');
  const firsts = h.strokes.filter((s) => s.first);
  check(firsts.length >= 4 && firsts.every((s) => s.kind === (isBass ? 'note' : 'chord')), `compás: el primer golpe de cada acorde es ${isBass ? 'una nota (raíz)' : 'un acorde'}`);
  if (!isBass) check(h.strokes.filter((s) => !s.first).every((s) => s.kind === 'attack'), 'compás: los demás golpes son solo de tiempo');
  check(h.strokes.some((s) => s.dir === 'up') || levelC < 3, 'compás: hay flechas hacia arriba desde el nivel 3');
  check(h.kick === isBass, `compás: bombo ${isBass ? 'sí' : 'no'}`);
  log('  golpes:', h.strokes.length, 'acordes:', firsts.length, 'acorde:', h.chord, 'luego:', h.next);

  await ev(page, () => window.__metalforge.fake.play({ untilBeat: 9.3 }));
  await frames(page, 400);
  await shot(page, 'compas-juego');
  h = await compasHook(page);
  check(h.judged > 5 && h.hits === h.judged, `compás: a mitad todo a tiempo (${h.hits}/${h.judged})`);
  await advanceUntil(page, async () => (await compasHook(page))?.over, 'fin de Compás', { step: 1 });
  await frames(page, 300);
  h = await compasHook(page);
  check(h.judged === h.strokes.length && h.hits === h.strokes.length, `compás: todos a tiempo (${h.hits}/${h.strokes.length})`);
  check(h.strokes.every((s) => s.result === 'hit'), 'compás: cada golpe en verde');
  check(h.chordVerdict === 'ok', `compás: veredicto del acorde ok (${h.chordVerdict})`);
  await until(page, async () => (await scene(page)) === 'results', 'resultados de Compás', { tries: 60 });
  const r = await results(page);
  log('  resultados:', JSON.stringify(r));
  check(r && r.stars === 3 && r.hits === h.strokes.length && r.strays === 0, `compás: 3 estrellas, sin golpes de más (${r?.stars}, strays ${r?.strays})`);
  await shot(page, 'compas-resultados');
  check(errors.length === 0, `compás: sin errores de consola (${errors[0] ?? ''})`);
  await ctx.close();
}

async function compasLate(browser) {
  log(`\n== Compás 150 ms tarde (${instrument}) ==`);
  const { ctx, page, errors } = await openStrumming(browser, { url, instrument, mode: 'learn', level: levelC });
  await advance(page, 1.2);
  await ev(page, () => window.__metalforge.fake.play({ offsetMs: 150, untilBeat: 6.5 }));
  await frames(page, 400);
  await shot(page, 'compas-tarde');
  const h = await compasHook(page);
  check(h.strokes.filter((s) => s.result === 'late').length >= 4, 'compás: los golpes salen "tarde"');
  await advanceUntil(page, async () => (await compasHook(page))?.over, 'fin de Compás tarde', { step: 1 });
  await until(page, async () => (await scene(page)) === 'results', 'resultados tarde', { tries: 60 });
  const r = await results(page);
  log('  resultados:', JSON.stringify(r));
  check(r.late >= 0.7 * (r.hits + r.early + r.late + r.miss) && r.tendency === 'drag', `compás: tarde y arrastrando (late ${r.late}, ${r.tendency})`);
  check(r.stars <= 1, `compás: todo tarde no pasa de 1 estrella (${r.stars})`);
  check(errors.length === 0, 'compás tarde: sin errores de consola');
  await ctx.close();
}

async function compasWrong(browser) {
  log(`\n== Compás acorde equivocado (${instrument}) ==`);
  const { ctx, page, errors } = await openStrumming(browser, { url, instrument, mode: 'learn', level: levelC });
  await advance(page, 1.2);
  const strokes = (await compasHook(page)).strokes;
  const wrongIdx = strokes.filter((s) => s.first)[1].index; // the first stroke of the second chord
  await playStrokes(page, strokes, { wrongAt: new Set([wrongIdx]), upToIndex: wrongIdx });
  await advance(page, 0.6);
  await frames(page, 300);
  let h = await compasHook(page);
  log('  mensaje:', h.msg1, '|', h.msg2, '| veredicto:', h.chordVerdict);
  check(h.chordVerdict === 'wrong', 'compás: el acorde equivocado no se acepta');
  check(isBass ? /^Tocaste/.test(h.msg1) : /Suena|Falta|No suena|Faltan|Suenan/.test(h.msg1 + h.msg2), `compás: mensaje del fallo (${h.msg1})`);
  check(h.strokes[wrongIdx].result === 'wrong', `compás: ese golpe sale "wrong" (${h.strokes[wrongIdx].result})`);
  await shot(page, 'compas-acorde-equivocado');
  await playStrokes(page, strokes.filter((s) => s.index > wrongIdx), {});
  await advanceUntil(page, async () => (await compasHook(page))?.over, 'fin de Compás con fallo', { step: 1 });
  await until(page, async () => (await scene(page)) === 'results', 'resultados con fallo', { tries: 60 });
  const j = await judged(page);
  check(j.filter((x) => x.judgement === 'wrong').length === 1, `compás: un solo golpe equivocado (${j.filter((x) => x.judgement === 'wrong').length})`);
  const r = await results(page);
  check(r.accuracy < 1 && r.accuracy > 0.9 && r.hits === strokes.length - 1, `compás: un fallo baja la precisión (${r.accuracy}, ${r.hits} a tiempo)`);
  check(errors.length === 0, 'compás fallo: sin errores de consola');
  await ctx.close();
}

async function compasSilent(browser) {
  log(`\n== Compás en silencio (${instrument}) ==`);
  const { ctx, page, errors } = await openStrumming(browser, { url, instrument, mode: 'learn', level: levelC });
  await advance(page, 1.2);
  await advanceUntil(page, async () => (await compasHook(page))?.over, 'fin de Compás en silencio', { step: 1 });
  await shot(page, 'compas-silencio');
  await until(page, async () => (await scene(page)) === 'results', 'resultados en silencio', { tries: 60 });
  const r = await results(page);
  check(r.stars === 0 && r.hits === 0, `compás silencio: 0 estrellas (${r.stars})`);
  check(errors.length === 0, 'compás silencio: sin errores de consola');
  await ctx.close();
}

// ---------------------------------------------------------------- Concierto
async function conciertoPerfect(browser) {
  log(`\n== Concierto nivel ${levelK} perfecto (${instrument}) ==`);
  const { ctx, page, errors } = await openStrumming(browser, { url, instrument, mode: 'practice', level: levelK });
  await advance(page, 1);
  await frames(page, 400);
  let h = await conciertoHook(page);
  check(h && h.strokes.length > 8 && h.round === 1 && h.energy === 40 && h.stage === 'bar', `concierto: estado inicial (${h?.round}, energía ${h?.energy}, ${h?.stage})`);
  await shot(page, 'concierto-espera');
  const startBpm = h.bpm;
  const seen = new Set([h.stage]);
  let lastRound = 1;
  let maxLights = 0;
  let maxEnergy = 0;
  await ev(page, () => window.__metalforge.fake.play({ untilBeat: 0 }));
  for (let step = 0; step < 900; step++) {
    await advance(page, 0.4);
    h = await conciertoHook(page);
    if (!h || (await scene(page)) !== 'concierto') break;
    maxLights = Math.max(maxLights, h.lights);
    maxEnergy = Math.max(maxEnergy, h.energy);
    if (!seen.has(h.stage)) {
      seen.add(h.stage);
      log('  sala:', h.stage, 'energía', h.energy, 'ronda', h.round);
      await frames(page, 250);
      await shot(page, `concierto-${h.stage}`);
    }
    if (h.lit && !seen.has('lit')) {
      seen.add('lit');
      await shot(page, 'concierto-luces');
    }
    if (h.round !== lastRound) {
      log('  canción', lastRound, 'terminada -> ronda', h.round, 'bpm', h.bpm, 'puntos', h.score);
      lastRound = h.round;
      if (h.round <= 3) await ev(page, () => window.__metalforge.fake.play({ untilBeat: 0 }));
    }
    if (h.over) break;
  }
  check(seen.has('hall') && seen.has('stadium'), `concierto: la sala crece hasta el estadio (${[...seen]})`);
  check(maxLights > 0, `concierto: los cambios limpios encienden las luces (${maxLights})`);
  check(maxEnergy === 100, `concierto: el público se llena (${maxEnergy})`);
  await until(page, async () => (await scene(page)) === 'results', 'resultados de Concierto', { tries: 80 });
  const r = await results(page);
  log('  resultados:', JSON.stringify(r));
  check(r.stars === 3 && r.arcade && r.arcade.score > 0 && r.arcade.bestCombo > 10, `concierto: 3 estrellas y puntos (${r?.stars}, ${r?.arcade?.score})`);
  check(lastRound === 3 && startBpm > 0, 'concierto: tres canciones');
  await shot(page, 'concierto-resultados');
  check(errors.length === 0, `concierto: sin errores de consola (${errors[0] ?? ''})`);
  await ctx.close();
}

async function conciertoLate(browser) {
  log(`\n== Concierto 150 ms tarde (${instrument}) ==`);
  const { ctx, page, errors } = await openStrumming(browser, { url, instrument, mode: 'practice', level: levelK });
  await advance(page, 1);
  const base = (await conciertoHook(page)).bpm;
  await ev(page, () => window.__metalforge.fake.play({ offsetMs: 150, untilBeat: 6 }));
  await frames(page, 300);
  await shot(page, 'concierto-tarde');
  let h = await conciertoHook(page);
  check(h.combo < 6 && h.multiplier === 1, `concierto tarde: sin racha larga (${h.combo})`);
  await advanceUntil(page, async () => (await conciertoHook(page))?.round === 2, 'siguiente canción tras ir tarde', { step: 1 });
  h = await conciertoHook(page);
  check(h.bpm < base, `concierto tarde: la siguiente canción va más despacio (${base} -> ${h.bpm})`);
  check(h.energy < 100 && h.lights === 0, `concierto tarde: sin luces (${h.lights})`);
  check(errors.length === 0, 'concierto tarde: sin errores de consola');
  await ctx.close();
}

async function conciertoWrong(browser) {
  log(`\n== Concierto acordes equivocados (${instrument}) ==`);
  const { ctx, page, errors } = await openStrumming(browser, { url, instrument, mode: 'practice', level: levelK });
  await advance(page, 1);
  const strokes = (await conciertoHook(page)).strokes;
  // Guitar: the first stroke of three chords is the wrong chord (the strokes over it count for nothing). Bass: three wrong notes in a row.
  const wrongAt = new Set(isBass ? strokes.slice(0, 3).map((s) => s.index) : strokes.filter((s) => s.first).map((s) => s.index));
  let energy = 40;
  await playStrokes(page, strokes, {
    wrongAt,
    upToIndex: isBass ? strokes[3].index : strokes.filter((s) => s.first)[2].index,
  });
  await advance(page, 0.6);
  await frames(page, 300);
  const h = await conciertoHook(page);
  energy = h.energy;
  log('  energía tras 3 acordes equivocados:', energy, 'racha', h.combo, 'luces', h.lights);
  check(energy < 40 && h.lights === 0 && h.combo < 3, `concierto: los fallos vacían la sala (${energy})`);
  await shot(page, 'concierto-acorde-equivocado');
  check(errors.length === 0, 'concierto equivocado: sin errores de consola');
  await ctx.close();
}

async function conciertoSilent(browser) {
  log(`\n== Concierto en silencio (${instrument}) ==`);
  const { ctx, page, errors } = await openStrumming(browser, { url, instrument, mode: 'practice', level: levelK });
  await advance(page, 1);
  const base = (await conciertoHook(page)).bpm;
  let bpms = [base];
  let sawBanner = false;
  let sawGarage = false;
  let lastAttempt = 1;
  for (let i = 0; i < 1200; i++) {
    await advance(page, 0.5);
    if ((await scene(page)) !== 'concierto') break;
    const h = await conciertoHook(page);
    if (!h) break;
    if (h.stage === 'garage' && !sawGarage) {
      sawGarage = true;
      await shot(page, 'concierto-garaje');
    }
    if (/despacio/.test(h.banner) && !sawBanner) {
      sawBanner = true;
      await shot(page, 'concierto-reinicio');
    }
    if (h.attempt !== lastAttempt) {
      lastAttempt = h.attempt;
      bpms.push(h.bpm);
      log('  reinicio', h.restarts, 'tempo', h.bpm, 'ronda', h.round, 'energía', h.energy);
    }
  }
  check(sawGarage, 'concierto silencio: se llega al garaje');
  check(sawBanner, 'concierto silencio: banner "Otra vez, más despacio"');
  check(bpms.length >= 3 && bpms.every((b, i) => i === 0 || b < bpms[i - 1]), `concierto silencio: cada reinicio va más lento (${bpms})`);
  check(bpms.length === 4, `concierto silencio: 3 reinicios y a resultados (${bpms.length - 1})`);
  await until(page, async () => (await scene(page)) === 'results', 'resultados tras el silencio', { tries: 80 });
  const r = await results(page);
  log('  resultados:', JSON.stringify(r));
  check(r && r.stars === 0 && r.arcade && r.arcade.score === 0, `concierto silencio: 0 estrellas y 0 puntos (${r?.stars})`);
  await shot(page, 'concierto-silencio-resultados');
  check(errors.length === 0, 'concierto silencio: sin errores de consola');
  await ctx.close();
}

async function conciertoTop(browser) {
  log(`\n== Concierto nivel 10 a tempo (${instrument}) ==`);
  const { ctx, page, errors } = await openStrumming(browser, { url, instrument, mode: 'practice', level: 10 });
  await advance(page, 1);
  let h = await conciertoHook(page);
  check(h.bpm === 78, `concierto 10: tempo 78 (${h.bpm})`);
  const chords = new Set(h.strokes.filter((s) => s.first).map((s) => s.chord));
  check(chords.size >= 3, `concierto 10: progresión de varios acordes (${[...chords]})`);
  await ev(page, () => window.__metalforge.fake.play({ untilBeat: 3 }));
  await frames(page, 300);
  await shot(page, 'concierto-nivel10');
  await advanceUntil(page, async () => (await conciertoHook(page))?.round === 2, 'canción 2 del nivel 10', { step: 1 });
  h = await conciertoHook(page);
  check(h.score > 0 && h.energy > 40, `concierto 10: canción perfecta (${h.score}, energía ${h.energy})`);
  check(errors.length === 0, 'concierto 10: sin errores de consola');
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    if (only === 'compas' || only === 'all') {
      await compasPerfect(browser);
      await compasLate(browser);
      await compasWrong(browser);
      await compasSilent(browser);
    }
    if (only === 'concierto' || only === 'all') {
      await conciertoPerfect(browser);
      await conciertoLate(browser);
      await conciertoWrong(browser);
      await conciertoSilent(browser);
      await conciertoTop(browser);
    }
  } catch (e) {
    failures.push(`excepción: ${e.message}`);
    console.log(e);
  }
  await browser.close();
  console.log(failures.length ? `\nFALLOS (${failures.length}):\n - ${failures.join('\n - ')}` : '\nTodo bien.');
  process.exit(failures.length ? 1 : 0);
})();
