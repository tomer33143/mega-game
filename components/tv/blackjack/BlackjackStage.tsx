'use client';

import { ltr } from '@/lib/ltr';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { RESULT_TEXT } from '@/components/phone/house/BlackjackPhone';
import { PublicBlackjackState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { BlackjackScene } from './BlackjackScene';
import { handTotal } from '@/lib/games/blackjack/rules';
import { BLACKJACK_DEALER_PAUSE_SECONDS } from '@/lib/economy/config';
import styles from './BlackjackStage.module.css';

/** The hole card's slow turn in BlackjackScene (ms, after the pause). */
const HOLE_FLIP_MS = 1600;

const fmt = (n: number) => n.toLocaleString('he-IL');

/**
 * Blackjack on the TV (stage 4): the 3D table with HTML labels on every seat
 * (name, bet, total, decision ring, result), the dealer's total, and the big
 * moments: a gold "BLACKJACK!", a red "BUST", and a celebrating table when the
 * dealer busts.
 */
export function BlackjackStage({
  view,
  players,
  lowQuality = false,
}: {
  view: PublicBlackjackState;
  players: PublicPlayer[];
  lowQuality?: boolean;
}) {
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const colors = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p.color])), [players]);
  const anchors = useRef(new Map<string, HTMLElement>());
  // One dealer look per session (50/50), like poker.
  const [female] = useState(() => Math.random() < 0.5);
  const seats = view.eligible;
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 200);
    return () => clearInterval(t);
  }, []);

  // Decision rings: anchored when each seat's decision changes.
  const decisions = useRef(new Map<string, { key: string; endsAt: number }>());
  for (const [id, seat] of Object.entries(view.seats)) {
    const k = `${view.hand}:${view.stage}:${seat.active}:${seat.hands.map((h) => h.cards.length).join()}`;
    const cur = decisions.current.get(id);
    if (seat.decisionMs === null) decisions.current.delete(id);
    else if (!cur || cur.key !== k)
      decisions.current.set(id, { key: k, endsAt: Date.now() + seat.decisionMs });
  }

  // Music and sounds.
  useEffect(() => {
    tableMusic.setFlavor('casino');
    tableMusic.setMood(view.stage === 'dealer' ? 'tension' : 'lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);
  const dealerCards = view.dealer.length;
  useEffect(() => {
    if (view.stage === 'dealer' && dealerCards > 2) soundManager.effect('heartbeat');
  }, [dealerCards, view.stage]);
  const dealerBust = view.stage === 'settle' && (view.dealerTotal ?? 0) > 21;
  // Until the hole card has turned on screen, the label shows only the up card.
  const [holeShownAt, setHoleShownAt] = useState<number | null>(null);
  // Stage 8: after a last-player bust the hole card arrives later; time from its arrival.
  const holeIn = view.stage === 'dealer' && !!view.dealer[1];
  useEffect(() => {
    if (!holeIn) {
      setHoleShownAt(null);
      return;
    }
    const wait = BLACKJACK_DEALER_PAUSE_SECONDS * 1000 + HOLE_FLIP_MS * 0.6;
    const t = setTimeout(() => setHoleShownAt(Date.now()), wait);
    return () => clearTimeout(t);
  }, [holeIn, view.hand]);
  const dealerShown =
    view.stage === 'dealer' && holeShownAt === null && view.dealer[0]
      ? handTotal([view.dealer[0]]).total
      : view.dealerTotal;
  useEffect(() => {
    if (view.stage !== 'settle') return;
    const won = Object.values(view.results).some((r) => r.returned > r.staked);
    if (dealerBust) soundManager.effect('jackpot');
    else if (won) soundManager.effect('win');
    else if (Object.keys(view.results).length) soundManager.effect('lose');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.stage, view.hand]);
  const naturals = Object.values(view.seats).filter((s) => s.hands.some((h) => h.natural)).length;
  useEffect(() => {
    if (naturals > 0) soundManager.effect('shimmer');
  }, [naturals]);
  const busts = Object.values(view.seats).reduce(
    (n, s) => n + s.hands.filter((h) => h.total > 21).length,
    0,
  );
  useEffect(() => {
    if (busts > 0) soundManager.effect('bust');
  }, [busts]);

  const bind = (id: string) => (el: HTMLElement | null) => {
    if (el) anchors.current.set(id, el);
    else anchors.current.delete(id);
  };

  const secs = view.remainingMs === null ? null : Math.ceil(view.remainingMs / 1000);
  /** "3 ניצחו את הדילר · 2 הפסידו". */
  const settled = () => {
    const all = Object.values(view.results);
    const won = all.filter((r) => r.returned > r.staked).length;
    const lost = all.filter((r) => r.returned < r.staked).length;
    if (!all.length) return 'חלוקת זכיות';
    if (!won) return lost ? '🎩 הדילר לקח/ה את היד' : '🤝 תיקו עם הדילר';
    if (!lost) return '🎉 כל השולחן ניצח!';
    return `🎉 ${won} ניצחו את הדילר · ${lost} הפסידו`;
  };
  const status =
    view.stage === 'betting'
      ? `🃏 מהמרים בטלפון${secs !== null ? ` · ${secs}` : ''}`
      : view.stage === 'dealing'
        ? 'מחלקים קלפים...'
        : view.stage === 'playing'
          ? 'כל אחד משחק את היד שלו: קלף, עומד, הכפל או פצל'
          : view.stage === 'dealer'
            ? 'תור הדילר...'
            : dealerBust
              ? '💥 הדילר נשרף! כולם מנצחים'
              : settled();

  return (
    <div
      className={styles.stage}
      data-party={dealerBust ? '' : undefined}
      data-crowd={seats.length > 7 ? '' : undefined}
    >
      <BlackjackScene
        view={view}
        seats={seats}
        colors={colors}
        female={female}
        lowQuality={lowQuality}
        anchors={anchors}
      />

      <div className={styles.topBar}>
        <span className={styles.handTag}>
          יד {view.hand}/{view.hands}
        </span>
        <span className={styles.status}>{status}</span>
        <span className={styles.shoe} title="קלפים שנשארו בנעל">
          🂠 {Math.round(view.shoeLeft * 100)}%
        </span>
      </div>

      {view.dealerTotal !== null && (
        <div className={styles.dealerLabel} ref={bind('__dealer')}>
          <span>{female ? 'מאיה' : 'רון'}</span>
          <b data-bust={(view.dealerTotal ?? 0) > 21 ? '' : undefined}>
            {view.dealerBlackjack && dealerShown === view.dealerTotal ? 'BJ' : dealerShown}
          </b>
        </div>
      )}

      {seats.map((id) => {
        const p = byId.get(id);
        const seat = view.seats[id];
        const bet = view.bets[id];
        const skipped = view.skipped.includes(id);
        const d = decisions.current.get(id);
        const left = d ? Math.max(0, d.endsAt - Date.now()) : null;
        const res = view.results[id];
        return (
          <div
            key={id}
            ref={bind(id)}
            className={styles.seat}
            style={{ ['--pc' as string]: p?.color ?? '#888' }}
            data-acting={left !== null ? '' : undefined}
          >
            <div className={styles.who}>
              <span className={styles.avatar}>
                <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
                {left !== null && (
                  <svg className={styles.ring} viewBox="0 0 40 40">
                    <circle
                      cx="20"
                      cy="20"
                      r="18"
                      pathLength={1}
                      strokeDasharray={`${left / (view.decisionSeconds * 1000)} 1`}
                      style={{
                        stroke: `hsl(${(120 * left) / (view.decisionSeconds * 1000)}, 90%, 55%)`,
                      }}
                    />
                  </svg>
                )}
              </span>
              <span className={styles.name}>{p?.name ?? id}</span>
            </div>
            {seat ? (
              <div className={styles.hands}>
                {seat.hands.map((h, i) => (
                  <span
                    key={i}
                    className={styles.total}
                    data-natural={h.natural ? '' : undefined}
                    data-bust={h.total > 21 ? '' : undefined}
                    data-active={left !== null && i === seat.active ? '' : undefined}
                  >
                    {h.natural ? 'BJ' : h.soft ? `${h.total - 10}/${h.total}` : h.total}
                    {h.doubled ? ' ×2' : ''}
                  </span>
                ))}
              </div>
            ) : (
              <span className={styles.bet}>
                {bet
                  ? `${fmt(bet)} 🪙`
                  : skipped
                    ? 'מדלג/ת'
                    : view.stage === 'betting'
                      ? '...'
                      : ''}
              </span>
            )}
            {seat?.hands.some((h) => h.natural) && !res && (
              <span className={styles.bjBadge}>BLACKJACK!</span>
            )}
            {seat?.hands.some((h) => h.total > 21) && !res && (
              <span className={styles.bustBadge}>BUST 💥</span>
            )}
            {res && (
              <span
                className={styles.result}
                data-up={res.returned > res.staked ? '' : undefined}
                data-even={res.returned === res.staked ? '' : undefined}
              >
                {seat?.hands.map((h) => (h.result ? RESULT_TEXT[h.result] : '')).join(' · ')}{' '}
                {res.returned > res.staked
                  ? ltr(`+${fmt(res.returned - res.staked)}`)
                  : res.returned < res.staked
                    ? `−${fmt(res.staked - res.returned)}`
                    : ''}
              </span>
            )}
          </div>
        );
      })}

      {dealerBust && (
        <div className={styles.confetti} aria-hidden>
          {Array.from({ length: 40 }, (_, i) => (
            <i
              key={i}
              style={{
                left: `${(i * 37) % 100}%`,
                animationDelay: `${(i % 10) * 0.12}s`,
                background: ['#ffd34d', '#22c55e', '#3b82f6', '#ef4444', '#a855f7'][i % 5],
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
