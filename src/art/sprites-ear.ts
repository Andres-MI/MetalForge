/**
 * Sprites of Eco and Contraseña (the "ear" skill). Same rules as sprites.ts: characters map to palette KEY NAMES.
 * Original designs: a little echo jellyfish that repeats what it hears (Eco), a horned stone guardian that "beeps"
 * its melody with its mouth open (Contraseña), the door it keeps (closed and open) and a note icon for the cabinet.
 * Characters 16x16, the door 24x32, the icon 8x8. Merged into SPRITES at the end of sprites.ts.
 */
import type { Frame, SpriteDef } from './pixels';

/** Mirrors the left half of every row to make a symmetrical face or body. */
const sym = (half: string[]): Frame => half.map((h) => h + [...h].reverse().join(''));

const ECHO = { o: 'abyss', c: 'cyan', b: 'blue', f: 'foam', m: 'magenta' } as const;
const GUARD = { o: 'abyss', s: 'dim', t: 'water', e: 'amber', f: 'foam', m: 'magenta' } as const;
const DOOR = { o: 'abyss', d: 'dim', w: 'water', p: 'deep', b: 'blue', a: 'amber', f: 'foam', c: 'cyan' } as const;

const ECHO_BODY = ['........', '.....ooo', '...oocbc', '..occccc', '.occcfcc', '.occfcbc', '.occccbb', '.obfffbb', '.obfoobb', '.obccbbb', '..obbbbb'];

/** Door of 24x32: arch with a stone frame; closed = leaf with panels, bands and a keyhole; open = dark with light on the floor. */
function door(open: boolean): Frame {
  const W = 24;
  const H = 32;
  const cut = [6, 4, 3, 2, 1, 1];
  const rows: string[] = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) {
      const dx = Math.min(x, W - 1 - x);
      const c = y < cut.length ? cut[y] : 0;
      if (dx < c) {
        row += '.';
        continue;
      }
      // Distance to the edge of the shape (the arch cuts the top corners).
      const edge = Math.min(dx - c, y < cut.length ? y : 99, H - 1 - y);
      if (edge === 0) row += 'o';
      else if (edge <= 2) row += 'd';
      else if (edge === 3) row += 'o';
      else if (open) {
        // Dark inside with a cone of light that widens downwards and a bright floor.
        const cx = Math.abs(x - 11.5);
        row += y >= 27 && cx <= 8 ? 'c' : cx <= (y - 6) * 0.11 ? 'b' : cx <= (y - 6) * 0.22 ? 'w' : y >= 27 ? 'w' : 'p';
      } else if (x === 11 || x === 12) row += 'o';
      else if (y === 10 || y === 22) row += 'b';
      else if (y === 11 || y === 23) row += 'p';
      else if (y >= 14 && y <= 19 && dx >= 10) row += y === 16 || y === 17 ? (dx === 11 ? 'a' : 'o') : 'a';
      else if (y >= 5 && y <= 9 && dx >= 5 && dx <= 9) row += 'p';
      else if (y >= 25 && y <= 28 && dx >= 5 && dx <= 9) row += 'p';
      else row += 'w';
    }
    rows.push(row);
  }
  return rows;
}

export const EAR_SPRITES: Record<string, SpriteDef> = {
  // Eco: the echo jellyfish; its tentacles sway between the two frames.
  'echo-orb': {
    frames: [
      sym([...ECHO_BODY, '..m.m.m.', '..m.m.m.', '...m.m.m', '..m.m.m.', '........']),
      sym([...ECHO_BODY, '...m.m.m', '..m.m.m.', '..m.m.m.', '...m.m.m', '........']),
    ],
    legend: ECHO,
    fps: 3,
  },
  // Contraseña: the guardian of a door. Frame 0 keeps its mouth shut (listening), frame 1 opens it (it is "beeping" its melody).
  guardian: {
    frames: [
      sym(['........', '.oo.....', '.osooooo', '.ossssss', 'osssssss', 'ossfesss', 'osseesss', 'osssssss', 'ossssstt', '.osssmmm', '..osssss', '..ostsss', '..osssss', '..ottttt', '...ooooo', '........']),
      sym(['........', '.oo.....', '.osooooo', '.ossssss', 'osssssss', 'ossfesss', 'osseesss', 'osssssss', 'ossssstt', '.ossfmmm', '..osmmmm', '..ossmmm', '..osssss', '..ottttt', '...ooooo', '........']),
    ],
    legend: GUARD,
    fps: 4,
  },
  'door-closed': { frames: [door(false)], legend: DOOR },
  'door-open': { frames: [door(true)], legend: DOOR },
  // Cabinet screen icon: an eighth note (`x` takes the cabinet's accent colour).
  'icon-ear': {
    frames: [['...xxxx.', '...xfxx.', '...x..x.', '...x....', '...x....', '.xxx....', 'xxxx....', '.xx.....']],
    legend: { x: 'cyan', f: 'foam' },
  },
};
