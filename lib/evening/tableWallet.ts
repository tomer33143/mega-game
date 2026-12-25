import {
  TABLE_WALLET_MIN,
  TABLE_WALLET_SHARE,
  TABLE_WIN_FACTOR,
  TABLE_WIN_MAX,
} from '@/lib/economy/config';

/**
 * Stage 20: nobody takes their whole wallet into a casino game. Everyone sits down with a
 * table wallet: that is the most they can lose, and the win of the whole game is capped too.
 * The chips stay in the real wallet (lib/economy moves them); this only keeps count of what
 * may still be bet and won.
 */
export interface TableWallet {
  /** What they sat down with. */
  start: number;
  /** Chips of the table wallet not on the table right now, wins included. */
  left: number;
  /** The most they can win in this game. */
  cap: number;
}
export type TableWallets = Record<string, TableWallet>;

export function openTableWallet(wallet: number): TableWallet {
  const start = Math.min(
    wallet,
    Math.max(TABLE_WALLET_MIN, Math.floor(wallet * TABLE_WALLET_SHARE)),
  );
  return { start, left: start, cap: Math.min(start * TABLE_WIN_FACTOR, TABLE_WIN_MAX) };
}

export function openTableWallets(
  ids: ReadonlyArray<string>,
  wallets: Readonly<Record<string, number>>,
): TableWallets {
  return Object.fromEntries(ids.map((id) => [id, openTableWallet(wallets[id] ?? 0)]));
}

/** How much the house may still pay them, their own stakes included. */
export const winRoom = (t: TableWallet) => t.start + t.cap - t.left;
/** Reached the cap: they watch until the game ends. */
export const isCapped = (t: TableWallet) => t.start > 0 && winRoom(t) <= 0;
/** What they may bet now. */
export const canStake = (t: TableWallet) => (isCapped(t) ? 0 : t.left);

const map = (tables: TableWallets | undefined, f: (t: TableWallet) => number) =>
  tables && Object.fromEntries(Object.entries(tables).map(([id, t]) => [id, f(t)]));

/** What a house game sees as `wallets` and `winRoom`. */
export const stakeWallets = (tables: TableWallets | undefined) => map(tables, canStake);
export const winRooms = (tables: TableWallets | undefined) => map(tables, winRoom);

export function moveTable(tables: TableWallets, id: string, delta: number): TableWallets {
  const t = tables[id];
  return t ? { ...tables, [id]: { ...t, left: t.left + delta } } : tables;
}
