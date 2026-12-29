'use client';

import { inkOf } from '@/lib/avatar';
import { useEffect, useRef, useState } from 'react';
import type { PublicMiniState, PublicPlayer, PublicPongWorld } from '@/lib/protocol';
import { PONG_LIVES } from '@/lib/economy/config';
import { RADIUS } from '@/lib/games/pong/engine';
import { Avatar } from '@/components/avatar';
import { FinalTable, winnerTitle } from '../FinalTable';
import { PONG_VIEW, tagPlace } from './drawPong';
import styles from './Pong.module.css';

/** Stage 18: React over the pong table: names and hearts round it, the final's title, the end. */

/** Everyone's name and hearts just outside their lane (they slide along when it moves). */
export function PongTags({
  world,
  byId,
}: {
  world: PublicPongWorld;
  byId: Map<string, PublicPlayer>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current!;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const s = Math.min(size.h / 2 / PONG_VIEW, size.w / 2 / (RADIUS + 6));
  return (
    <div
      ref={ref}
      className={styles.tags}
      data-many={world.layout.ring.length > 8 ? '' : undefined}
    >
      {size.h > 0 &&
        world.players.map((p) => {
          const at = tagPlace(world, p.id);
          const who = byId.get(p.id);
          if (!at || !who || p.place !== null) return null;
          const far = Math.hypot(at[0], at[1]);
          return (
            <div
              key={p.id}
              className={styles.tag}
              data-wall={p.wall ? '' : undefined}
              style={{
                ['--c' as string]: who.color,
                transform: `translate(${size.w / 2 + at[0] * s}px, ${
                  size.h / 2 + at[1] * s
                }px) translate(${-50 + (at[0] / far) * 50}%, ${-50 + (at[1] / far) * 50}%)`,
              }}
            >
              <span className={styles.face}>
                <Avatar value={who.avatar} color={who.color} />
              </span>
              <b dir="auto">{who.name}</b>
              <span className={styles.hearts}>
                {p.wall ? (
                  <>🧱 מנותק/ת</>
                ) : (
                  Array.from({ length: PONG_LIVES }, (_, i) => (
                    <i key={i} data-on={i < p.lives ? '' : undefined}>
                      ♥
                    </i>
                  ))
                )}
              </span>
            </div>
          );
        })}
    </div>
  );
}

/** Whoever is out, best place first, at the side of the table. */
export function PongOut({
  world,
  byId,
}: {
  world: PublicPongWorld;
  byId: Map<string, PublicPlayer>;
}) {
  const out = world.players
    .filter((p) => p.place !== null && p.place > 1)
    .sort((a, b) => a.place! - b.place!);
  if (!out.length) return null;
  return (
    <ol className={styles.out}>
      {out.map((p) => {
        const who = byId.get(p.id);
        return (
          <li key={p.id} style={{ ['--c' as string]: who?.color ?? '#999' }}>
            <b>{p.place}</b>
            <span className={styles.face}>
              {who && <Avatar value={who.avatar} color={who.color} />}
            </span>
            <span>{who?.name}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function PongBanner({
  world,
  byId,
  now,
}: {
  world: PublicPongWorld;
  byId: Map<string, PublicPlayer>;
  now: number;
}) {
  if (world.moment === 'final') {
    const left = Math.max(1, Math.ceil((world.momentUntil - now) / 1000));
    return (
      <div className={styles.banner}>
        <b>🏆 גמר!</b>
        <span>
          {world.layout.ring.map((id, i) => (
            <i key={id} style={{ color: inkOf(byId.get(id)?.color) }}>
              {i > 0 && <em> נגד </em>}
              {byId.get(id)?.name}
            </i>
          ))}
        </span>
        <strong key={left}>{left}</strong>
      </div>
    );
  }
  if (world.moment === 'morph') {
    const gone = world.before?.ring.filter((id) => !world.layout.ring.includes(id)) ?? [];
    return (
      <div className={styles.banner} key={world.momentAt}>
        <span>
          💥{' '}
          {gone.map((id, i) => (
            <i key={id} style={{ color: inkOf(byId.get(id)?.color) }}>
              {i > 0 && ', '}
              {byId.get(id)?.name}
            </i>
          ))}{' '}
          {gone.length > 1 ? 'בחוץ!' : 'יצא/ה!'}
        </span>
      </div>
    );
  }
  return null;
}

export function PongFinal({
  board,
  byId,
}: {
  board: PublicMiniState['board'];
  byId: Map<string, PublicPlayer>;
}) {
  const rows = board.map((r) => ({
    id: r.id,
    place: r.deaths,
    total: `+${r.score}`,
    note: r.deaths === 1 && r.now > 0 ? '♥'.repeat(r.now) : null,
  }));
  return <FinalTable title={winnerTitle(rows, byId)} rows={rows} byId={byId} />;
}

/**
 * The two buttons, exactly as they lie on the phone: clockwise on the left, the other way on
 * the right; between two players (`square`) down on the left, up on the right. In the middle
 * of the waiting screen, and then (`sides`) beside the arena for the countdown and the first
 * seconds, and again when the final begins.
 */
export function PongHow({ sides = false, square }: { sides?: boolean; square: boolean }) {
  return (
    <div className={styles.how} data-sides={sides ? '' : undefined} dir="ltr">
      {(['cw', 'ccw'] as const).map((way) => (
        <div key={way} className={styles.howBtn} data-way={way}>
          <svg viewBox="0 0 100 100" aria-hidden>
            {square ? (
              <g className={styles.howPush} data-up={way === 'ccw' ? '' : undefined}>
                <path d={way === 'cw' ? 'M50 16 V62' : 'M50 84 V38'} />
                <path
                  className={styles.howHead}
                  d={way === 'cw' ? 'M26 58 H74 L50 88 Z' : 'M26 42 H74 L50 12 Z'}
                />
              </g>
            ) : (
              <g className={styles.howSpin}>
                <path d="M50 14 A36 36 0 1 1 18.8 32" />
                <path className={styles.howHead} d="M27.3 17.3 L30.9 39 L6.7 25 Z" />
              </g>
            )}
          </svg>
          <b dir="rtl">
            {square
              ? way === 'cw'
                ? 'למטה'
                : 'למעלה'
              : way === 'cw'
                ? 'עם כיוון השעון'
                : 'נגד כיוון השעון'}
          </b>
          <small dir="rtl">{way === 'cw' ? 'הכפתור השמאלי' : 'הכפתור הימני'}</small>
        </div>
      ))}
    </div>
  );
}
