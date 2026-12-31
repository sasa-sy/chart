import { describe, expect, it } from 'vitest';
import { badgeTextColor } from '../src/chart/drawingStyle';

describe('badgeTextColor', () => {
  it('keeps white text on deep colours', () => {
    for (const c of ['#f23645', '#089981', '#2962ff', '#2f80ed', '#9c27b0', '#e91e63', '#787b86', '#000000']) expect(badgeTextColor(c)).toBe('#ffffff');
  });

  it('switches to dark text on light colours', () => {
    for (const c of ['#ffffff', '#ffeb3b', '#ff9800', '#4caf50', '#00bcd4', '#FFEB3B']) expect(badgeTextColor(c)).toBe('#131722');
  });
});
