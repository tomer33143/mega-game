/** The 4 multiple-choice answers look the same on the TV and the phone. */
export const MC_STYLES: ReadonlyArray<{ color: string; shape: string; name: string }> = [
  { color: '#ff2e88', shape: '♥', name: 'ורוד' },
  { color: '#00c8e8', shape: '★', name: 'תכלת' },
  { color: '#f5a400', shape: '⬢', name: 'כתום' },
  { color: '#9d5cff', shape: '◆', name: 'סגול' },
];

export const TF_STYLES = {
  true: { color: '#22c55e', label: 'נכון', shape: '✓' },
  false: { color: '#ef4444', label: 'לא נכון', shape: '✗' },
} as const;

export const LEVEL_NAMES: Record<1 | 2 | 3, string> = { 1: 'קלה', 2: 'בינונית', 3: 'קשה' };
/** Studio colour by level: blue → purple → red. */
export const LEVEL_COLORS: Record<1 | 2 | 3, string> = { 1: '#3b82f6', 2: '#a855f7', 3: '#ef4444' };

export const fmtNum = (n: number) => n.toLocaleString('he-IL');
