import React from 'react';
import styles from './Card.module.css';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  glow?: 'none' | 'cyan' | 'pink';
  compact?: boolean;
}

export function Card({
  glow = 'none',
  compact = false,
  className = '',
  children,
  ...rest
}: CardProps) {
  const classes = [
    styles.card,
    glow === 'cyan' ? styles.glowCyan : '',
    glow === 'pink' ? styles.glowPink : '',
    compact ? styles.compact : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} {...rest}>
      {children}
    </div>
  );
}
