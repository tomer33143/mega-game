'use client';

import React, { useEffect, useState } from 'react';
import type { PublicTriviaMedia } from '@/lib/protocol';
import {
  flagUrl,
  IsraelData,
  loadIsrael,
  loadShapes,
  projectIsrael,
  ShapesData,
} from './mediaData';
import styles from './TriviaMedia.module.css';

/**
 * The picture of a trivia question (stage 4.5): a waving flag, a country
 * silhouette that flies to its place on a world map on the reveal, or the
 * outline of Israel with a blinking dot. `big` is the TV; small is the phone.
 */
export function TriviaMedia({
  media,
  revealed,
  big,
  color = '#1de9b6',
}: {
  media: PublicTriviaMedia;
  revealed: boolean;
  big?: boolean;
  color?: string;
}) {
  const style = { ['--mc' as string]: color } as React.CSSProperties;
  if (media.kind === 'flag')
    return (
      <div className={styles.wrap} data-big={big ? '' : undefined} style={style}>
        <WavingFlag code={media.code} animate={!!big} />
      </div>
    );
  if (media.kind === 'shape')
    return (
      <div className={styles.wrap} data-big={big ? '' : undefined} style={style}>
        <CountryShape code={media.code} revealed={revealed} big={!!big} />
      </div>
    );
  return (
    <div className={styles.wrap} data-big={big ? '' : undefined} style={style}>
      <IsraelMap lat={media.lat} lng={media.lng} />
    </div>
  );
}

const STRIPS = 24;

/** A flag waving in the wind: vertical strips of the same image, each on its own phase. */
function WavingFlag({ code, animate }: { code: string; animate: boolean }) {
  const url = flagUrl(code);
  if (!animate)
    // eslint-disable-next-line @next/next/no-img-element -- a local SVG file
    return <img className={styles.flatFlag} src={url} alt="" draggable={false} />;
  return (
    <div className={styles.flagPole}>
      <span className={styles.pole} />
      <div className={styles.flag}>
        {Array.from({ length: STRIPS }, (_, i) => (
          <span
            key={i}
            className={styles.strip}
            style={{
              backgroundImage: `url(${url})`,
              backgroundPosition: `${(i / (STRIPS - 1)) * 100}% 50%`,
              backgroundSize: `${STRIPS * 100}% 100%`,
              animationDelay: `${-i * 0.09}s`,
              // The cloth moves more away from the pole.
              ['--amp' as string]: `${2 + (i / STRIPS) * 9}px`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

function useData<T>(load: () => Promise<T>): T | null {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    let alive = true;
    load()
      .then((d) => alive && setData(d))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [load]);
  return data;
}

/** A glowing silhouette in the middle; on the reveal it shrinks onto its place on the world map. */
function CountryShape({ code, revealed, big }: { code: string; revealed: boolean; big: boolean }) {
  const data = useData<ShapesData>(loadShapes);
  const shape = data?.shapes[code];
  if (!data || !shape) return <div className={styles.loading}>🌍</div>;
  const { w, h } = data.world;
  const center = 110; // size of the silhouette before the reveal (map units)
  const onMap = Math.max(7, shape.span * 1.1);
  const size = revealed && big ? onMap : center;
  const x = revealed && big ? shape.x - size / 2 : (w - size) / 2;
  const y = revealed && big ? shape.y - size / 2 : (h - size) / 2;
  return (
    <svg className={styles.shapeSvg} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      {big && (
        <path className={styles.world} d={data.world.d} data-revealed={revealed ? '' : undefined} />
      )}
      <g
        className={styles.shapeG}
        style={{ transform: `translate(${x}px, ${y}px) scale(${size / 100})` }}
        data-revealed={revealed ? '' : undefined}
      >
        <path className={styles.shape} d={shape.d} />
      </g>
      {revealed && big && (
        <circle className={styles.ping} cx={shape.x} cy={shape.y} r={Math.max(4, onMap / 2)} />
      )}
    </svg>
  );
}

/** Israel's outline with a blinking dot on the question's place. */
function IsraelMap({ lat, lng }: { lat: number; lng: number }) {
  const data = useData<IsraelData>(loadIsrael);
  if (!data) return <div className={styles.loading}>🗺️</div>;
  const [x, y] = projectIsrael(data, lng, lat);
  // The dot is sized by the map, so it reads on a TV and on a phone alike.
  const r = data.box[3] * 0.022;
  return (
    <svg className={styles.israel} viewBox={data.box.join(' ')} aria-hidden>
      <defs>
        <linearGradient id="isr-sea" x1="0" x2="1">
          <stop offset="0" stopColor="#0b3d91" />
          <stop offset="1" stopColor="#1e5bd8" />
        </linearGradient>
      </defs>
      <path className={styles.land} d={data.d} />
      <circle className={styles.dotRing} cx={x} cy={y} r={r * 2} />
      <circle
        className={styles.dotRing}
        cx={x}
        cy={y}
        r={r * 2}
        style={{ animationDelay: '0.7s' }}
      />
      <circle className={styles.dot} cx={x} cy={y} r={r} />
    </svg>
  );
}
