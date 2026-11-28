// Songs (fase 10) end to end with the fake input: writes invented .gp files (scripts/make-songs.ts), loads them through the file
// picker of the library, plays them (perfect, 150 ms late, a section in a loop that climbs in speed, a track in another tuning),
// deletes them, and checks the band audio (rendered by alphaTab's synthesizer) and that alphaTab is only loaded on demand.
// Usage: node scripts/songs-fake.cjs [url] [guitar|bass4|bass5]     (dev server running: npx vite --port 5199 --strictPort)
// Exit code 1 when a check fails or the console shows errors. Screenshots: test-results/songs-*.png
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const url = process.argv[2] ?? 'http://localhost:5199/';
const instrument = process.argv[3] ?? 'guitar';
const failures = [];
const check = (cond, msg) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!cond) failures.push(msg);
};
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const shot = (page, name) => page.screenshot({ path: `test-results/songs-${instrument}-${name}.png` });
const waitScene = async (page, name, timeout = 15000) => {
  await page.waitForFunction((n) => window.__metalforge.scene === n, name, { timeout });
  await page.waitForTimeout(300);
};
const waitSong = (page, stage, timeout = 30000) => page.waitForFunction((s) => window.__metalforge.song && window.__metalforge.song.stage === s, stage, { timeout });
async function pressUntil(page, key, id, max = 16) {
  for (let i = 0; i < max && (await ev(page, () => window.__metalforge.selected)) !== id; i++) {
    await page.keyboard.press(key);
    await page.waitForTimeout(120);
  }
}
const results = (page) => ev(page, () => window.__metalforge.results);
async function waitResults(page) {
  await waitScene(page, 'results', 40000);
  await page.waitForFunction(() => window.__metalforge.results, null, { timeout: 5000 });
  return results(page);
}

/** Opens the song with this title from the library (the library scene must be on screen). */
async function openSong(page, title) {
  for (let i = 0; i < 8; i++) {
    const cur = await ev(page, (t) => {
      const s = window.__metalforge.songs;
      const it = s.items.find((x) => x.id === s.selected);
      return it && it.title === t;
    }, title);
    if (cur) break;
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(150);
  }
  await page.keyboard.press('Enter');
  await waitScene(page, 'song');
  await waitSong(page, 'setup');
  await page.waitForTimeout(300);
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'metalforge-songs-'));
  execFileSync('npx', ['tsx', 'scripts/make-songs.ts', dir], { stdio: 'inherit' });
  const files = (n) => ({ name: n, mimeType: 'application/octet-stream', buffer: fs.readFileSync(path.join(dir, n)) });
  fs.mkdirSync('test-results', { recursive: true });

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  const requests = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(url + (url.includes('?') ? '&' : '?') + 'curso=abierto');
  await page.waitForFunction(() => ['picker', 'hub'].includes(window.__metalforge?.scene), null, { timeout: 15000 });
  if ((await ev(page, () => window.__metalforge.scene)) === 'picker') {
    await pressUntil(page, 'ArrowRight', instrument);
    await page.keyboard.press('Enter');
  }
  await waitScene(page, 'hub');
  await page.waitForFunction(() => window.__metalforge.course && window.__metalforge.selected, null, { timeout: 8000 });
  await ev(page, () => (window.__metalforge.useFakeInput = true));

  // ---- the machine, and alphaTab not loaded yet ----
  await pressUntil(page, 'ArrowRight', 'songs');
  check((await ev(page, () => window.__metalforge.selected)) === 'songs', 'el salón tiene la máquina Canciones');
  check((await ev(page, () => window.__metalforge.course.lit)).includes('songs'), 'la máquina Canciones está encendida sin curso');
  await shot(page, '01-salon');
  await page.keyboard.press('Enter');
  await waitScene(page, 'songs');
  check(!requests.some((u) => /alphatab|sonivox/i.test(u)), 'alphaTab y el SoundFont no se cargan al abrir la biblioteca vacía');
  check((await ev(page, () => window.__metalforge.songs.items.length)) === 0, 'la biblioteca empieza vacía');
  await shot(page, '02-biblioteca-vacia');

  // ---- loading files: errors, then two good songs ----
  const addFile = async (name) => {
    await page.setInputFiles('#metalforge-song-file', files(name));
    await page.waitForFunction(() => window.__metalforge.songs.mode === 'list' && window.__metalforge.songs.message !== '', null, { timeout: 20000 });
    await page.waitForTimeout(500);
    return ev(page, () => window.__metalforge.songs.message);
  };
  let msg = await addFile('roto.gp');
  check(/Guitar Pro/.test(msg), `archivo que no es de Guitar Pro: mensaje claro (${msg})`);
  await shot(page, '03-error-archivo');
  msg = await addFile('drums.gp');
  check(/guitarra ni de bajo/.test(msg), `solo batería: mensaje claro (${msg})`);
  check((await ev(page, () => window.__metalforge.songs.items.length)) === 0, 'los archivos rotos no se guardan');
  msg = await addFile('faro.gp');
  check(/Añadida: Faro/.test(msg), `faro.gp cargado (${msg})`);
  check(requests.some((u) => /alphatab/i.test(u)), 'alphaTab se carga al cargar el primer archivo');
  msg = await addFile('dropd.gp');
  const lib = await ev(page, () => window.__metalforge.songs);
  check(lib.items.length === 2, 'la biblioteca lista las dos canciones');
  const faro = lib.items.find((i) => i.title === 'Faro');
  check(faro && faro.tracks.length === 2 && faro.tracks[0] === 'Guitarra' && faro.tracks[1] === 'Bajo', `Faro ofrece guitarra y bajo, sin batería (${faro && faro.tracks})`);
  await shot(page, '04-biblioteca');

  // ---- setup screen ----
  await openSong(page, 'Faro');
  let song = await ev(page, () => window.__metalforge.song);
  check(song.trackName === (instrument === 'guitar' ? 'Guitarra' : 'Bajo'), `pista por defecto según el instrumento (${song.trackName})`);
  check(song.warnings.every((w) => !/afinaci/i.test(w)), 'Faro no avisa de afinación en su pista');
  check(song.plan.targets > 20, `el ejercicio tiene notas (${song.plan.targets})`);
  await shot(page, '05-ajustes');

  // ---- perfect lap, with the band ----
  await page.keyboard.press('Enter');
  await waitSong(page, 'play');
  await page.waitForTimeout(500);
  song = await ev(page, () => window.__metalforge.song);
  check(song.audio && song.audio.peak > 0.01 && song.audio.peak < 2, `la banda suena (pico ${song.audio && song.audio.peak.toFixed(2)}, ${song.audio && song.audio.seconds.toFixed(1)} s, ${song.audio && song.audio.renderMs} ms)`);
  check(song.audio.muted.length > 0, 'la pista del jugador está silenciada en la banda');
  const bpm = await ev(page, () => window.__metalforge.fake.bpm());
  check(Math.abs(bpm - 100) < 0.5, `el reloj va al tempo del archivo (${bpm} bpm)`);
  check(requests.some((u) => /sonivox[^/]*\.sf2/.test(u) && u.startsWith(url.replace(/\/$/, ''))), 'el SoundFont se sirve desde el propio sitio');
  check(!requests.some((u) => /cdn|unpkg|jsdelivr/.test(u)), 'ninguna petición a una CDN');
  await ev(page, () => window.__metalforge.fake.advanceToBeat(-2));
  await shot(page, '06-cuenta-atras');
  const beats = await ev(page, () => window.__metalforge.fake.targetBeats());
  // mid-song screenshots: the first play() injects every note of the lap; after it, only time is advanced
  await ev(page, (b) => window.__metalforge.fake.play({ untilBeat: b }), beats[3] + 0.3);
  await shot(page, '07-juego-inicio');
  const tIdx = beats.length;
  const plan = song.plan;
  const tech = plan.techniqueBeats;
  check(tech.length >= (instrument === 'guitar' ? 3 : 1), `la pista trae ${tech.length} técnicas (ligado, slide, bend)`);
  const points = [...tech.map((b) => ['tecnica', b]), ...plan.chordBeats.map((b) => ['acorde', b])].sort((x, y) => x[1] - y[1]);
  const wanted = points.filter((_, i) => i === 0 || i === Math.floor(points.length / 2) || i === points.length - 1);
  let k = 0;
  for (const [what, b] of wanted) {
    await ev(page, (x) => window.__metalforge.fake.advanceToBeat(x), b - 0.5);
    await shot(page, `08-${String.fromCharCode(97 + k++)}-${what}`);
  }
  await ev(page, (b) => window.__metalforge.fake.advanceToBeat(b), beats[tIdx - 1] + 8);
  let r = await waitResults(page);
  check(r.accuracy > 0.95 && r.stars === 3, `vuelta perfecta: ${(r.accuracy * 100).toFixed(1)} % y ${r.stars} estrellas`);
  check(r.miss === 0 && r.strays === 0, `sin fallos ni sueltas (${r.miss} / ${r.strays})`);
  await shot(page, '10-resultados');

  // ---- 150 ms late ----
  await page.keyboard.press('r');
  await waitSong(page, 'play');
  await page.waitForTimeout(400);
  await ev(page, () => window.__metalforge.fake.play({ offsetMs: 150 }));
  r = await waitResults(page);
  check(r.late + r.miss >= 0.7 * (r.hits + r.early + r.late + r.miss) && r.accuracy < 0.7, `150 ms tarde: ${r.late} tarde, ${r.miss} sin tocar, ${(r.accuracy * 100).toFixed(0)} %`);
  check(r.tendency === 'drag' || r.tendency === null, `tendencia: ${r.tendency}`);

  // ---- section in a loop, climbing speed ----
  await page.keyboard.press('ArrowRight'); // Ajustes
  await page.keyboard.press('Enter');
  await waitScene(page, 'song');
  await waitSong(page, 'setup');
  const press = async (k, n = 1) => {
    for (let i = 0; i < n; i++) {
      await page.keyboard.press(k);
      await page.waitForTimeout(110);
    }
  };
  await press('ArrowDown'); // Sección
  await press('ArrowRight'); // Intro
  await press('ArrowDown'); // Velocidad
  await press('ArrowLeft', 4); // 100 -> 60
  await press('ArrowDown'); // Bucle
  await press('ArrowRight'); // sí
  await press('ArrowDown'); // Subir velocidad
  await press('ArrowRight'); // sí
  song = await ev(page, () => window.__metalforge.song);
  check(song.sectionName === 'Intro' && Math.abs(song.speed - 0.6) < 1e-9 && song.loop && song.climb, `ajustes: ${song.sectionName}, ${song.speed}, bucle ${song.loop}, subir ${song.climb}`);
  check(song.plan.fromBar === 0 && song.plan.toBar === 4, `la sección es de compases ${song.plan.fromBar + 1}-${song.plan.toBar}`);
  check(Math.abs(song.plan.bpm - 60) < 0.5, `tempo escalado: ${song.plan.bpm} bpm (100 x 0,6)`);
  await shot(page, '11-ajustes-bucle');
  await page.keyboard.press('Enter');
  await waitSong(page, 'play');
  await page.waitForTimeout(400);
  const a1 = await ev(page, () => window.__metalforge.song.audio);
  check(a1.seconds > 14 && a1.seconds < 18, `la banda es de la sección, no de toda la canción (${a1.seconds.toFixed(1)} s para 4 compases a 60 %)`);
  await ev(page, () => window.__metalforge.fake.play());
  r = await waitResults(page);
  song = await ev(page, () => window.__metalforge.song);
  check(r.accuracy >= 0.9 && Math.abs(song.nextSpeed - 0.7) < 1e-9, `vuelta 1: ${(r.accuracy * 100).toFixed(0)} % -> la siguiente sube a ${(song.nextSpeed * 100).toFixed(0)} %`);
  await shot(page, '12-resultados-bucle');
  await page.keyboard.press('Enter'); // Vuelta 70 %
  await waitSong(page, 'play');
  await page.waitForTimeout(400);
  song = await ev(page, () => window.__metalforge.song);
  check(Math.abs(song.speed - 0.7) < 1e-9 && Math.abs(song.plan.bpm - 70) < 0.5, `vuelta 2 a ${song.speed * 100} % (${song.plan.bpm} bpm)`);
  // This lap is played badly (nothing is played): the speed must not climb.
  await ev(page, () => window.__metalforge.fake.advanceToBeat(0));
  await ev(page, () => window.__metalforge.fake.play({ skip: window.__metalforge.fake.targetBeats().map((_, i) => i) }));
  r = await waitResults(page);
  song = await ev(page, () => window.__metalforge.song);
  check(r.accuracy < 0.9 && Math.abs(song.nextSpeed - 0.7) < 1e-9, `vuelta mala (${(r.accuracy * 100).toFixed(0)} %): la velocidad no sube (${song.nextSpeed})`);
  await page.keyboard.press('Enter');
  await waitSong(page, 'play');
  await page.waitForTimeout(400);
  await ev(page, () => window.__metalforge.fake.play());
  r = await waitResults(page);
  song = await ev(page, () => window.__metalforge.song);
  check(r.accuracy >= 0.9 && Math.abs(song.nextSpeed - 0.8) < 1e-9, `vuelta 3 buena a 70 %: sube a ${(song.nextSpeed * 100).toFixed(0)} %`);

  // ---- library: best, heat map ----
  await page.keyboard.press('ArrowRight'); // Ajustes
  await page.keyboard.press('ArrowRight'); // Biblioteca
  await page.keyboard.press('Enter');
  await waitScene(page, 'songs');
  await page.waitForTimeout(600);
  for (let i = 0; i < 4 && (await ev(page, () => { const s = window.__metalforge.songs; return s.items.find((x) => x.id === s.selected).title; })) !== 'Faro'; i++) await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  const lib2 = await ev(page, () => window.__metalforge.songs);
  const faro2 = lib2.items.find((i) => i.title === 'Faro');
  check(faro2.best !== null, `la biblioteca muestra la mejor vuelta de Faro (${faro2.best && faro2.best.stars} estrellas a ${faro2.best && faro2.best.speed * 100} %)`);
  check(lib2.heat.length === 3, `el mapa tiene una casilla por sección (${lib2.heat.length})`);
  check(lib2.heat[0] !== null, `la sección Intro tiene datos de dominio (${lib2.heat[0] && lib2.heat[0].toFixed(2)})`);
  check(lib2.heat.every((h) => h !== null) && lib2.heat[0] > lib2.heat[2], `las tres secciones tienen datos; el estribillo (jugado una vez tarde) es el más flojo (${lib2.heat.map((h) => h.toFixed(2))})`);
  await shot(page, '13-biblioteca-mapa');

  // ---- a track in another tuning ----
  await openSong(page, 'Grave');
  song = await ev(page, () => window.__metalforge.song);
  if (instrument === 'guitar') {
    check(song.warnings.some((w) => /cuerda grave/i.test(w)), `aviso de afinación (${song.warnings.join(' | ')})`);
    check(song.plan.impossible > 0 && song.warnings.some((w) => /no alcanza/.test(w)), `notas imposibles marcadas: ${song.plan.impossible}`);
  } else {
    check(song.warnings.some((w) => /cuerdas/.test(w)), `aviso de cuerdas (${song.warnings.join(' | ')})`);
  }
  check(instrument !== 'guitar' || (song.plan.targets > 0 && song.plan.impossible > 0 && song.plan.targets + song.plan.impossible >= 28), `las notas imposibles no puntúan (${song.plan.targets} objetivos y ${song.plan.impossible} fuera)`);
  await page.keyboard.press('w');
  await page.waitForTimeout(200);
  await shot(page, '14-aviso-afinacion');
  await press('ArrowDown', 4); // Banda (la fila "Subir velocidad" está apagada sin bucle)
  await press('ArrowLeft', 2); // sin banda (70 -> 40 -> 0)
  song = await ev(page, () => window.__metalforge.song);
  check(song.band === 0, 'se puede tocar sin banda');
  await page.keyboard.press('Enter');
  await waitSong(page, 'play');
  await page.waitForTimeout(300);
  song = await ev(page, () => window.__metalforge.song);
  check(song.audio === null, 'sin banda no se renderiza audio');
  await ev(page, () => window.__metalforge.fake.play({ untilBeat: 6 }));
  await shot(page, '15-juego-afinacion-distinta');
  await ev(page, () => window.__metalforge.fake.advanceToBeat(window.__metalforge.fake.targetBeats().slice(-1)[0] + 8));
  const notHit = await ev(page, () => window.__metalforge.judged.filter((j) => j.judgement !== 'hit'));
  r = await waitResults(page);
  console.log('no a tiempo:', JSON.stringify(notHit));
  check(r.accuracy > 0.95, `solo cuenta lo que el instrumento puede dar: ${(r.accuracy * 100).toFixed(1)} %`);

  // ---- delete ----
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await waitScene(page, 'songs');
  await page.waitForTimeout(500);
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => window.__metalforge.songs.mode === 'confirm', null, { timeout: 4000 });
  await shot(page, '16-borrar-confirmar');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check((await ev(page, () => window.__metalforge.songs.items.length)) === 2, 'Esc en la confirmación no borra');
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => window.__metalforge.songs.mode === 'confirm', null, { timeout: 4000 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__metalforge.songs.items.length === 1, null, { timeout: 5000 });
  check(true, 'borrar con confirmación quita una canción');
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => window.__metalforge.songs.mode === 'confirm', null, { timeout: 4000 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__metalforge.songs.items.length === 0, null, { timeout: 5000 });
  check((await ev(page, async () => (await window.__metalforge.progress.get()) && JSON.stringify(await window.__metalforge.progress.get())).catch(() => null)) !== undefined, 'el progreso sigue legible');
  const left = await ev(page, async () => JSON.stringify((await window.__metalforge.progress.get()) || {}));
  check(!/song:/.test(left) && !/songBest/.test(left) || /"songBest":\{\}/.test(left), 'borrar una canción borra también su dominio y sus mejores vueltas');
  await shot(page, '17-biblioteca-vacia-otra-vez');

  check(errors.length === 0, `sin errores de consola (${errors.slice(0, 3).join(' | ')})`);
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (failures.length) {
    console.log(`\n${failures.length} comprobaciones fallidas:\n- ${failures.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nTodo bien.');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
