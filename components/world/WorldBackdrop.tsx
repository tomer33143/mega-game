'use client';

import React, { useEffect, useRef, useState } from 'react';
import { LAYERS, paintFlat, paintLayer, type LayerId, type WorldId } from './paint';
import styles from './WorldBackdrop.module.css';

/** One depth of a world: painted once, then only moved by the compositor (CSS transform). */
function Layer({ world, layer, scale }: { world: WorldId; layer: LayerId; scale: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // One layer per task, so changing worlds never blocks a frame for long.
    const t = setTimeout(
      () => {
        const c = ref.current;
        if (!c) return;
        const img = paintLayer(world, layer, scale);
        c.width = img.width;
        c.height = img.height;
        c.getContext('2d')?.drawImage(img, 0, 0);
        setReady(true);
      },
      20 + LAYERS.indexOf(layer) * 40,
    );
    return () => clearTimeout(t);
  }, [world, layer, scale]);
  return (
    <canvas
      ref={ref}
      className={styles.layer}
      data-layer={layer}
      data-ready={ready ? '' : undefined}
    />
  );
}

/**
 * The place the evening happens in, behind the whole TV: four painted depths that slide
 * against each other (2.5D), with floating light and a soft shade in the middle so the
 * game on top stays readable. `calm` darkens it (text-heavy screens); `still` stops every
 * movement (realtime games need the GPU).
 */
export function WorldBackdrop({
  world,
  calm = false,
  still = false,
  low = false,
}: {
  world: WorldId;
  calm?: boolean;
  still?: boolean;
  low?: boolean;
}) {
  // The last two worlds: the new one fades in over the old one.
  const [stack, setStack] = useState<WorldId[]>([world]);
  useEffect(() => {
    setStack((s) => (s[s.length - 1] === world ? s : [s[s.length - 1], world]));
    const t = setTimeout(() => setStack([world]), 1800);
    return () => clearTimeout(t);
  }, [world]);
  return (
    <div
      className={styles.root}
      data-still={still || low ? '' : undefined}
      data-calm={calm ? '' : undefined}
      aria-hidden
    >
      {stack.map((w) => (
        <div key={w} className={styles.world} data-world={w}>
          {LAYERS.map((l) => (
            <Layer key={l} world={w} layer={l} scale={low ? 0.6 : 1} />
          ))}
          {w === 'noir' && !low && <i className={styles.rain} />}
        </div>
      ))}
      {!low && !still && (
        <div className={styles.motes} data-world={world}>
          {Array.from({ length: 18 }, (_, i) => (
            <i
              key={i}
              style={{
                left: `${(i * 61 + 7) % 100}%`,
                animationDelay: `${-((i * 1.9) % 14)}s`,
                animationDuration: `${11 + ((i * 3) % 7)}s`,
                scale: `${0.5 + ((i * 7) % 5) / 4}`,
              }}
            />
          ))}
        </div>
      )}
      <div className={styles.shade} />
    </div>
  );
}

const thumbs = new Map<string, string>();
/** A small flat picture of a world as a CSS `url(...)` (cached), or null until painted. */
export function useWorldPicture(world: WorldId, scale = 0.35, front = false): string | null {
  const key = `${world}:${scale}:${front}`;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      if (!thumbs.has(key)) {
        try {
          const layers: LayerId[] = front ? LAYERS : ['far', 'mid', 'near'];
          thumbs.set(key, `url("${paintFlat(world, scale, layers)}")`);
        } catch {
          return;
        }
      }
      setUrl(thumbs.get(key) ?? null);
    }, 0);
    return () => clearTimeout(t);
  }, [key, world, scale, front]);
  return url;
}
