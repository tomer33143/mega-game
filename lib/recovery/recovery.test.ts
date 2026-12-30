import { describe, expect, it } from 'vitest';
import { RECOVERY } from '@/lib/economy/config';
import {
  askResume,
  CRASHES_KEY,
  isStaleBuild,
  loadCrashes,
  nextStep,
  noteCrash,
  wantedResume,
} from '.';

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  } as unknown as Storage;
}

describe('a page that broke', () => {
  it('goes on, then drops the game, then asks; and starts over after a quiet minute', () => {
    const s = memory();
    expect(nextStep(1000, s)).toBe('resume');
    expect(nextStep(5000, s)).toBe('skip');
    expect(nextStep(9000, s)).toBe('ask');
    expect(nextStep(9000 + RECOVERY.windowMs, s)).toBe('resume');
  });

  it('resumes without a question only right after', () => {
    const s = memory();
    expect(wantedResume(1000, s)).toBeNull();
    askResume('skip', 1000, s);
    expect(wantedResume(2000, s)).toBe('skip');
    expect(wantedResume(1001 + RECOVERY.resumeMs, s)).toBeNull();
  });

  it('remembers the last crashes, whatever was thrown, and survives broken storage', () => {
    const s = memory();
    for (let i = 0; i < 9; i++) noteCrash('/tv', new Error(`e${i}`), i, s);
    noteCrash('/tv', undefined, 10, s);
    expect(loadCrashes(s)).toHaveLength(RECOVERY.keep);
    expect(
      loadCrashes(s)
        .slice(-2)
        .map((c) => c.text),
    ).toEqual(['e8', 'undefined']);
    s.setItem(CRASHES_KEY, '{oops');
    expect(loadCrashes(s)).toEqual([]);
    expect(() => noteCrash('/tv', new Error('x'), 1, null)).not.toThrow();
  });

  it('knows a file of an old version', () => {
    expect(isStaleBuild(new Error('Loading chunk 12 failed.'))).toBe(true);
    expect(isStaleBuild(new Error('x is not a function'))).toBe(false);
  });
});
