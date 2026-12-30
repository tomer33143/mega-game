'use client';

import { inkOf } from '@/lib/avatar';
import React, { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { RollingNumber } from '@/components/tv/ShowFx';
import { useHostClock } from '@/components/ui/useHostClock';
import { YANIV_OUT_OVER, YANIV_TURN_SECONDS } from '@/lib/economy/config';
import { PublicPlayer, PublicYanivState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { CardBacks, CardTable, Flight, SeatTimer, TvCard, seatPos, tableStyles } from './CardTable';
import styles from './CardStages.module.css';

const MIDDLE = { x: 53, y: 50 };
const STOCK = { x: 43, y: 50 };
/** The taken card leaves after the thrown ones have landed; its tag stays this long. */
const TAKE_AT_MS = 900;
const TAKE_TAG_MS = 4200;
/** The big "back to zero" of the reveal: after the points rolled up. */
const RESET_AT_MS = 2200;
const RESET_MS = 4600;

/**
 * Stage 8, "יניב" on the TV: the stock and the group on the pile in the middle (its two
 * takeable ends glow), every seat with a live score meter and its cards, thrown cards
 * flying in. On "יניב!" the room dims, every hand turns over under a spotlight, the
 * points roll up, and an exact 50 or 100 gets its own little party.
 */
export function YanivStage({ view, players }: { view: PublicYanivState; players: PublicPlayer[] }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const color = (id: string | null | undefined) => (id ? (byId.get(id)?.color ?? '#ccc') : '#ccc');
  const now = useHostClock(view.now, view.stage === 'turn' || view.stage === 'reveal', 250);
  const r = view.reveal;
  const n = view.seats.length;
  const posOf = (id: string) =>
    seatPos(
      view.seats.findIndex((s) => s.id === id),
      n,
    );

  useEffect(() => {
    tableMusic.setFlavor('tavern');
    tableMusic.setMood(view.stage === 'reveal' ? 'tension' : 'lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);

  const lastKey = view.last ? `${view.last.by}:${view.last.at}` : '';
  useEffect(() => {
    if (lastKey) soundManager.effect('card');
  }, [lastKey]);
  const slamKey = view.lastSlam ? `${view.lastSlam.by}:${view.lastSlam.at}` : '';
  useEffect(() => {
    if (slamKey) soundManager.effect('slam');
  }, [slamKey]);
  const revealKey = r ? `${r.caller}:${r.at}` : '';
  useEffect(() => {
    if (!r) return;
    soundManager.effect(r.assaf.length ? 'assaf' : 'yaniv');
    const t = Object.keys(r.resets).length
      ? window.setTimeout(() => soundManager.effect('cheer'), 2200)
      : 0;
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealKey]);
  useEffect(() => {
    if (view.stage === 'over') soundManager.effect('jackpot');
  }, [view.stage]);

  // Thrown cards fly from the seat to the pile; the card taken flies to the seat.
  const flights = useMemo<Flight[]>(() => {
    const l = view.last;
    if (!l || view.stage !== 'turn') return [];
    const seat = posOf(l.by);
    return [
      { key: `t${lastKey}`, from: seat, to: MIDDLE, cards: l.cards },
      {
        key: `d${lastKey}`,
        from: l.took ? MIDDLE : STOCK,
        to: seat,
        cards: [l.took],
        delayMs: TAKE_AT_MS,
        slow: true,
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastKey, view.stage]);

  const banner = (() => {
    if (view.stage === 'intro')
      return <span>🀄 יניב! זורקים קבוצות, ועם 7 נקודות ומטה קוראים יניב</span>;
    if (view.stage === 'over')
      return <span className={styles.gold}>🏆 {name(view.winner)} ניצח/ה ביניב!</span>;
    if (r)
      return r.assaf.length ? (
        <span className={styles.red} key="a">
          😱 אסאף! {r.assaf.map(name).join(', ')} תפס/ה את {name(r.caller)}
        </span>
      ) : (
        <span className={styles.gold} key="y">
          🔥 {name(r.caller)}: יניב! ({r.values[r.caller]})
        </span>
      );
    if (view.lastSlam && now - view.lastSlam.at < 2500)
      return (
        <span className={styles.green} key={slamKey}>
          ⚡ {name(view.lastSlam.by)} הדביק/ה קלף!
        </span>
      );
    if (view.turn)
      return (
        <span>
          סיבוב {view.round} · תורו/ה של{' '}
          <b style={{ color: inkOf(color(view.turn)) }}>{name(view.turn)}</b>
        </span>
      );
    return null;
  })();

  const turnLeft = view.turnEndsAt ? (view.turnEndsAt - now) / (YANIV_TURN_SECONDS * 1000) : 0;
  const top = view.top;
  const l = view.last;
  const taking = l && view.stage === 'turn' && now - l.at < TAKE_TAG_MS ? l : null;
  const resets = r ? Object.entries(r.resets) : [];
  const showReset =
    !!r &&
    view.stage === 'reveal' &&
    resets.length > 0 &&
    now - r.at >= RESET_AT_MS &&
    now - r.at < RESET_AT_MS + RESET_MS;
  const showReveal = !!r && (view.stage === 'reveal' || view.stage === 'over');

  // Fewest points leads (alone, and only once somebody has points).
  const low = Math.min(...view.seats.filter((s) => !s.out).map((s) => s.score));
  const leads = view.seats.filter((s) => !s.out && s.score === low);
  const lead = leads.length === 1 && view.seats.some((s) => s.score > 0) ? leads[0].id : null;

  return (
    <>
      {showReset &&
        createPortal(
          <div className={styles.resetScreen} role="status">
            {resets.map(([id, how]) => (
              <div key={id} className={styles.resetCard}>
                <b style={{ color: inkOf(color(id)) }}>{name(id)}</b>
                <span className={styles.resetNum} dir="ltr">
                  {how === 'fifty' ? '50 → 0' : '100 → 50'}
                </span>
                <span>
                  {how === 'fifty' ? '🎉 בדיוק 50: הנקודות התאפסו!' : '🎉 בדיוק 100: חוזר/ת ל-50!'}
                </span>
              </div>
            ))}
          </div>,
          document.body,
        )}
      <CardTable
        players={players}
        banner={banner}
        spot={showReveal}
        flights={flights}
        seats={view.seats.map((s) => {
          const hand = showReveal ? r?.hands[s.id] : null;
          const reset = r?.resets[s.id];
          return {
            id: s.id,
            dim: s.out && !r?.out.includes(s.id),
            mark:
              view.stage === 'over'
                ? s.id === view.winner
                  ? 'gold'
                  : null
                : showReveal
                  ? s.id === r!.caller
                    ? r!.assaf.length
                      ? 'bad'
                      : 'gold'
                    : r!.assaf.includes(s.id)
                      ? 'gold'
                      : null
                  : view.turn === s.id
                    ? 'turn'
                    : null,
            extra: (
              <>
                <span className={styles.meter} data-hot={s.score >= 80 ? '' : undefined}>
                  <i style={{ width: `${Math.min(100, (s.score / YANIV_OUT_OVER) * 100)}%` }} />
                  <b>
                    {s.id === lead && '👑 '}
                    <RollingNumber value={s.score} ms={1400} />
                  </b>
                </span>
                {hand ? (
                  <span className={styles.revealHand}>
                    <span className={tableStyles.row}>
                      {hand.map((c) => (
                        <TvCard key={c} card={c} w={1.9} />
                      ))}
                    </span>
                    <span className={styles.points}>
                      {r!.values[s.id]}
                      {r!.added[s.id] ? <em> +{r!.added[s.id]}</em> : <em data-zero=""> 0</em>}
                    </span>
                    {reset && (
                      <span className={styles.reset}>
                        🎉 {reset === 'fifty' ? 'בדיוק 50 → 0' : 'בדיוק 100 → 50'}
                      </span>
                    )}
                    {r!.out.includes(s.id) && <span className={styles.outTag}>💥 בחוץ</span>}
                  </span>
                ) : s.out ? (
                  <span className={styles.outTag}>💥 בחוץ</span>
                ) : (
                  <CardBacks n={s.cards} />
                )}
                {taking?.by === s.id && (
                  <span
                    className={styles.takeTag}
                    data-pile={taking.took ? '' : undefined}
                    key={lastKey}
                  >
                    {taking.took ? '♻️ לקח/ה מהערימה' : '📥 לקח/ה מהקופה'}
                  </span>
                )}
                {view.turn === s.id && view.stage === 'turn' && <SeatTimer left={turnLeft} />}
              </>
            ),
          };
        })}
      >
        {showReveal && r ? (
          <div className={tableStyles.pile}>
            <span className={tableStyles.row}>
              {r.hands[r.caller].map((c) => (
                <TvCard key={c} card={c} w={5.2} hl />
              ))}
            </span>
            <span className={tableStyles.bubble}>
              {name(r.caller)}: {r.values[r.caller]} נקודות
            </span>
          </div>
        ) : (
          <>
            <div
              className={tableStyles.pile}
              key={`s${lastKey}`}
              data-from={taking && !taking.took ? '' : undefined}
            >
              <span className={tableStyles.pileStack}>
                <TvCard card={null} w={4.6} />
                <TvCard card={null} w={4.6} />
              </span>
              <span className={tableStyles.label}>קופה {view.stock}</span>
            </div>
            <div className={tableStyles.pile}>
              <span className={tableStyles.row} key={top ? top.cards.join() : ''}>
                {top?.cards.map((c, i) => (
                  <span key={c} className={styles.thrown}>
                    <TvCard card={c} w={5.2} hl={i === 0 || i === top.cards.length - 1} />
                  </span>
                ))}
              </span>
              <span className={tableStyles.label}>
                {top?.by
                  ? `${name(top.by)}: ${top.kind === 'run' ? 'רצף' : top.kind === 'set' ? 'קבוצה' : 'קלף'}`
                  : 'הקלף הפתוח'}{' '}
                · לוקחים את הראשון או האחרון
              </span>
            </div>
          </>
        )}
      </CardTable>
    </>
  );
}
