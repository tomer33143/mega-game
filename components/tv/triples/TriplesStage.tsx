'use client';

import { GameProgress } from '@/components/tv/GameProgress';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { TriplesCard } from '@/components/triples/TriplesCard';
import { useHostClock } from '@/components/ui/useHostClock';
import { potPerPlayer, TRIPLES_LENGTHS, TRIPLES_SESSION_SETS } from '@/lib/economy/config';
import { PublicPlayer, PublicTriplesState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import styles from './TriplesStage.module.css';

/**
 * Stage 6, "שלישייה" on the TV: a dark neon table under spotlights. A taken triple
 * lifts, glows in the taker's colour and flies in an arc to their row on the
 * scoreboard; the new cards fly out of the deck into the free slots. "No triple!"
 * widens the table to 15 (or 18).
 */
export function TriplesStage({
  view,
  players,
  onHostAction,
}: {
  view: PublicTriplesState;
  players: PublicPlayer[];
  onHostAction?: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const hostNow = useHostClock(view.now, view.stage === 'play' || view.stage === 'setup', 250);

  useEffect(() => {
    tableMusic.setFlavor('neon');
    tableMusic.setMood('lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);

  const stageRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef(new Map<number, HTMLDivElement>());
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const fxRef = useRef<HTMLDivElement>(null);
  /** Card positions (in stage pixels, unscaled) after the last render. */
  const lastRects = useRef(new Map<number, DOMRect>());
  /** Card drawings after the last render (a taken card is already gone from the DOM). */
  const lastHtml = useRef(new Map<number, string>());

  /** A rect in the stage's own (unscaled) coordinates. */
  const local = (r: DOMRect) => {
    const st = stageRef.current!;
    const sr = st.getBoundingClientRect();
    const k = sr.width / st.offsetWidth || 1;
    return new DOMRect((r.left - sr.left) / k, (r.top - sr.top) / k, r.width / k, r.height / k);
  };

  // A taken triple: clones fly from where the cards were to the taker's row;
  // the new cards fly in from the deck.
  const lastKey = view.last ? `${view.last.by}:${view.last.at}` : '';
  const seenLast = useRef(lastKey);
  useLayoutEffect(() => {
    const st = stageRef.current;
    const fx = fxRef.current;
    if (!st || !fx) return;
    if (lastKey && lastKey !== seenLast.current && view.last) {
      seenLast.current = lastKey;
      const color = byId.get(view.last.by)?.color ?? '#22e3ff';
      const row = rowRefs.current.get(view.last.by);
      const to = row ? local(row.getBoundingClientRect()) : null;
      soundManager.effect('cashout');
      view.last.cards.forEach((c, i) => {
        const from = lastRects.current.get(c);
        if (!from) return;
        const el = document.createElement('div');
        el.className = styles.flyer;
        el.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px;--c:${color}`;
        el.innerHTML = cardRefs.current.get(c)?.innerHTML ?? lastHtml.current.get(c) ?? '';
        fx.appendChild(el);
        const dx = to ? to.left + to.width * 0.15 - from.left : 0;
        const dy = to ? to.top - from.top : -200;
        const anim = el.animate(
          [
            { transform: 'translate(0,0) scale(1)', offset: 0 },
            { transform: 'translate(0,-40px) scale(1.12) rotate(-4deg)', offset: 0.22 },
            {
              transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 160}px) scale(0.8) rotate(${8 + i * 6}deg)`,
              offset: 0.6,
            },
            { transform: `translate(${dx}px, ${dy}px) scale(0.2) rotate(20deg)`, opacity: 0.2 },
          ],
          {
            duration: 1300,
            delay: i * 90,
            easing: 'cubic-bezier(.45,.05,.35,1)',
            fill: 'forwards',
          },
        );
        // A trail of sparks behind each card.
        for (let k = 0; k < 7; k++) {
          const sp = document.createElement('i');
          sp.className = styles.spark;
          sp.style.cssText = `left:${from.left + from.width / 2}px;top:${from.top + from.height / 2}px;--c:${color}`;
          fx.appendChild(sp);
          const f = (k + 1) / 8;
          sp.animate(
            [
              { transform: 'translate(0,0) scale(1)', opacity: 1 },
              {
                transform: `translate(${dx * f}px, ${dy * f - 160 * Math.sin(Math.PI * f)}px) scale(0.2)`,
                opacity: 0,
              },
            ],
            { duration: 900, delay: 300 + i * 90 + k * 60, easing: 'ease-out', fill: 'forwards' },
          ).onfinish = () => sp.remove();
        }
        anim.onfinish = () => el.remove();
      });
      // New cards from the deck.
      const deck = deckRef.current ? local(deckRef.current.getBoundingClientRect()) : null;
      view.last.added.forEach((c, i) => {
        const el = cardRefs.current.get(c);
        if (!el || !deck) return;
        const at = local(el.getBoundingClientRect());
        el.animate(
          [
            {
              transform: `translate(${deck.left - at.left}px, ${deck.top - at.top}px) rotateY(180deg) scale(0.6)`,
              opacity: 0.4,
            },
            { transform: 'translate(0,-20px) rotateY(20deg) scale(1.05)', opacity: 1, offset: 0.8 },
            { transform: 'none' },
          ],
          {
            duration: 700,
            delay: 700 + i * 120,
            easing: 'cubic-bezier(.2,.8,.3,1)',
            fill: 'backwards',
          },
        );
        setTimeout(() => soundManager.effect('card'), 700 + i * 120);
      });
    }
    // Remember where everything is for the next change.
    const next = new Map<number, DOMRect>();
    cardRefs.current.forEach((el, c) => next.set(c, local(el.getBoundingClientRect())));
    lastRects.current = next;
    const html = new Map<number, string>();
    cardRefs.current.forEach((el, c) => html.set(c, el.innerHTML));
    lastHtml.current = html;
  });

  // A wrong triple: a red flash on the table and the name.
  const wrongKey = view.lastWrong ? `${view.lastWrong.by}:${view.lastWrong.at}` : '';
  const [wrong, setWrong] = useState<string | null>(null);
  const seenWrong = useRef(wrongKey);
  useEffect(() => {
    if (!wrongKey || wrongKey === seenWrong.current) return;
    seenWrong.current = wrongKey;
    soundManager.effect('wrong');
    setWrong(wrongKey);
    const t = setTimeout(() => setWrong(null), 1400);
    return () => clearTimeout(t);
  }, [wrongKey]);

  // "No triple! adding 3 cards".
  const extraKey = view.extra ? `${view.extra.at}:${view.extra.count}` : '';
  const [extra, setExtra] = useState(false);
  const seenExtra = useRef(view.stage === 'intro' || view.stage === 'setup' ? '' : extraKey);
  useEffect(() => {
    if (
      !extraKey ||
      extraKey === seenExtra.current ||
      view.stage === 'intro' ||
      view.stage === 'setup'
    )
      return;
    seenExtra.current = extraKey;
    soundManager.effect('whoosh');
    setExtra(true);
    const t = setTimeout(() => setExtra(false), 2200);
    return () => clearTimeout(t);
  }, [extraKey, view.stage]);

  useEffect(() => {
    if (view.stage === 'over') soundManager.effect('win');
    if (view.stage === 'play') soundManager.effect('shimmer');
  }, [view.stage]);

  // How fast the last triple was found: from the moment these cards were on the table.
  const [found, setFound] = useState<{ by: string; secs: number } | null>(null);
  const laidAt = useRef(view.now);
  useEffect(() => {
    const from = laidAt.current;
    laidAt.current = Date.now();
    if (!lastKey || !view.last || view.stage !== 'play') return;
    if (Math.abs(Date.now() - view.last.at) > 1500) return;
    setFound({ by: view.last.by, secs: Math.max(0.1, (view.last.at - from) / 1000) });
    const t = setTimeout(() => setFound(null), 3500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.boardVersion, view.stage === 'play']);

  const ranking = [...view.playerIds].sort(
    (a, b) =>
      (view.scores[b] ?? 0) - (view.scores[a] ?? 0) || (view.wrong[a] ?? 0) - (view.wrong[b] ?? 0),
  );
  const cols = Math.max(4, Math.ceil(view.board.length / 3));
  const wrongBy = view.lastWrong && wrong ? byId.get(view.lastWrong.by) : null;
  const top = ranking[0];

  return (
    <div className={styles.stage} ref={stageRef}>
      <div className={styles.spot} />
      <div className={styles.main}>
        <div className={styles.head}>
          <span className={styles.title}>🔺 שלישייה</span>
          <span className={styles.progress}>
            <b>{view.totalSets}</b>
            {view.all ? ' שלישיות · כל החבילה' : `/${view.target} שלישיות`}
          </span>
          {!view.all && view.stage === 'play' && (
            <GameProgress done={view.totalSets} of={view.target} />
          )}
          {found && (
            <span className={styles.found} key={lastKey}>
              ⚡ {byId.get(found.by)?.name} תוך {found.secs.toFixed(1)} שניות
            </span>
          )}
          {view.stage === 'intro' && <span className={styles.hint}>מתחילים עוד רגע...</span>}
        </div>

        <div className={styles.tableWrap}>
          <div
            className={styles.board}
            style={{ ['--cols' as string]: cols }}
            data-wrong={wrong ? '' : undefined}
          >
            {view.board.map((c) => (
              <div
                key={c}
                className={styles.card}
                data-bad={wrong && view.lastWrong?.cards.includes(c) ? '' : undefined}
                ref={(el) => {
                  if (el) cardRefs.current.set(c, el);
                  else cardRefs.current.delete(c);
                }}
              >
                <TriplesCard id={c} />
              </div>
            ))}
          </div>
          <div className={styles.deck} ref={deckRef}>
            <span className={styles.deckStack}>
              <i />
              <i />
              <i />
            </span>
            <span className={styles.deckCount}>{view.deckLeft}</span>
            <span className={styles.deckLabel}>בחפיסה</span>
          </div>
        </div>

        {view.stage === 'setup' && (
          <div className={`${styles.intro} ${styles.setup}`}>
            <h2>🔺 כמה משחקים?</h2>
            <div className={styles.lengths}>
              {(['short', 'all'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  autoFocus={k === 'short'}
                  onClick={() => {
                    soundManager.effect('pop');
                    onHostAction?.({ type: 'length', all: k === 'all' });
                  }}
                >
                  <strong>{k === 'short' ? '⚡ משחק קצר' : '🃏 כל החבילה'}</strong>
                  <span>
                    {k === 'short'
                      ? `עד ${TRIPLES_SESSION_SETS} שלישיות`
                      : 'כל 81 הקלפים, עד השלישייה האחרונה'}
                  </span>
                  <em>
                    בערך {TRIPLES_LENGTHS[k].minutes} דקות · פרס{' '}
                    {potPerPlayer(TRIPLES_LENGTHS[k].minutes)} לכל משתתף/ת
                  </em>
                </button>
              ))}
            </div>
            <p>
              בלי בחירה מתחילים במשחק קצר בעוד{' '}
              {Math.max(0, Math.ceil(((view.stageEndsAt ?? hostNow) - hostNow) / 1000))} שניות
            </p>
          </div>
        )}
        {view.stage === 'intro' && (
          <div className={styles.intro}>
            <h2>🔺 שלישייה</h2>
            <p>
              שלושה קלפים שבכל תכונה (צורה, צבע, כמות, מילוי) <b>כולם זהים</b> או <b>כולם שונים</b>.
            </p>
            <p>מסמנים בטלפון ולוחצים &quot;שלישייה!&quot;. הכי מהיר/ה לוקח/ת.</p>
          </div>
        )}
        {extra && <div className={styles.extra}>אין שלישייה! מוסיפים 3 קלפים</div>}
        {wrongBy && <div className={styles.wrongTag}>✖ {wrongBy.name}: לא שלישייה</div>}
        {view.stage === 'over' && top && (
          <div className={styles.over}>
            <span className={styles.overCrown}>👑</span>
            <span className={styles.overAv}>
              <Avatar value={byId.get(top)?.avatar ?? '❔'} color={byId.get(top)?.color} />
            </span>
            <b>{byId.get(top)?.name}</b>
            <span>{view.sets[top] ?? 0} שלישיות</span>
          </div>
        )}
      </div>

      <div className={styles.side} data-many={ranking.length > 8 ? '' : undefined}>
        <div className={styles.sideTitle}>🏆 טבלה</div>
        {ranking.map((id, i) => {
          const p = byId.get(id);
          const lock = view.lockedUntil[id] ? Math.max(0, view.lockedUntil[id] - hostNow) : 0;
          return (
            <div
              key={id}
              className={styles.row}
              style={{ ['--c' as string]: p?.color ?? '#888', order: i }}
              data-off={p?.connected ? undefined : ''}
              data-hit={view.last?.by === id && hostNow - view.last.at < 1800 ? '' : undefined}
              ref={(el) => {
                if (el) rowRefs.current.set(id, el);
                else rowRefs.current.delete(id);
              }}
            >
              <span className={styles.rank}>{i + 1}</span>
              <span className={styles.av}>
                <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
              </span>
              <span className={styles.name}>{p?.name ?? '?'}</span>
              {lock > 0 && <span className={styles.lockTag}>🔒 {Math.ceil(lock / 1000)}</span>}
              <b className={styles.pts}>{view.scores[id] ?? 0}</b>
            </div>
          );
        })}
      </div>
      <div className={styles.fx} ref={fxRef} />
    </div>
  );
}
