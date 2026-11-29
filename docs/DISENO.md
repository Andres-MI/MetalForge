# Diseño del juego

## Idea

Un plan de estudio de guitarra y bajo en el que cada lección es un juego. El jugador toca su
instrumento real; el programa escucha y puntúa.

## Estructura del curso

Cada **módulo** trabaja una habilidad en tres pasos y una prueba:

1. **Aprender** — juego sobrio, sin reloj ni penalización, con el diagrama del mástil a la vista.
2. **Practicar** — juego arcade con presión de tiempo y puntuación de 1 a 3 estrellas.
3. **Repasar** — rondas cortas que mezclan este módulo con los anteriores.
4. **Jefe** — enfrentamiento en varias fases que combina las mecánicas del módulo.

El programa guarda el **dominio por elemento** (cada traste, cada cambio de acorde, cada patrón) y
arma un **repaso diario** de 5 a 10 minutos con lo más flojo o lo más olvidado.

**Nivel de partida:** por defecto desde cero. Hay un sondeo opcional de cinco minutos que desbloquea
lo que ya dominas, y cualquier módulo se puede abrir a mano desde ajustes.

**Instrumentos:** guitarra, bajo de 4 y bajo de 5. Se elige al crear el perfil y cada uno tiene su
progreso.

### Orden del curso

Nueve módulos con habilidad (más Preparación). Se listan en el orden recomendado; «Abre con» es el módulo cuya práctica (nivel 3, dos estrellas; en el bajo, Ritmo
pide el nivel 4) abre cada uno, y no tiene por qué ser el de la fila de arriba.

| # | Guitarra | Abre con | Bajo | Abre con |
|---|---|---|---|---|
| 1 | Ritmo | (inicio) | Ritmo | (inicio) |
| 2 | Trastes | Ritmo | Trastes | Ritmo |
| 3 | Mástil (Cartógrafo / Código) | Trastes | Mástil | Trastes |
| 4 | Cuerdas | Trastes | Cuerdas | Trastes |
| 5 | Acordes | Cuerdas | Escalas | Cuerdas |
| 6 | Rasgueo (Compás / Concierto) | Acordes | Acordes (raíz-quinta-octava) | Escalas |
| 7 | Escalas | Acordes | Rasgueo | Acordes |
| 8 | Técnicas (Diana / Cohete) | Escalas | Técnicas | Escalas |
| 9 | Oído (Eco / Contraseña) | Escalas | Oído | Escalas |

Por qué así:

- **Mástil tras Trastes.** Ponerle nombre a lo que se acaba de aprender a encontrar (Luciérnagas pide el traste, Cartógrafo la nota). Va justo después de Trastes para que el
  «siguiente paso» recomendado sea ese, pero Cuerdas no espera por él: se abre con Trastes. Son los dos primeros pasos de la teoría del mástil sin necesidad de acordes ni escalas.
- **Rasgueo tras Acordes.** Compás y Concierto solo rasguean acordes ya enseñados (el plan de niveles reutiliza las formas de Forja) y reutilizan la verificación espectral de Forja.
  En el bajo es una línea de raíz-quinta-octava sobre un bombo: necesita Acordes del bajo, que a su vez va después de Escalas.
- **Técnicas tras Escalas.** Los slides, ligados y bends se mueven entre notas de una posición que ya se conoce; Diana y Cohete son las únicas mecánicas de este módulo y no enseñan
  posiciones. Es el penúltimo módulo porque la detección de técnicas es la menos fiable con instrumento real (ver «Límites de la detección»).
- **Oído tras Escalas.** Las frases viven dentro de las escalas de Escalada (pentatónica menor de La y Do mayor). Va el último: pide escuchar sin ver nada (la pista desaparece con el nivel).
- **Sin sondeo.** El sondeo de cinco minutos sigue probando solo Trastes, Cuerdas, Acordes, Escalas y Ritmo. Mástil es un mapa que se aprende, Rasgueo y Técnicas necesitan una verificación
  que una pantalla neutra no enseña ni mide bien en 30 s, y Oído necesita que el juego toque la frase. Se abren jugando, a mano en ajustes o por haber jugado ya esa habilidad. Un sondeo perfecto no las abre nunca.
- **Aprender cubre 1..máx(práctica, jefe).** Práctica en el nivel 3 y jefes `[4, 5, 5]` (Rasgueo `[4, 4, 5]`; Acordes de bajo `[4, 4, 5]`), así que Aprender de las cuatro parejas nuevas cubre los niveles 1-5. Ningún jefe pide algo no enseñado.
  **Excepción en Acordes de guitarra:** su jefe es `[4, 5, 6]`, de modo que Aprender (Forja) llega al nivel 6, el primer cambio entre dos acordes. Los niveles 1-5 de Forja repiten cada acorde y Compás 2 / Concierto 3 (práctica de Rasgueo) y su jefe ya piden Em>Am, Am>E, E>A: sin esto el curso pedía un cambio que nunca había enseñado. En el bajo el nivel 3 de Forja ya es un cambio entre dos raíces y no cambia nada. `tests/course-audit.test.ts` comprueba que todo cambio `X>Y` de Rasgueo está en Acordes dentro de lo que Aprender cubre.
- **Aprender se aprueba con dos estrellas en su último nivel** (los demás, con una): un cuarto de las notas no es haber aprendido. **El jefe se abre con Aprender completo y la práctica hecha**, no solo con la práctica (el arcade de un nivel da por cumplidos los niveles de Aprender iguales o menores, pero no los de más arriba).
- **Practicar que sale mal no se repite sin fin.** Cada nivel guarda las partidas seguidas por debajo de dos estrellas (`fails`, a cero al pasar): con tres, «Siguiente paso» recomienda Repasar del módulo (si no está hecho) y luego Aprender en el nivel donde esté (el último si ya está completo), y vuelve a Practicar en cuanto el jugador ha jugado eso después del último fallo.
- **El mensaje de bloqueo dice qué abre.** «Bloqueado: supera Acordes · Practicar (Hechicero nivel 3, 2 estrellas).»; Repasar y el jefe cerrados dicen qué falta (`src/course/lock.ts`).
- **Acentos.** Cada máquina tiene su color (cian, lima, azul, ámbar, violeta, cielo, coral, dorado, menta; magenta es del afinador). Cuatro colores nuevos en la paleta para no repetir; solo Turbo repite el ámbar de Forja.

### Tarjetas de explicación

La primera vez que se entra en un módulo (desde el curso o desde su máquina del salón) sale una tarjeta corta antes de empezar, y la tecla **I** de la pantalla del curso la muestra cuando se quiera
(también la de Preparación, en su fila). Cada una dice **qué se aprende**, **cómo se juega** (Aprender sin reloj ni castigo, Practicar como arcade) y **un consejo físico que el detector no puede comprobar**
(postura, cómo coger la púa, dedos alternos y pulgar apoyado en el bajo, apagar cuerdas, relajar la mano, cejilla, palm mute). Textos propios, en español, con versión de guitarra y de bajo donde cambian
(los dos bajos comparten texto). Dos páginas por módulo; la de **Preparación** abre el curso con cinco: cómo sujetar el instrumento, cómo leer el diagrama de acorde (con una caja de Mi menor o, en el bajo, la
forma raíz-quinta-octava) y la tablatura (una línea como la de Canciones), qué es un compás y sus pulsos (negra, corchea, silencio, dibujados) y cómo va el curso. Caben en 320x180 con la fuente 5x7: 48 caracteres por
línea (28 con dibujo) y 12 líneas por página, y `tests/cards.test.ts` lo exige para las dos familias.
- **Cuándo sale.** Con un perfil nuevo, la de Preparación y luego la del módulo; después, solo la del módulo la primera vez. Un perfil que ya jugó esa habilidad no la recibe (se puede ver con I). Esc salta la tarjeta; ← y → pasan
  páginas. Mostrar una tarjeta la marca como vista: `course.cards` en el blob del curso (opcional: un perfil viejo no la trae). Con `?curso=abierto` no salen solas, para no romper los scripts.

### Avanzado (niveles 6-10)

Cuando el curso básico (niveles 1-5, Acordes de guitarra hasta el 6) está hecho, cada módulo con habilidad tiene una **segunda vuelta**. Decisión de estructura: **un segundo bloque de módulos** (`Course.advanced`, ids `<módulo>-adv`, títulos «Ritmo II», «Acordes II»...)
con una página propia en la pantalla del curso (tecla **A** cambia entre Básico y Avanzado), y no una columna más por módulo: una fila ya tiene cuatro pasos que llenan la pantalla, y así «Aprender, Practicar, Repasar y Jefe» siguen siendo los mismos cuatro y el
Avanzado de X es otra fila con sus propias estrellas, su repaso y su jefe, que se desplaza como el resto (seis filas visibles).

| Paso | Qué pide |
|---|---|
| Aprender | los niveles que el básico no pide: `máx. básico + 1 .. 10` (guitarra: Acordes 7-10, el resto 6-10; bajo: Ritmo 7-10, Acordes 6-10...). Básico + avanzado cubren 1..10 sin huecos y el último nivel pide dos estrellas, como siempre |
| Practicar | el arcade en el nivel 8 (dos estrellas) |
| Repasar | dos rondas de este módulo y los anteriores, con niveles avanzados |
| Jefe | arcade 8, sobrio 9, arcade 10, con un nombre propio (EL RELOJ DESBOCADO, EL FORJADOR DE ACERO, LA GIRA MUNDIAL...) |

- **Se abre con el jefe del módulo básico** (`requiresComplete`), no con su práctica: es la segunda vuelta, y hay que haber cerrado la primera. Rasgueo II espera además a Acordes II: sus cambios entre cualquier par de acordes abiertos los enseña Forja desde el nivel 7
  (`tests/advanced.test.ts` lo comprueba para los tres instrumentos). Nada del Avanzado abre otra cosa: es el final del curso. El sondeo no lo abre, y en ajustes no hay desbloqueo a mano de Avanzados (solo `?curso=abierto`).
- **«Siguiente paso» recorre primero todo el básico y luego el Avanzado** en el mismo orden (Ritmo II, Trastes II, Mástil II, Cuerdas II, Acordes II, Rasgueo II, Escalas II, Técnicas II, Oído II; en el bajo Escalas II va antes que Acordes II). Al terminar todo, la última línea de la pantalla del curso
  dice «Curso completo: Canciones (C) y Turbo (T).» y esas teclas llevan allí; los resultados y los puentes dicen que Canciones y Turbo están en el salón.
- **El repaso diario sube de nivel solo si el Avanzado está abierto.** Su techo por habilidad era el nivel más alto superado; con el módulo avanzado abierto cuenta también el más alto jugado (`reviewLevelCaps`), así un nivel avanzado jugado sin estrellas se puede repasar.
  Los elementos de los niveles avanzados ya entraban en el dominio (los `itemId` no cambian). El repaso de un módulo avanzado mezcla todas las habilidades abiertas y su ronda propia parte de un nivel intermedio de su tramo.
- **Cada nivel sigue añadiendo UNA dificultad y los generadores no cambian** (ni los `itemId`): el Avanzado solo reorganiza qué se pide de los niveles 6-10 que ya existían. Tarjeta propia por módulo avanzado (ver «Tarjetas de explicación»).
- **Duración.** Siguiendo «Siguiente paso» con rondas perfectas y los tiempos de `ROUND_SECONDS`: 74 pasos y ~135 min el básico y 71 pasos y ~133 min el Avanzado (guitarra y los dos bajos); jugando de verdad, con repeticiones, varias veces eso.

### Rock, metal y técnica de bajo en el curso

- **Guitarra.** El Fa con cejilla (Forja y Hechicero 8) y los acordes de potencia (9) y la progresión a tempo (10) ya existían como niveles altos sueltos; ahora son el contenido de **Acordes II**: Practicar pide el nivel 8 (Fa) y el jefe usa el 8, el 9 (quintas) y el 10, y Aprender
  cubre 7-10 (el 6, el primer cambio entre dos acordes, ya lo enseña el básico). Rasgueo con quintas y **palm mute** va solo como consejo de la tarjeta de Rasgueo II, porque el detector no oye el apagado.
- **Bajo.** Los dos dedos alternos, el pulgar apoyado y el apagado con la mano del mástil no se pueden detectar: están en las tarjetas (Preparación, Ritmo, Cuerdas, Acordes, Escalas, Rasgueo...). Lo que sí se oye está en niveles que ya existían, ahora dentro del curso: la **octava, la quinta y las raíces**
  (Acordes II: cambios entre todas las raíces, Fa, patrón raíz-quinta-octava-quinta, raíz en la cuerda La y línea a tempo sobre I-IV-V-I), la **línea sobre el bombo** (Rasgueo II: contratiempos, semicorcheas sueltas y una progresión; con auriculares), las **corcheas repetidas** (Ritmo II, cualquier nota en cada golpe: se pueden
  tocar sobre la raíz; el rasgueo de bajo no repite un tono dos veces seguidas a propósito) y la **línea caminante por grados** (Escalas, básico y II: subir y bajar la escala de grado en grado; su tarjeta lo dice y Oído lo entrena con frases de grado en grado). Los textos de la ayuda del módulo (`bassBlurb`) y de la tarjeta son propios del bajo. **No se añadió un módulo «Groove» ni se cambió ningún generador** (ni los `itemId`): un módulo nuevo
  pide una habilidad con su generador y sus juegos, y el rasgueo de bajo no repite un tono seguido a propósito (regla probada en `tests/strumming.test.ts`); si se quisiera un nivel de «raíz repetida con el bombo» habría que decidir qué nivel de Compás cede su patrón de raíz-quinta-octava.

## Juegos

| Habilidad | Aprender | Practicar (arcade) | Tanda |
|---|---|---|---|
| Ritmo | Pulso | Salto | 1 |
| Trastes en una cuerda | Luciérnagas | Ninja | 1 |
| Cambio y salto de cuerda | Telar | Portero | 1 |
| Acordes y cambios | Forja | Hechicero | 1 |
| Escalas | Escalada | Torre | 1 |
| Rasgueo con acordes | Compás | Concierto | 2 |
| Bends, slides, ligados | Diana | Cohete | 2 |
| Oído | Eco | Contraseña | 2 |
| Notas del mástil | Cartógrafo | Código | 2 |
| Velocidad | — | Turbo (supervivencia de cualquier arcade) | 1 |

### Modos de aprender

- **Pulso:** un patrón rítmico recorre la pantalla; tocas cualquier nota en cada golpe.
- **Luciérnagas:** se encienden luces sobre trastes de una cuerda; tocas ese traste.
- **Telar:** los hilos son las cuerdas; se ilumina un patrón y lo tocas en orden.
- **Forja:** formas el acorde y rasgueas hasta que suena limpio; después, cambios entre dos acordes.
- **Escalada:** subes una pared tocando la escala en orden; después, modo libre dentro de la escala.
- **Compás:** progresiones de acordes con un patrón de rasgueo. El patrón corre como un carril de flechas (abajo/arriba) hacia la línea de golpeo, con el diagrama del acorde actual y el siguiente. Cada golpe se juzga por su momento y el primero de cada acorde, además, por el acorde (la verificación espectral de Forja). La dirección no se puntúa: el audio no distingue abajo de arriba, así que la flecha es solo una guía para la mano.
- **Diana:** ves la curva de tu tono y la llevas hasta la línea objetivo.
- **Eco:** el juego toca una frase corta y la repites.
- **Cartógrafo:** te pide una nota en una cuerda; al acertar se revela el mapa del mástil.

### Arcades

- **Salto:** carrera sin fin; el personaje salta los obstáculos solo si tocas a tiempo. El patrón
  rítmico es el dibujo del terreno.
- **Ninja:** un puente con posiciones numeradas como los trastes. Los enemigos aparecen en una
  posición y tocar ese traste lanza al ninja allí. Los enemigos con escudo piden dos golpes; los
  saltos largos entrenan cambios de posición.
- **Portero:** tanda de penaltis; cada cuerda es una altura de la portería. Los disparos dobles son
  los saltos de cuerda. Las rachas suben la velocidad.
- **Hechicero:** cada acorde es un hechizo. Los enemigos llevan la runa del acorde que los vence; un
  acorde limpio es golpe crítico y los cambios rápidos hacen combo.
- **Torre:** plataformas; cada nota de la escala en orden es un salto al piso siguiente. En las salas
  de jefe improvisas y solo hacen daño las notas de la escala.
- **Concierto:** el rasgueo a tiempo llena la energía del público; los cambios de acorde disparan las
  luces y la sala crece del garaje al estadio. Energía 0..100 (empieza en 40): a tiempo +3, tarde/pronto +1, fallo -7/-8, cambio limpio +6 más y 150 puntos de «luces»;
  la sala es garaje (0), bar (30), sala (55) y estadio (80). Si la energía llega a 0 el público se va: la misma canción se repite más lenta (3 reinicios como mucho, luego
  resultados). Tres canciones de 4 compases, tempo adaptado al acierto. Los golpes sobre un acorde que falló no puntúan ni dan energía. El tempo nunca multiplica los puntos.
- **Cohete:** la altura de tu tono es la altura de una nave que cruza una cueva.
- **Contraseña:** mazmorra de puertas; cada guardián pita una melodía y la repites para abrir.
- **Código:** como un juego de mecanografía con notas; los enemigos bajan con el nombre de una nota. Se destruyen en el orden en que aparecen; ninguno adelanta al de delante, así que el más bajo es siempre el siguiente.
- **Turbo:** cualquier arcade en bucle con el tempo subiendo hasta que caes; guarda el récord.

### Reglas para que lo arcade no estropee el aprendizaje

- La presión de tiempo solo existe en Practicar.
- La velocidad de los enemigos se adapta al acierto reciente.
- Perder una ronda la reinicia más lenta; no devuelve al menú.
- La puntuación premia la limpieza antes que la velocidad.

## Bajo

- Los juegos de cuerdas y trastes se ajustan solos al número de cuerdas.
- Forja y Hechicero piden fundamental, quinta y octava en lugar del acorde completo, con la forma cerrada 1-5-8 (traste r, r+2, r+2 en cuerdas contiguas; la raíz al aire solo en Mi y La). El bajo tiene su propio plan de diez niveles (Mi y La; Re, Sol y Do; cambio entre dos raíces; patrón de cuatro notas; raíz en la cuerda La; cambios entre todas; Fa; cambios con cuatro notas; raíz en la cuerda Mi o La; línea a tempo I-IV-V-I) y nombra los acordes por su raíz: no hay «cejilla», «potencia» ni Mi frente a Mi menor.
- Compás y Concierto pasan a ser encajar un patrón de bajo con un bombo: cada golpe es una nota (raíz, quinta y octava de la forma cerrada 1-5-8, la raíz en el primer golpe del acorde, nunca el mismo tono dos veces seguidas) y un bombo sintetizado suena en los tiempos 1 y 3 (por los altavoces: **con auriculares**, y el juego lo avisa en pantalla). El micrófono oye el bombo como la nota 34 (La# 1, ~57 Hz): la puerta de escucha lo descarta con un *eco* (`echoKick`): solo cae la nota detectada con ese tono dentro del golpe del bombo, y solo si el ejercicio no la espera; no se cierra la puerta, porque el jugador toca encima del bombo en los tiempos 1 y 3. Solo el bombo, a todo volumen, daba la mitad de los golpes como `wrong` (16/32 en Compás 1); con el eco, ninguno. Si el bombo llega al micrófono tan fuerte como la propia nota el detector pierde la nota del jugador (con volumen 0,45 y la mitad en el micro, 19/32 aciertos en Compás 1): por eso el volumen es 0,35 (`KICK_VOLUME`), con el que se acierta más del 95 % tocando encima. Plan de niveles propio (Mi; Mi y La; Re, Sol y Do; progresión I-IV-V-I) y etiquetas propias.
- Las ventanas de acierto son algo más amplias: las notas graves tardan más en reconocerse.

### Rasgueo (Compás y Concierto): niveles

1 negras con un acorde (Mi menor; Mi en bajo) · 2 dos acordes, uno por compás · 3 corcheas seguidas · 4 abajo, abajo-arriba (negras y corcheas juntas) · 5 silencios dentro del patrón · 6 el acorde cambia a mitad de compás ·
7 más acordes abiertos (Re, Sol, Do) · 8 síncopa · 9 semicorcheas en la «e» y la «a» · 10 progresión de cuatro acordes (I-IV-V-I y parecidas), dos vueltas. 8 compases en Compás, 4 por canción en Concierto.
Detalles: el primer golpe de cada compás cae en el pulso 0; tras el primer golpe de un acorde el siguiente llega como pronto medio pulso después (la comprobación del acorde tarda ~0,23 s);
solo acordes ya enseñados en el nivel equivalente de acordes. **Semicorcheas:** el detector no separa dos rasgueos a menos de ~0,2 s (medido con el robot: el segundo golpe de cada pareja de semicorcheas se perdía), así que
el nivel 9 usa semicorcheas sueltas (en la «e» y la «a» del pulso, nunca dos seguidas): el hueco mínimo es medio pulso en todos los niveles desde el 3. En el bajo (notas sueltas) el robot sí detectaba semicorcheas seguidas en bajo de 4, pero se mantiene el mismo plan para no tener dos dificultades distintas.

## Aspecto

- Píxel de baja resolución escalado en limpio; sprites pequeños con pocos fotogramas, generados
  desde matrices en código y sustituibles.
- Paleta de acuario nocturno (`src/ui/palette.ts`): fondo negro azulado; cian, magenta y violeta como
  luces; verde lima para avisos; coral, dorado, menta y cielo como acentos extra de la segunda tanda de máquinas. Un color fijo por cuerda en todos los juegos.
- Toque psicodélico en el fondo: resplandor, ciclos de color y una ondulación suave que responde a lo
  que tocas. Objetivos y números de traste nunca se deforman.
- Menú principal: un salón recreativo a oscuras iluminado como un acuario. Cada juego es una máquina
  que se enciende al desbloquearlo y muestra la mejor marca; lo que lleva tiempo sin repasar parpadea.

## Criterios didácticos

Reglas que el código hace cumplir (cada una tiene su prueba en `tests/`):

- **Maestría por ronda.** Un `itemId` se actualiza una sola vez por ronda (peso medio de sus intentos, a la mitad si alguno falló). La estabilidad solo crece del todo si ha pasado más de la mitad de la estabilidad desde la última vez: repetir 16 negras en una ronda no es repaso espaciado.
- **Ventanas de acierto.** Nunca más anchas que 0,3 (acierto) y 0,6 (exterior) veces el hueco mínimo entre notas del ejercicio; suelo de 0,04 s y 0,08 s por lo que necesita la detección.
- **Estrellas.** 0 si casi no se tocó (menos de un cuarto de objetivos bien); 2 piden limpieza ≥ 0,75 y precisión ≥ 0,7 (todo tarde o todo pronto se queda en 1); 3 piden limpieza ≥ 0,9; las notas de más restan con tope.
- **Escalas.** La tirada empieza y acaba en la tónica: de la tónica más grave de la posición a la siguiente (una octava en niveles 1-3 y en terceras, dos como máximo) y de vuelta.
- **Rasgueo.** Cada acorde (un segmento: un compás o medio) se comprueba en su primer golpe; el tempo cambia por tramos de tres niveles (60/66/72/78) y los niveles 4, 7 y 10 solo recombinan celdas, añaden acordes o alargan la progresión, sin celda rítmica nueva. Un golpe a contratiempo cuya negra no suena (patrones con silencio, niveles 5-7) es el elemento `strumming:rests`; `strumming:syncopation` solo sale desde el nivel 8 (antes el nivel 5 de silencios ya se anotaba como síncopa).
- **Ritmo.** El primer compás empieza con un ataque en el pulso 0; el tempo cambia por tramos de tres niveles (60/66/72/78), nunca a la vez que una celda nueva.
- **Acordes de guitarra.** Cada acorde nuevo entra solo (Em y Am, E y A, Re, Sol, Do); en los niveles 1-5 se repite 2-4 veces seguido, así que el cambio no es la dificultad hasta el 6, cuyo par sale de una lista progresiva.
- **Repaso diario.** Elementos: los más flojos por habilidad abierta (umbral 0,85). Rondas: una por habilidad, la más urgente primero; la urgencia de una habilidad es la MEDIA de debilidad de sus 16 elementos más flojos más 0,15 por cada día (hasta 8) sin verla, no la suma (con la suma una habilidad con pocos elementos, como Ritmo, no salía en 21 días y Acordes tardaba 9 días; ahora en una simulación de 21 días ninguna habilidad pasa más de 4 días sin ronda). Cada ronda lleva la semilla del ejercicio que más elementos contiene y la escena lanza exactamente ese (`reviewFlow` → `launchGame` con `seed`); los arcades solo garantizan la primera oleada. Un repaso de módulo cumple el número de rondas que anuncia: si faltan habilidades con elementos flojos, las rondas que faltan son práctica del propio módulo y de los anteriores. El aviso del salón no lleva cifra («Repaso listo», «Repaso hecho», «Repaso al día»), no cuenta lo visto hace menos de un día y, con algo pendiente y el repaso de hoy sin hacer (`course.review.lastAt`), «Siguiente paso» (curso, resultados, puentes) ofrece primero el repaso de hoy.
- **Elementos de Técnicas gruesos.** `techniques:slide:s3`, `techniques:legato:s3` (hammer-on, pull-off y ligados en serie: una familia), `techniques:bend:s3:+1[:r]`: familia + cuerda, sin trastes. Con los trastes (`techniques:hammer:s3:f4>f7`) el repaso cubría el 14 % de los elementos flojos de Técnicas (7-11 % en la simulación) y ahora el 53 % (guitarra) y el 50 % (bajo; con solo dos familias en los niveles 1-5 y un nivel por ronda no hay más techo). **Huérfanos:** un perfil guardado con los ids viejos los conserva en su dominio sin que nada los actualice; el repaso y el aviso los ignoran (`isLegacyItemId`).
- **Curso.** Aprender cubre todos los niveles que usan Practicar y el Jefe de su módulo (1..máximo); lo cumple también cada módulo de la segunda tanda (orden y razones en «Orden del curso»). El sondeo concede solo niveles de Aprender (N-1, o N si es una sonda difícil de 6+ objetivos) y abre su módulo; nunca estrellas de arcade, así que no completa la práctica ni abre el siguiente módulo.
- **Oído.** Las frases salen de la escala del nivel (pentatónica menor de La hasta el 7, Do mayor en 8-10), sin repetir una nota seguida y sin frase igual a la anterior; el nivel 1 son dos notas con la tónica, 2-3 grado conjunto, 4 terceras, 5 quinta y octava, 6 sin pista (solo de oído; todas las notas duran lo mismo: Eco entrena el oído, no el ritmo), 7 dos octavas, 8 la mayor, 9 frases de 6 notas (5 en bajo), 10 tempo de 96 bpm. La pista se apaga con el nivel (zona y primera nota, solo la primera, nada). Nada se juzga mientras el juego toca (más 300 ms de cola).
- **Un nivel, una dificultad.** El nivel 10 de escalas solo añade el reloj; el de ritmo no cambia de tempo con la celda.

## Límites de la detección

- Se oye el tono, no la cuerda ni el traste.
- Los acordes se comprueban contra lo esperado; no se transcriben. Se miden ~230 ms tras el rasgueo; una cuerda silenciada cuya nota es la octava de otra que suena no se puede detectar (si hiciera falta: «fundamental más dos notas basta»). Medido solo con cuerdas sintéticas.
- Técnicas (Diana y Cohete): medido solo con cuerdas sintéticas (línea de retardo que cambia al sonar). Ligados 100 % (con ataque único), slides de 2-5 trastes ≥ 95 %,
  bends dentro de 20 cents al llegar, ligados falsos en las trampas (dos púas seguidas, misma púa, vibrato, nota sola) menos del 3 % (guitarra 0 %, bajo hasta el 12 % en dos
  púas separadas por menos de 0,15 s). Latencia: ligado ~45-55 ms, slide 230-340 ms (hay que verlo llegar). No distingue un bend de un slide del mismo tamaño ni un slide de
  menos de ~60 ms de un ligado, y un pull-off con mucho dedo puede contar como ataque: por eso un ligado hecho con púa se acepta pero no es limpio. Con guitarra real
  los números pueden ser peores (el sintetizador no tiene golpe del dedo, ni resonancias): pendiente de medir. El palm mute queda fuera.

## Canciones (fase 10)

Una máquina del salón, «Canciones», siempre encendida y fuera del curso: el jugador carga archivos de Guitar Pro (.gp, .gp3, .gp4, .gp5, .gpx; selector con la tecla A o
arrastrando el archivo a la ventana) y los toca sobre la banda del propio archivo. El repositorio no lleva ninguna canción; las de prueba (`scripts/make-songs.ts`) son
inventadas. Los archivos se guardan en el perfil (IndexedDB, hasta 8 MB por archivo y 60 canciones) y se borran con confirmación.

- **Qué se puntúa.** Una pista se convierte en un `Exercise` con reloj (`src/songs/convert.ts`): nota suelta = `note` con el tono real (afinación + cejilla + traste); varias notas a la
  vez = `chord` con la comprobación espectral (en el bajo solo la más grave: los acordes del bajo son notas una a una); ligado = `tie` no es objetivo nuevo; silencios no; notas
  muertas se ignoran (no tienen tono y un ataque de más sería una nota suelta; las fantasma sí son notas); adornos (`grace`) se saltan; hammer-on, pull-off, slide con destino y bends
  de medio tono o un tono (solo medio tono en el bajo) pasan a objetivos `technique` de la fase 9, con la nota de destino consumida. Un bend previo, un bend mayor, un slide sin
  destino o un vibrato son solo la nota. Con «técnicas apagadas» (`techniques: false`) los destinos se tocan con púa.
- **Tiempo.** Los repetidos se despliegan como los toca el sintetizador y el tempo del archivo se convierte a un eje de pulsos al tempo con el que empieza el tramo: `beat = segundos x bpm0 / 60`
  y `bpm = bpm0 x velocidad`. Así el Judge y el reloj siguen teniendo un tempo constante aunque el archivo cambie de tempo, y el mismo compás tiene el mismo pulso a cualquier velocidad.
- **Afinación e instrumento.** Se compara la afinación de la pista con la del jugador y se avisa en la pantalla de ajustes (tecla W: el aviso con su explicación). El juego oye el tono: las
  notas se juzgan por su altura y los números de traste son los de la afinación del JUGADOR (se elige la cuerda a la misma altura que en el archivo y, si no existe, la posición más
  cercana). Lo que el instrumento no puede dar (más grave que su cuerda más grave, más agudo que su último traste) es «imposible»: sale en gris y no entra en la puntuación; el aviso lo
  cuenta. Una pista de guitarra en un bajo (o al revés) se mueve una octava cuando así cabe más. Las pistas de batería y las que no son de cuerdas no se ofrecen. Por defecto se elige la
  pista que encaja con el instrumento.
- **Secciones, velocidad y vueltas.** Los marcadores del archivo son las secciones (si no hay, bloques de 4 compases, de 8 en canciones de más de 48). Velocidad 50-100 % en pasos de 10.
  «Bucle» ofrece otra vuelta al acabar la anterior (la pantalla de resultados de cada vuelta es la común) y «Subir velocidad» añade un 10 % tras una vuelta con 90 % o más.
- **La banda.** Las pistas del archivo las sintetiza AlphaSynth (alphaTab) por adelantado y se reproducen en `GameClock.beat0Time`, el mismo instante que el metrónomo (por eso vale la
  calibración de latencia). La pista del jugador va silenciada por defecto. La banda sale por los altavoces y el micrófono la oiría: se recomienda **auriculares** en la pantalla de
  ajustes. La puerta de escucha NO se usa (descartaría también al jugador, y la banda suena todo el rato); el volumen de la banda va de 0 a 100 % y «sin banda» deja solo la cuenta atrás.
  El metrónomo solo suena en la cuenta atrás cuando hay banda o el archivo cambia de tempo.
- **Aprendizaje.** El dominio guarda cada nota por `song:<hash>t<pista>:m<compás>:n<orden>`; la biblioteca enseña la mejor vuelta por canción, pista y velocidad y un mapa de calor
  por sección (las secciones flojas salen en magenta y la más floja se nombra). Los elementos `song:` no entran en el repaso diario del curso.
- **Límites.** Notas a menos de ~0,14 s: el detector las separa mal (el aviso «notas muy seguidas» sugiere bajar la velocidad). Un acorde seguido de una nota muy cercana puede juzgarse
  sin su comprobación espectral. Los archivos con audio incrustado o muy grandes no se aceptan.

## Etapa 2 (después del curso)

Más allá de las canciones: biblioteca compartida, tablaturas del jugador y modo banda con varios jugadores.
