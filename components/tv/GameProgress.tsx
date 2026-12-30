import styles from './GameProgress.module.css';

/** How far a board game has come: a thin bar that fills from the right. */
export function GameProgress({ done, of }: { done: number; of: number }) {
  if (of <= 0) return null;
  const part = Math.max(0, Math.min(1, done / of));
  return (
    <div className={styles.bar} role="progressbar" aria-valuenow={Math.round(part * 100)}>
      <i style={{ transform: `scaleX(${part})` }} />
    </div>
  );
}
