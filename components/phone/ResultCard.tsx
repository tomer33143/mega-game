'use client';

import { ltr } from '@/lib/ltr';
import React, { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { PublicEveningState, PublicPlayer } from '@/lib/protocol';
import { WIN_TIER_LABEL, winTier } from '@/lib/evening/fx';
import { nextAbove, type NightMove } from '@/lib/evening/night';
import { vibrate } from '@/lib/sound';
import styles from './ResultCard.module.css';
import { GameIcon } from '@/components/games/GameIcon';

type Result = NonNullable<PublicEveningState['result']>;

const chips = (n: number) => Math.round(n).toLocaleString('he-IL');
const signed = (n: number) => (n > 0 ? ltr(`+${chips(n)}`) : n < 0 ? ltr(`−${chips(-n)}`) : '0');

/** BIG / MEGA / EPIC with a vibration that grows with it. */
const TIER_BUZZ = {
  big: [40, 60, 40],
  mega: [60, 50, 60, 50, 120],
  epic: [80, 40, 80, 40, 80, 40, 300],
} as const;

const MEDAL = ['🥇', '🥈', '🥉'];

function useCountUp(target: number, ms = 1300): number {
  const [v, setV] = useState(0);
  const raf = useRef<number | null>(null);
  useEffect(() => {
    const start = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      setV(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [target, ms]);
  return v;
}

/**
 * The phone's results screen (stage 4.5): my place, a big rolling amount, what it
 * came from, and the table of this game with my row lit.
 */
export function ResultCard({
  result,
  me,
  players,
  wallet,
  wallets,
  move,
}: {
  result: Result;
  me: PublicPlayer;
  players: PublicPlayer[];
  wallet: number;
  wallets: Record<string, number>;
  /** My place in the evening, and how far this game moved it. */
  move?: NightMove;
}) {
  const isPrize = result.mode === 'prize';
  const isHouse = result.mode === 'house';
  const played = isPrize || me.id in result.bets;
  const net = result.net[me.id] ?? 0;
  const amount = isPrize ? (result.payouts[me.id] ?? 0) : net;
  const shown = useCountUp(Math.abs(amount));
  const tier = !result.refunded && played ? winTier(net) : null;
  useEffect(() => {
    if (tier) vibrate([...TIER_BUZZ[tier]]);
  }, [tier, result.gameNumber]);

  const order = result.ranking.flat();
  const place = (() => {
    let n = 1;
    for (const g of result.ranking) {
      if (g.includes(me.id)) return n;
      n += g.length;
    }
    return null;
  })();
  const sign = amount > 0 ? 'up' : amount < 0 ? 'down' : 'even';
  const byId = new Map(players.map((p) => [p.id, p]));
  const next = nextAbove(wallets, me.id);

  if (result.refunded)
    return (
      <div className={styles.card} data-sign="even">
        <span className={styles.icon}>↩️</span>
        <p className={styles.title}>המשחק בוטל</p>
        <p className={styles.sub}>{result.pure ? 'הכניסה הוחזרה' : 'ההימור הוחזר'} לארנק</p>
      </div>
    );

  const sub = !played
    ? isHouse
      ? 'לא הימרת הפעם'
      : result.pure
        ? 'צפית מהצד הפעם'
        : 'לא הימרת על הקופה'
    : isPrize
      ? `צברת ${chips(result.scores?.[me.id] ?? 0)} נקודות`
      : isHouse
        ? `הימרת ${chips(result.bets[me.id])} נגד הבית, חזרו ${chips(result.payouts[me.id])}`
        : result.pure
          ? `נכנסת עם ${chips(result.bets[me.id])}, יצאת עם ${chips(result.payouts[me.id])}`
          : `הימרת ${chips(result.bets[me.id])}, קיבלת ${chips(result.payouts[me.id])}`;

  const bonus = result.bonuses?.[me.id];
  const crown =
    result.potWinnerId === me.id
      ? isPrize
        ? 'הכי הרבה נקודות!'
        : isHouse
          ? 'שובר/ת את הקופה של הבית!'
          : result.pure
            ? 'הרווח הכי גדול בשולחן!'
            : 'זכית בקופה!'
      : null;

  return (
    <div className={styles.card} data-sign={played ? sign : 'even'} data-tier={tier ?? undefined}>
      {played && sign === 'up' && (
        <div className={styles.burst} aria-hidden>
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} style={{ ['--a' as string]: `${i * 25.7}deg` }} />
          ))}
        </div>
      )}
      <div className={styles.top}>
        <span className={styles.game}>
          <GameIcon id={result.game.id} />
        </span>
        {played && place !== null && order.length > 1 && (
          <span className={styles.place}>
            {MEDAL[place - 1] ?? '🎖️'} מקום {place} מתוך {order.length}
          </span>
        )}
      </div>

      {tier && (
        <p className={styles.tier} data-tier={tier} dir="ltr">
          {WIN_TIER_LABEL[tier]}!
        </p>
      )}

      {played ? (
        <p className={styles.amount} dir="ltr">
          {amount > 0 ? '+' : amount < 0 ? '−' : ''}
          {chips(shown)}
          <span className={styles.coin}>🪙</span>
        </p>
      ) : (
        <span className={styles.icon}>👀</span>
      )}
      <p className={styles.sub}>{played && isPrize && amount === 0 ? 'הפעם בלי פרס' : sub}</p>
      {crown && <p className={styles.crown}>👑 {crown}</p>}
      {bonus && (
        <p className={styles.sub}>
          {[
            bonus.moment ? `✨ בונוס רגע ${ltr(`+${chips(bonus.moment)}`)}` : '',
            bonus.joker ? `🃏 ג׳וקר ${ltr(`+${chips(bonus.joker)}`)}` : '',
            bonus.bounty ? `🎯 פרס על המוביל/ה ${ltr(`+${chips(bonus.bounty)}`)}` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}

      <div className={styles.walletPill}>
        👛 בארנק: <b>{chips(wallet)}</b>
        {move && players.length > 1 && (
          <>
            {' · '}מקום <b>{move.place}</b> בערב
            {!!move.up && (
              <i data-sign={move.up > 0 ? 'up' : 'down'}>
                {move.up > 0 ? '▲' : '▼'}
                {Math.abs(move.up)}
              </i>
            )}
          </>
        )}
      </div>
      {next && byId.has(next.id) && (
        <p className={styles.next}>
          🎯 עוד {chips(next.chips)} ועוברים את {byId.get(next.id)!.name}
        </p>
      )}

      {order.length > 1 && (
        <ol className={styles.board}>
          {order.slice(0, 5).map((id, i) => {
            const p = byId.get(id);
            const n = isPrize ? (result.payouts[id] ?? 0) : (result.net[id] ?? 0);
            return (
              <li key={id} data-me={id === me.id ? '' : undefined}>
                <span className={styles.rank}>{i + 1}</span>
                <span className={styles.who}>
                  <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
                  <span>{p?.name ?? '?'}</span>
                </span>
                <span
                  className={styles.net}
                  data-sign={n > 0 ? 'up' : n < 0 ? 'down' : undefined}
                  dir="ltr"
                >
                  {isPrize ? ltr(`+${chips(n)}`) : signed(n)}
                </span>
              </li>
            );
          })}
          {place !== null && place > 5 && (
            <li data-me="">
              <span className={styles.rank}>{place}</span>
              <span className={styles.who}>
                <Avatar value={me.avatar} color={me.color} />
                <span>{me.name}</span>
              </span>
              <span className={styles.net} dir="ltr">
                {signed(net)}
              </span>
            </li>
          )}
        </ol>
      )}
    </div>
  );
}
