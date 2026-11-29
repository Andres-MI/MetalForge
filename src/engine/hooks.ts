/** Data hooks on `window.__metalforge`: the canvas has no DOM, so automation and tests read state from here. */
import type { FakeControl } from '../game/fakePlayer';

export interface JudgedHook {
  index: number;
  judgement: string;
  /** Milliseconds from the ideal moment, after the calibrated latency (positive = late). */
  deltaMs: number;
  /** MIDI notes the detector reported for a wrong result, when the game says so (songs). */
  heard?: number[];
}

export interface SaltoHook {
  round: number;
  rounds: number;
  /** Sessions started in this run (rounds + restarts), 1-based: changes every time a new round or retry begins. */
  attempt: number;
  restarts: number;
  bpm: number;
  hearts: number;
  score: number;
  combo: number;
  bestCombo: number;
  multiplier: number;
  /** 'run' | 'jump' | 'stumble': what the runner is doing right now. */
  pose: string;
  /** Text of the banner on screen ('' when none), e.g. 'Otra vez, más despacio'. */
  banner: string;
  /** Screen x (320-wide canvas) of each obstacle of the current round, and of the rhythm marks above. */
  obstacleX: number[];
  targetBeats: number[];
  over: boolean;
}

/** What Luciérnagas shows right now. */
export interface FirefliesHook {
  index: number;
  total: number;
  /** The lit target: string index, fret and MIDI note. */
  string: number;
  fret: number;
  midi: number;
  caught: number;
  skipped: number;
  /** Text of the up/down hint on screen ('' when none), e.g. 'más agudo →'. */
  hint: string;
  /** Where the last wrong note was drawn on the board (fret, or null when off the board). */
  wrongFret: number | null;
  /** Screen x of the lit target and of the fret numbers' row (canvas pixels). */
  targetX: number;
  over: boolean;
}

/** What Diana shows right now. */
export interface DianaHook {
  index: number;
  total: number;
  technique: string;
  /** MIDI notes of the target's path and the cents above the first note of each goal level, in order. */
  path: number[];
  goals: number[];
  /** Latest pitch reading in cents above the first note (null when nothing rings). */
  cents: number | null;
  /** Goal levels the curve has been on, in order, since the last pluck. */
  reached: number;
  /** Text of the hint on screen ('' when none). */
  hint: string;
  caught: number;
  skipped: number;
  over: boolean;
}

/** What Cohete shows right now. */
export interface CoheteHook {
  wave: number;
  waves: number;
  attempt: number;
  restarts: number;
  hearts: number;
  score: number;
  combo: number;
  bestCombo: number;
  multiplier: number;
  limit: number;
  remaining: number | null;
  /** The live gate: technique name, path, goal cents and how many goals the rocket has flown through. */
  gate: { index: number; technique: string; path: number[]; goals: number[]; reached: number } | null;
  /** Latest pitch reading of the rocket in cents above the gate's first note. */
  cents: number | null;
  banner: string;
  over: boolean;
}

/** What Ninja shows right now. */
export interface NinjaHook {
  wave: number;
  waves: number;
  attempt: number;
  restarts: number;
  hearts: number;
  score: number;
  combo: number;
  bestCombo: number;
  multiplier: number;
  /** Seconds per plain enemy now. */
  limit: number;
  /** Seconds left on the live enemy (null before it appears or with none). */
  remaining: number | null;
  /** The live enemy: string, fret, MIDI, shield and hits it still needs; null with none. */
  enemy: { string: number; fret: number; midi: number; shield: boolean; hitsLeft: number } | null;
  /** Text of the banner on screen ('' when none), e.g. 'Otra vez, más despacio'. */
  banner: string;
  over: boolean;
}

/** Telar (learn, strings) live state for automation. */
export interface TelarHook {
  /** Index of the knot waiting (untimed) or next to play (timed). */
  current: number;
  /** String index, MIDI and fret of each target. */
  strings: number[];
  midis: number[];
  frets: number[];
  /** True for the targets reached with a skip (an arc is drawn). */
  skips: boolean[];
  /** Thread the last wrong note was heard on (-1 none) and the text of the hint on screen ('' none). */
  heardString: number;
  hint: string;
  /** Screen y of each thread, lowest-pitched first. */
  threadY: number[];
  over: boolean;
}

/** Portero (arcade, strings) live state for automation. */
export interface PorteroHook {
  round: number;
  rounds: number;
  attempt: number;
  restarts: number;
  /** Seconds per shot (untimed) or bpm (timed). */
  pace: number;
  timed: boolean;
  hearts: number;
  score: number;
  combo: number;
  bestCombo: number;
  multiplier: number;
  banner: string;
  /** Strings and MIDI notes of the round's targets; `shot` is the one waiting; `deadline` its limit in clock seconds (untimed). */
  strings: number[];
  midis: number[];
  shot: number;
  deadline: number;
  /** Targets of the current telegraph (two = a double shot). */
  group: number[];
  bands: number;
  over: boolean;
}

/** Escalada (learn, scales) live state for automation. */
export interface ClimbHook {
  /** 'run' = the ordered run, 'offer' = finished, waiting for Enter (free round) or R (results), 'free' = free round. */
  phase: 'run' | 'offer' | 'free';
  timed: boolean;
  /** Target waiting (untimed) or next to play (timed), and the number of targets. */
  index: number;
  total: number;
  /** The lit target: string index, fret and MIDI note (-1 when none). */
  string: number;
  fret: number;
  midi: number;
  /** Notes of the scale lit so far, number of different notes in the zone, and root notes drawn. */
  lit: number;
  scaleNotes: number;
  /** MIDI of every note of the zone (the scale position on the board). */
  scaleMidis: number[];
  roots: number;
  /** Text of the up/down hint on screen ('' when none) and where the last wrong note was drawn (fret or null). */
  hint: string;
  wrongFret: number | null;
  /** Free round: different scale notes visited, notes outside the scale tried (MIDI), plays. */
  visited: number;
  outside: number[];
  plays: number;
  /** Text of the message line and of the sub line. */
  msg: string;
  sub: string;
  /** Hold the climber is on (index of the target) and its screen position. */
  climberHold: number;
  /** True while the whole scale is being played back. */
  listening: boolean;
  over: boolean;
}

/** Torre (arcade, scales) live state for automation. */
export interface TowerHook {
  /** 'climb' = a floor, 'boss' = a guardian room (a banner may be on top of either, see `banner`). */
  phase: 'climb' | 'boss';
  timed: boolean;
  floor: number;
  floors: number;
  attempt: number;
  restarts: number;
  hearts: number;
  score: number;
  combo: number;
  bestCombo: number;
  multiplier: number;
  /** Water speed (platforms/second) or tempo (bpm) now, and the platforms between the hero and the water. */
  pace: number;
  gap: number;
  /** Platform the hero stands on (index of the last reached target + 1), and the index of the target waiting. */
  platform: number;
  index: number;
  total: number;
  target: { string: number; fret: number; midi: number } | null;
  invulnerable: boolean;
  banner: string;
  /** Boss room: health, bars, last damage and repeat streak; null outside it. */
  boss: { hp: number; maxHp: number; bar: number; bars: number; lastDamage: number; repeat: number; defeated: boolean; strays: number } | null;
  /** MIDI of every note of the floor's scale position. */
  zone: number[];
  floorsDone: number;
  bossesDefeated: number;
  over: boolean;
}

/** Forja (learn, chords) live state for automation. */
export interface ForgeHook {
  /** 'round' = the chords of the level, 'offer' = round done at a change level (Enter: one-minute changes, R: results), 'minute' = the minute round. */
  phase: 'round' | 'offer' | 'minute';
  timed: boolean;
  /** Target waiting (untimed) or next to play (timed), the chord group it belongs to, and how many groups there are. */
  index: number;
  group: number;
  groups: number;
  /** Chord shown now: name ("Em"), Spanish name, tones, and the MIDI notes of its tones (bass: of its notes). */
  name: string;
  label: string;
  tones: string[];
  midis: number[];
  /** What the Judge waits for right now (the chord on screen can lag behind it for a moment): name, tones' MIDI and, on bass, the note's MIDI. */
  awaited: { name: string; midis: number[]; next: number | null };
  /** Bass: notes of the chord played so far and the notes it needs. */
  step: number;
  steps: number;
  /** Last strum: 'none' | 'listening' (verdict on the way) | 'ok' | 'wrong'. */
  verdict: 'none' | 'listening' | 'ok' | 'wrong';
  clean: boolean;
  cleanliness: number;
  /** Notes that did not sound, string numbers (1 = thinnest) to check, strings (index, 0 = lowest) lit as missing/present. */
  missing: string[];
  missingStrings: number[];
  missingIdx: number[];
  presentIdx: number[];
  /** Notes of another chord that sounded and the chord they point to ('' when none). */
  foreign: string[];
  lookAlike: string;
  /** Texts on screen: headline and the two detail lines. */
  headline: string;
  msg1: string;
  msg2: string;
  /** Heat of the ingot 0..1 and hammer strikes so far (one per accepted chord). */
  heat: number;
  strikes: number;
  /** Timed level: judgement label of the last chord ('' none). */
  timing: string;
  /** One-minute round (null outside it). */
  minute: { started: boolean; remaining: number; changes: number; clean: number; best: number; over: boolean; pair: string; message: string } | null;
  over: boolean;
}

/** Hechicero (arcade, chords) live state for automation. */
export interface WizardHook {
  /** 'foes' = the wave's enemies, 'boss' = the shield boss at the end of wave 3. */
  stage: 'foes' | 'boss';
  wave: number;
  waves: number;
  attempt: number;
  restarts: number;
  hearts: number;
  score: number;
  combo: number;
  bestCombo: number;
  multiplier: number;
  /** Change chain (quick changes in a row). */
  chain: number;
  timed: boolean;
  /** Seconds per plain enemy (untimed) or tempo (timed). */
  limit: number;
  bpm: number;
  /** Seconds left on the live enemy (null with none) and whether a strum is being judged ("casting"). */
  remaining: number | null;
  casting: boolean;
  /** The live enemy: chord, notes still to play (bass), and whether it is the boss; null with none. */
  foe: { name: string; steps: number; done: number; boss: boolean; rune: string[]; midis: number[] } | null;
  /** Boss shield: plates left of the total (0/0 outside the boss). */
  plates: number;
  platesTotal: number;
  /** Last cast: 'none' | 'critical' | 'normal' | 'fizzle' | 'arrived', and its points. */
  last: string;
  lastPoints: number;
  banner: string;
  over: boolean;
}

/** What the asked note of Cartógrafo and Código looks like to automation (`answers` = every MIDI note that is right). */
export interface FretboardAskHook {
  /** Name as shown: "Sol", "Sib", "Sol3". */
  name: string;
  /** Second line: "cuerda La (5)", "cualquier octava"... */
  detail: string;
  /** Asked string (index, 0 = lowest) or null; pitch class 0..11; octave or null. */
  string: number | null;
  pc: number;
  octave: number | null;
  /** Every MIDI note on the neck of the level that answers it, lowest first (several octaves when any octave is right). */
  answers: number[];
}

/** Cartógrafo (learn, fretboard notes) live state for automation. */
export interface CartografoHook {
  index: number;
  total: number;
  timed: boolean;
  /** The asked note (null once every target is done). */
  ask: FretboardAskHook | null;
  /** Cells discovered so far ("string:fret") and cells the level can reveal. */
  cells: string[];
  mapTotal: number;
  caught: number;
  skipped: number;
  /** Name of the last wrong note ('' none) and the message on screen. */
  heard: string;
  msg: string;
  over: boolean;
}

/** Código (arcade, fretboard notes) live state for automation. */
export interface CodigoHook {
  wave: number;
  waves: number;
  attempt: number;
  restarts: number;
  hearts: number;
  score: number;
  combo: number;
  bestCombo: number;
  multiplier: number;
  /** Seconds an enemy takes to fall right now. */
  fall: number;
  /** Falling enemies, the lowest first: target index, how far they fell (0..1) and what they ask. */
  foes: { index: number; progress: number; x: number; y: number; ask: FretboardAskHook }[];
  /** Last wrong note name ('' none), banner and message on screen. */
  heard: string;
  banner: string;
  msg: string;
  over: boolean;
}

/** Compás (learn, strumming) live state for automation. */
export interface CompasHook {
  /** Strokes of the exercise: index, beat, down/up guide arrow, kind ('chord' | 'attack' | 'note'), first stroke of its chord, chord name, result so far. */
  strokes: { index: number; beat: number; dir: 'down' | 'up'; kind: string; first: boolean; chord: string; midi: number | null; result: string }[];
  /** Chord of the current segment and the next one ('' when none). */
  chord: string;
  next: string;
  /** Strokes judged so far, hits among them, and the verdict of the last chord stroke ('none' | 'ok' | 'wrong') with its message lines. */
  judged: number;
  hits: number;
  chordVerdict: string;
  msg1: string;
  msg2: string;
  /** Bass: a kick drum is part of the exercise (beats 1 and 3). */
  kick: boolean;
  bpm: number;
  over: boolean;
}

/** Concierto (arcade, strumming) live state for automation. */
export interface ConciertoHook {
  round: number;
  rounds: number;
  attempt: number;
  restarts: number;
  bpm: number;
  /** Crowd energy 0..100 and the venue it makes: 'garage' | 'bar' | 'hall' | 'stadium'; highest venue reached. */
  energy: number;
  stage: string;
  peakStage: string;
  score: number;
  combo: number;
  bestCombo: number;
  multiplier: number;
  /** Clean chord changes so far (lights) and how many strokes are lit right now. */
  lights: number;
  lit: boolean;
  chord: string;
  next: string;
  /** Strokes of this song with the beat, guide arrow, kind and whether it is the first of its chord. */
  strokes: { index: number; beat: number; dir: 'down' | 'up'; kind: string; first: boolean; chord: string; midi: number | null }[];
  kick: boolean;
  /** Text of the banner on screen ('' when none), e.g. 'Otra vez, más despacio'. */
  banner: string;
  over: boolean;
}

/** Explanation card on screen (src/course/cards.ts), for automation. */
export interface CardHook {
  id: string;
  page: number;
  pages: number;
  /** The cards queued in this visit and the position of the one on screen. */
  ids: string[];
  index: number;
}

/** Course screen and hub, for automation. */
export interface CourseHook {
  /** Per module: id, open?, boss passed?, why it is open, and each step's id with done/open. */
  modules: { id: string; unlocked: boolean; complete: boolean; reason: string | null; steps: { id: string; done: boolean; open: boolean }[] }[];
  /** The advanced round (key A on the course screen) and the page on screen. */
  advanced?: { id: string; unlocked: boolean; complete: boolean; reason: string | null; steps: { id: string; done: boolean; open: boolean }[] }[];
  tier?: 'basic' | 'advanced';
  unlocked: string[];
  /** "rhythm:learn" or null. */
  next: string | null;
  /** Cabinets that are lit and those blinking because their skill is due for review (hub only). */
  lit: string[];
  due: string[];
  /** Daily review: today's is pending (something due and not done today). Course and hub. */
  dailyPending?: boolean;
  /** Hub: the text of the review badge ("Repaso listo", "Repaso hecho", "Repaso al día"). */
  review?: string;
}

/** The flow scene (boss, daily/module review, Turbo): where it is and what it says. */
export interface FlowHook {
  kind: string;
  id: string;
  stage: 'intro' | 'between' | 'final';
  /** Phase about to be played (or just played) and the number of phases (Turbo: so far). */
  index: number;
  phases: number;
  outcomes: { gameId: string; level: number; stars: number; score: number | null }[];
  over: boolean;
  passed: boolean | null;
  /** Texts on screen, top to bottom. */
  lines: string[];
  /** Final stage: modules it unlocked or completed (ids), Turbo rank (-1 none) and record. */
  unlocked: string[];
  completed: string[];
  rank: number;
  record: { score: number; rounds: number } | null;
}

/** The placement test scene. */
export interface PlacementHook {
  stage: 'intro' | 'round' | 'summary';
  /** Probe in play: skill, level, whether it is timed and what to play now. */
  probe: { skill: string; level: number; timed: boolean } | null;
  /** Probes finished: skill, level, stars. */
  done: { skill: string; level: number; stars: number }[];
  /** Untimed rounds: what the current target asks for (MIDI notes for a note or chord; the chord name when it is one). */
  target: { midis: number[]; chord: string | null } | null;
  unlocked: string[];
  lines: string[];
}

/** Eco (learn, ear) live state for automation. */
export interface EcoHook {
  /** 'listen' = the game is playing the phrase (nothing is judged), 'repeat' = the player's turn, 'done' = every phrase repeated. */
  phase: 'listen' | 'repeat' | 'done';
  phrase: number;
  phrases: number;
  /** Notes of the phrase on screen (MIDI), the note waiting (index in the phrase, -1 when none) and how many are done. */
  midis: number[];
  note: number;
  done: number;
  /** Input time (context seconds) at which the game stops sounding and the player may play; the input clock now. */
  listenUntil: number;
  now: number;
  /** Attacks the session ignored because the game itself was sounding. */
  ignored: number;
  /** The last wrong note (MIDI, -1 none) and the index in the phrase the game marked as wrong (-1 none). */
  wrongMidi: number;
  wrongNote: number;
  /** Notes of the next replay (index in the phrase it starts from, -1 when none is pending) and replays so far (H and automatic). */
  replayFrom: number;
  replays: number;
  /** 'zone' | 'first' | 'none': the hint of the level, and whether the board is on screen. */
  hint: string;
  hintBoard: boolean;
  over: boolean;
}

/** Contraseña (arcade, ear) live state for automation. */
export interface ContrasenaHook {
  /** 'listen' = the guardian is playing, 'turn' = the player answers, 'open' / 'locked' = the door just opened / jammed, 'floor' = banner between floors. */
  phase: 'listen' | 'turn' | 'open' | 'locked' | 'floor';
  floor: number;
  floors: number;
  door: number;
  doors: number;
  doorNo: number;
  /** The door is the greater guardian of its floor (one note more). */
  boss: boolean;
  attempt: number;
  restarts: number;
  hearts: number;
  score: number;
  combo: number;
  bestCombo: number;
  multiplier: number;
  /** Notes of this door's phrase (MIDI) and how many the player has opened so far. */
  midis: number[];
  note: number;
  /** Phrase length, seconds per note and tempo scale now (the pace the run adapts). */
  notes: number;
  secondsPerNote: number;
  tempoScale: number;
  /** Seconds the player has to answer and what is left of it (null while the guardian plays). */
  limit: number;
  remaining: number | null;
  listenUntil: number;
  now: number;
  ignored: number;
  wrongs: number;
  replaysLeft: number;
  banner: string;
  over: boolean;
}

/** The song library scene (fase 10). */
export interface SongsHook {
  /** 'list' = browsing, 'confirm' = asking to delete the selected song, 'busy' = reading a file. */
  mode: 'list' | 'confirm' | 'busy';
  /** Songs shown, newest first. `best` = best whole-song round of any playable track (null when none). */
  items: { id: string; title: string; artist: string; tracks: string[]; best: { stars: number; speed: number } | null }[];
  selected: string | null;
  /** Text of the message line ('' when none): import errors, confirmation, hints. */
  message: string;
  /** Heat map of the selected song for the instrument's suggested track: strength 0..1 per section, null = never played. */
  heat: (number | null)[];
}

/** The song player (fase 10): setup screen, loading and the round. */
export interface SongHook {
  stage: 'loading' | 'setup' | 'rendering' | 'play' | 'done' | 'error';
  id: string;
  title: string;
  /** Options as chosen: track index and name, section (-1 = the whole song) and its name, speed 0.5..1, loop, climb, band volume 0..1, own track muted. */
  track: number;
  trackName: string;
  tracks: string[];
  section: number;
  sectionName: string;
  speed: number;
  loop: boolean;
  climb: boolean;
  band: number;
  muteTrack: boolean;
  /** Texts of the warnings of the converted track (tuning, strings, capo, impossible notes...). */
  warnings: string[];
  /** Plan of the round about to be played / being played. */
  plan: { targets: number; chords: number; techniques: number; impossible: number; dead: number; bpm: number; fromBar: number; toBar: number; bars: number; techniqueBeats: number[]; chordBeats: number[] } | null;
  /** Laps played in this visit (the lap in play counts from 1) and the speed the next one will have. */
  lap: number;
  nextSpeed: number | null;
  /** The band audio: milliseconds the render took, seconds of audio, loudest sample (0 = silent), muted midi channels and whether it was started (never with the fake input). */
  audio: { renderMs: number; seconds: number; peak: number; muted: number[]; started: boolean } | null;
  /** Round in play: beat now, current bar (1-based, playback order) and how many targets are resolved. */
  beat: number;
  bar: number;
  resolved: number;
  /** Texts on screen worth checking (header, count-in banner). */
  banner: string;
  /** Last finished lap. */
  last: { accuracy: number; stars: number; speed: number; section: number } | null;
  error: string;
}

/** Profile access for automation: read, replace or clear the progress blob of the current instrument. */
export interface ProgressHook {
  get(): Promise<unknown>;
  set(blob: unknown): Promise<void>;
  clear(): Promise<void>;
}

export interface MetalforgeHooks {
  /** MIDI notes the detector reported as attacks, most recent last (the tuner scene fills it). */
  heard: number[];
  /** Key of the scene on screen, e.g. 'hub' or 'tuner'. */
  scene: string;
  /** Chosen instrument id, or null before the first pick. */
  instrument: string | null;
  /** Hub: id of the highlighted cabinet. Picker: id of the highlighted instrument. */
  selected: string | null;
  /** Whether the background effects are running. */
  backgroundEffects: boolean;
  /**
   * Set to true BEFORE starting a game (from page.evaluate) to use a virtual-time fake input instead of the
   * microphone: no audio, no calibration prompt. The game then waits for `fake` to advance time.
   */
  useFakeInput: boolean;
  /** Development/test flag (URL `?curso=abierto`): every module is open and the placement test is not offered. */
  courseOpen: boolean;
  /** Controls of the fake input of the running game session; null when there is none. */
  fake: FakeControl | null;
  /** Final results of the game on screen (timed games), in order. */
  judged: JudgedHook[];
  /** Summary of the last finished round, or null. */
  results: { stars: number; accuracy: number; tendency: string | null; meanMs: number | null; strays: number; hits: number; early: number; late: number; miss: number; arcade?: { score: number; bestCombo: number; previousBest: number; newBest: boolean }; unlocked?: string[]; completed?: string[]; next?: string | null } | null;
  /** Salto (arcade) live state, or null outside it. */
  salto: SaltoHook | null;
  /** Last calibration measured, or null. */
  calibration: { offsetMs: number; spreadMs: number; used: number; matched: number; ok: boolean } | null;
  /** Audio chain diagnostics of the running input (null with a fake input). */
  audio: { lagMs: number; baseLatencyMs: number; outputLatencyMs: number; captureStart: number | null } | null;
  /** Telar and Portero (strings) live state, or null outside them. */
  telar: TelarHook | null;
  portero: PorteroHook | null;
  /** Luciérnagas (learn) and Ninja (arcade) live state, or null outside them. */
  fireflies: FirefliesHook | null;
  ninja: NinjaHook | null;
  /** Escalada (learn) and Torre (arcade) live state, or null outside them. */
  climb: ClimbHook | null;
  tower: TowerHook | null;
  /** Forja (learn) and Hechicero (arcade) live state, or null outside them. */
  forge: ForgeHook | null;
  wizard: WizardHook | null;
  /** Cartógrafo (learn) and Código (arcade) live state, or null outside them. */
  cartografo: CartografoHook | null;
  codigo: CodigoHook | null;
  /** Compás (learn) and Concierto (arcade) live state, or null outside them. */
  compas: CompasHook | null;
  concierto: ConciertoHook | null;
  /** Diana (learn) and Cohete (arcade) live state, or null outside them. */
  diana: DianaHook | null;
  cohete: CoheteHook | null;
  /** Eco (learn) and Contraseña (arcade) live state, or null outside them. */
  eco: EcoHook | null;
  contrasena: ContrasenaHook | null;
  /** Course screen / hub, flow, placement and profile access (see the interfaces above). */
  course: CourseHook | null;
  card: CardHook | null;
  flow: FlowHook | null;
  placement: PlacementHook | null;
  progress: ProgressHook | null;
  /** Song library and song player (fase 10). */
  songs: SongsHook | null;
  song: SongHook | null;
}

declare global {
  interface Window {
    __metalforge: MetalforgeHooks;
  }
}

export const hooks: MetalforgeHooks = {
  heard: [],
  scene: '',
  instrument: null,
  selected: null,
  backgroundEffects: true,
  useFakeInput: false,
  courseOpen: false,
  fake: null,
  judged: [],
  results: null,
  salto: null,
  calibration: null,
  audio: null,
  telar: null,
  portero: null,
  fireflies: null,
  ninja: null,
  climb: null,
  tower: null,
  forge: null,
  wizard: null,
  cartografo: null,
  codigo: null,
  compas: null,
  concierto: null,
  diana: null,
  cohete: null,
  eco: null,
  contrasena: null,
  course: null,
  card: null,
  flow: null,
  placement: null,
  progress: null,
  songs: null,
  song: null,
};

export function installHooks(): void {
  window.__metalforge = hooks;
}
