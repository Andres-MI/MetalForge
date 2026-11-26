/// <reference lib="webworker" />
/** Web Worker: runs the Detector off the main thread. Blocks come straight from the AudioWorklet. */
import type { DetectorEvent, DetectorOptions } from '../detection/detector';
import { BlockProcessor } from './blocks';

export type WorkerIn =
  | { type: 'init'; options: DetectorOptions; port: MessagePort }
  | { type: 'expected'; midis: number[] }
  | { type: 'chord'; required: number[]; contradicting: number[] }
  | { type: 'tracking'; on: boolean };
export type WorkerOut = { type: 'events'; events: DetectorEvent[]; upTo: number };

const scope = self as unknown as DedicatedWorkerGlobalScope;

let proc: BlockProcessor | null = null;
let pendingExpected: number[] = [];
let pendingChord: { required: number[]; contradicting: number[] } = { required: [], contradicting: [] };
let pendingTracking = false;

scope.onmessage = (ev: MessageEvent<WorkerIn>) => {
  const msg = ev.data;
  if (msg.type === 'expected') {
    pendingExpected = msg.midis;
    proc?.setExpected(msg.midis);
    return;
  }
  if (msg.type === 'chord') {
    pendingChord = { required: msg.required, contradicting: msg.contradicting };
    proc?.setChordCandidates(msg.required, msg.contradicting);
    return;
  }
  if (msg.type === 'tracking') {
    pendingTracking = msg.on;
    proc?.setTracking(msg.on);
    return;
  }
  if (msg.type !== 'init') return;
  const p = new BlockProcessor(msg.options);
  p.setExpected(pendingExpected);
  p.setChordCandidates(pendingChord.required, pendingChord.contradicting);
  p.setTracking(pendingTracking);
  proc = p;
  const port = msg.port;
  port.onmessage = (m: MessageEvent<{ samples: Float32Array; frame: number }>) => {
    const { events, upTo } = p.push(m.data.samples, m.data.frame);
    const out: WorkerOut = { type: 'events', events, upTo };
    scope.postMessage(out);
  };
};
