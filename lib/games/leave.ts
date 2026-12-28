/**
 * "💤 להוציא מהמשחק הזה": small pieces the games share when a player is taken out in the
 * middle (`GameModule.leave`). From that moment the game must never wait for them, count
 * them or show them.
 */
export function without<T>(map: Record<string, T>, id: string): Record<string, T> {
  if (!(id in map)) return map;
  const { [id]: _gone, ...rest } = map;
  return rest;
}

export const drop = (ids: ReadonlyArray<string>, id: string): string[] =>
  ids.filter((x) => x !== id);
