import { describe, expect, it } from 'vitest';
import { clockText } from './clock';

describe('clockText', () => {
  it('stays in seconds while they are easy to read, then turns to minutes', () => {
    expect([0, 9, 89, 90, 146, 266, 624].map(clockText)).toEqual([
      '0',
      '9',
      '89',
      '1:30',
      '2:26',
      '4:26',
      '10:24',
    ]);
    expect(clockText(-3)).toBe('0');
  });
});
