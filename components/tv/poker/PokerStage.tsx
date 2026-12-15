'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { PublicPlayer, PublicPokerState } from '@/lib/protocol';
import { speakDealer } from './dealerVoice';
import { PokerScene } from './PokerScene';
import styles from './PokerStage.module.css';
import { Avatar, joinNodes, PlayerTag } from '@/components/avatar';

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

/** What the dealer says for each table event. */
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
  const anchors = useRef(new Map<string, HTMLElement>());
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const nameOf = (id: string) => byId.get(id)?.name ?? '';
  const colors = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p.color])), [players]);

  // Dealer voice + subtitle, once per event.
  const [line, setLine] = useState<{ text: string; seq: number } | null>(null);
  const prevRef = useRef<PublicPokerState | null>(null);
  const lastSeq = useRef(-1);
  useEffect(() => {
    if (view.event.seq === lastSeq.current) return;
    const first = lastSeq.current === -1;
    lastSeq.current = view.event.seq;
    const text = dealerLine(view, prevRef.current, (id) => byId.get(id)?.name ?? '');
    prevRef.current = view;
    if (!text || (first && view.event.type !== 'hand')) return;
    setLine({ text, seq: view.event.seq });
    speakDealer(text, view.dealer);
  }, [view, byId]);
  useEffect(() => {
    if (!line) return;
    const t = setTimeout(() => setLine(null), 3800);
    return () => clearTimeout(t);
  }, [line]);

  const showdown = view.step === 'showdown' && view.lastHand;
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
          {view.dealer === 'female' ? '👩‍💼 הדילרית' : '🤵 הדילר'}
        </span>
        {lowQuality && <span className={styles.lowQ}>איכות חסכונית</span>}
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
            {s.cards && (
              <div className={styles.faceUp}>
                {s.cards.map((c) => (
                  <PlayingCard key={c} card={c} size="sm" />
                ))}
              </div>
            )}
            {s.handName && <span className={styles.handName}>{s.handName}</span>}
            {won > 0 && <span className={styles.won}>+{chips(won)}</span>}
          </div>
        );
      })}

      {view.runout && <div className={styles.runout}>🔥 ALL-IN! 🔥</div>}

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

      {line && (
        <div className={styles.subtitle} key={line.seq}>
          {view.dealer === 'female' ? '👩‍💼' : '🤵'} {line.text}
        </div>
      )}

      {view.done && <div className={styles.done}>🏁 המושב נגמר! סופרים צ׳יפים...</div>}
    </div>
  );
}
