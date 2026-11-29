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
 */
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

export const GUITAR_COURSE: Course = {
  family: 'guitar',
  modules: [
    PREP,
    build(RHYTHM(3)),
    build(FRETS(['rhythm'])),
    build(FRETBOARD(['frets'])),
    build(STRINGS(['frets'])),
    build(CHORDS(['strings'], false)),
    build(STRUMMING(['chords'], false)),
    build(SCALES(['chords'])),
    build(TECHNIQUES(['scales'])),
    build(EAR(['scales'])),
  ],
  advanced: [],
};

export const BASS_COURSE: Course = {
  family: 'bass',
  modules: [
    PREP,
    build(RHYTHM(4)),
    build(FRETS(['rhythm'])),
    build(FRETBOARD(['frets'])),
    build(STRINGS(['frets'])),
    build(SCALES(['strings'])),
    build(CHORDS(['scales'], true)),
    build(STRUMMING(['chords'], true)),
    build(TECHNIQUES(['scales'])),
    build(EAR(['scales'])),
  ],
  advanced: [],
};

export function courseFor(instrument: InstrumentId): Course {
  return instrument === 'guitar' ? GUITAR_COURSE : BASS_COURSE;
}

export function moduleById(course: Course, id: string): CourseModule | undefined {
  return course.modules.find((m) => m.id === id);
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
