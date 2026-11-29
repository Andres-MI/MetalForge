/**
 * The course as data (docs/DISENO.md, "Estructura del curso"): modules in order, each with Aprender, Practicar,
 * Repasar and Jefe, plus the rule that opens it. One course for the guitar and one for both basses.
 *
 * Opening rule: a module opens when the PRACTICE step of every module in `requires` is complete (e.g. two stars
 * in the arcade at a given level). Besides that, a module also opens by placement test, by hand from the
 * settings, or because the profile already shows play in that skill (see progress.ts).
 *
 * Coverage rule: a module's learn step covers every level its practice step and its boss use (levels 1..the highest),
 * so the arcade and the boss never ask for something the sober game has not taught (tests/course.test.ts checks it).
 *
 * Guitar order follows the table of the design document: Ritmo, Trastes, Cuerdas, Acordes, Escalas; the second batch
 * (phase 9) hangs from the module whose knowledge it uses (see "Orden del curso" in docs/DISENO.md):
 *  - Notas del mástil (Cartógrafo, Código; module title "Mástil": the course screen has room for 11 characters) after Trastes: it names the cells the player has just learnt to find, and it is
 *    listed right after Trastes so the recommended next step is the name of what was just played; Cuerdas does not wait for it.
 *  - Rasgueo (Compás, Concierto) after Acordes: it only strums chords already taught (the level plan reuses the chord shapes).
 *  - Técnicas (Diana, Cohete) after Escalas: slides, ligados and bends move between notes of a position the player knows.
 *  - Oído (Eco, Contraseña) after Escalas: its phrases live inside the pentatonic and major scales of Escalada.
 * `requires` is the one module whose practice must be done; the modules are listed in the recommended order and a module
 * may be open before the one listed above it (Cuerdas opens with Trastes, Notas del mástil is optional for it).
 * Bass: rhythm is the bassist's job, so its bar is higher (level 4) and it comes first; Escalas come BEFORE
 * Acordes because root, fifth and octave (what Forja and Hechicero ask on bass) are degrees 1-5-8 of a scale
 * the player already knows by then. Rasgueo on bass (a bass line over a kick) follows Acordes like on guitar.
 * Placement probes (PLACEMENT_PROBES) stay on the first five skills: see UNPROBED_SKILLS.
 *
 * ADVANCED round (levels 6-10, `Course.advanced`): one module per module with a skill, listed after the basic course in the same order. It is a second
 * block of modules (the course screen shows it on its own page, key A), not a fifth column: a module is a row of four steps and the Avanzado of X is
 * another row of the same four steps over the levels the basic X never asks for. Same games, same cabinet and colour (`id` = `<module>-adv`, title
 * "Ritmo II"). Learn covers the levels the basic learn step does NOT (`basicMax+1 .. 10`, so basic + advanced learn are 1..10 with no gap), Practicar asks level 8 and the
 * boss [8, 9, 10] (arcade, sober, arcade like the basic bosses), which are all covered by those learn levels. It opens when the BOSS of its basic module is passed
 * (`requiresComplete`), and Rasgueo II also waits for Acordes II (its changes between any open chord are taught by Forja 7+). Nothing from the advanced round
 * opens anything else: it is the end of the course. See docs/DISENO.md, "Avanzado".
 */
import { MAX_LEVEL } from '../exercises/common';
import { GAMES } from '../game/registry';
import type { InstrumentId } from '../model/instrument';
import type { Course, CourseModule, PlacementProbe, Step } from './types';

/** One star is enough in every level but the last: the LAST level of Aprender asks for two (a quarter of the notes is not "learnt"). */
const learn = (game: string, levels: number[], minStars = 1, lastStars = 2): Step => ({
  id: 'learn', kind: 'learn', game, goals: levels.map((level, i) => ({ level, minStars: i === levels.length - 1 ? lastStars : minStars })),
});
const practice = (game: string, level: number, minStars = 2): Step => ({ id: 'practice', kind: 'practice', game, goals: [{ level, minStars }] });
const review = (rounds = 2): Step => ({ id: 'review', kind: 'review', rounds, minStars: 2 });
const boss = (title: string, phases: [string, number][]): Step => ({ id: 'boss', kind: 'boss', title, phases: phases.map(([game, level]) => ({ game, level })), passStars: 2 });

const PREP: CourseModule = {
  id: 'prep',
  title: 'Preparación',
  skill: null,
  cabinet: 'tuner',
  accent: 'magenta',
  requires: [],
  blurb: 'Afina y calibra la latencia.',
  steps: [
    { id: 'tuner', kind: 'tool', label: 'Afinar', scene: 'tuner' },
    { id: 'calibration', kind: 'tool', label: 'Calibrar', scene: 'calibration' },
  ],
};

interface ModuleSpec {
  id: string;
  title: string;
  skill: NonNullable<CourseModule['skill']>;
  cabinet: string;
  accent: CourseModule['accent'];
  blurb: string;
  learn: string;
  arcade: string;
  /** The practice level that opens the next module. The learn step covers levels 1..max(practice, boss), see `build`. */
  practiceLevel: number;
  bossTitle: string;
  /** [practice, learn, practice]: the boss alternates the arcade and the sober game, one level harder each time. */
  bossLevels: [number, number, number];
  /** Where in the course it opens. */
  requires: string[];
}

/** Highest level its practice step or boss asks for: the learn step covers every level up to it (nothing is met first in the arcade). */
export function highestLevelUsed(s: Pick<ModuleSpec, 'practiceLevel' | 'bossLevels'>): number {
  return Math.max(s.practiceLevel, ...s.bossLevels);
}

function build(s: ModuleSpec): CourseModule {
  const learnLevels = Array.from({ length: highestLevelUsed(s) }, (_, i) => i + 1);
  return {
    id: s.id,
    title: s.title,
    skill: s.skill,
    cabinet: s.cabinet,
    accent: s.accent,
    requires: s.requires,
    blurb: s.blurb,
    steps: [
      learn(s.learn, learnLevels),
      practice(s.arcade, s.practiceLevel),
      review(2),
      boss(s.bossTitle, [
        [s.arcade, s.bossLevels[0]],
        [s.learn, s.bossLevels[1]],
        [s.arcade, s.bossLevels[2]],
      ]),
    ],
  };
}

/** Level the advanced practice step asks, and the three phases of every advanced boss (arcade, sober, arcade: one level harder each time). */
export const ADVANCED_PRACTICE_LEVEL = 8;
export const ADVANCED_BOSS_LEVELS: number[] = [8, 9, 10];

/** What an advanced module adds to its basic one: title, boss and one line for the course screen. */
const ADVANCED_INFO: Record<string, { title: string; bossTitle: string; blurb: string; bassBlurb?: string }> = {
  rhythm: { title: 'Ritmo II', bossTitle: 'EL RELOJ DESBOCADO', blurb: 'Semicorcheas, tresillos y mezcla densa.' },
  frets: { title: 'Trastes II', bossTitle: 'EL SEÑOR DE LOS PUENTES', blurb: 'Dos cuerdas, saltos y hasta el 12.' },
  fretboard: { title: 'Mástil II', bossTitle: 'EL MAPA INFINITO', blurb: 'Sostenidos, bemoles y octava exacta.' },
  strings: { title: 'Cuerdas II', bossTitle: 'LA REINA DEL TELAR', blurb: 'Alternar entre cuerdas, a tempo.' },
  chords: { title: 'Acordes II', bossTitle: 'EL FORJADOR DE ACERO', blurb: 'Todos los cambios, Fa y potencia.', bassBlurb: 'Todas las raíces, Fa y línea a tempo.' },
  strumming: { title: 'Rasgueo II', bossTitle: 'LA GIRA MUNDIAL', blurb: 'Síncopas, semicorcheas y progresiones.', bassBlurb: 'Groove: contratiempos sobre el bombo.' },
  scales: { title: 'Escalas II', bossTitle: 'EL ECO DE LA TORRE', blurb: 'Otras posiciones, terceras y a tempo.', bassBlurb: 'Otras posiciones y línea caminante.' },
  techniques: { title: 'Técnicas II', bossTitle: 'LA ESTRELLA FUGAZ', blurb: 'Bends, bend y suelta, mezcla a tempo.', bassBlurb: 'Bends cortos, slides largos y mezcla.' },
  ear: { title: 'Oído II', bossTitle: 'EL ORÁCULO', blurb: 'Frases sin pista, más largas y rápidas.' },
};
/** Besides the boss of its basic module: the advanced modules whose boss it also waits for. */
const ADVANCED_ALSO_AFTER: Record<string, string[]> = { strumming: ['chords-adv'] };

/** The advanced module of a basic one (see the header): its learn step starts where the basic one stops. */
function buildAdvanced(s: ModuleSpec, bass: boolean): CourseModule {
  const info = ADVANCED_INFO[s.id];
  const from = highestLevelUsed(s) + 1;
  const learnLevels = Array.from({ length: MAX_LEVEL - from + 1 }, (_, i) => from + i);
  return {
    id: `${s.id}-adv`,
    title: info.title,
    skill: s.skill,
    cabinet: s.cabinet,
    accent: s.accent,
    requires: [],
    tier: 'advanced',
    base: s.id,
    requiresComplete: [s.id, ...(ADVANCED_ALSO_AFTER[s.id] ?? [])],
    blurb: bass ? (info.bassBlurb ?? info.blurb) : info.blurb,
    steps: [
      learn(s.learn, learnLevels),
      practice(s.arcade, ADVANCED_PRACTICE_LEVEL),
      review(2),
      boss(info.bossTitle, [
        [s.arcade, ADVANCED_BOSS_LEVELS[0]],
        [s.learn, ADVANCED_BOSS_LEVELS[1]],
        [s.arcade, ADVANCED_BOSS_LEVELS[2]],
      ]),
    ],
  };
}

const RHYTHM = (practiceLevel: number): ModuleSpec => ({
  id: 'rhythm', title: 'Ritmo', skill: 'rhythm', cabinet: 'pulse', accent: 'cyan', blurb: 'Tocar en el golpe, de negras a síncopas.',
  learn: 'pulso', arcade: 'salto', practiceLevel, bossTitle: 'EL METRÓNOMO LOCO', bossLevels: [practiceLevel + 1, practiceLevel + 2, practiceLevel + 2], requires: [],
});
const FRETS = (requires: string[]): ModuleSpec => ({
  id: 'frets', title: 'Trastes', skill: 'frets', cabinet: 'fireflies', accent: 'lime', blurb: 'Encontrar cada traste de una cuerda.',
  learn: 'fireflies', arcade: 'ninja', practiceLevel: 3, bossTitle: 'EL REY DEL PUENTE', bossLevels: [4, 5, 5], requires,
});
const STRINGS = (requires: string[]): ModuleSpec => ({
  id: 'strings', title: 'Cuerdas', skill: 'strings', cabinet: 'loom', accent: 'blue', blurb: 'Cambiar y saltar de cuerda sin mirar.',
  learn: 'telar', arcade: 'portero', practiceLevel: 3, bossTitle: 'LA ARAÑA DEL TELAR', bossLevels: [4, 5, 5], requires,
});
const CHORDS = (requires: string[], bass: boolean): ModuleSpec => ({
  id: 'chords', title: 'Acordes', skill: 'chords', cabinet: 'forge', accent: 'amber',
  blurb: bass ? 'Raíz, quinta y octava de cada acorde.' : 'Formar acordes abiertos y limpios.',
  learn: 'forge', arcade: 'wizard', practiceLevel: 3, bossTitle: 'EL HERRERO OSCURO',
  // Guitar: the boss reaches Forja level 6 (the first change between two chords), so that Aprender covers it before Rasgueo asks for changes
  // (Compás 2, Concierto 3 and their boss: Em>Am, Am>E, E>A). On bass level 3 is already a change between two roots.
  bossLevels: bass ? [4, 4, 5] : [4, 5, 6], requires,
});
const SCALES = (requires: string[]): ModuleSpec => ({
  id: 'scales', title: 'Escalas', skill: 'scales', cabinet: 'climb', accent: 'violet', blurb: 'Pentatónica y escala mayor.',
  learn: 'climb', arcade: 'tower', practiceLevel: 3, bossTitle: 'EL GUARDIÁN DE LA TORRE', bossLevels: [4, 4, 5], requires,
});

const FRETBOARD = (requires: string[]): ModuleSpec => ({
  id: 'fretboard', title: 'Mástil', skill: 'fretboard', cabinet: 'fretboard', accent: 'sky', blurb: 'Qué nota suena en cada cuerda y cada traste.',
  learn: 'cartografo', arcade: 'codigo', practiceLevel: 3, bossTitle: 'EL CARTÓGRAFO FANTASMA', bossLevels: [4, 5, 5], requires,
});
const STRUMMING = (requires: string[], bass: boolean): ModuleSpec => ({
  id: 'strumming', title: 'Rasgueo', skill: 'strumming', cabinet: 'strum', accent: 'coral',
  blurb: bass ? 'Una línea de bajo sobre el bombo, golpe a golpe.' : 'Rasguear acordes con un patrón, a tiempo.',
  learn: 'compas', arcade: 'concierto', practiceLevel: 3, bossTitle: 'EL ESTADIO LLENO', bossLevels: [4, 4, 5], requires,
});
const TECHNIQUES = (requires: string[]): ModuleSpec => ({
  id: 'techniques', title: 'Técnicas', skill: 'techniques', cabinet: 'techniques', accent: 'gold', blurb: 'Slides, ligados y bends.',
  learn: 'diana', arcade: 'cohete', practiceLevel: 3, bossTitle: 'EL COMETA GIGANTE', bossLevels: [4, 5, 5], requires,
});
const EAR = (requires: string[]): ModuleSpec => ({
  id: 'ear', title: 'Oído', skill: 'ear', cabinet: 'ear', accent: 'mint', blurb: 'Escuchar una frase y repetirla.',
  learn: 'eco', arcade: 'contrasena', practiceLevel: 3, bossTitle: 'EL GUARDIÁN DE LAS PUERTAS', bossLevels: [4, 5, 5], requires,
});

const GUITAR_SPECS: ModuleSpec[] = [
  RHYTHM(3),
  FRETS(['rhythm']),
  FRETBOARD(['frets']),
  STRINGS(['frets']),
  CHORDS(['strings'], false),
  STRUMMING(['chords'], false),
  SCALES(['chords']),
  TECHNIQUES(['scales']),
  EAR(['scales']),
];

export const GUITAR_COURSE: Course = {
  family: 'guitar',
  modules: [PREP, ...GUITAR_SPECS.map(build)],
  advanced: GUITAR_SPECS.map((s) => buildAdvanced(s, false)),
};

const BASS_SPECS: ModuleSpec[] = [
  RHYTHM(4),
  FRETS(['rhythm']),
  FRETBOARD(['frets']),
  STRINGS(['frets']),
  SCALES(['strings']),
  CHORDS(['scales'], true),
  STRUMMING(['chords'], true),
  TECHNIQUES(['scales']),
  EAR(['scales']),
];

export const BASS_COURSE: Course = {
  family: 'bass',
  modules: [PREP, ...BASS_SPECS.map(build)],
  advanced: BASS_SPECS.map((s) => buildAdvanced(s, true)),
};

export function courseFor(instrument: InstrumentId): Course {
  return instrument === 'guitar' ? GUITAR_COURSE : BASS_COURSE;
}

/** The basic modules followed by the advanced ones (a module id is unique across both). */
export function allModules(course: Course): CourseModule[] {
  return [...course.modules, ...course.advanced];
}

export function moduleById(course: Course, id: string): CourseModule | undefined {
  return allModules(course).find((m) => m.id === id);
}

/** Module that owns a hub cabinet, if any (Turbo and the tuner's own cabinet aside). */
export function moduleOfCabinet(course: Course, cabinet: string): CourseModule | undefined {
  return course.modules.find((m) => m.cabinet === cabinet);
}

/** The module a game belongs to. */
export function moduleOfGame(course: Course, gameId: string): CourseModule | undefined {
  const skill = GAMES[gameId]?.skill;
  return skill ? course.modules.find((m) => m.skill === skill) : undefined;
}

/**
 * Placement test (about five minutes): per skill an easy probe and a harder one, played in the order of the
 * design document (frets on one string, string changes, chords or root-fifth-octave, a short scale run, a
 * short rhythm). Chords probes have at least 4 targets (two chords, repeated or changed) and the scales probes are the
 * whole run up and back down. The harder probe is only offered when the easy one went well. Tuning and calibration come
 * before them (the scene asks for them), not as probes.
 */
/**
 * Skills of the course the placement test does NOT probe, and why: Rasgueo and Técnicas need a verification (a chord, a
 * pitch curve) that a neutral text screen cannot show or time well in thirty seconds, Oído needs the game to play a phrase
 * and Notas del mástil is a map to be learnt, not a level to measure. They open by playing (the practice step of the module
 * they hang from), by hand from the settings, or because the profile already shows play in them. Since the test only writes
 * the skills it probes, it can never open them by mistake (tests/course.test.ts).
 */
export const UNPROBED_SKILLS: NonNullable<CourseModule['skill']>[] = ['fretboard', 'strumming', 'techniques', 'ear'];

export const PLACEMENT_PROBES: PlacementProbe[][] = [
  [{ skill: 'frets', level: 2, length: 5 }, { skill: 'frets', level: 5, length: 5 }],
  [{ skill: 'strings', level: 2, length: 5 }, { skill: 'strings', level: 5, length: 5 }],
  [{ skill: 'chords', level: 2, length: 4 }, { skill: 'chords', level: 6, length: 4 }],
  [{ skill: 'scales', level: 2, length: 11 }, { skill: 'scales', level: 3, length: 15 }],
  [{ skill: 'rhythm', level: 2, length: 8 }, { skill: 'rhythm', level: 5, length: 8 }],
];
