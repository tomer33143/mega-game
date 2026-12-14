import { describe, expect, it } from 'vitest';
import { createRoomState } from '@/lib/host';
import {
  BACKUP_TTL_MS,
  clearHostRoomBackup,
  clearPlayerSession,
  loadHostRoomBackup,
  loadPlayerSession,
  saveHostRoomBackup,
  savePlayerSession,
} from './index';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('Storage backup & player session (M2.4 / M4.2)', () => {
  it('persists and restores host room within 12h TTL', () => {
    const storage = createMemoryStorage();
    const room = createRoomState('AB23CD');
    const t0 = 1_000_000;

    saveHostRoomBackup(room, t0, storage);
    const loaded = loadHostRoomBackup(t0 + 10_000, storage);
    expect(loaded?.room.code).toBe('AB23CD');

    // Expired after 12 hours
    const expired = loadHostRoomBackup(t0 + BACKUP_TTL_MS + 1, storage);
    expect(expired).toBeNull();

    saveHostRoomBackup(room, t0, storage);
    clearHostRoomBackup(storage);
    expect(loadHostRoomBackup(t0, storage)).toBeNull();
  });

  it('persists and filters player session by room code', () => {
    const storage = createMemoryStorage();
    const t0 = 2_000_000;

    savePlayerSession(
      {
        code: 'ab23cd',
        name: 'דני',
        playerId: 'p_123',
        secret: 'sec_abc',
      },
      t0,
      storage,
    );

    expect(loadPlayerSession('AB23CD', t0 + 1000, storage)?.playerId).toBe('p_123');
    expect(loadPlayerSession('ZZ99XX', t0 + 1000, storage)).toBeNull();

    clearPlayerSession(storage);
    expect(loadPlayerSession(undefined, t0 + 1000, storage)).toBeNull();
  });
});
