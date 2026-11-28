/** Sprites of the songs cabinet (fase 10): the icon on its screen, a record with a note-shaped label. 8x8; `x` takes the cabinet's accent. */
import type { SpriteDef } from './pixels';

export const SONGS_SPRITES: Record<string, SpriteDef> = {
  'icon-songs': {
    frames: [['..xxxx..', '.x....x.', 'x..ff..x', 'x.f..f.x', 'x.f..f.x', 'x..ff..x', '.x....x.', '..xxxx..']],
    legend: { x: 'cyan', f: 'foam' },
  },
};
