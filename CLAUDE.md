# MetalForge

Juego web para aprender guitarra y bajo con un instrumento real: el programa escucha por la entrada de
audio y puntúa. Es un plan de estudio hecho de minijuegos. Diseño completo en `docs/DISENO.md`; fases
de construcción y sus prompts en `docs/FASES.md`.

## Comandos

- `npm run dev` — servidor de desarrollo (puerto 5173)
- `npm test` — pruebas unitarias y banco de detección con umbrales
- `npm run test:dsp` — informe del detector y de la verificación de acordes (`scripts/bench-chords.ts`; añade `-- --verbose` para ver cada fallo)
- `npm run fixtures` — genera los WAV de `tests/fixtures` (no se versionan)
- `node scripts/play-tuner.cjs guitar|bass4|bass5 [url]` — abre el juego en Chromium con un WAV como micrófono,
  elige instrumento, va del salón al afinador con el teclado y muestra las notas oídas (con `npm run dev` en
  marcha; pasa la URL si usas otro puerto)
- `node scripts/shots.cjs [url]` — capturas de selector, salón (máquinas de la primera y la segunda tanda), elección Aprender/Practicar,
  curso, Turbo y afinador en `test-results/` (1280x720 y 1920x1080); sale con código 1 si la consola da errores. Ya no hay «Próximamente»
  alcanzable desde el salón: todas las máquinas con juegos tienen módulo (la escena `soon` queda para una máquina futura)
- `node scripts/pulso-fake.cjs [url] [guitar|bass4|bass5]` — juega Pulso con la entrada falsa (`window.__metalforge.fake`):
  perfecta, 150 ms tarde y sin tocar; capturas en `test-results/`
- `node scripts/salto-fake.cjs [url] [guitar|bass4|bass5] [nivel]` — juega Salto con la entrada falsa: partida perfecta,
  150 ms tarde, una nota saltada (tropiezo) y en silencio (se acaban los corazones → reinicio más lento → resultados);
  comprueba que los obstáculos caen en su pulso y sale con código 1 si algo falla; capturas `test-results/salto-*`
- `node scripts/strings-fake.cjs [url] [guitar|bass4|bass5] [telar|portero]` — juega Telar y Portero con la entrada falsa: partidas
  perfectas (sin tiempo y a tempo), cuerdas equivocadas (pista y corrección), tecla de saltar, tarde y en silencio (goles →
  reinicio más lento → resultados); sale con código 1 si algo falla; capturas `test-results/telar-*` y `portero-*`
- `node scripts/frets-fake.cjs [url] [guitar|bass4|bass5] [nivelL] [nivelN]` — juega Luciérnagas (perfecta, con notas
  erróneas y salto) y Ninja (perfecta, trastes erróneos, en silencio → reinicio más lento) con la entrada falsa; sale con
  código 1 si algo falla; capturas `test-results/frets-*`. `npx tsx scripts/make-frets-wav.ts <wav>` +
  `node scripts/frets-audio.cjs <wav>` — Luciérnagas con las notas del ejercicio sintetizadas como micrófono
- `node scripts/scales-fake.cjs [url] [guitar|bass4|bass5] [nivelE] [nivelT] [climb|tower]` — juega Escalada (tirada perfecta,
  ronda libre, notas erróneas, nivel 10 a tempo) y Torre (perfecta con las dos salas de guardián, notas erróneas, en silencio →
  reinicio más lento → resultados, nivel 10) con la entrada falsa; sale con código 1 si algo falla; capturas
  `test-results/scales-*`. `npx tsx scripts/make-scales-wav.ts <wav>` + `node scripts/scales-audio.cjs <wav>` — Escalada con audio real
- `node scripts/chords-fake.cjs [url] [guitar|bass4|bass5] [forge|wizard|all]` — juega Forja (cuerda muda y nota extraña con su mensaje, acorde bueno,
  saltar, nivel 5 «un minuto de cambios» con tiempo virtual y mejor por pareja, nivel 10 a tempo) y Hechicero (perfecta con jefe, acordes
  equivocados/flojos, en silencio → reinicio más lento → resultados, nivel 10 a tempo) con la entrada falsa; en bajo toca las notas en orden;
  sale con código 1 si algo falla; capturas `test-results/chords-*`. `npx tsx scripts/make-chords-wav.ts <wav> correct|wrong [nivel]` +
  `node scripts/chords-audio.cjs <wav> [url] [nivel]` — Forja con rasgueos sintetizados (o con el vecino equivocado) como micrófono
- `node scripts/fretboard-fake.cjs [url] [guitar|bass4|bass5] [cartografo|codigo|all]` — juega Cartógrafo (nota equivocada = dice cuál tocaste, acierto
  = revela la casilla, saltar, otra octava vale en los niveles 6-8 y no en el 9, nivel 10 a tempo) y Código (partida perfecta de 3 oleadas, con otra
  octava, nota equivocada y nota de un enemigo de arriba, octava exacta, en silencio → «Otra vez, más despacio» → resultados) con la entrada
  falsa; usa `answers` de los ganchos para saber qué notas valen; sale con código 1 si algo falla; capturas `test-results/fretboard-*`
- `node scripts/strumming-fake.cjs [url] [guitar|bass4|bass5] [compas|concierto|all] [nivelCompas] [nivelConcierto]` — juega Compás y Concierto con la entrada
  falsa: Compás (perfecta, 150 ms tarde, acorde equivocado con su mensaje, en silencio), Concierto (tres canciones perfectas: el público se llena, las
  luces saltan con el cambio limpio y la sala crece hasta el estadio; tarde; acordes equivocados; en silencio → reinicio más lento ×3 → resultados;
  nivel 10 a su tempo); sale con código 1 si algo falla; capturas `test-results/strumming-*`. Usa `scripts/strumming-lib.cjs` (`openStrumming`)
- `node scripts/techniques-fake.cjs [url] [guitar|bass4|bass5] [diana|cohete|all]` — juega Diana (slides: nota equivocada, salto en vez de deslizar, slide
  bueno, saltar; ligados con púa; bends a medias y 20 cents bajos; bend y suelta) y Cohete (partida perfecta por sus tres tramos con una puerta
  sucia y un choque, en silencio → reinicio más lento → resultados, nivel 10 a tempo) con la entrada falsa (`fake.technique({ mistake })`); sale con
  código 1 si algo falla; capturas `test-results/techniques-*`
- `node scripts/ear-fake.cjs [url] [guitar|bass4|bass5] [eco|contrasena|all]` — juega Eco y Contraseña con la entrada falsa: Eco (la frase suena y no se juzga lo que
  toques mientras tanto ni en el margen de cola, nota equivocada marcada y frase repetida desde ella, tecla H, ronda perfecta, pistas de los niveles 4 y 7) y
  Contraseña (el guardián habla y no cuenta lo que toques, puerta limpia, con tropiezo, con ayuda (H), tres errores atascan, partida perfecta de 9 puertas con
  frases que se alargan, en silencio → reinicio más lento → resultados); sale con código 1 si algo falla; capturas `test-results/ear-*`
- `node scripts/songs-fake.cjs [url] [guitar|bass4|bass5]` — canciones de punta a punta con la entrada falsa: genera en el momento archivos .gp inventados (`scripts/make-songs.ts`,
  alphaTex exportado con el exportador de alphaTab), los carga por el selector de archivo de la biblioteca y comprueba errores (no es Guitar Pro, solo batería), biblioteca, ajustes, banda
  (pico del audio, pista silenciada, SoundFont servido desde el propio sitio, alphaTab solo al cargar), vuelta perfecta, 150 ms tarde, sección en bucle con subida de velocidad
  (60 -> 70 -> 80 %, sin subir tras una vuelta mala), pista con otra afinación (aviso e imposibles fuera de la puntuación), mapa de calor y borrar; sale con código 1 si algo falla;
  capturas `test-results/songs-<instrumento>-*`. Servidor: `npx vite --port 5199 --strictPort`
- `npx tsx scripts/make-songs-wav.ts <wav> [instrumento]` + `node scripts/songs-audio.cjs <wav> [url] [instrumento]` — la Intro de Faro con audio real: el WAV es el micrófono, el
  AudioContext y el detector son los reales y la banda se reproduce en `beat0Time` (16/16 y 24/24 notas a tiempo, desvío medio de +15 a +19 ms sin calibrar)
- `node scripts/keys-rapid.cjs [url]` — ráfagas de teclas sin pausa en el salón y el selector de nivel: cada pulsación
  debe contar exactamente una vez
- `npx tsx scripts/make-calibration-wav.ts <wav> [lagMs]` y `node scripts/calibrate.cjs <wav> [url] [etiqueta]` — WAV de
  pulsaciones alineadas al metrónomo de calibración y medición con audio real; `scripts/audio-chain.cjs` recorre
  salón → Pulso con calibración automática y muestra los diagnósticos de audio
- `node scripts/course-fake.cjs [url] [guitar|bass4|bass5] [escenario ...]` — recorre el curso con un perfil NUEVO y la entrada falsa:
  `fresh` (selector → sondeo → salón con solo los primeros módulos → Salto bien jugado → resultados con el desbloqueo → Trastes encendido),
  `course`, `review` (repaso diario completo), `boss` (jefe de Ritmo), `turbo` (hasta perder, récord guardado), `settings` (desbloqueo
  manual y borrado), `placement` (sondeo bien jugado), `newmods` (Ninja nivel 3 abre Mástil y Cuerdas a la vez, las máquinas nuevas siguen
  apagadas, la pantalla del curso llega hasta Oído) y `cards` (tarjetas de explicación: Ritmo en un perfil nuevo enseña la de Preparación y la suya, se guardan como vistas y I las repite desde el curso), `advanced` (curso básico hecho: la pantalla abre en la página Avanzado, A cambia de página, Rasgueo II cerrado hasta Acordes II, tarjeta del módulo y Pulso nivel 6; con todo hecho C va a Canciones y T a Turbo) y `turbonew` (los cuatro arcades nuevos —Concierto, Cohete, Contraseña y Código— en Turbo:
  la lista se desplaza hasta ellos y una ronda en silencio acaba la tanda); sale con código 1 si algo falla; capturas `test-results/curso-*`.
  Usa `scripts/course-lib.cjs` (`autoplay` juega Pulso, Salto, Luciérnagas y Ninja con la entrada falsa; los jefes y repasos de los módulos
  nuevos se juegan con los scripts de cada pareja)
- Los demás scripts de navegador añaden `?curso=abierto` a la URL: abre todos los módulos y no ofrece el sondeo (si no, el salón nuevo
  tiene las máquinas apagadas)
- `npm run build` — comprobación de tipos y compilación
- App de escritorio (`desktop/`, Electron 45.5.0): `npm run build` y luego `cd desktop && npm install && npm start` la abre; `main.cjs` sirve `desktop/web` (copia de `dist`)
  en `http://127.0.0.1:47615` (puerto FIJO: el origen debe ser siempre el mismo para que IndexedDB conserve el perfil; una sola instancia) y solo concede el micrófono.
  La app de Mac la compila `.github/workflows/mac-app.yml` al subir una etiqueta `v*` (dmg y zip, arm64 y x64, firma ad hoc, sin notarizar) y la publica como Release.

## Arquitectura

- `src/model/` — instrumentos, afinaciones, y `Exercise`/`Target`: la moneda común de todos los juegos.
  No depende de nada más.
- `src/detection/` — detección de ataques y tono. Funciones puras sobre buffers, sin Web Audio. `chord.ts` verifica acordes
  sin transcribirlos: con `setChordCandidates(required, contradicting)` el `Detector` emite, ~230 ms después de cada ataque, un
  evento `strum` con una fuerza 0..1 por nota candidata (espectro del rasgueo menos el de antes, solo armónicos no
  coincidentes con otras notas del acorde; cabecera de `chord.ts` = método, ventana y latencia, constantes en `STRUM_PARAMS`).
  Con `setTracking(true)` (solo los juegos de técnicas lo piden, vía `GameSession`) el detector emite además `track` (tono rápido cada ~10 ms, ventana
  adaptada al tono, mide en cents bends y slides) y `legato`/`slide` (`technique.ts`: `TechniqueTracker` segmenta el tono en mesetas y transiciones;
  un cambio de tono sin ataque nuevo es ligado, un cambio con tono intermedio es slide; `BendFollower` sigue un bend en cents, con retención y suelta).
  El ataque normal no cambia (`trackOnsetRatio` = el mismo 1,7). No distingue un bend de un slide del mismo tamaño ni un slide muy rápido (< 60 ms)
  de un ligado: oye el tono, no la técnica. Banco con umbrales: `scripts/bench-techniques.ts` (en `npm run test:dsp` y `tests/techniques-detection.test.ts`).
- `src/synth/` — síntesis de cuerda pulsada: audio de prueba y ejemplos sonoros dentro del juego. `renderTechniques` cambia la longitud de la línea de
  retardo mientras suena (`slideCurve`, `stepCurve` = ligado, `bendCurve`; `kicks` = el dedo que suelta un pull-off pulsa un poco).
- `src/audio/` — único sitio que toca la captura de Web Audio: `input.ts` (`startInput`), worklet `public/capture-worklet.js`
  y Web Worker `detector.worker.ts` que ejecuta el `Detector` (`blocks.ts`, puro). Los eventos llevan `time` en
  segundos del AudioContext (ver cabecera de `input.ts`). `setExpected(midis)` lleva al detector las notas que espera
  el ejercicio (lo llama `GameSession` al empezar y lo borra al cerrar; el afinador no pasa nada).
- `src/art/` — sprites como matrices de caracteres con leyenda de NOMBRES de la paleta (`sprites.ts`; `pixels.ts`
  los convierte a píxeles, puro y probado), fuente de mapa de bits 5x7 propia (`font.ts`, puro) y la parte
  Phaser: `textures.ts` (texturas y animaciones al arrancar) y `text.ts` (`drawText`: todo texto del juego pasa
  por aquí). Personajes 16x16, objetos e iconos 8x8, máquinas recreativas 24x40.
- `src/engine/` — Phaser 3 (320x180, zoom entero, sin suavizado): `game.ts`, fondo de acuario `aquarium.ts`
  (apagable; `energy` 0..1 lo anima; solo mueve el fondo, nunca el primer plano), `kit.ts` (ayudas de escena),
  `keyboardFix.ts` (Phaser 3.90 repartía varias veces las teclas pulsadas en un mismo fotograma; se instala en `createGame`) y
  `hooks.ts` (`window.__metalforge`: `card` (con `course.advanced` y `course.tier` para el Avanzado), `heard`, `scene`, `instrument`, `selected`, `backgroundEffects`, `useFakeInput`, `fake`,
  `judged`, `results` (con `arcade` en los arcades), `salto`, `fireflies`, `ninja`, `telar`, `portero`, `climb`, `tower`,
  `calibration`, `audio`, `forge`, `wizard`, `cartografo`, `codigo`, `compas`, `concierto`, `diana`, `cohete`, `eco`, `contrasena`, para automatizar).
- `src/scenes/` — escenas Phaser: `boot`, `picker` (primer arranque), `hub` (salón recreativo; las máquinas salen
  de la lista de `hubData.ts`: doce máquinas a 26 px de paso (la de Canciones, `rose`, siempre encendida y sin módulo), cada una con su acento —los cuatro nuevos son `coral`, `gold`, `mint` y `sky`, añadidos a
  la paleta y a `ACCENTS` de `textures.ts`; Turbo repite el ámbar de Forja—; con más de ~13 habría que desplazar con cámara o poner dos filas), `soon` («Próximamente»), `tuner`, `modechoice` (Aprender/Practicar), `levelselect`,
  `results` (común; guarda las estrellas del nivel, muestra lo que desbloquea y ofrece «Siguiente paso») y `calibration` (tecla C en el salón).
  Curso: `course` (tecla U: módulos y pasos, dos páginas Básico/Avanzado con A; seis filas visibles y desplazamiento con rótulo «↑ 5-10/10»), `flow` (tarjeta, puente entre rondas y resultado combinado de un jefe, un repaso o Turbo),
  `placement` (sondeo de nivel: pantalla neutra sobre `GameSession`), `turbo` (elegir arcade y récords; con nueve arcades enseña seis a la vez y desplaza: `engine/listWindow.ts`, puro y probado, `scrollTop` y `windowLabel`) y `card` (tarjetas de explicación: primera visita a un módulo, tecla I en el curso), `settings` (tecla S: desbloqueo
  manual, repetir sondeo, borrar progreso con confirmación); `courseNav.ts` arranca pasos/repasos/jefes/Turbo y pasa cada resultado al
  flujo en marcha (`registry.get('flow')`). Juegos, por pareja aprender/arcade: `pulso`/`salto` (ritmo),
  `fireflies`/`ninja` (trastes; `fretsDraw.ts` dibuja el mástil de ambos), `telar`/`portero` (cuerdas; `stringsView.ts`
  son ayudas de dibujo de ambos), `climb`/`tower` (escalas; `scalesDraw.ts`), `forge`/`wizard` (acordes; `chordsDraw.ts` dibuja la caja de acorde, la runa y el mástil de bajo),
  `cartografo`/`codigo` (notas del mástil), `compas`/`concierto` (rasgueo; `strummingDraw.ts`: `StrokeLane` = el patrón como carril de flechas hacia la línea de golpeo, flechas guía y
  tablatura de bajo), `diana`/`cohete` (técnicas: la curva de tu tono contra la línea a alcanzar / la nave de la cueva) y `eco`/`contrasena` (oído; `earDraw.ts` dibuja el
  mástil pequeño de la pista). Una escena nueva se registra en `main.ts`.
- `src/songs/` — canciones desde Guitar Pro (fase 10). `read.ts` y `synth.ts` son los ÚNICOS módulos que importan `@coderline/alphatab` (versión 1.9.0 fijada); las escenas los cargan con
  `import()` (alphaTab es un trozo aparte de 1,2 MB, 310 kB gzip, y el SoundFont `sonivox.sf2` de 1,3 MB lo copia Vite del paquete y se sirve desde el propio sitio: nada de CDN). `types.ts`
  = datos planos (`SongData`: compases con segundos y ticks, pistas, pulsos por pista, tempos; repeticiones desplegadas como las toca el sintetizador). `read.ts` (`readFile`, `readTex`,
  `exportGp`; el exportador de alphaTab solo escribe .gp, no GP5) aplana el `Score`; `convert.ts` (puro) = `convertSong(data, { track, instrument, fromBar, toBar, speed })` -> `SongPlan`
  (`Exercise` con reloj, notas del dibujo incluidas las imposibles y las muertas, compases, avisos de afinación/cuerdas/cejilla/octava/imposibles/rápidas/técnicas; reglas y decisiones en
  la cabecera: ligados y silencios no son objetivos, notas muertas ignoradas, bends, slides y ligados = técnicas, notas que el instrumento no da = fuera de la puntuación; itemIds
  `song:<hash>t<pista>:m<compás>:n<orden>`), `sectionsOf`, `suggestTrack`, `chordNameOf`. `library.ts` (puro) guarda los archivos y su `SongMeta` en el almacén del perfil (`ProfileStore.storage`; límite
  8 MB y 60 canciones), `progress.ts` (puro) la mejor vuelta por canción+pista+velocidad (`songBest` en el blob de progreso) y el mapa de calor por sección (`heatOf`, desde el dominio), `importer.ts`
  carga un archivo con mensajes claros, `layout.ts` (puro) la geometría de la vista de notas, `synth.ts` renderiza la banda por adelantado con AlphaSynth (salida nula, `exportAudio`, tempo MIDI escalado
  para la velocidad, canal de la pista del jugador a volumen 0; por debajo de 44,1 kHz el sintetizador de alphaTab devuelve muestras infinitas, así que renderiza siempre a >= 44,1 kHz) y la
  reproduce en `beat0Time` (`playBacking`). Escenas: `songs` (biblioteca: lista, A añadir / arrastrar y soltar, Supr borrar con confirmación, mapa de secciones) y `song` (ajustes, banda, vista de
  tablatura con notas que se acercan, vueltas; resultados por `ResultsData.song`). Las canciones no están en `GAMES`: no entran en el curso, Turbo ni el repaso. Ganchos `songs` y `song`.
- `src/profile/` — perfil en IndexedDB tras la interfaz `KeyValueStorage` (`store.ts`; `idb.ts` real, `memory.ts`
  falsa para pruebas): instrumento, ajustes y un blob de progreso opaco por instrumento.
- `src/ui/` — `palette.ts` es la única fuente de colores (claves + `paletteInt`); `style.css` centra el lienzo.
- `scripts/` — banco de detección y pruebas en navegador.
- `src/exercises/techniques.ts` (dentro de `src/exercises/`) — técnicas (itemIds gruesos: `techniques:slide:s3`, `techniques:legato:s3` para hammer/pull/ligados, `techniques:bend:s3:+1[:r]`; sin trastes, ver `docs/DISENO.md`): objetivos `technique` (`path` = notas, la primera se púa y el resto se alcanza sin pulsar; `slide`,
  `hammer`, `pull`, `legato` en serie, `bend` con `semitones` y `release`). Niveles: slide de 2 trastes, slide largo, hammer-on, pull-off, ligados en serie, bend de
  medio tono, bend de un tono, bend y suelta, mezcla, mezcla a tempo (el único con reloj: pulso cada 3 beats y `beats` = 2 para la técnica). El bajo no hace bends de
  un tono: el nivel 7 pide slides de 4-5 trastes y el 8 es bend de medio tono y suelta. `techniqueName` da el nombre en español.
- `src/exercises/` — generadores puros y deterministas por semilla (`generate(skill, {instrument, level 1..10, seed,
  length})`): ritmo, trastes, cuerdas, acordes, escalas y rasgueo (`strumming.ts`: progresión + patrón de rasgueo en 4/4, `length` = compases; guitarra = un objetivo `chord` en el primer golpe de cada acorde y `attack` en los demás, bajo = notas raíz/quinta/octava de `bassNotes`; la flecha abajo/arriba solo es guía visual y no se puntúa; un golpe a contratiempo tras un silencio (niveles 5-7) es `strumming:rests` y `strumming:syncopation` solo sale desde el 8; las semicorcheas van en la «e» y la «a» sin dos seguidas porque el detector no separa rasgueos a menos de ~0,2 s). Cada nivel añade UNA dificultad; `itemId` estables. El bajo tiene plan propio de acordes
  (`BASS_SPECS`, raíz-quinta-octava en forma cerrada) y `levelLabel(skill, level, instrument)` sus etiquetas. Los objetivos de
  acorde llevan `chord` (ordinal) para agrupar repeticiones. Criterios didácticos en `docs/DISENO.md`.
  Las zonas (`fretsZone`, `stringsZone`, `scalesZone`) no repiten tono: se prueba en `tests/exercises.test.ts`.
  `fretboard.ts` (notas del mástil, 10 niveles: naturales en 1, 2, 3, 4 y todas las cuerdas pidiendo la cuerda; 6 cualquier octava sin cuerda; 7 sostenidos;
  8 bemoles; 9 octava exacta; 10 a tempo): preguntar «Sol en la cuerda La» es un objetivo `note` con el tono exacto (`pos` solo lo usa la interfaz: vale
  cualquier posición que suene igual), sin cuerda es `pitchClass`, con octava exacta es `note` sin `pos`. Lo que se pide está en el `itemId`
  (`fretboard:<letra>@s<cuerda>|any|o<octava>`; `fretboardAsk` lo lee). Sostenido y bemol del mismo tono son dos nombres (`C#` y `Db`) y los dos valen el mismo tono.
- Oído (`src/exercises/ear.ts`): frases cortas dentro de una escala (`SCALES` de `scales.ts`: pentatónica menor de La en los niveles 1-7, Do mayor en 8-10), en registro grave
  (el bajo una octava por debajo) y sin repetir una nota seguida. Ejercicio SIN reloj: cada objetivo es una `note` con `phrase` (ordinal de su frase) y `beats` (cuánto la mantiene el
  juego al tocarla); `bpm` es el tempo de la reproducción, nada se juzga contra él. `generateEar({..., notes, phrases})` fija la longitud y el número de frases (Contraseña pide una
  frase de la longitud que quiere); `earPhrases` las agrupa; `earZone`, `earHint` (zone/first/none), `earNotes` y `earBpm` dan lo que cada nivel enseña (todas las notas duran lo mismo: Eco es oído, no ritmo; el nivel 6 quita la pista). Bajo: una nota menos en las
  frases largas y tempo /1,2. Pista: niveles 1-3 la primera nota y la zona del mástil, 4-5 solo la primera, desde el 6 nada.
- `src/scoring/` — `Judge`: consume `DetectorEvent` y un `Exercise` y da un `TargetResult` por objetivo (con
  ventanas acierto/pronto/tarde, más anchas en bajo, recortadas por ejercicio a 0,3 y 0,6 veces el hueco mínimo entre notas, con suelo 0,04 s: `clampWindows`). Los acordes pasan por `ChordVerifier`: con `spectralChords` el Judge
  espera el evento `strum` y `spectralChordVerifier` lo lee (todas las notas del acorde presentes y ninguna contradictoria;
  `ScoredTarget.chord` trae `missing`, `contradicted` y `cleanliness`); sin `strum` cae al verificador por tono. En un ejercicio con acordes Y notas (canciones, `skill: 'songs'`) un ataque más cercano en el tiempo a una nota que a un acorde no abre rasgueo (`opensChordAttempt`), para que la nota que sigue llegue a su objetivo.
  `chordSet.ts` deriva de la lista de acordes las notas contradictorias; umbrales en `CHORD_THRESHOLDS`. `summarize` da precisión, tendencia y estrellas (0 si casi no se tocó; 2 exigen limpieza ≥ 0,75 y precisión ≥ 0,7, 3 limpieza ≥ 0,9; las notas de más restan con tope).
- `src/course/` — el curso como datos, puro y probado en `tests/course.test.ts`: `data.ts` (módulos de guitarra y de bajo con sus pasos
  aprender/practicar/repasar/jefe, qué abre cada uno y las pruebas del sondeo), `blob.ts` (lo que el curso guarda en el blob de progreso:
  `levels` = mejores estrellas por juego+nivel, `course` = sondeo/ajustes manuales/pasos/afinador, `turbo` = récords; todo opcional y
  `migrateLegacy` convierte los `arcadeBest` de perfiles antiguos), `progress.ts` (`deriveCourse`: módulos abiertos, pasos hechos y
  siguiente paso, derivados del blob; `starsAt`, `bestFor`), `review.ts` (repaso: `planReview` elige con `pickForReview` los elementos más flojos
  y busca el nivel y la semilla cuyo ejercicio contiene más de ellos), `placement.ts` (qué prueba toca y qué desbloquea el resultado),
  `flow.ts` (jefe, repaso y Turbo como una cadena de juegos existentes: estado puro), `describe.ts` (texto neutro de un objetivo) y
  `service.ts` (lee y escribe el blob a través del `ProfileStore`), `cards.ts` (tarjetas de explicación: texto por familia de instrumento, qué tarjeta toca con `pendingCards` y cuáles se han visto en `course.cards`; la escena `card` y `cardArt.ts` las dibujan).
  Auditoría pedagógica (`tests/course-audit.test.ts`): `data.ts` `learn(...)` pide 2 estrellas en el ÚLTIMO nivel de Aprender (los demás 1); Acordes de guitarra tiene jefe `[4, 5, 6]` (Aprender llega a Forja 6, el
  primer cambio; Rasgueo pide cambios); `progress.ts` abre el jefe con Aprender completo (`ModuleStatus.learnDone`) y la práctica, `LevelRecord.fails` (blob; `PASS_STARS` = 2) cuenta las partidas seguidas sin pasar y con
  `PRACTICE_FAILS` (3) `NextStep.remedy` recomienda Repasar o Aprender (`remedyFor`); `CourseContext.now` activa `CourseState.daily` (`review.ts` `dailyStatus`: `due` sin lo visto hace menos de un día, `doneToday`
  por `course.review.lastAt`, `pending`); `lock.ts` (`lockText`, puro) escribe por qué algo está cerrado; `courseNav.ts` `nextOffer`/`startOffer` ofrecen primero el repaso de hoy si está pendiente (curso, resultados, puentes).
  `review.ts`: `skillUrgency` = media de debilidad + `STALE_BONUS_PER_DAY` por día sin ver la habilidad; `isLegacyItemId` ignora los itemIds viejos de Técnicas (con trastes) que quedan huérfanos en el dominio; un repaso de módulo
  rellena hasta `minRounds` con práctica de su habilidad y las anteriores.
  **Avanzado** (`Course.advanced`, `buildAdvanced` en `data.ts`): una segunda vuelta con un módulo por módulo con habilidad, `<id>-adv` y título «Ritmo II»: mismos juegos y máquina, Aprender cubre `máx. básico+1 .. 10` (así básico + avanzado cubren 1..10 sin huecos), Practicar nivel 8 y jefe `[8, 9, 10]`;
  se abre con el jefe del módulo básico (`requiresComplete`; Rasgueo II espera también a Acordes II) o a mano/`?curso=abierto`, no con el sondeo. `CourseState.advanced` lleva sus estados, `deriveCourse` recomienda «Siguiente paso» recorriendo primero lo básico y luego lo avanzado, `newlyUnlocked`/`newlyCompleted` cuentan los dos,
  `lock.ts` nombra el jefe que falta, y `reviewLevelCaps` (progress.ts) deja que el repaso use los niveles avanzados jugados cuando el módulo avanzado está abierto. Pantalla del curso: tecla A cambia entre las dos páginas; con todo completo C va a Canciones y T a Turbo (`COURSE_DONE`).
  Orden del curso (nueve módulos con habilidad; razones en `docs/DISENO.md`): guitarra Ritmo, Trastes, Mástil, Cuerdas, Acordes, Rasgueo, Escalas, Técnicas, Oído;
  bajo Ritmo, Trastes, Mástil, Cuerdas, Escalas, Acordes, Rasgueo, Técnicas, Oído. `requires` es UN módulo (cuya práctica hay que superar), no la fila de arriba:
  Mástil y Cuerdas cuelgan de Trastes, Rasgueo de Acordes, Técnicas y Oído de Escalas. Los módulos nuevos usan práctica nivel 3 y jefes `[4,5,5]`
  (Rasgueo `[4,4,5]`), así que Aprender cubre 1..5; el módulo de fretboard se llama «Mástil» (caben 11 caracteres en la pantalla del curso).
  El sondeo NO tiene sondas para Mástil, Rasgueo, Técnicas ni Oído (`UNPROBED_SKILLS` en `data.ts`: necesitan verificación de acorde o de curva, o que
  el juego toque la frase): como el sondeo solo escribe las habilidades que prueba, nunca las abre. En `review.ts` todo juego con escena necesita su
  entrada en `ROUND_SECONDS` (la prueba lo exige); `describe.ts` da nombre español a las notas del mástil, texto a las técnicas y «Frase 2 · nota 3 de 4» al oído.
  Una pareja nueva de juegos = módulo nuevo en `data.ts` (ambos cursos), acento propio, entrada en `ROUND_SECONDS` y, si su arcade encaja, ya sale en Turbo
  (Turbo lista todo juego `practice` con escena y los lanza como cualquier fase; ver `scripts/course-fake.cjs turbonew`).
- `src/scoring/technique.ts` — `TechniqueAttempt`: un intento = la púa de la primera nota (`note`) y la técnica (`legato`, `slide`, `track`). Un ligado hecho con púas se
  acepta pero no es limpio (cuenta como intento fallido en la limpieza: no da tres estrellas); un bend a menos de 25 cents de la meta vale, a más de 15 no es limpio;
  un salto donde se pedía un slide es 'step', una nota equivocada 'pitch'/'target'. `ScoredTarget.technique` lo cuenta. Con reloj: la púa se juzga contra el pulso y la técnica
  debe estar hecha antes de `beats` después, o es 'wrong' (había púa) / 'miss'.
- `src/progress/` — dominio por `itemId` con repetición espaciada (`updateMastery`: una actualización por itemId y ronda; `pickForReview`,
  `toJSON`/`fromJSON`). El tiempo se inyecta; el guardado es de `src/profile/`.
- `src/game/` — motor de juego común (guía en `docs/JUEGOS.md`): `GameClock` (tiempo del AudioContext), `Metronome`,
  `GameSession` (entrada + reloj + `Exercise` + `Judge`, eventos tipados, pide el seguimiento de tono si hay objetivos `technique`, guarda el dominio; con acordes pasa al detector las notas del acorde actual con `setChordCandidates`), `FakeInput`/`playFake` (`fakeChord` = rasgueo con evento `strum`)
  (sesiones sin audio), `launchGame`/`beginGame` (arranque y cierre de un juego), `registry.ts` (lista de juegos),
  matemática de calibración. Un minijuego nuevo es solo una escena que recibe `GameSceneData`.
  `salto/` guarda las reglas puras del arcade de ritmo: `state.ts` (`SaltoRun`: puntos, racha, corazones, rondas y
  reinicios) y `pace.ts` (`nextBpm`: tempo adaptativo dentro de la banda del nivel). `progressBlob.ts` guarda también
  el récord por juego+nivel (`arcadeBest`).
  `portero/` guarda las reglas puras del arcade de cuerdas: `state.ts` (`PorteroRun`), `pace.ts` (segundos por tiro o bpm
  adaptativos, bajo +20 %) y `shots.ts` (saltos de cuerda = tiros dobles, fases del aviso); `strings.ts` localiza la cuerda oída.
  Art de cuerdas en `src/art/sprites-strings.ts`.
  `frets/board.ts` es la disposición pura del mástil que comparten Luciérnagas y Ninja (`scenes/fretsDraw.ts` lo dibuja);
  `ninja/` guarda las reglas del arcade de trastes: `state.ts` (`NinjaRun`, `planWave`: escudos = objetivo repetido) y
  `pace.ts` (tiempo límite por enemigo, adaptativo). `hearNote.ts` suena una nota con el sintetizador (tecla H).
  `scales/` y `tower/` son de Escalada (`scenes/climb.ts`, aprender) y Torre (`scenes/tower.ts`, arcade; ganchos `climb` y `tower`):
  `scales/info.ts` lee escala/fundamental/posición del propio `Exercise` y trae la ruta de presas, los tramos de subida y bajada y
  `FreeLog` (notas visitadas del modo libre); `scales/board.ts` da el mástil de una posición (mismo mapa que Luciérnagas) e
  `improvisation` (la variante libre sin reloj); `scales/backing.ts` sintetiza el acompañamiento del jefe y «oír la escala».
  `tower/state.ts` (`TowerRun`: agua, corazones, racha, pisos), `pace.ts` (velocidad del agua, bajo −20 %) y `boss.ts` (`BossFight`).
  `scenes/scalesDraw.ts` dibuja el mástil de la posición; sprites en `src/art/sprites-scales.ts`.
  `chords/` (Forja y Hechicero): `names.ts` (`groupChords`: un acorde = un objetivo en guitarra o 3-4 notas en bajo), `diagram.ts` (caja de acorde
  y nota que falta → cuerda), `feedback.ts` (mensajes de `ScoredTarget.chord`; `CLEAN_THRESHOLD`), `rune.ts` (runas 9x9 por acorde), `hear.ts`;
  `forge/minute.ts` (`MinuteRound`: un minuto de cambios con el reloj de la sesión; mejor por pareja en la clave `changeBest` del blob);
  `wizard/state.ts` (`WizardRun`: críticos, bonus de cambio, fallos, llegada de enemigos, jefe, reinicio más lento; `TUNING`) y `pace.ts`.
  Sprites en `src/art/sprites-chords.ts`. `FakeControl.strum()` inyecta un rasgueo (cuerdas mudas, notas extrañas, fuerza).
  `fretboard/ask.ts` (texto de lo que se pide: nombre, cuerda/octava, `heardMessage`, `answersOf` = tonos que valen), `cartografo/map.ts` (`FretMap`: casillas reveladas,
  `mapLayout`: el mástil a 24 px por traste con filas de 13 px para seis cuerdas) y `codigo/` (Código: `state.ts` `CodigoRun` — enemigos que caen por carriles,
  se tocan en orden de aparición (el Judge sin reloj espera los objetivos en ese orden) y un enemigo nuevo nunca adelanta al de delante (`ARRIVAL_GAP`: llega al menos 0,5 s después), así que el más bajo es siempre el más antiguo y la nota de uno de arriba es una nota equivocada
  con aviso; `pace.ts` tiempo de caída adaptativo con la misma regla que Ninja; el nivel 10 «a tempo» se juega sin reloj en el arcade, `untimedWave`).
  Sprites en `src/art/sprites-fretboard.ts`; escenas `cartografo` y `codigo`.
  `strumming/` (Compás y Concierto): `pattern.ts` (lee el ejercicio: `strokesOf` con la flecha de cada golpe y el primero de su acorde, `segmentsOf`, `kickBeats`) y
  `kick.ts` (bombo sintetizado del bajo, beats 1 y 3, por altavoces a `KICK_VOLUME` 0,35: con auriculares, y la escena lo avisa; `echoKick` registra en la puerta de escucha el eco del bombo: `ListenGate.echo` descarta SOLO la nota con el tono del bombo, `KICK_MIDI` 34, dentro de su golpe y sin cerrar la puerta, porque el jugador toca encima; el robot de las pruebas lo mezcla con `kick: 'raw' | 'filtered'`); `concierto/` guarda las reglas puras del arcade de rasgueo: `state.ts`
  (`ConciertoRun`: energía del público 0..100, etapas garaje → bar → sala → estadio, luces por cambio limpio, golpes sobre un acorde fallado = `muffled`, reinicio
  más lento al vaciarse la sala, 3 canciones) y `pace.ts` (tempo adaptativo de `salto/pace.ts`). El `Judge` acepta ejercicios MIXTOS (`chord` + `attack`): las cuerdas
  de un rasgueo no cuentan como ataques nuevos, el `strum` solo comprueba los `chord` y `currentChordIndex` (también en `GameSession`) dice qué acorde vigila el detector.
  Sprites en `src/art/sprites-strumming.ts`.
  `listenGate.ts` (`ListenGate`, `gateSound`; `echo(from, to, match)` = sonido del juego sobre el que el jugador toca, solo cae lo que `match` reconoce): lo que el propio juego hace sonar (una frase, las teclas H de «oír la nota»/«oír el acorde», «oír la escala») sale por los altavoces y el micrófono
  puede oírlo, así que `GameSession.gate` descarta antes del Judge, de los gráficos y de los parásitos todo evento cuyo `time` caiga entre el inicio del sonido y su final + latencia de salida + 300 ms
  de cola; `hearNote`/`hearChord` reciben la sesión y cierran la puerta solos. `ear/phrase.ts`: `phraseTiming` (puro), `renderPhrase` y `playPhrase` (toca con el sintetizador y cierra la puerta;
  `opensAt` es cuándo empieza el turno del jugador). Eco (`scenes/eco.ts`, aprender): la medusa toca la frase, tú la repites; nota equivocada = se marca cuál y la frase suena desde ella; H la repite entera;
  todo el tiempo es el de `session.input.now()` (virtual con la entrada falsa). `contrasena/` (Contraseña, arcade): `state.ts` (`ContrasenaRun`: 3 pisos x 3 puertas, la última de cada piso lleva una nota más;
  limpia 100, con ayuda 70, con tropiezos 40, atascada = corazón; combo; `failFloor` repite el piso más lento y corto) y `pace.ts` (segundos por nota, longitud de la frase +1 tras dos limpias / -1 tras fallo,
  escala de tempo del guardián); cada puerta es una sesión (`spawn`) de una sola frase y el tiempo corre solo mientras el guardián calla. Sprites en `src/art/sprites-ear.ts`.
- `src/game/cohete/` y `src/game/techniques/` — Cohete: `state.ts` (`CoheteRun`: puertas, corazones, racha, tramos, reinicio más lento; una puerta limpia vale hasta 1,25x por
  velocidad y una sucia la mitad: la limpieza puntúa antes que la velocidad) y `pace.ts` (segundos por puerta adaptativos, base 11 s - 0,5 por nivel, bajo +20 %; reutiliza
  `nextLimit`/`restartLimit` de Ninja). `techniques/curve.ts`: `PitchCurve` (cents sobre la primera nota), `goalLevels`, `goalsReached`, `plotRange` que usan Diana y Cohete.
  `FakeInput`: `fakeTechnique(time, kind, { mistake })` (pitch, half, flat, pick, step) y `FakeControl.technique()`; `GameInput.setTracking`.
- `tests/helpers/robot.ts` — jugador robot: sintetiza el ejercicio con errores inyectables (`wrongRate`, `wrongChordRate` = acorde vecino
  equivocado, `otherOctaveRate` = nombre en otra octava, `pickRate`/`underbendRate` en técnicas), lo pasa por el detector real y el `Judge` (acordes por la vía espectral).

## Reglas

- Cada habilidad tiene dos juegos sobre el mismo `Exercise`: uno sobrio para aprender (sin reloj ni
  castigo) y un arcade para practicar. Un juego solo decide cómo se dibuja y qué está en juego; la
  generación de ejercicios y la puntuación viven fuera y se prueban sin navegador.
- Todo cambio en `src/detection/` o en puntuación se valida con `npm run test:dsp` antes de darlo por bueno.
- El detector oye el tono, no la cuerda: un ejercicio no puede exigir distinguir dos posiciones que
  suenan igual. Los generadores deben usar notas únicas en su zona o aceptar las equivalentes.
- Guitarra, bajo de 4 y bajo de 5 funcionan en todos los juegos. Nada de "6 cuerdas" escrito a mano:
  se lee de `Instrument`.
- Diseño original: ni nombres, ni personajes, ni gráficos, ni música de juegos existentes.
- Estética: píxel de baja resolución, paleta de acuario nocturno, un color fijo por cuerda. Los
  efectos psicodélicos van en el fondo; objetivos y números de traste siempre nítidos.
- Código e identificadores en inglés; textos de interfaz y documentación en español.
- Playwright está instalado globalmente: en scripts se usa `require('playwright')` desde un `.cjs`.
