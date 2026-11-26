/**
 * Sprites of Cartógrafo and Código (skill "fretboard"). Same rules as sprites.ts: characters map to palette KEY NAMES.
 * `glitch` is drawn in foam (and abyss) so the scene can tint it with the colour of the string it asks for; `core` is the
 * machine the glitches fall on. The cabinet icon is a neck with a few discovered cells. Original designs.
 */
import type { SpriteDef } from './pixels';

export const FRETBOARD_SPRITES: Record<string, SpriteDef> = {
  glitch: {
    frames: [
      [
        '..f..........f..',
        '...f........f...',
        '...oooooooooo...',
        '..offffffffffo..',
        '.offffffffffffo.',
        '.offooffffooffo.',
        '.offooffffooffo.',
        '.offffffffffffo.',
        '.offfoooooofffo.',
        '..offffffffffo..',
        '..ooffffffffoo..',
        '...oddddddddo...',
        '..od.od..do.do..',
        '.od..od..do..do.',
        '.o....o..o....o.',
        '................',
      ],
      [
        '..f..........f..',
        '...f........f...',
        '...oooooooooo...',
        '..offffffffffo..',
        '.offffffffffffo.',
        '.offooffffooffo.',
        '.offooffffooffo.',
        '.offffffffffffo.',
        '.offfoooooofffo.',
        '..offffffffffo..',
        '..ooffffffffoo..',
        '...oddddddddo...',
        '...od.od.do.do..',
        '..od..od.do..do.',
        '..o....o.o....o.',
        '................',
      ],
    ],
    legend: { o: 'abyss', f: 'foam', d: 'dim' },
    fps: 3,
  },
  core: {
    frames: [
      [
        '................',
        '..oooooooooooo..',
        '..owwwwwwwwwwo..',
        '..owccwwwwddwo..',
        '..owwwwwwwwwwo..',
        '..oooooooooooo..',
        '..owwwwwwwwwwo..',
        '..owccwwwwddwo..',
        '..owwwwwwwwwwo..',
        '..oooooooooooo..',
        '..owwwwwwwwwwo..',
        '..owllwwwwddwo..',
        '..owwwwwwwwwwo..',
        '..oooooooooooo..',
        '.oddddddddddddo.',
        '.oooooooooooooo.',
      ],
      [
        '................',
        '..oooooooooooo..',
        '..owwwwwwwwwwo..',
        '..owllwwwwddwo..',
        '..owwwwwwwwwwo..',
        '..oooooooooooo..',
        '..owwwwwwwwwwo..',
        '..owllwwwwddwo..',
        '..owwwwwwwwwwo..',
        '..oooooooooooo..',
        '..owwwwwwwwwwo..',
        '..owccwwwwddwo..',
        '..owwwwwwwwwwo..',
        '..oooooooooooo..',
        '.oddddddddddddo.',
        '.oooooooooooooo.',
      ],
    ],
    legend: { o: 'abyss', w: 'water', d: 'dim', c: 'cyan', l: 'lime' },
    fps: 2,
  },
  // Cabinet screen icon: `x` takes the cabinet's accent colour.
  'icon-fretboard': {
    frames: [['xxxxxxxx', 'x..x...x', 'xxxxxxxx', 'x.fx...x', 'xxxxxxxx', 'x..x.f.x', 'xxxxxxxx', '........']],
    legend: { x: 'cyan', f: 'foam' },
  },
};
