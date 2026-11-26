import { describe, expect, it } from 'vitest';
import { scrollTop, windowLabel } from '../src/engine/listWindow';

describe('ventana de listas largas (Turbo, curso)', () => {
  it('no se mueve mientras el cursor esté a la vista y nunca pasa de los límites', () => {
    expect(scrollTop(0, 0, 9, 6)).toBe(0);
    expect(scrollTop(0, 5, 9, 6)).toBe(0);
    expect(scrollTop(2, 4, 9, 6)).toBe(2);
    expect(scrollTop(0, 3, 4, 6)).toBe(0); // everything fits
  });

  it('baja lo justo para ver el cursor y sube cuando el cursor pasa por encima', () => {
    expect(scrollTop(0, 6, 9, 6)).toBe(1);
    expect(scrollTop(0, 8, 9, 6)).toBe(3);
    expect(scrollTop(3, 2, 9, 6)).toBe(2);
    expect(scrollTop(3, 0, 9, 6)).toBe(0);
  });

  it('al dar la vuelta de la última fila a la primera (y al revés) la ventana sigue al cursor', () => {
    let top = 0;
    for (const i of [1, 2, 3, 4, 5, 6, 7, 8, 0, 8]) {
      top = scrollTop(top, i, 9, 6);
      expect(i).toBeGreaterThanOrEqual(top);
      expect(i).toBeLessThan(top + 6);
    }
  });

  it('el rótulo dice dónde está y solo pone flecha hacia donde hay más', () => {
    expect(windowLabel(0, 4, 6)).toBe('');
    expect(windowLabel(0, 9, 6)).toBe('1-6/9 ↓');
    expect(windowLabel(1, 9, 6)).toBe('↑ 2-7/9 ↓');
    expect(windowLabel(3, 9, 6)).toBe('↑ 4-9/9');
  });
});
