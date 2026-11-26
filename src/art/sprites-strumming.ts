/**
 * Sprites of Compás and Concierto (skill "strumming"). Same rules as sprites.ts: characters map to palette KEY NAMES.
 * Original designs: a spiky-haired rocker with a guitar (and a long-necked bass version), a crowd fan drawn in foam so the scene
 * can tint each one, an amplifier, a kick drum and the cabinet icon (a plectrum). Stages and lights are drawn by code.
 */
import type { SpriteDef } from './pixels';

const ROCKER_LEGEND = { o: 'abyss', h: 'magenta', a: 'amber', j: 'violet', c: 'cyan', d: 'dim', f: 'foam', w: 'water' } as const;
const BASS_LEGEND = { o: 'abyss', h: 'lime', a: 'amber', j: 'blue', c: 'magenta', d: 'dim', f: 'foam', w: 'water' } as const;

/** `arm` 0 = strumming hand high, 1 = low. The neck points right. `long` = the bass's longer neck. */
const rocker = (arm: 0 | 1, long: boolean): string[] => {
  const neck = long ? 'dddd' : 'dd..';
  const rows = [
    '....h.hh.hh.....',
    '...hhhhhhhhh....',
    '...hhaaaaahh....',
    '...haoaaaoah....',
    '....aaaaaaa.....',
    '.....aaaaa......',
    '...jjjjjjjjj....',
    '..jjjjjjjjjjj...',
    arm === 0 ? '.ajjjjccccc.dddd'.slice(0, 12) + neck : '..jjjjccccc.' + neck,
    arm === 0 ? '.ajjjcccccccdd..' : '..ajjcccccccdd..',
    arm === 0 ? '..jjjccccccc.d..' : '..jjjccccccc.d..',
    arm === 0 ? '...jjjjccccc....' : '..ajjjjccccc....',
    '...jjjj.jjjj....',
    '...jjjj.jjjj....',
    '...ffff.ffff....',
    '...oooo.oooo....',
  ];
  return rows.map((r) => (r + '................').slice(0, 16));
};

const FAN_A = ['..ffff..', '..ffff..', '..ffff..', '.ffffff.', 'ffffffff', 'ffffffff', 'ffffffff', 'ffffffff'];
const FAN_B = ['f......f', 'f.ffff.f', 'f.ffff.f', 'ffffffff', '.ffffff.', '.ffffff.', 'ffffffff', 'ffffffff'];

const AMP = [
  'oooooooooooooooo',
  'owwwwwwwwwwwwwwo',
  'owaawfwwwwwwwwwo',
  'owwwwwwwwwwwwwwo',
  'owdddddddddddddo',
  'owdwdwdwdwdwdwdo',
  'owdddddddddddddo',
  'owdwdwdwdwdwdwdo',
  'owdddddddddddddo',
  'owdwdwdwdwdwdwdo',
  'owdddddddddddddo',
  'owdwdwdwdwdwdwdo',
  'owdddddddddddddo',
  'owwwwwwwwwwwwwwo',
  'oooooooooooooooo',
  '.oo..........oo.',
];

const kick = (pulse: boolean): string[] => {
  const r = pulse ? 7 : 6;
  const rows: string[] = [];
  for (let y = 0; y < 16; y++) {
    let row = '';
    for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      row += d > r + 1 ? '.' : d > r ? 'o' : d > r - 1.5 ? 'f' : d > 1.5 ? (d > 3.5 ? 'w' : 'm') : 'm';
    }
    rows.push(row);
  }
  return rows;
};

export const STRUMMING_SPRITES: Record<string, SpriteDef> = {
  'rocker-guitar': { frames: [rocker(0, false), rocker(1, false)], legend: ROCKER_LEGEND, fps: 4 },
  'rocker-bass': { frames: [rocker(0, true), rocker(1, true)], legend: BASS_LEGEND, fps: 4 },
  fan: { frames: [FAN_A, FAN_B], legend: { f: 'foam' }, fps: 3 },
  amp: { frames: [AMP], legend: { o: 'abyss', w: 'deep', a: 'amber', f: 'lime', d: 'abyss' } },
  'drum-kick': { frames: [kick(false), kick(true)], legend: { o: 'abyss', f: 'foam', w: 'deep', m: 'magenta' }, fps: 6 },
  // Cabinet icon: a plectrum (`x` takes the cabinet's accent colour).
  'icon-strum': {
    frames: [['xxxxxxxx', 'xfxxxxxx', 'xxxxxxxx', '.xxxxxx.', '.xxxxxx.', '..xxxx..', '...xx...', '...xx...']],
    legend: { x: 'cyan', f: 'foam' },
  },
};
