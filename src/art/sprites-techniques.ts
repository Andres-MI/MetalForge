/**
 * Sprites of Diana and Cohete (skill "techniques"). Same rules as sprites.ts: characters map to palette KEY NAMES.
 * Original designs: a small round-nosed rocket seen from the side with a flame that flickers, a target made of rings
 * (the "diana"), a cave rock tile and a spark.
 */
import type { Frame, SpriteDef } from './pixels';

/** A 16x16 disc of concentric rings: `rings` are [radius, character] pairs; a pixel takes the character of the narrowest ring that holds it. */
function disc(rings: [number, string][]): Frame {
  const rows: string[] = [];
  for (let y = 0; y < 16; y++) {
    let row = '';
    for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      const ring = [...rings].sort((a, b) => a[0] - b[0]).find(([r]) => d <= r);
      row += ring ? ring[1] : '.';
    }
    rows.push(row);
  }
  return rows;
}

export const TECHNIQUES_SPRITES: Record<string, SpriteDef> = {
  // 16x16, nose to the right; `a` flame, `y` flame core (two frames), `c` canopy, `m` fins, `o` outline, `w` body.
  rocket: {
    frames: [
      [
        '................',
        '................',
        '................',
        '................',
        '......mm........',
        '.....mmoooooo...',
        '..a..mowwwwwwoo.',
        '.aay.owwwccwwwwo',
        '.aay.owwwccwwwwo',
        '..a..mowwwwwwoo.',
        '.....mmoooooo...',
        '......mm........',
        '................',
        '................',
        '................',
        '................',
      ],
      [
        '................',
        '................',
        '................',
        '................',
        '......mm........',
        '.....mmoooooo...',
        '...a.mowwwwwwoo.',
        '..ay.owwwccwwwwo',
        '..ay.owwwccwwwwo',
        '...a.mowwwwwwoo.',
        '.....mmoooooo...',
        '......mm........',
        '................',
        '................',
        '................',
        '................',
      ],
    ],
    legend: { a: 'amber', y: 'foam', c: 'cyan', m: 'magenta', o: 'deep', w: 'foam' },
    fps: 8,
  },
  // 16x16 target: magenta, foam, cyan and an amber centre; the second frame pulses the centre.
  target: {
    frames: [
      disc([[7.6, 'm'], [6.2, 'f'], [4.8, 'c'], [3.2, 'f'], [1.8, 'a']]),
      disc([[7.6, 'm'], [6.2, 'f'], [4.8, 'c'], [3.2, 'a'], [1.8, 'f']]),
    ],
    legend: { m: 'magenta', f: 'foam', c: 'cyan', a: 'amber' },
    fps: 2,
  },
  // 8x8 rock of the cave wall and a spark of the rocket.
  'cave-rock': {
    frames: [['dddddddd', 'dwdddddd', 'dddddwdd', 'dddddddd', 'ddwddddd', 'dddddddd', 'ddddddwd', 'dddddddd']],
    legend: { d: 'deep', w: 'water' },
  },
  spark: {
    frames: [['...f....', '...f....', '.ffaff..', '...f....', '...f....', '........', '........', '........']],
    legend: { f: 'foam', a: 'amber' },
  },
  // Cabinet screen icon: `x` takes the cabinet's accent colour.
  'icon-rocket': {
    frames: [['...xx...', '..xxxx..', '..xffx..', '..xxxx..', '.xxxxxx.', '.xx..xx.', '..f..f..', '........']],
    legend: { x: 'cyan', f: 'foam' },
  },
};
