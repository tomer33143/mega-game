'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CardHand } from '@/components/cards/CardHand';
import { NewCards } from '@/components/cards/NewCards';
import { PANEL_POWERS, TITLE_INFO, groupName, powerName } from '@/components/cards/president';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { useHostClock } from '@/components/ui/useHostClock';
import { PRES_EXCHANGE_SECONDS, PRES_QUAD, PRES_TURN_SECONDS } from '@/lib/economy/config';
import { beats, readPlay } from '@/lib/games/president/module';
import { PrivatePresidentState, PublicPlayer, PublicPresidentState } from '@/lib/protocol';
import { soundManager, vibrate } from '@/lib/sound';
import styles from './CardsPhone.module.css';
import own from './PresidentPhone.module.css';

/**
 * Stage 9, "פרזידנט" on the phone. In a turn: the hand sorted 3 → joker with the cards
 * that can go down lit, "שים" (or "✂️ חתוך!" for a 2 or a joker) and a big "פס". In the
 * exchange the president (and the vice) get a switch at the top: the request panel
 * (every value, a red flash when the asshole does not have it) or negotiation (the
 * asshole offers a card, "אשר וקח" or "שלילה"); then they pick the cards to give back.
 */
export function PresidentPhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicPresidentState;
  me: PrivatePresidentState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const myColor = byId.get(meId)?.color ?? '#22e3ff';
  const seat = view.seats.find((s) => s.id === meId);
  const swap = me?.swap ?? null;
  const myTurn = !!me?.myTurn;
  const swapActive =
    !!swap &&
    ((swap.role === 'top' && swap.step !== 'done') ||
      (swap.role === 'bottom' && swap.step === 'take' && swap.mode === 'veto' && !swap.offer));
  const active = myTurn || swapActive;
  const now = useHostClock(view.now, active, 200);
  const deadline = myTurn ? view.turnEndsAt : view.stageEndsAt;
  const total = (myTurn ? PRES_TURN_SECONDS : PRES_EXCHANGE_SECONDS) * 1000;
  const left = active && deadline ? Math.max(0, deadline - now) : 0;

  const [sel, setSel] = useState<string[]>([]);
  useEffect(() => setSel([]), [view.stage, view.turn, view.top?.at, swap?.step, swap?.mode]);
  useEffect(() => {
    if (!myTurn) return;
    vibrate([30, 40, 30]);
    soundManager.effect('turn');
  }, [myTurn]);
  // The panel: a value the asshole does not have flashes red.
  const [miss, setMiss] = useState<number | null>(null);
  const askAt = swap?.ask?.at;
  useEffect(() => {
    if (!swap?.ask) return;
    if (swap.ask.ok) {
      soundManager.effect('card');
      vibrate(20);
      return;
    }
    soundManager.effect('wrong');
    vibrate([60, 40, 60]);
    setMiss(swap.ask.power);
    const t = window.setTimeout(() => setMiss(null), 1400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askAt]);

  const tapCard = (c: string) => {
    vibrate(8);
    setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));
  };

  // What the president gave me, big, and through the next stage too.
  const gift = me?.gift ?? null;
  const [giftAt, setGiftAt] = useState(0);
  const giftKey = gift?.at ?? 0;
  useEffect(() => {
    // An old gift (the page was reloaded mid-round) is not news.
    if (!giftKey || view.now - giftKey > 4000) return;
    setGiftAt(giftKey);
    soundManager.effect('card');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [giftKey]);
  const giftNote = gift && giftAt === gift.at && (
    <NewCards cards={gift.cards} at={giftAt} from={`מ-${name(gift.from)}`} ms={4200} />
  );
  const giftLit = gift && view.now - gift.at < 15_000 ? gift.cards : null;

  if (!me) {
    return (
      <div className={styles.root}>
        <p className={styles.big}>👀 צופים</p>
        <p className={styles.small}>השולחן מלא. הביטו בטלוויזיה.</p>
      </div>
    );
  }

  const title = seat?.title ? TITLE_INFO[seat.title] : null;
  const corner = (
    <span className={styles.corner} style={title ? { borderColor: title.color } : undefined}>
      {title ? title.icon : '🃏'} {seat?.score ?? 0}
      <small>נקודות</small>
    </span>
  );

  // --- Between rounds and at the end ---------------------------------------------------
  if ((view.stage === 'roundEnd' || view.stage === 'over') && view.roundResult) {
    const r = view.roundResult;
    const mine = r.titles[meId];
    const sorted = [...view.seats].sort((a, b) => b.score - a.score);
    const over = view.stage === 'over';
    return (
      <div className={styles.root} style={{ ['--me' as string]: myColor }}>
        <p className={styles.big}>
          {over
            ? view.winner === meId
              ? '🏆 ניצחת!'
              : `🏆 ${name(view.winner)} ניצח/ה`
            : `${TITLE_INFO[mine].icon} ${TITLE_INFO[mine].name}`}
        </p>
        {!over && (
          <p className={styles.status} data-kind={mine === 'asshole' ? 'bad' : 'good'}>
            +{r.points[meId]} נקודות{r.multiplier > 1 ? ` (×${r.multiplier})` : ''}
            {view.round < view.rounds ? ` · סיבוב ${view.round + 1} מתחיל עוד רגע` : ''}
          </p>
        )}
        <div className={styles.revealList}>
          {sorted.map((s) => (
            <div key={s.id} data-me={s.id === meId ? '' : undefined}>
              <span>
                {TITLE_INFO[r.titles[s.id]]?.icon} {name(s.id)}
              </span>
              <span>{s.score}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // --- The exchange ----------------------------------------------------------------------
  if (view.stage === 'exchange') {
    if (!swap || swap.step === 'done') {
      const pairs = view.exchange ?? [];
      return (
        <div className={styles.root} data-play="" style={{ ['--me' as string]: myColor }}>
          <div className={styles.head}>
            {corner}
            <p className={styles.status}>
              {swap?.role === 'bottom' && swap.received.length
                ? `קיבלת מ-${name(swap.other)}: ${swap.received.length} קלפים`
                : swap?.role === 'top'
                  ? 'ההחלפה שלך הושלמה ✓'
                  : '🔄 החלפות: ' +
                    pairs.map((p) => `${name(p.top)} ← ${name(p.bottom)}`).join(' · ')}
            </p>
          </div>
          <div className={styles.handArea}>
            <CardHand
              cards={me.hand}
              color={myColor}
              disabled
              fresh={giftLit}
              tags={Object.fromEntries((swap?.received ?? []).map((c) => [c, 'קיבלת']))}
            />
          </div>
          {giftNote}
          <div className={styles.actions}>
            <p className={styles.hint}>מחכים שכל ההחלפות ייגמרו</p>
          </div>
        </div>
      );
    }

    if (swap.role === 'top') {
      const got = Object.fromEntries(swap.got.map((c) => [c, 'חדש']));
      return (
        <div className={styles.root} data-play="" style={{ ['--me' as string]: myColor }}>
          <div className={styles.head}>
            {corner}
            <p className={styles.status}>
              {swap.step === 'give'
                ? `בחר/י ${swap.need === 1 ? 'קלף' : `${swap.need} קלפים`} להעביר ל-${name(swap.other)}`
                : `קח/י ${swap.need === 1 ? 'קלף' : `${swap.need} קלפים`} מ-${name(swap.other)} (${swap.got.length}/${swap.need})`}
            </p>
            <div className={styles.timer}>
              <i style={{ width: `${(left / total) * 100}%` }} />
            </div>
            {swap.step === 'take' && (
              <div className={own.switch} role="tablist">
                <button
                  type="button"
                  data-on={swap.mode === 'panel' ? '' : undefined}
                  onClick={() => onAction({ type: 'mode', mode: 'panel' })}
                >
                  🎛️ פאנל דרישה
                </button>
                <button
                  type="button"
                  data-on={swap.mode === 'veto' ? '' : undefined}
                  onClick={() => onAction({ type: 'mode', mode: 'veto' })}
                >
                  🤝 מו״מ ושלילה
                </button>
              </div>
            )}
          </div>

          <div className={styles.table}>
            {swap.step === 'give' ? (
              <span className={styles.tableLabel}>
                {sel.length}/{swap.need} נבחרו · {name(swap.other)} חייב/ת לקבל אותם
              </span>
            ) : swap.mode === 'panel' ? (
              <div className={own.panel}>
                {PANEL_POWERS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={own.value}
                    data-miss={miss === p ? '' : undefined}
                    data-red={p === 16 ? '' : undefined}
                    onClick={() => {
                      vibrate(10);
                      onAction({ type: 'ask', power: p });
                    }}
                  >
                    {powerName(p)}
                  </button>
                ))}
                {miss !== null && (
                  <span className={own.missText} key={askAt}>
                    אין ל-{name(swap.other)} {powerName(miss)}
                  </span>
                )}
              </div>
            ) : swap.offer ? (
              <div className={own.offer}>
                <PlayingCard card={swap.offer} size="md" />
                <div className={own.offerBtns}>
                  <button
                    type="button"
                    className={styles.btn}
                    data-c="green"
                    onClick={() => {
                      vibrate(20);
                      onAction({ type: 'accept' });
                    }}
                  >
                    ✓ אשר וקח
                  </button>
                  <button
                    type="button"
                    className={styles.btn}
                    data-c="red"
                    onClick={() => {
                      vibrate([40, 30, 40]);
                      onAction({ type: 'veto' });
                    }}
                  >
                    ✗ שלילה
                  </button>
                </div>
              </div>
            ) : (
              <span className={styles.tableLabel}>
                🗣️ תגיד/י ל-{name(swap.other)} בקול מה את/ה רוצה. מחכים שיגיש/תגיש קלף
                {swap.vetoed.length ? ` · ${swap.vetoed.length} נשללו` : ''}
              </span>
            )}
          </div>

          <div className={styles.handArea}>
            <CardHand
              cards={me.hand}
              selected={sel}
              onTap={(c) => {
                if (swap.step !== 'give') return;
                if (!sel.includes(c) && sel.length >= swap.need) return;
                tapCard(c);
              }}
              tags={got}
              fresh={swap.got[swap.got.length - 1] ?? null}
              disabled={swap.step !== 'give'}
              color={myColor}
            />
          </div>
          <div className={styles.actions}>
            {swap.step === 'give' && (
              <button
                type="button"
                className={styles.btn}
                data-c="purple"
                disabled={sel.length !== swap.need}
                onClick={() => {
                  soundManager.effect('whoosh');
                  onAction({ type: 'give', cards: sel });
                  setSel([]);
                }}
              >
                העבר ל-{name(swap.other)}
              </button>
            )}
          </div>
        </div>
      );
    }

    // The bottom of a pair.
    const canOffer = swap.step === 'take' && swap.mode === 'veto' && !swap.offer;
    const tags: Record<string, string> = Object.fromEntries(swap.vetoed.map((c) => [c, 'VETOED']));
    if (swap.offer) tags[swap.offer] = 'הוגש';
    return (
      <div className={styles.root} data-play="" style={{ ['--me' as string]: myColor }}>
        <div className={styles.head}>
          {corner}
          <p className={styles.status}>
            {swap.step === 'give'
              ? `${name(swap.other)} בוחר/ת קלפים להחזיר לך`
              : swap.mode === 'panel'
                ? `${name(swap.other)} דורש/ת קלפים מהפאנל (${swap.got.length}/${swap.need})`
                : swap.offer
                  ? `מחכים ש-${name(swap.other)} יאשר/תאשר או ישלול/תשלול`
                  : `הגש/י קלף ל-${name(swap.other)} (${swap.got.length}/${swap.need})`}
          </p>
          {canOffer && (
            <div className={styles.timer}>
              <i style={{ width: `${(left / total) * 100}%` }} />
            </div>
          )}
        </div>
        <div className={styles.table}>
          {swap.got.length ? (
            <div className={styles.group}>
              {swap.got.map((c) => (
                <PlayingCard key={c} card={c} size="sm" />
              ))}
            </div>
          ) : null}
          <span className={styles.tableLabel}>
            {swap.got.length ? 'נלקחו ממך' : '💩 אסול נותן/ת קודם. ככה זה'}
          </span>
        </div>
        <div className={styles.handArea}>
          <CardHand
            cards={me.hand}
            selected={sel}
            onTap={(c) => {
              if (!canOffer || swap.vetoed.includes(c)) return;
              vibrate(8);
              setSel((s) => (s[0] === c ? [] : [c]));
            }}
            tags={tags}
            dim={swap.vetoed}
            disabled={!canOffer}
            color={myColor}
          />
        </div>
        <div className={styles.actions}>
          {canOffer && (
            <button
              type="button"
              className={styles.btn}
              data-c="purple"
              disabled={sel.length !== 1}
              onClick={() => {
                soundManager.effect('card');
                onAction({ type: 'offer', card: sel[0] });
                setSel([]);
              }}
            >
              הגש ל-{name(swap.other)}
            </button>
          )}
        </div>
      </div>
    );
  }

  // --- Playing ----------------------------------------------------------------------------
  return (
    <PlayView
      view={view}
      me={me}
      sel={sel}
      setSel={setSel}
      tapCard={tapCard}
      name={name}
      myColor={myColor}
      corner={corner}
      left={left}
      total={total}
      onAction={onAction}
      gift={giftLit}
      giftNote={giftNote}
    />
  );
}

function PlayView({
  view,
  me,
  sel,
  setSel,
  tapCard,
  name,
  myColor,
  corner,
  left,
  total,
  onAction,
  gift,
  giftNote,
}: {
  gift: string[] | null;
  giftNote: React.ReactNode;
  view: PublicPresidentState;
  me: PrivatePresidentState;
  sel: string[];
  setSel: (s: string[]) => void;
  tapCard: (c: string) => void;
  name: (id: string | null | undefined) => string;
  myColor: string;
  corner: React.ReactNode;
  left: number;
  total: number;
  onAction: (action: unknown) => void;
}) {
  const ok = sel.length > 0 && beats(sel, view.top);
  const group = sel.length ? readPlay(sel) : null;
  const dim = useMemo(
    () => (me.myTurn ? me.hand.filter((c) => !me.playable.includes(c)) : []),
    [me.hand, me.playable, me.myTurn],
  );
  const top = view.top;
  // Four of one value cut: at once, or completing what lies on the pile.
  const quad =
    ok &&
    !!group &&
    !group.cut &&
    sel.length + (top && group.power === top.power ? view.sameCount : 0) >= PRES_QUAD;
  const cuts = !!group?.cut || quad;
  const status =
    view.stage === 'intro'
      ? '🃏 מחלקים את כל החפיסה...'
      : view.stage === 'threes'
        ? view.finalRound
          ? `🔥 סיבוב גמר: ניקוד ×${view.multiplier}!`
          : `סיבוב ${view.round}: כולם זורקים את ה-3 למרכז`
        : me.myTurn
          ? top
            ? `התור שלך: ${groupName(top.cards.length, top.power)} או יותר (אותו דבר מדלג!), או פס`
            : 'התור שלך: פותח/ת סבב, שים/י מה שתרצה'
          : `התור של ${name(view.turn)}`;

  return (
    <div className={styles.root} data-play="" style={{ ['--me' as string]: myColor }}>
      <div className={styles.head}>
        {corner}
        <p className={styles.status}>{status}</p>
        {me.myTurn && (
          <div className={styles.timer}>
            <i style={{ width: `${(left / total) * 100}%` }} />
          </div>
        )}
      </div>

      <div className={styles.table}>
        {top ? (
          <div className={styles.pileCol}>
            <div className={styles.group}>
              {top.cards.map((c) => (
                <PlayingCard key={c} card={c} size="sm" />
              ))}
            </div>
            <span className={styles.tableLabel}>{name(top.by)}</span>
          </div>
        ) : (
          <span className={styles.tableLabel}>
            {view.cut && view.stage === 'turn' ? '✂️ הערימה נחתכה · ' : ''}
            סיבוב {view.round}/{view.rounds}
          </span>
        )}
      </div>

      <div className={styles.handArea}>
        <CardHand
          cards={me.hand}
          selected={sel}
          onTap={me.myTurn ? tapCard : undefined}
          dim={dim}
          fresh={gift}
          tags={Object.fromEntries((gift ?? []).map((c) => [c, 'קיבלת']))}
          disabled={!me.myTurn}
          color={myColor}
        />
      </div>
      {giftNote}

      <div className={styles.actions}>
        {me.myTurn && (
          <>
            <button
              type="button"
              className={styles.btn}
              data-c={cuts ? 'red' : 'green'}
              disabled={!ok}
              onClick={() => {
                soundManager.effect(cuts ? 'slash' : 'card');
                vibrate(cuts ? [40, 30, 80] : 20);
                onAction({ type: 'play', cards: sel });
                setSel([]);
              }}
            >
              {quad ? '✂️ רביעייה!' : cuts ? '✂️ חתוך!' : sel.length ? `שים ${sel.length}` : 'שים'}
            </button>
            {me.canPass && (
              <button
                type="button"
                className={`${styles.btn} ${own.pass}`}
                data-c="grey"
                onClick={() => {
                  vibrate(15);
                  onAction({ type: 'pass' });
                  setSel([]);
                }}
              >
                פס
              </button>
            )}
          </>
        )}
        {!me.myTurn && (
          <p className={styles.hint}>
            {me.hand.length ? `${me.hand.length} קלפים ביד` : '🎉 סיימת! מחכים לשאר'}
          </p>
        )}
      </div>
    </div>
  );
}
