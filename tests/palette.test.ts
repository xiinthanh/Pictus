import { describe, expect, it } from 'vitest';
import { contrastOutline, OUTLINE_DARK, OUTLINE_LIGHT } from '../src/lib/core/palette';

describe('contrastOutline', () => {
  it('is dark over a white block', () => {
    expect(contrastOutline(0xffffff)).toBe(OUTLINE_DARK);
  });

  it('is dark over a light grey block', () => {
    expect(contrastOutline(0xf5f5f5)).toBe(OUTLINE_DARK);
  });

  it('is dark over a bright yellow block', () => {
    expect(contrastOutline(0xfdd835)).toBe(OUTLINE_DARK);
  });

  it('is light over a black block', () => {
    expect(contrastOutline(0x000000)).toBe(OUTLINE_LIGHT);
  });

  it('is light over the dark viewport background', () => {
    expect(contrastOutline(0x1b1d22)).toBe(OUTLINE_LIGHT);
  });

  it('is light over a deep blue block', () => {
    expect(contrastOutline(0x3949ab)).toBe(OUTLINE_LIGHT);
  });

  it('ignores bits above 0xRRGGBB', () => {
    expect(contrastOutline(0xff000000)).toBe(OUTLINE_LIGHT);
  });
});
