/** A countdown people read at a glance: "45" under a minute and a half, "4:26" above it. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return s < 90 ? String(s) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
