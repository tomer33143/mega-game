import styles from './Logo.module.css';

/** The flat logo (the happy TV): bars, tabs and small places. Decorative next to the name. */
export function LogoMark() {
  return (
    <img className={styles.mark} src="/icon.svg" alt="" aria-hidden width={200} height={200} />
  );
}

/** The 3D logo, where the name itself is drawn: big, festive places. Sized by `className`. */
export function Logo3D({ className }: { className?: string }) {
  return (
    <img
      className={`${styles.full} ${className ?? ''}`}
      src="/brand/logo-3d.webp"
      alt="מגה גיים"
      width={1000}
      height={991}
      draggable={false}
    />
  );
}
