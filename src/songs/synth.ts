/**
 * The band: alphaTab's synthesizer (AlphaSynth, TinySoundFont) renders the file's own tracks to audio, OFFLINE, and the game plays that
 * buffer at an exact time of the AudioContext. Why not the live player: it opens its own AudioContext and runs on its own clock, and the
 * game needs the music to start on the beat 0 of the `GameClock` (the context of the microphone), the same moment the metronome uses, so
 * the calibrated latency applies to it as it does to the clicks. Rendering ahead gives sample-exact sync, a speed change that keeps the
 * pitch (the MIDI tempo is scaled, nothing is resampled) and track muting with no live mixer.
 *
 * Alongside `read.ts` this is the only module that imports alphaTab: scenes load it with `import()` when a song is opened.
 * The SoundFont is alphaTab's own `sonivox.sf2` (copied out of the npm package by Vite, served from this site; no CDN).
 */
import * as alphaTab from '@coderline/alphatab';
import soundFontUrl from '@coderline/alphatab/soundfont/sonivox.sf2?url';
import type { LoadedSong } from './read';

export interface BackingOptions {
  /** Playback bars of the range: from (inclusive), to (exclusive). */
  fromBar: number;
  toBar: number;
  /** 0.25..1.5: the MIDI tempo is multiplied by this. */
  speed: number;
  /** Track indices (of the score) whose channels stay silent: the track the player plays. */
  mute: number[];
  /** Output sample rate (the context's). */
  sampleRate: number;
  /** Called with 0..1 while rendering. */
  onProgress?: (done: number) => void;
}

export interface Backing {
  /** Interleaved stereo samples. */
  samples: Float32Array;
  sampleRate: number;
  seconds: number;
  /** Largest absolute sample: 0 means the render came out silent. */
  peak: number;
  /** Midi channels that were silenced. */
  mutedChannels: number[];
}

/** An output that plays nothing: the exporter only needs the synthesizer. */
class NullOutput implements alphaTab.synth.ISynthOutput {
  constructor(readonly sampleRate: number) {}
  private emitter() {
    return { on() {}, off() {} };
  }
  readonly ready = this.emitter() as never;
  readonly samplesPlayed = this.emitter() as never;
  readonly sampleRequest = this.emitter() as never;
  open() {}
  play() {}
  destroy() {}
  pause() {}
  addSamples() {}
  resetSamples() {}
  activate() {}
  async enumerateOutputDevices() {
    return [];
  }
  async setOutputDevice() {}
  async getOutputDevice() {
    return null;
  }
}

let soundFont: Promise<Uint8Array> | null = null;

/** The SoundFont bytes (one download per page, kept). */
export function loadSoundFont(): Promise<Uint8Array> {
  soundFont ??= fetch(soundFontUrl).then(async (r) => {
    if (!r.ok) throw new Error(`SoundFont ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  });
  soundFont.catch(() => (soundFont = null));
  return soundFont;
}

const MIN_CHUNK_MS = 500;

/**
 * Renders the range of the song at the given speed. `sf2` = the SoundFont bytes (`loadSoundFont()`; tests pass the file from the package).
 * Yields to the event loop between chunks so the scene can draw the progress.
 */
export async function renderBacking(song: LoadedSong, sf2: Uint8Array, o: BackingOptions): Promise<Backing> {
  const { score, data } = song;
  const midi = new alphaTab.midi.MidiFile();
  const settings = new alphaTab.Settings();
  const generator = new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(midi));
  generator.generate();
  // A slower (or faster) song keeps its pitch: the tempo events are scaled and the synthesizer does the rest.
  for (const e of midi.events) {
    if (e instanceof alphaTab.midi.TempoChangeEvent) e.microSecondsPerQuarterNote = Math.round(e.microSecondsPerQuarterNote / o.speed);
  }
  // TinySoundFont returns infinite samples below 44.1 kHz (found while testing): never render lower, the context resamples on playback.
  const sampleRate = Math.max(44100, o.sampleRate);
  const exportOptions = new alphaTab.synth.AudioExportOptions();
  exportOptions.sampleRate = sampleRate;
  exportOptions.soundFonts = [sf2];
  exportOptions.masterVolume = 1;
  exportOptions.metronomeVolume = 0;
  exportOptions.useSyncPoints = false;
  const range = new alphaTab.synth.PlaybackRange();
  range.startTick = data.bars[o.fromBar].startTick + data.tickShift;
  range.endTick = data.bars[o.toBar - 1].endTick + data.tickShift;
  exportOptions.playbackRange = range;
  const mutedChannels = new Set<number>();
  for (const t of o.mute) {
    const info = score.tracks[t]?.playbackInfo;
    if (!info) continue;
    for (const ch of [info.primaryChannel, info.secondaryChannel]) {
      mutedChannels.add(ch);
      exportOptions.trackVolume.set(ch, 0);
    }
  }
  const synth = new alphaTab.synth.AlphaSynth(new NullOutput(sampleRate), 100);
  const exporter = synth.exportAudio(exportOptions, midi, [], generator.transpositionPitches);
  const chunks: Float32Array[] = [];
  let length = 0;
  let peak = 0;
  for (;;) {
    const chunk = exporter.render(MIN_CHUNK_MS);
    if (!chunk) break;
    chunks.push(chunk.samples);
    length += chunk.samples.length;
    for (let i = 0; i < chunk.samples.length; i++) {
      const a = Math.abs(chunk.samples[i]);
      if (a > peak) peak = a;
    }
    o.onProgress?.(chunk.endTime > 0 ? Math.min(1, chunk.currentTime / chunk.endTime) : 0);
    await new Promise((r) => setTimeout(r, 0));
  }
  synth.destroy();
  const samples = new Float32Array(length);
  let at = 0;
  for (const c of chunks) {
    samples.set(c, at);
    at += c.length;
  }
  return { samples, sampleRate, seconds: length / 2 / sampleRate, peak, mutedChannels: [...mutedChannels] };
}

/** An AudioBuffer from the interleaved samples (stereo). */
export function toAudioBuffer(context: BaseAudioContext, b: Backing): AudioBuffer {
  const frames = b.samples.length / 2;
  const buf = context.createBuffer(2, frames, b.sampleRate);
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  for (let i = 0; i < frames; i++) {
    l[i] = b.samples[i * 2];
    r[i] = b.samples[i * 2 + 1];
  }
  return buf;
}

/**
 * Plays the band: starts at the context time `when` (the `beat0Time` of the session), at `volume` 0..1.5. Returns the function that stops it.
 * `when` already past (the page was slow) starts inside the buffer so the music still lines up with the clock.
 */
export function playBacking(context: AudioContext, buffer: AudioBuffer, when: number, volume: number): () => void {
  const src = context.createBufferSource();
  src.buffer = buffer;
  const gain = context.createGain();
  gain.gain.value = volume;
  src.connect(gain).connect(context.destination);
  const now = context.currentTime;
  if (when >= now) src.start(when);
  else if (now - when < buffer.duration) src.start(now, now - when);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    try {
      src.stop();
    } catch {
      /* it never started */
    }
    src.disconnect();
    gain.disconnect();
  };
}
