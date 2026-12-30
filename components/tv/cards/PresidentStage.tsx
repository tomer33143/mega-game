'use client';

import { inkOf } from '@/lib/avatar';
import React, { useEffect, useMemo } from 'react';
import { TITLE_INFO, groupName } from '@/components/cards/president';
import { RollingNumber } from '@/components/tv/ShowFx';
import { useHostClock } from '@/components/ui/useHostClock';
import { PRES_TURN_SECONDS } from '@/lib/economy/config';
import { PublicPlayer, PublicPresidentState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { CardBacks, CardTable, Flight, SeatTimer, TvCard, seatPos, tableStyles } from './CardTable';
import styles from './CardStages.module.css';
import own from './PresidentStage.module.css';

/** The pile was cleared without a cut card: everyone passed, or someone went out. */
const softCut = (c: PublicPresidentState['cut']) => c?.how === 'pass' || c?.how === 'out';

const MIDDLE = { x: 50, y: 50 };

/**
 * Stage 9, "פרזידנט" on the TV. Every seat wears its title over the avatar (a gold
 * crown for the president, a comic brown tag for the asshole). At the top: "סיבוב 3/10"
 * with a progress bar, and a big sign when the final round (×3) starts. The pile in the
 * middle shows the group on top; a 2 or a joker slashes through it with "חתך!" and a
 * shake, and finishing with a 2 sounds a siren. At the start of a round everyone's 3s
 * fly in together; in the exchange, arrows run between the president and the asshole
 * (and the vices) and show every take, veto and the cards going back.
 */
export function PresidentStage({
  view,
  players,
}: {
  view: PublicPresidentState;
  players: PublicPlayer[];
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const color = (id: string | null | undefined) => (id ? (byId.get(id)?.color ?? '#ccc') : '#ccc');
  const now = useHostClock(view.now, true, 250);
  const n = view.seats.length;
  const posOf = (id: string) =>
    seatPos(
      view.seats.findIndex((s) => s.id === id),
      n,
    );

  useEffect(() => {
    tableMusic.setFlavor('tavern');
    tableMusic.setMood(view.finalRound || view.stage === 'over' ? 'tension' : 'lounge');
  }, [view.stage, view.finalRound]);
  useEffect(() => () => tableMusic.stop(), []);

  const lastKey = view.last ? `${view.last.by}:${view.last.at}` : '';
  const cutKey = view.cut ? `${view.cut.by}:${view.cut.at}` : '';
  const twoKey = view.twoOutAt ? `${view.twoOutAt.id}:${view.twoOutAt.at}` : '';
  const skipKey = view.skip ? `${view.skip.skipped}:${view.skip.at}` : '';
  useEffect(() => {
    if (skipKey) window.setTimeout(() => soundManager.effect('whoosh'), 250);
  }, [skipKey]);
  useEffect(() => {
    if (view.last?.kind === 'play' && !view.last.cut) soundManager.effect('slam');
    if (view.last?.kind === 'pass') soundManager.effect('knock');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastKey]);
  useEffect(() => {
    if (cutKey) soundManager.effect(softCut(view.cut) ? 'whoosh' : 'cut');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cutKey]);
  useEffect(() => {
    if (twoKey) soundManager.effect('siren');
  }, [twoKey]);
  useEffect(() => {
    if (view.stage === 'roundEnd') soundManager.effect('crown');
    if (view.stage === 'over') soundManager.effect('jackpot');
    if (view.stage === 'threes') soundManager.effect(view.finalRound ? 'fire' : 'card');
  }, [view.stage, view.finalRound]);
  const swapKey = (view.exchange ?? []).map((x) => `${x.event?.kind}:${x.event?.at}`).join('|');
  useEffect(() => {
    for (const x of view.exchange ?? []) {
      if (!x.event || now - x.event.at > 600) continue;
      soundManager.effect(
        x.event.kind === 'veto' || x.event.kind === 'miss'
          ? 'wrong'
          : x.event.kind === 'offer'
            ? 'card'
            : 'whoosh',
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swapKey]);

  const flights = useMemo<Flight[]>(() => {
    if (view.stage === 'threes')
      return Object.entries(view.threes)
        .filter(([, cards]) => cards.length)
        .map(([id, cards], i) => ({
          key: `3:${view.round}:${id}`,
          from: posOf(id),
          to: MIDDLE,
          cards,
          delayMs: 300 + i * 60,
        }));
    if (view.stage === 'exchange')
      return (view.exchange ?? []).flatMap((x) => {
        const e = x.event;
        if (!e || (e.kind !== 'take' && e.kind !== 'give')) return [];
        const [a, b] = e.kind === 'take' ? [x.bottom, x.top] : [x.top, x.bottom];
        return [
          {
            key: `x:${x.top}:${e.at}`,
            from: posOf(a),
            to: posOf(b),
            cards: e.kind === 'take' ? [null] : Array.from({ length: x.need }, () => null),
            slow: true,
          },
        ];
      });
    const l = view.last;
    if (!l || l.kind !== 'play' || view.stage !== 'turn') return [];
    return [{ key: `p${lastKey}`, from: posOf(l.by), to: MIDDLE, cards: l.cards }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastKey, view.stage, swapKey]);

  const cutFresh = !!view.cut && !softCut(view.cut) && now - view.cut.at < 1600;
  const twoFresh = !!view.twoOutAt && now - view.twoOutAt.at < 3000;
  const passCut = !!view.cut && softCut(view.cut) && now - view.cut.at < 1600;
  // Four of a kind, or someone's last cards: the pile is gone at once, so the cards that
  // did it stay for a moment.
  const lastCards =
    (cutFresh || passCut) &&
    (view.cut?.how === 'quad' || view.cut?.how === 'out') &&
    view.last?.kind === 'play'
      ? view.last.cards
      : null;
  // Stage 10: the same value skips the next player: an arrow jumps over their seat.
  const skipFresh = !!view.skip && now - view.skip.at < 2600;
  const skipArc = (() => {
    if (!skipFresh || !view.skip) return null;
    const a = posOf(view.skip.by);
    const k = posOf(view.skip.skipped);
    const b = view.turn ? posOf(view.turn) : MIDDLE;
    // The bend sits beyond the skipped seat, away from the middle: the arrow hops over it.
    const cx = k.x + (k.x - 50) * 0.55;
    const cy = k.y + (k.y - 50) * 0.55;
    return { d: `M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`, at: k };
  })();

  const roundPill = (
    <span className={own.roundPill} data-final={view.finalRound ? '' : undefined}>
      סיבוב {view.round} / {view.rounds}
      <i style={{ width: `${(view.round / view.rounds) * 100}%` }} />
    </span>
  );

  const banner = (() => {
    if (view.stage === 'intro') return <span>🎩 פרזידנט: נפטרים מהקלפים ראשונים. 2 חותך!</span>;
    if (view.stage === 'over')
      return (
        <span className={styles.gold}>
          🏆 {name(view.winner)} הפרזידנט/ית של הערב! (
          {view.seats.find((s) => s.id === view.winner)?.score} נק׳)
        </span>
      );
    if (skipFresh && view.skip)
      return (
        <span key={skipKey}>
          ⏭️ {name(view.skip.by)} שם/ה אותו דבר!{' '}
          <b style={{ color: inkOf(color(view.skip.skipped)) }}>{name(view.skip.skipped)}</b>{' '}
          מדולג/ת
        </span>
      );
    if (twoFresh)
      return (
        <span className={styles.red} key={twoKey}>
          🚨 {name(view.twoOutAt!.id)} סיים/ה עם 2: אסול אוטומטי!
        </span>
      );
    if (cutFresh && view.cut?.how === 'quad')
      return (
        <span className={styles.gold} key={cutKey}>
          ✂️ רביעייה! הערימה נחתכה, <b>{name(view.turn)}</b> פותח/ת
        </span>
      );
    if (passCut && view.cut?.how === 'out')
      return (
        <span key={cutKey}>
          🏁 {name(view.cut.by)} נפטר/ה מכל הקלפים!{' '}
          <b style={{ color: inkOf(color(view.turn)) }}>{name(view.turn)}</b> פותח/ת על ערימה נקייה
        </span>
      );
    if (view.stage === 'threes')
      return <span key={`t${view.round}`}>{roundPill} כולם זורקים את ה-3 למרכז</span>;
    if (view.stage === 'exchange')
      return <span key="x">{roundPill} 🔄 החלפות: הפרזידנט לוקח מהאסול</span>;
    if (view.stage === 'roundEnd' && view.roundResult)
      return (
        <span className={styles.gold} key={`e${view.round}`}>
          👑 {name(view.roundResult.order[0])} פרזידנט/ית בסיבוב {view.round}
        </span>
      );
    if (view.turn)
      return (
        <span key="turn">
          {roundPill} התור של <b style={{ color: inkOf(color(view.turn)) }}>{name(view.turn)}</b>
        </span>
      );
    return roundPill;
  })();

  const swaps = view.exchange ?? [];
  const showArrows = view.stage === 'exchange' && swaps.length > 0;
  const turnLeft = view.turnEndsAt ? (view.turnEndsAt - now) / (PRES_TURN_SECONDS * 1000) : 0;
  const result = view.roundResult;
  const board = (view.stage === 'roundEnd' || view.stage === 'over') && !!result;
  const finalSign = view.finalRound && view.stage === 'threes' && view.stageEndsAt !== null;

  return (
    <CardTable
      players={players}
      banner={banner}
      spot={board || finalSign}
      flights={flights}
      tint={view.finalRound ? '#5c1d1d' : '#1d3f5c'}
      overlay={
        <>
          {showArrows && (
            <svg
              className={styles.arrow}
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden
            >
              <defs>
                <marker
                  id="pArrow"
                  viewBox="0 0 10 10"
                  refX="7"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M0 0 L10 5 L0 10z" fill="#ffd23f" />
                </marker>
              </defs>
              {swaps.map((x) => {
                const [a, b] =
                  x.step === 'give'
                    ? [posOf(x.top), posOf(x.bottom)]
                    : [posOf(x.bottom), posOf(x.top)];
                return (
                  <path
                    key={x.top}
                    data-step={x.step}
                    d={`M ${pull(a.x)} ${pull(a.y)} Q 50 50 ${pull(b.x)} ${pull(b.y)}`}
                    vectorEffect="non-scaling-stroke"
                    markerEnd="url(#pArrow)"
                  />
                );
              })}
            </svg>
          )}
          {cutFresh && <div className={own.slash} key={cutKey} aria-hidden />}
          {skipArc && (
            <>
              <svg
                className={own.skipArc}
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden
                key={`a${skipKey}`}
              >
                <defs>
                  <marker
                    id="skipHead"
                    viewBox="0 0 10 10"
                    refX="7"
                    refY="5"
                    markerWidth="4"
                    markerHeight="4"
                    orient="auto"
                  >
                    <path d="M0 0 L10 5 L0 10z" fill="#3df5ff" />
                  </marker>
                </defs>
                <path
                  d={skipArc.d}
                  pathLength={100}
                  vectorEffect="non-scaling-stroke"
                  markerEnd="url(#skipHead)"
                />
              </svg>
              <span
                className={own.skipStamp}
                key={`s${skipKey}`}
                style={{ left: `${skipArc.at.x}%`, top: `${skipArc.at.y}%` }}
                aria-hidden
              >
                ⏭️ דילוג!
              </span>
            </>
          )}
        </>
      }
      seats={view.seats.map((s) => {
        const title = board && result ? result.titles[s.id] : s.title;
        const info = title ? TITLE_INFO[title] : null;
        return {
          id: s.id,
          mark:
            s.id === view.turn
              ? 'turn'
              : s.twoOut && twoFresh && view.twoOutAt?.id === s.id
                ? 'bad'
                : s.place === 0
                  ? 'gold'
                  : null,
          dim: view.stage === 'turn' && s.passed,
          extra: (
            <>
              {info && (
                <span
                  className={own.title}
                  data-t={title ?? undefined}
                  key={`${title}:${view.round}`}
                  style={{ ['--t' as string]: info.color }}
                >
                  {info.icon} {info.name}
                </span>
              )}
              <span className={own.seatRow}>
                {s.cards > 0 ? <CardBacks n={s.cards} max={8} race /> : null}
                {s.place !== null && view.stage === 'turn' && (
                  <span className={own.place} data-two={s.twoOut ? '' : undefined}>
                    {s.twoOut ? '💩 2!' : `#${s.place + 1}`}
                  </span>
                )}
                {s.passed && view.stage === 'turn' && <span className={own.passTag}>פס</span>}
              </span>
              <span className={own.score}>
                <RollingNumber value={s.score} /> נק׳
              </span>
              {s.id === view.turn && <SeatTimer left={turnLeft} />}
            </>
          ),
        };
      })}
    >
      {finalSign ? (
        <div className={own.finalSign}>
          <span>🔥 סיבוב גמר 🔥</span>
          <b>ניקוד משולש (×{view.multiplier})!</b>
        </div>
      ) : board && result ? (
        <div className={own.board} data-two={view.seats.length > 4 ? '' : undefined}>
          {[...view.seats]
            .sort((a, b) => b.score - a.score)
            .map((s, i) => {
              const t = TITLE_INFO[result.titles[s.id]];
              return (
                <div
                  key={s.id}
                  className={own.boardRow}
                  style={{ ['--c' as string]: color(s.id), animationDelay: `${i * 90}ms` }}
                  data-win={view.stage === 'over' && s.id === view.winner ? '' : undefined}
                >
                  <span className={own.boardPlace}>{i + 1}</span>
                  <span className={own.boardName}>{name(s.id)}</span>
                  <span className={own.boardTitle} style={{ color: inkOf(t.color) }}>
                    {t.icon} {t.name}
                  </span>
                  <span className={own.boardPlus}>+{result.points[s.id]}</span>
                  <b>
                    <RollingNumber value={s.score} />
                  </b>
                </div>
              );
            })}
          {result.multiplier > 1 && (
            <span className={tableStyles.label}>סיבוב הגמר נספר פי {result.multiplier}</span>
          )}
        </div>
      ) : view.stage === 'exchange' ? (
        <div className={own.swaps}>
          {swaps.map((x) => {
            const fresh = x.event && now - x.event.at < 1500 ? x.event.kind : null;
            return (
              <div key={x.top} className={own.swap} data-ev={fresh ?? undefined}>
                <span>
                  {TITLE_INFO[x.need === 2 ? 'president' : 'vp'].icon} {name(x.top)}
                  {x.step === 'give' ? ' → ' : ' ← '}
                  {TITLE_INFO[x.need === 2 ? 'asshole' : 'viceAsshole'].icon} {name(x.bottom)}
                </span>
                <span className={own.swapCards}>
                  {Array.from({ length: x.need }, (_, i) => (
                    <TvCard key={i} card={null} w={2.6} dim={i >= x.got && x.step === 'take'} />
                  ))}
                </span>
                <small>
                  {x.step === 'done'
                    ? '✓ הושלם'
                    : x.step === 'give'
                      ? `בוחר/ת ${x.need === 1 ? 'קלף' : `${x.need} קלפים`} להחזיר`
                      : x.mode === 'panel'
                        ? '🎛️ פאנל דרישה'
                        : x.offered
                          ? '🤝 קלף מוצע...'
                          : `🤝 מו״מ${x.vetoed ? ` · ${x.vetoed} נשללו` : ''}`}
                </small>
                {fresh === 'veto' && <em className={own.veto}>🚫 נשלל!</em>}
                {fresh === 'miss' && <em className={own.veto}>❌ אין לו/ה</em>}
              </div>
            );
          })}
        </div>
      ) : view.stage === 'threes' ? (
        <div className={tableStyles.pile}>
          <span className={tableStyles.row}>
            {Object.values(view.threes)
              .flat()
              .map((c) => (
                <TvCard key={c} card={c} w={3.6} />
              ))}
          </span>
          <span className={tableStyles.label}>כל ה-3 לפח · סיבוב {view.round}</span>
        </div>
      ) : (
        <div
          className={own.pile}
          data-shake={cutFresh ? '' : undefined}
          key={cutFresh ? cutKey : 'p'}
        >
          {view.top ? (
            <>
              <span className={tableStyles.row} key={view.top.at}>
                {view.top.cards.map((c) => (
                  <TvCard key={c} card={c} w={5.6} />
                ))}
              </span>
              <span className={tableStyles.label}>
                {name(view.top.by)} · {groupName(view.top.cards.length, view.top.power)} ·{' '}
                {view.pileCount} בערימה
              </span>
            </>
          ) : lastCards ? (
            <>
              <span className={tableStyles.row}>
                {lastCards.map((c) => (
                  <TvCard key={c} card={c} w={5.6} />
                ))}
              </span>
              <span
                className={view.cut?.how === 'quad' ? own.cutText : tableStyles.bubble}
                data-small=""
              >
                {view.cut?.how === 'quad' ? '✂️ רביעייה!' : `🏁 ${name(view.cut!.by)} סיים/ה!`}
              </span>
            </>
          ) : cutFresh ? (
            <span className={own.cutText}>✂️ חתך!</span>
          ) : passCut ? (
            <span className={tableStyles.bubble}>כולם אמרו פס · {name(view.cut!.by)} פותח/ת</span>
          ) : (
            <span className={tableStyles.label}>
              {view.turn ? `${name(view.turn)} פותח/ת סבב חדש` : 'מחלקים...'}
            </span>
          )}
        </div>
      )}
    </CardTable>
  );
}

/** Pull a seat point a little toward the middle so the arrow starts at the seat's edge. */
const pull = (v: number) => 50 + (v - 50) * 0.78;
