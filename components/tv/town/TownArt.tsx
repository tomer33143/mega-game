'use client';

import React, { useEffect, useState } from 'react';
import type { TownScene } from '@/lib/protocol/town';
import { drawScene, TownView } from './scene';
import styles from './TownStage.module.css';

/** Stage 19: the town on a rules card. A night, or a whole morning (with a rescue) in a loop. */
export function TownArt({ scene }: { scene?: TownScene }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    const step = setInterval(() => setT((x) => (x + 0.05) % 8), 50);
    return () => clearInterval(step);
  }, []);
  return (
    <div className={styles.art}>
      <TownView day={scene ? 1 : 0} t={t}>
        {scene &&
          drawScene(scene, t, true, (size) => (
            <text textAnchor="middle" dominantBaseline="central" fontSize={size * 0.9}>
              🦊
            </text>
          ))}
      </TownView>
    </div>
  );
}
