'use client';

import React, { useEffect, useRef } from 'react';
import { Avatar } from '@/components/avatar';
import { CardArt, CARD_LOOK } from '@/components/scratch/CardArt';
import { TileFace } from '@/components/scratch/TileFace';
import { useHostClock } from '@/components/ui/useHostClock';
import { inkOf } from '@/lib/avatar';
import { SCRATCH_WARN_SECONDS } from '@/lib/economy/config';
import { SCRATCH_CARDS } from '@/lib/games/scratch/cards';
import { ltr } from '@/lib/ltr';
import type { PublicPlayer, PublicScratchState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import styles from './Scratch.module.css';

const fmt = (n: number) => n.toLocaleString('he-IL');
const signed = (n: number) => ltr(n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : '0');
const COLS = 3;
/** A result floats over its card this long, and a big win takes the middle of the screen. */
const POP_MS = 3600;
const BIG_MS = 4600;
const isBig = (w: { prize: number; price: number }) => w.prize >= w.price * 4;

/**
 * כרטיסי גירוד on the TV: a wall of six cards. Everyone's face stands on the card their
 * arrows chose and walks between them; at the side is everyone's own line, with what they
 * have scratched so far and what each card paid.
 */
export function ScratchStage({
  view,
  players,
  pausedAt,
}: {
  view: PublicScratchState;
  players: PublicPlayer[];
  pausedAt?: number | null;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const hostNow = useHostClock(view.now, !pausedAt, 200);
  const now = pausedAt ?? hostNow;
  useEffect(() => {
    tableMusic.setFlavor('casino');
    tableMusic.setMood('lounge');
    return () => tableMusic.stop();
  }, []);

  const last = view.wins[view.wins.length - 1];
  const heard = useRef(last?.no ?? 0);
  useEffect(() => {
    if (!last || last.no === heard.current) return;
    heard.current = last.no;
    if (isBig(last)) soundManager.effect('jackpot');
    else if (last.prize >= last.price) soundManager.effect('coins');
    else if (last.prize > 0) soundManager.effect('pop');
    else soundManager.effect('whoosh');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.no]);

  const here = view.players.filter((p) => !p.done);
  const pops = view.wins.filter((w) => now - w.at < POP_MS);
  const big = [...view.wins].reverse().find((w) => isBig(w) && now - w.at < BIG_MS);
  const closing = view.stage === 'closing';
  const left = Math.max(0, Math.ceil((view.closesAt - now) / 1000));
  const sold = view.players.reduce((n, p) => n + p.cards, 0);

  return (
    <div className={styles.stage}>
      <div className={styles.shop}>
        <div className={styles.wall}>
          {SCRATCH_CARDS.map((c, i) => (
            <article
              key={c.id}
              className={styles.poster}
              data-on={here.some((p) => p.at === i) ? '' : undefined}
              style={{
                ['--a' as string]: CARD_LOOK[c.id].a,
                ['--b' as string]: CARD_LOOK[c.id].b,
              }}
            >
              <div className={styles.art}>
                <CardArt card={c.id} />
              </div>
              <b className={styles.price}>{fmt(c.price)} 🪙</b>
              <h3>{c.name}</h3>
              <p>{c.how}</p>
              <strong>
                פרס ראשון <i>{fmt(c.top)}</i>
              </strong>
            </article>
          ))}
          {here.map((p) => {
            const same = here.filter((x) => x.at === p.at);
            const k = same.findIndex((x) => x.id === p.id);
            const step = Math.min(24, 84 / same.length);
            const who = byId.get(p.id);
            return (
              <div
                key={p.id}
                className={styles.pointer}
                data-busy={p.ticket && p.ticket.prize === null ? '' : undefined}
                data-many={same.length > 4 ? '' : undefined}
                style={{
                  transform: `translate(${-(p.at % COLS) * 100}%, ${Math.floor(p.at / COLS) * 100}%) translateX(${((same.length - 1) / 2 - k) * step}%)`,
                }}
              >
                <span>
                  <Avatar value={who?.avatar} color={who?.color} />
                  {same.length <= 3 && <b dir="auto">{who?.name ?? '?'}</b>}
                </span>
              </div>
            );
          })}
          {pops.map((w) => {
            const i = SCRATCH_CARDS.findIndex((c) => c.id === w.card);
            const same = pops.filter((x) => x.card === w.card);
            const k = same.findIndex((x) => x.no === w.no);
            const who = byId.get(w.id);
            return (
              <div
                key={w.no}
                className={styles.popCell}
                style={{
                  transform: `translate(${-(i % COLS) * 100}%, ${Math.floor(i / COLS) * 100}%)`,
                }}
              >
                <span
                  className={styles.pop}
                  data-none={w.prize === 0 ? '' : undefined}
                  style={{ top: `${8 + k * 25}%` }}
                >
                  <Avatar value={who?.avatar} color={who?.color} />
                  {w.prize > 0 ? <>זכה/תה ב-{fmt(w.prize)}</> : 'לא הפעם'}
                </span>
              </div>
            );
          })}
        </div>
        {big && (
          <div className={styles.big} key={big.no}>
            <Avatar value={byId.get(big.id)?.avatar} color={byId.get(big.id)?.color} />
            <h2 style={{ color: inkOf(byId.get(big.id)?.color ?? '#fff') }} dir="auto">
              {byId.get(big.id)?.name ?? '?'}
            </h2>
            <b>{signed(big.prize)}</b>
            <span>
              מכרטיס &quot;{SCRATCH_CARDS.find((c) => c.id === big.card)?.name}&quot; של{' '}
              {fmt(big.price)}
            </span>
          </div>
        )}
      </div>

      <aside className={styles.side}>
        <h2>
          {closing
            ? 'החנות נסגרת'
            : left <= SCRATCH_WARN_SECONDS
              ? `נסגרת עוד ${left} שניות`
              : 'חנות הגירוד'}
        </h2>
        <ol data-many={view.players.length > 8 ? '' : undefined}>
          {view.players.map((p) => {
            const who = byId.get(p.id);
            const t = p.ticket;
            const net = p.won - p.spent;
            const cards = p.cards - (t && t.prize === null ? 1 : 0);
            return (
              <li key={p.id} data-done={p.done ? '' : undefined}>
                <Avatar value={who?.avatar} color={who?.color} />
                <b dir="auto">{who?.name ?? '?'}</b>
                <em data-up={net > 0 ? '' : undefined} data-down={net < 0 ? '' : undefined}>
                  {p.cards > 0 ? signed(net) : ''}
                </em>
                {t ? (
                  <div className={styles.mini}>
                    {t.prize === null || now - (lastOf(view, t.no)?.at ?? 0) < POP_MS ? (
                      t.tiles.map((x, i) => (
                        <i key={i} data-open={x ? '' : undefined}>
                          {x && <TileFace tile={x} i={i} tiny />}
                        </i>
                      ))
                    ) : (
                      <span>{summary(cards)}</span>
                    )}
                  </div>
                ) : (
                  <div className={styles.mini}>
                    <span>
                      {p.done
                        ? `✓ סיים/ה, ${summary(cards)}`
                        : cards
                          ? `${summary(cards)}, בוחר/ת עוד`
                          : 'בוחר/ת כרטיס...'}
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <p>
          {sold
            ? sold === 1
              ? 'נמכר כרטיס אחד'
              : `נמכרו ${sold} כרטיסים`
            : 'ארבעה חיצים בטלפון, וכפתור קנייה אחד'}
        </p>
      </aside>
    </div>
  );
}

const lastOf = (view: PublicScratchState, no: number) => view.wins.find((w) => w.no === no);
const summary = (n: number) => (n === 0 ? 'בלי כרטיסים' : n === 1 ? 'כרטיס אחד' : `${n} כרטיסים`);
