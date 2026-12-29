'use client';

import { ltr } from '@/lib/ltr';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { PublicPlayer, PublicPokerPot, PublicPokerState } from '@/lib/protocol';
import { MusicSting, tableMusic } from '@/lib/sound/music';
import { PokerScene } from './PokerScene';
import { fourColorDeck, setFourColorDeck } from '@/components/poker/tvCard';
import styles from './PokerStage.module.css';
import { Avatar, joinNodes, PlayerTag } from '@/components/avatar';
import { evaluateHand } from '@/lib/games/poker/evaluate';
import { currentLeaders, winOdds } from '@/lib/games/poker/odds';

const chips = (n: number) => n.toLocaleString('he-IL');

const ACTION_TEXT: Record<string, string> = {
  fold: 'פרישה',
  check: 'צ׳ק',
  call: 'השוואה',
  bet: 'הימור',
  raise: 'העלאה',
  allin: 'ALL-IN!',
  sb: 'בליינד קטן',
  bb: 'בליינד גדול',
};

/** The music sting for a table event, if any. */
function stingFor(v: PublicPokerState, prev: PublicPokerState | null): MusicSting | null {
  const ev = v.event;
  switch (ev.type) {
    case 'hand':
      return prev && prev.blinds.bb !== v.blinds.bb ? 'blinds' : 'hand';
    case 'action':
      if (ev.action === 'allin') return 'allin';
      if ((ev.action === 'raise' || ev.action === 'bet') && (ev.amount ?? 0) >= v.blinds.bb * 8)
        return 'raise';
      return null;
    case 'street':
      return v.runout && v.street === 'river' ? 'river' : null;
    case 'showdown':
    case 'win':
      return 'win';
    default:
      return null;
  }
}

/** The dealer's caption for each table event (text only). */
function dealerLine(
  v: PublicPokerState,
  prev: PublicPokerState | null,
  nameOf: (id: string) => string,
): string | null {
  const ev = v.event;
  switch (ev.type) {
    case 'hand':
      if (v.handNo === 1) return 'ערב טוב לכולם! מחלקים את היד הראשונה. בהצלחה!';
      if (prev && prev.blinds.bb !== v.blinds.bb)
        return `הבליינדים עולים! ${v.blinds.sb} ו-${v.blinds.bb}.`;
      if (v.handNo === v.handsTotal) return 'היד האחרונה של הערב! הכל פתוח.';
      return `יד מספר ${v.handNo}.`;
    case 'street':
      return v.street === 'flop'
        ? 'הפלופ.'
        : v.street === 'turn'
          ? 'הטרן.'
          : v.street === 'river'
            ? 'והריבר!'
            : null;
    case 'runout':
      return 'כולם אול-אין! חושפים את הקלפים.';
    case 'action':
      if (ev.action === 'allin' && ev.seatId) return `${nameOf(ev.seatId)} הולך/ת אול-אין!`;
      if (ev.action === 'raise' && ev.seatId && (ev.amount ?? 0) >= v.blinds.bb * 8)
        return `העלאה גדולה של ${nameOf(ev.seatId)}!`;
      return null;
    case 'showdown': {
      const main = v.lastHand?.pots[0];
      if (!main) return null;
      const who = main.winners.map(nameOf).join(' ו');
      return main.winners.length > 1
        ? `תיקו! ${who} מתחלקים בקופה.`
        : `${who} זוכה עם ${main.handName ?? 'היד הטובה'}!`;
    }
    case 'win':
      return ev.seatId ? `${nameOf(ev.seatId)} לוקח/ת את הקופה.` : null;
    case 'show':
      return ev.seatId ? `${nameOf(ev.seatId)} מראה את הקלפים!` : null;
    default:
      return null;
  }
}

export function PokerStage({ view, players }: { view: PublicPokerState; players: PublicPlayer[] }) {
  const [lowQuality, setLowQuality] = useState(false);
  const [fourColor, setFourColor] = useState(false);
  useEffect(() => setFourColor(fourColorDeck()), []);
  const anchors = useRef(new Map<string, HTMLElement>());
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const nameOf = (id: string) => byId.get(id)?.name ?? '';
  const colors = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p.color])), [players]);

  // Music: lounge loop at the table, a tense pulse during an all-in run-out.
  const mood = view.done ? 'off' : view.runout ? 'tension' : 'lounge';
  useEffect(() => {
    tableMusic.setFlavor('casino');
    tableMusic.setMood(mood);
  }, [mood]);
  useEffect(() => () => tableMusic.stop(), []);

  // Dealer subtitle + a musical sting, once per event.
  const [line, setLine] = useState<{ text: string; seq: number } | null>(null);
  const prevRef = useRef<PublicPokerState | null>(null);
  const lastSeq = useRef(-1);
  useEffect(() => {
    if (view.event.seq === lastSeq.current) return;
    const first = lastSeq.current === -1;
    lastSeq.current = view.event.seq;
    const text = dealerLine(view, prevRef.current, (id) => byId.get(id)?.name ?? '');
    const prev = prevRef.current;
    prevRef.current = view;
    const sting = stingFor(view, prev);
    if (sting && (!first || view.event.type === 'hand')) tableMusic.sting(sting);
    if (!text || (first && view.event.type !== 'hand')) return;
    setLine({ text, seq: view.event.seq });
  }, [view, byId]);
  useEffect(() => {
    if (!line) return;
    const t = setTimeout(() => setLine(null), 3800);
    return () => clearTimeout(t);
  }, [line]);

  // Too few players with chips: the table waits for someone to buy in again.
  const waiting = !view.done && view.waitingRebuy?.length ? view.waitingRebuy : null;
  const showdown = !waiting && view.step === 'showdown' && view.lastHand;
  // Everyone's cards in a bar at the bottom: all-in run-out and real showdowns.
  const barSeats = view.seats.filter((s) => s.cards && s.cards.length === 2 && !s.folded);
  const showBar =
    !waiting && barSeats.length >= 2 && (view.runout || (!!showdown && view.lastHand!.showdown));
  const bubbleFor = (id: string) =>
    view.event.type === 'action' && view.event.seatId === id ? view.event : null;

  return (
    <div className={styles.root}>
      <PokerScene
        view={view}
        colors={colors}
        lowQuality={lowQuality}
        onQualityDrop={() => setLowQuality(true)}
        anchors={anchors}
      />

      <div className={styles.hud}>
        <span className={styles.handNo}>
          🃏 יד {view.handNo} מתוך {view.handsTotal}
        </span>
        <span className={styles.blinds}>
          בליינדים {view.blinds.sb}/{view.blinds.bb}
        </span>
        {view.nextBlinds && (
          <span className={styles.nextBlinds}>
            ⚠️ ביד הבאה: {view.nextBlinds.sb}/{view.nextBlinds.bb}
          </span>
        )}
        <span className={styles.dealerTag}>
          {view.dealer === 'female' ? '👩‍💼 הדילרית שלכם: מאיה' : '🤵 הדילר שלכם: רון'}
        </span>
        {lowQuality && <span className={styles.lowQ}>איכות חסכונית</span>}
        <button
          type="button"
          className={styles.fourColor}
          aria-pressed={fourColor}
          title="חפיסה בארבעה צבעים: ♠ שחור, ♥ אדום, ♦ כחול, ♣ ירוק"
          onClick={() => {
            setFourColorDeck(!fourColor);
            setFourColor(!fourColor);
          }}
        >
          <span style={{ color: '#111' }}>♠</span>
          <span style={{ color: '#D10F2B' }}>♥</span>
          <span style={{ color: fourColor ? '#1257C9' : '#D10F2B' }}>♦</span>
          <span style={{ color: fourColor ? '#11823B' : '#111' }}>♣</span>
          {fourColor ? ' 4 צבעים' : ' 2 צבעים'}
        </button>
      </div>

      <div
        className={styles.pot}
        ref={(el) => {
          if (el) anchors.current.set('__pot', el);
        }}
        data-hot={view.pot >= 600 ? '' : undefined}
      >
        {view.pot > 0 && (
          <>
            קופה <strong>{chips(view.pot)}</strong>
          </>
        )}
      </div>

      {view.seats.map((s) => {
        const p = byId.get(s.id);
        const bubble = bubbleFor(s.id);
        const active = view.toActId === s.id;
        const won = showdown ? (view.lastHand!.won[s.id] ?? 0) : 0;
        return (
          <div
            key={s.id}
            className={styles.seat}
            ref={(el) => {
              if (el) anchors.current.set(s.id, el);
            }}
            data-active={active ? '' : undefined}
            data-folded={s.folded && s.inHand ? '' : undefined}
            data-out={s.out ? '' : undefined}
            data-won={won > 0 ? '' : undefined}
            style={{ ['--c' as string]: p?.color ?? '#888' }}
          >
            {bubble && (
              <span key={view.event.seq} className={styles.bubble} data-kind={bubble.action}>
                {ACTION_TEXT[bubble.action ?? ''] ?? ''}
                {bubble.amount && bubble.action !== 'check' && bubble.action !== 'fold'
                  ? ` ${chips(bubble.amount)}`
                  : ''}
              </span>
            )}
            <div className={styles.avatar}>
              <Avatar value={p?.avatar} color={p?.color} />
              {view.buttonId === s.id && <span className={styles.btn}>D</span>}
            </div>
            <div className={styles.info}>
              <span className={styles.name}>{p?.name}</span>
              <span className={styles.stack}>{s.out ? 'בחוץ' : `${chips(s.stack)} 🪙`}</span>
            </div>
            {s.allIn && !s.out && <span className={styles.allin}>ALL-IN</span>}
            {s.cards && !showBar && (
              <div className={styles.faceUp}>
                {s.cards.map((c) => (
                  <PlayingCard key={c} card={c} size="sm" fourColor={fourColor} />
                ))}
              </div>
            )}
            {s.handName && !showBar && <span className={styles.handName}>{s.handName}</span>}
            {won > 0 && <span className={styles.won}>{ltr(`+${chips(won)}`)}</span>}
          </div>
        );
      })}

      {view.runout && !waiting && <div className={styles.runout}>🔥 ALL-IN! 🔥</div>}

      {showdown && view.lastHand!.showdown && view.lastHand!.pots[0] && (
        <div className={styles.showdown} key={view.lastHand!.handNo}>
          {view.lastHand!.pots.map((pot, i) => (
            <div key={i} className={i === 0 ? styles.mainPot : styles.sidePot}>
              <span className={styles.winners}>
                {joinNodes(
                  pot.winners.map((id) => <PlayerTag key={id} player={byId.get(id)} />),
                  ' + ',
                )}
              </span>
              <span>
                {i > 0 ? 'קופה צדדית ' : ''}
                {chips(pot.amount)} 🪙
              </span>
              {pot.handName && <span className={styles.bigHand}>{pot.handName}</span>}
            </div>
          ))}
        </div>
      )}

      {showBar && (
        <CardsBar
          seats={barSeats}
          board={view.board}
          byId={byId}
          finished={!!showdown}
          won={showdown ? contestedWins(view.lastHand!.pots) : {}}
          fourColor={fourColor}
        />
      )}

      {waiting && (
        <div className={styles.waiting}>
          <b>💸 {waiting.map(nameOf).join(', ')}</b>
          <span>{waiting.length > 1 ? 'יכולים' : 'יכול/ה'} להוסיף צ׳יפים בטלפון. מחכים רגע...</span>
        </div>
      )}

      {line && !showBar && !waiting && (
        <div className={styles.subtitle} key={line.seq}>
          {view.dealer === 'female' ? '👩‍💼' : '🤵'} {line.text}
        </div>
      )}

      {view.done && <div className={styles.done}>🏁 המושב נגמר! סופרים צ׳יפים...</div>}
    </div>
  );
}

/** What each player took from pots someone else could win too (not uncalled chips coming back). */
function contestedWins(pots: PublicPokerPot[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const pot of pots) {
    if (pot.eligible.length < 2) continue;
    for (const [id, amount] of Object.entries(pot.shares)) out[id] = (out[id] ?? 0) + amount;
  }
  return out;
}

/**
 * Bottom bar with every live player's cards (all-in run-out and showdown): the
 * hand each one holds right now, the chance to win while cards are still to
 * come, who leads, and at the end who takes the pot.
 */
function CardsBar({
  seats,
  board,
  byId,
  finished,
  won,
  fourColor,
}: {
  seats: PublicPokerState['seats'];
  board: string[];
  byId: Map<string, PublicPlayer>;
  finished: boolean;
  won: Record<string, number>;
  fourColor: boolean;
}) {
  const hands = useMemo(
    () => Object.fromEntries(seats.map((s) => [s.id, s.cards ?? []])),
    // Recompute only when the cards or the board change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seats.map((s) => s.id + (s.cards ?? []).join('')).join('|')],
  );
  const boardKey = board.join('');
  const odds = useMemo(
    () => (finished || board.length >= 5 ? null : winOdds(hands, board)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hands, boardKey, finished],
  );
  const leaders = useMemo(
    () => (finished ? [] : currentLeaders(hands, board)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hands, boardKey, finished],
  );
  const winners = finished
    ? seats.filter((s) => (won[s.id] ?? 0) > 0).map((s) => s.id)
    : board.length >= 5
      ? leaders
      : [];
  return (
    <div
      className={styles.cardsBar}
      data-finished={finished ? '' : undefined}
      // Many all-ins: each hand gets a smaller tile so everyone always fits (stage 11).
      data-layout={seats.length <= 3 ? undefined : seats.length <= 6 ? 'tiles' : 'grid'}
      style={{
        ['--cols' as string]: seats.length <= 6 ? seats.length : Math.ceil(seats.length / 2),
      }}
    >
      <span className={styles.cardsBarTitle}>
        {finished ? '🃏 הקלפים של כולם' : board.length >= 5 ? '🏁 הריבר!' : '🔥 אול-אין: מי ינצח?'}
      </span>
      {seats.map((s) => {
        const p = byId.get(s.id);
        const value = evaluateHand([...(s.cards ?? []), ...board]);
        const isWinner = winners.includes(s.id);
        const isLeader = !finished && leaders.includes(s.id);
        const lost = (finished || board.length >= 5) && !isWinner;
        const pct = odds ? Math.round((odds[s.id] ?? 0) * 100) : null;
        return (
          <div
            key={s.id}
            className={styles.barHand}
            data-win={isWinner ? '' : undefined}
            data-lead={isLeader && !isWinner ? '' : undefined}
            data-lost={lost ? '' : undefined}
            style={{ ['--c' as string]: p?.color ?? '#888' }}
          >
            <div className={styles.barWho}>
              <Avatar value={p?.avatar} color={p?.color} />
              <span className={styles.barName}>{p?.name}</span>
            </div>
            <div className={styles.barCards}>
              {(s.cards ?? []).map((c) => (
                <PlayingCard
                  key={c}
                  card={c}
                  size="md"
                  fourColor={fourColor}
                  highlight={board.length >= 3 && value.best.includes(c) && !lost}
                />
              ))}
            </div>
            <div className={styles.barInfo}>
              <span className={styles.barHandName}>{value.name}</span>
              {pct !== null && (
                <span className={styles.barOdds}>
                  <span className={styles.barOddsFill} style={{ width: `${pct}%` }} />
                  <b>{pct}%</b> לנצח
                </span>
              )}
              {isWinner && (
                <span className={styles.barWon}>
                  🏆 {finished && won[s.id] ? `לוקח/ת ${chips(won[s.id])}` : 'מנצח/ת!'}
                </span>
              )}
              {isLeader && !isWinner && <span className={styles.barLead}>👑 מוביל/ה כרגע</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
