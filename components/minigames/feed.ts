import type { RtInput } from '@/lib/minigames/core';
import type { HostLinkInfo } from '@/lib/minigames/net/rtc';

/**
 * Stage 11: the TV's live feed of the running mini game. The host advances the world
 * 30 times a second without going through React (no re-render, no broadcast, no
 * backup per tick); every new world is pushed here, and the arena's canvas reads the
 * last two frames on each animation frame and draws in between (60 fps over 30 ticks).
 */

export interface Frame<V = unknown> {
  /** The game's public view (with the world). */
  view: V;
  /** Host time of the world (its last fixed step). */
  at: number;
}

let prev: Frame | null = null;
let cur: Frame | null = null;
let lastGame: unknown = null;
let links: ReadonlyMap<string, HostLinkInfo> = new Map();

export function pushFrame(game: unknown, view: unknown, at: number) {
  if (game === lastGame) return;
  lastGame = game;
  if (cur && at < cur.at) prev = null;
  else prev = cur;
  cur = { view, at };
}

export function resetFeed() {
  prev = cur = null;
  inputs = {};
  lastGame = null;
}

export function frames<V>(): { prev: Frame<V> | null; cur: Frame<V> | null } {
  return { prev: prev as Frame<V> | null, cur: cur as Frame<V> | null };
}

/**
 * The newest input of every phone, the moment it arrives. The race draws each car from the
 * last step on with it, so a thumb is on the screen in the next frame and not after the
 * next step and a frame of interpolation.
 */
let inputs: Readonly<Record<string, RtInput>> = {};
export function setLiveInputs(all: Readonly<Record<string, RtInput>>) {
  inputs = all;
}
export const liveInputs = () => inputs;

export function setLinkInfo(map: ReadonlyMap<string, HostLinkInfo>) {
  links = map;
}

export const linkInfo = (): ReadonlyMap<string, HostLinkInfo> => links;
