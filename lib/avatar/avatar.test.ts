import { describe, expect, it } from 'vitest';
import {
  ALL_EMOJI_AVATARS,
  characterToAvatar,
  colorDistance,
  colorHue,
  hueToNeon,
  isColorTaken,
  isValidAvatar,
  isValidPlayerColor,
  MIN_COLOR_DISTANCE,
  nearestFreeColor,
  parseCharacter,
  randomCharacter,
} from './index';

describe('avatars', () => {
  it('has many unique emoji avatars', () => {
    expect(ALL_EMOJI_AVATARS.length).toBeGreaterThanOrEqual(140);
    expect(new Set(ALL_EMOJI_AVATARS).size).toBe(ALL_EMOJI_AVATARS.length);
  });

  it('accepts catalog emojis and built characters only', () => {
    expect(isValidAvatar('🦊')).toBe(true);
    expect(isValidAvatar('c:0-7-3-5')).toBe(true);
    expect(isValidAvatar('c:8-0-0-0')).toBe(false);
    expect(isValidAvatar('<script>')).toBe(false);
    expect(isValidAvatar(42)).toBe(false);
  });

  it('round-trips characters', () => {
    for (let i = 0; i < 50; i++) {
      const c = randomCharacter();
      expect(parseCharacter(characterToAvatar(c))).toEqual(c);
    }
  });
});

describe('neon colors', () => {
  it('validates hex colors', () => {
    expect(isValidPlayerColor('#00F0FF')).toBe(true);
    expect(isValidPlayerColor('red')).toBe(false);
    expect(isValidPlayerColor('#12345')).toBe(false);
  });

  it('every hue makes a valid color with about the same hue', () => {
    for (let h = 0; h < 360; h += 15) {
      const c = hueToNeon(h);
      expect(isValidPlayerColor(c)).toBe(true);
      const diff = Math.abs(((colorHue(c) - h + 540) % 360) - 180);
      expect(diff).toBeLessThan(3);
    }
  });

  it('nudges a color that is too close to a taken one', () => {
    const taken = ['#FF2E93'];
    expect(isColorTaken('#FF3094', taken)).toBe(true);
    const free = nearestFreeColor('#FF3094', taken)!;
    expect(colorDistance(free, taken[0])).toBeGreaterThanOrEqual(MIN_COLOR_DISTANCE);
    expect(nearestFreeColor('#00F0FF', taken)).toBe('#00F0FF');
  });
});
