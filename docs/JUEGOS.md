# Cómo añadir un minijuego

El motor de juego común vive en `src/game/`. Un minijuego es SOLO una escena Phaser que dibuja; el
ejercicio, el reloj, el metrónomo, la entrada de audio, el juez, el dominio y los resultados ya están hechos.

## Piezas (todas en `src/game/`)

- `clock.ts` `GameClock`: reloj único en segundos del AudioContext. Beat 0 = primer golpe del ejercicio;
  la cuenta atrás ocupa los beats -4..-1. `beatToTime`, `timeToBeat`, `pause/resume`. Nunca `setTimeout`/`Date`.
- `metronome.ts` `Metronome`: clics programados por adelantado, acento en el 1, volumen y silencio.
- `session.ts` `GameSession`: une entrada + reloj + `Exercise` + `Judge`. Eventos tipados con `session.on(...)`:
  `countIn(beat)`, `go()`, `targetResolved(ScoredTarget)`, `wrongAttempt(ScoredTarget)`, `stray()`,
  `heard(DetectorEvent)`, `finished(RoundSummary, results)`. Al terminar actualiza el dominio (`updateMastery`)
  y lo guarda en el blob de progreso del instrumento. `session.beat()` da el beat actual para dibujar.
- `input.ts`: `openAudioInput` (micrófono real, detector en un Web Worker) y `FakeInput` (tiempo virtual
  para pruebas y automatización).
- `launch.ts` `launchGame(scene, {gameId, level, seed?})`: genera el ejercicio, ofrece calibrar la primera vez,
  abre la entrada y arranca la escena del juego con un `GameSceneData` (`types.ts`).
- `scene.ts` `beginGame(scene, data)`: cierra la entrada al salir, Esc vuelve al salón, rellena
  `window.__metalforge`, mueve la energía del acuario y, al terminar, abre la escena `results`.

## Pasos

1. Crea `src/scenes/<juego>.ts` con `create(data: GameSceneData)`. Dibuja con `drawText`, `addBackground`
   y la paleta. En `update` (o con un listener de `UPDATE`, quitándolo en `SHUTDOWN`) lee `data.session.beat()`
   para posicionar todo: `x = lineaDeGolpeo + (target.beat - beat) * pixelesPorBeat`.
2. Suscríbete a `data.session.on('targetResolved', r => ...)` para el feedback: `r.judgement`
   (`hit|early|late|wrong|miss`) y `r.delta` en segundos (ya corregido con la latencia calibrada).
   En ejercicios sin reloj llega también `wrongAttempt` y `r.heard` dice qué sonó.
3. Llama a `beginGame(this, data)` AL FINAL de `create`. No navegues tú al terminar.
4. Registra la escena en `src/main.ts` y el juego en `src/game/registry.ts`
   (`{ id, title, skill, mode: 'learn'|'practice', scene: 'clave', accent, length, cabinet }`).
   `cabinet` es el `id` de la máquina en `src/scenes/hubData.ts`; con un juego `learn` y otro `practice`
   en la misma máquina, el salón muestra la elección Aprender/Practicar y luego el selector de nivel.
5. Los niveles 1..10 y sus nombres salen de `generate(skill, ...)` y `levelLabel(skill, nivel)`.
   Tu juego no genera ni puntúa nada por su cuenta.

## Arcades de varias rondas (ejemplo: Salto)

Un arcade puede encadenar varias rondas (cada una un `Exercise` con su tempo) sobre la MISMA entrada:

- `beginGame(this, data, { manual: true })` arranca la primera sesión y se ocupa de Esc, la energía del fondo y de
  cerrar la entrada; la escena rellena `hooks.judged` y abre los resultados ella misma con `showResults(...)`.
- Entre rondas: `session.release()` (para la ronda sin cerrar la entrada) y `session = session.spawn(ejercicio)`
  (misma entrada, latencia, dominio y metrónomo); después `trackEnergy(this, session)` y `session.start()`.
  Hazlo en `update`, no dentro de un evento de la sesión. Solo la última sesión se cierra con `dispose()`.
- Lo que está en juego (puntos, racha, vidas, tempo adaptativo) va en un módulo puro y probado, fuera de la escena:
  ver `src/game/salto/state.ts` y `pace.ts`, y `tests/salto.test.ts`.
- Resultados: pasa `arcade: { score, bestCombo, previousBest, newBest }` en `ResultsData`; la pantalla común añade la
  línea de puntos y récord. El récord por juego+nivel se guarda con `saveArcadeBest` (clave `arcadeBest` del blob de
  progreso del instrumento, junto a `mastery`).
- Perder no devuelve al menú: en Salto, sin corazones la ronda se repite más lenta («Otra vez, más despacio»);
  tras 3 reinicios la partida termina en resultados.

## Ejemplo sin reloj en el arcade (Portero)

Un arcade puede usar un ejercicio SIN reloj: Portero (niveles 1-6 de cuerdas) pone su propio límite por tiro con el
tiempo de la sesión (`session.clock.now()`, nunca `Date`); al agotarse llama a `session.skipCurrent()` (cuenta como fallo).
Con reloj (niveles 7+) coloca los tiros con `session.beat()`. Reglas en `src/game/portero/` y `tests/portero.test.ts`.
`FakeControl.pluckNote(midi)` inyecta una nota concreta, útil para los ejercicios sin reloj.
## Ejercicios sin reloj (ejemplo: Luciérnagas y Ninja)

- Con `exercise.timed === false` el `Judge` espera al jugador: `wrongAttempt` llega en cada nota equivocada (`r.heard`) y
  `session.skipCurrent()` da el objetivo por perdido (`miss`) y muestra el siguiente. `GameSession` no lleva reloj de ritmo:
  usa `session.input.now()` si el juego necesita tiempo propio.
- Un arcade sin reloj pone su propio límite por objetivo en un módulo puro con el tiempo inyectado (`src/game/ninja/state.ts`,
  `pace.ts`, `tests/ninja.test.ts`). Un objetivo que pide dos golpes se pasa al `Judge` como dos objetivos seguidos con la
  misma nota (`planWave`).
- La disposición del mástil (`src/game/frets/board.ts`) es pura y la usan los dos juegos: misma posición horizontal para cada traste.
- Probar: `fake.pluck(midi)` mete una nota en el instante virtual actual (avanza ~0,1 s para que se oiga);
  `__metalforge.fireflies` / `__metalforge.ninja` dan el objetivo vivo (`midi`, traste, cuerda). Ver `scripts/frets-fake.cjs`.

## Escalas (ejemplo: Escalada y Torre)

- La variante libre (`generate('scales', { free: true })`, objetivos `anyOf`) se pasa por `improvisation(free, bpm?)`
  (`src/game/scales/board.ts`): mismas notas y posición pero sin reloj, también en el nivel 10. Con un reloj de metrónomo (`bpm`)
  el compás de la sala de jefe sale de `session.beat()`; el sonido de acompañamiento se programa en `session.clock.beat0Time`.
- Una ronda que no debe contar como dominio (ronda libre, sala de jefe) se arranca con
  `session.spawn(ejercicio, { metronome: { on: false }, mastery: undefined })`.
- Con `exercise.timed === false` el metrónomo de la sesión sigue sonando a 60 bpm si la entrada es real: un juego sin reloj
  llama a `session.metronome.setMuted(true)` antes de `beginGame` (Escalada y Torre lo hacen).
- Escalada usa `beginGame(..., { manual: true })` para ofrecer la ronda libre tras la tirada ordenada y abre los resultados con
  el resumen de la tirada ordenada. Torre encadena pisos y salas de jefe con `release`/`spawn` desde `update` (cola `pending`).

## Acordes (ejemplo: Forja y Hechicero)

- Un acorde es UN objetivo `chord` en guitarra y 3-4 objetivos `note` seguidos en bajo; `groupChords(exercise)` (`src/game/chords/names.ts`) los
  junta para que la escena trate siempre «acordes». El veredicto espectral llega ~0,25 s tras el rasgueo en `ScoredTarget.chord`
  (`missing`, `contradicted`, `present`, `cleanliness`); `chordFeedback` lo convierte en mensajes. Un arcade debe avisar a su estado de que hay
  un rasgueo en juicio (`WizardRun.strumHeard`) para no dar al enemigo por llegado mientras tanto.
- «Un minuto de cambios» (Forja, niveles 5-9) es una segunda sesión sin dominio (`spawn(ejercicio, { mastery: undefined })`) que alterna los dos acordes del cambio;
  `MinuteRound` cuenta con `session.input.now()`.
- Probar: `fake.strum({ mutedStrings, foreign, level })` (guitarra) y `fake.pluckNote` (bajo); `fake.candidates()` da las notas que el detector vigila.
  Ver `scripts/chords-fake.cjs`.

## Notas del mástil (ejemplo: Cartógrafo y Código)

- Un objetivo `pitchClass` (cualquier octava del nombre) acepta cualquier tono con ese nombre; `note` pide el tono exacto. «Sol en la cuerda La» es un `note`
  con el tono de esa posición: el Judge no distingue cuerdas, así que vale cualquier posición que suene igual. Lo que se pide (nombre, cuerda, octava) está en el
  `itemId` y se lee con `fretboardAsk` / `askView` (`src/game/fretboard/ask.ts`); `answersOf` lista los tonos que valen (los ganchos lo exponen como `answers`).
- Cartógrafo (sin reloj): cada acierto revela casillas en `FretMap`; una nota equivocada solo dice cuál tocaste (`heardMessage`). El nivel 10 sí lleva reloj (una nota cada 4 pulsos).
- Código (arcade): varios enemigos caen a la vez, pero el Judge sin reloj espera el objetivo del MÁS BAJO; la nota de uno de arriba cuenta como equivocada y la escena avisa.
  El nivel 10 se juega sin reloj (`untimedWave`): la presión ya la pone la caída.
- El cartel del salón se enciende con su módulo de `course/data.ts` (`?curso=abierto` los abre todos, así lo usan los scripts `*-fake.cjs`).
## Rasgueo (ejemplo: Compás y Concierto)

- Ejercicio MIXTO: en guitarra el primer golpe de cada acorde es un objetivo `chord` (comprobación espectral) y los demás son `attack` (solo el momento); en bajo todo son
  `note`. El `Judge` acepta esa mezcla (las cuerdas de un rasgueo ya juzgado no son ataques nuevos ni «de más») y `session.currentChordIndex` / `judge.currentChordIndex` dice qué
  acorde vigila el detector aunque haya golpes `attack` sin resolver antes. `FakeControl.strum()` usa ese índice.
- `StrokeLane` (`scenes/strummingDraw.ts`) dibuja el patrón como carril con la línea de golpeo; las flechas abajo/arriba (`strokesOf`) son solo guía: el audio no las distingue y no se puntúan.
- Concierto es un arcade de 3 canciones sobre la misma entrada (`release`/`spawn` como Salto); el estado puro (`ConciertoRun`) está en `src/game/concierto/` y se prueba en `tests/concierto.test.ts`.
  Bajo: `renderKickTrack` + `playBuffer` sueltan un bombo sintetizado en `session.clock.beat0Time`.
- Probar: `scripts/strumming-fake.cjs`.
## Técnicas (ejemplo: Diana y Cohete)

- Un objetivo `technique` pide una púa y un movimiento del tono (slide, hammer-on, pull-off, ligados en serie, bend). `GameSession` pide al detector el seguimiento
  continuo (`input.setTracking(true)`) y reenvía cada lectura de tono como evento de sesión `track` (no pasa por `heard`); `legato`/`slide` sí pasan por `heard`.
  El `Judge` los puntúa (`src/scoring/technique.ts`); los juegos solo dibujan.
- La curva de tu tono (`PitchCurve`, cents sobre la primera nota) y las líneas a alcanzar (`goalLevels`) son comunes a Diana (la gráfica) y Cohete (la altura de la nave y
  los huecos de la puerta). Un ligado con púa se acepta pero no es limpio (`ScoredTarget.technique.picked`, `wrongAttempts` + 1).
- Cohete sin reloj (niveles 1-9): cada puerta tiene su tiempo (`CoheteRun`); al agotarse choca y salta el objetivo (`skipCurrent`). Nivel 10 con reloj: las puertas llegan con
  `session.beat()` y el `Judge` decide (acierto/pronto/tarde pasa; wrong/miss choca).
- Probar: `fake.technique({ mistake: 'pitch' | 'half' | 'flat' | 'pick' | 'step' })` inyecta la púa, las lecturas de tono y los eventos; devuelve los segundos que dura
  (avanza ese tiempo). Ver `scripts/techniques-fake.cjs` y `tests/cohete.test.ts`.
## Oído (ejemplo: Eco y Contraseña)

- El ejercicio (`generate('ear', ...)`) son frases de notas SIN reloj: `earPhrases(exercise)` las separa y cada nota lleva `beats` (duración al tocarla) y el ejercicio `bpm` (tempo de la reproducción).
  El `Judge` es el de siempre en modo sin reloj (`wrongAttempt` en cada nota equivocada, el objetivo espera). Antes de `beginGame` hay que silenciar el metrónomo (`session.metronome.setMuted(true)`:
  el ejercicio lleva `bpm`).
- `playPhrase(session, notas, bpm, session.input.context)` toca la frase con el sintetizador Y cierra la puerta de escucha de la sesión (ver abajo); el turno del jugador empieza cuando `session.input.now() >= opensAt`.
  Con la entrada falsa no hay `context` y no suena nada, pero la puerta se cierra igual (en tiempo virtual): el navegador lo prueba con `fake.advance`.
- Eco encadena varias frases en UNA sesión (la repetición de una frase es la secuencia de objetivos de esa frase); Contraseña usa una sesión por puerta (`release()` + `spawn(generateEar({ notes, phrases: 1 }))` desde
  el bucle de la escena) y abandona la puerta atascada con `skipCurrent()` hasta que `finished` la da por perdida (cuenta como fallo en el repaso). Reglas arcade puras en `src/game/contrasena/` y `tests/contrasena.test.ts`.
- Probar: `fake.pluck(midi)` + `fake.advance(s)`; `__metalforge.eco` y `__metalforge.contrasena` dan fase (`listen`/`repeat`|`turn`...), `listenUntil` (cuándo se abre la puerta), `ignored` (ataques descartados por la puerta) y,
  en Contraseña, ritmo adaptativo, tiempo restante y cartel. Ver `scripts/ear-fake.cjs`.

## Canciones (escena `song`, no es un juego del registro)

- Una canción NO está en `GAMES` (no entra en el curso, en Turbo ni en el repaso): `convertSong` (`src/songs/convert.ts`) da un `Exercise` con `skill: 'songs'`, reloj y objetivos mezclados
  (`note`, `chord`, `technique`); el `Judge` acepta esa mezcla (un ataque más cercano a una nota que a un acorde no abre un rasgueo) y `GameSession` pide el seguimiento de tono si hay
  objetivos `technique`.
- La escena `song` usa `openSession` + `beginGame(..., { manual: true, escScene: 'songs' })` y abre `results` con `ResultsData.song` (título, botones propios; no registra nivel ni paso de curso).
  Una vuelta = una sesión nueva (`openSession` otra vez); la banda se renderiza una vez por (sección, velocidad, pista silenciada) y se reutiliza.
- La banda (`src/songs/synth.ts`) empieza en `session.clock.beat0Time` con `playBacking`; con la entrada falsa se renderiza igual (los ganchos dicen pico y duración) pero no se reproduce.
- Probar: `fake.play()` toca la canción entera (notas, acordes y técnicas); UNA sola llamada a `play` por vuelta (inyecta todos los eventos), después solo `advanceToBeat`. Ganchos:
  `__metalforge.songs` (biblioteca) y `__metalforge.song` (ajustes, plan, banda, vuelta, velocidad de la siguiente). Ver `scripts/songs-fake.cjs` y `scripts/songs-audio.cjs`.

## Puerta de escucha (el juego no se oye a sí mismo)

Todo sonido que el JUEGO hace salir por los altavoces (frases de Eco y Contraseña, tecla H en Luciérnagas, Escalada, Torre y Forja, «oír la escala») puede volver por el micrófono. `GameSession.gate` (`src/game/listenGate.ts`)
descarta, antes del Judge, de `heard` y de los parásitos, cualquier evento del detector cuyo `time` caiga entre el inicio de ese sonido y su final + la latencia de salida + 300 ms de cola (`LISTEN_TAIL`). Un juego
que haga sonar algo nuevo solo tiene que llamar a `gateSound(session, segundos)` (o usar `hearNote(midi, ctx, session)` / `hearChord(..., session)` / `playPhrase(session, ...)`, que ya lo hacen). `gate.dropped` cuenta los
ataques descartados. La música de fondo de la sala de jefe de Torre NO cierra la puerta: ahí se toca por encima.

## Notas esperadas

`GameSession.start()` llama a `input.setExpected(midis)` con las notas del ejercicio (`note` → su midi, `anyOf` y
`chord` → sus midis, `attack`/`pitchClass` → ninguna) y `dispose()` las borra. El detector solo las usa como último
recurso cuando un ataque queda tapado por cuerdas que siguen sonando. Un juego no tiene que hacer nada.

## Flujos y curso (jefes, repasos, Turbo)

El curso (`src/course/`, ver CLAUDE.md) encadena juegos EXISTENTES sin que ninguno sepa que forma parte de un flujo:

- Un flujo (`Flow`, `src/course/flow.ts`) vive en `scene.registry.get('flow')` y lista fases `{ gameId, level, seed? }`. `launchGame` no
  cambia: la escena `flow` lanza cada fase con él. Al terminar una ronda la escena `results` pregunta `isFlowResult(...)`; si es la fase
  esperada guarda las estrellas del nivel (`recordLevel`), avanza el flujo y abre la escena `flow` (puente o resultado combinado) en lugar de
  mostrar su pantalla. Un juego nuevo solo tiene que acabar con `showResults` / `beginGame` como siempre.
- Esc en un juego vuelve al salón y el salón borra el flujo.
- Turbo no toca ningún arcade: cada ronda es el mismo arcade en el nivel siguiente (en el 10 se repite); termina la primera ronda con menos
  de 2 estrellas y el récord (puntos de todas las rondas, rondas superadas) se guarda en `turbo` del blob. La escena `turbo` lista todo juego
  `practice` con escena (nueve arcades: enseña seis y desplaza con `engine/listWindow.ts`); un arcade nuevo sale solo, sin tocar nada más que su entrada en `ROUND_SECONDS`.
- El repaso elige `(nivel, semilla)` de cada ronda con `bestExercise` (genera niveles 1..tope x 16 semillas y se queda con el ejercicio que
  contiene más `itemId` buscados): los generadores no necesitan saber nada de repaso.
- Los juegos con oferta al terminar (Forja en niveles de cambio, Escalada) esperan una tecla (Enter = ronda extra, R = resultados) también
  dentro de un flujo.
- `launchGame` se apoya en `openSession(from, exercise, withMastery)` (abre la entrada y crea la `GameSession`), que usa también el sondeo
  de nivel (`scenes/placement.ts`, una pantalla neutra para cualquier habilidad).

## Reglas

- Aprender (`learn`): sin vidas ni fallo. Practicar (`practice`): puede haber presión, pero siempre acaba con
  `finished` y la pantalla de resultados (Repetir / Siguiente nivel / Volver al salón) es la común.
- Todo el texto de interfaz en español y con `drawText`; 320x180; colores solo de `src/ui/palette.ts`.
- Funciona en guitarra, bajo 4 y bajo 5: lee el instrumento de `data.exercise.instrument`.

## Probar sin audio

- Node: `new GameSession({ exercise, input: new FakeInput(), ... })` y `playFake(session, fake, { offsetMs, skip })`
  (ver `tests/game.test.ts`).
- Navegador (Salto: `scripts/salto-fake.cjs`; Telar y Portero: `scripts/strings-fake.cjs`; en juegos de varias rondas `fake` apunta siempre a la ronda en curso
  y `__metalforge.salto` da ronda, corazones, puntos, pose y posición de los obstáculos).
- Navegador: `window.__metalforge.useFakeInput = true` antes de entrar al juego; después
  `window.__metalforge.fake.play({ offsetMs: 150, untilBeat: 3 })`, `fake.advanceToBeat(-2)`, `fake.advance(s)`.
  `__metalforge.judged` y `__metalforge.results` dicen qué pasó. Ejemplo: `scripts/pulso-fake.cjs`.
- Audio real: `scripts/calibrate.cjs` y `scripts/play-tuner.cjs` con un WAV como micrófono. El WAV empieza al
  abrir la captura, no al arrancar el reloj del juego: no esperes precisión de milisegundos.

## Tiempo de la detección

Los eventos del detector llevan `time` en segundos del AudioContext (la misma escala que `currentTime`).
El AudioWorklet marca cada bloque con `currentFrame`; el Worker suma `primerCuadro / sampleRate`. Lo que
queda es la latencia física (salida + entrada + hábito del jugador), que mide la calibración y el juez resta.
