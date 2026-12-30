import { useEffect, useState } from 'react';

/** What the owner of this phone chose about the gamepad. Kept on the phone. */
export interface PhonePrefs {
  /** The joystick on the right and the buttons on the left. */
  lefty: boolean;
  /** Bigger buttons in the live games. */
  big: boolean;
}

const KEY = 'mega_game_phone_prefs_v1';
const listeners = new Set<(p: PhonePrefs) => void>();
let current: PhonePrefs | null = null;

export function getPhonePrefs(): PhonePrefs {
  if (current) return current;
  let saved: Partial<PhonePrefs> | null = null;
  try {
    saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<PhonePrefs> | null;
  } catch {
    /* private mode */
  }
  return (current = { lefty: saved?.lefty === true, big: saved?.big === true });
}

export function setPhonePrefs(change: Partial<PhonePrefs>): void {
  current = { ...getPhonePrefs(), ...change };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l(current!));
}

export function usePhonePrefs(): PhonePrefs {
  const [p, set] = useState<PhonePrefs>({ lefty: false, big: false });
  useEffect(() => {
    set(getPhonePrefs());
    listeners.add(set);
    return () => void listeners.delete(set);
  }, []);
  return p;
}
