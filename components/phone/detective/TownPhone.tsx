'use client';

import React, { useEffect, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { SecretCard } from '@/components/detective/SecretCard';
import { useHostClock } from '@/components/ui/useHostClock';
import type { PublicPlayer } from '@/lib/protocol';
import type { PrivateTownState, PublicTownState, TownRole } from '@/lib/protocol/town';
import styles from './Detective.module.css';
import { Center, Countdown, Shell, VotePick } from './shared';
import town from './TownPhone.module.css';

const ROLE: Record<TownRole, { name: string; job: string; ask: string; yes: string; no: string }> =
  {
    killer: {
      name: 'רוצח/ת',
      job: 'בכל לילה בוחרים קורבן. ביום משחקים תמימים',
      ask: 'להרוג את',
      yes: 'להרוג',
      no: 'לא להרוג',
    },
    cop: {
      name: 'שוטר/ת',
      job: 'בכל לילה שומרים על מישהו, אפילו עליך',
      ask: 'לשמור על',
      yes: 'לשמור',
      no: 'לא לשמור',
    },
    citizen: {
      name: 'תושב/ת',
      job: 'מגלים מי הרוצח/ת ומצביעים',
      ask: 'לחשוד ב-',
      yes: 'לחשוד',
      no: 'לא לחשוד',
    },
  };

/**
 * Stage 19, "עיירה" on the phone. At night every phone has the same people in the same places,
 * then the same two buttons: from the couch a killer, the cop and a citizen look alike.
 * No sound or vibration at night, for the same reason.
 */
export function TownPhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicTownState;
  me: PrivateTownState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string) => byId.get(id)?.name ?? '?';
  const card = me?.card ?? null;
  const front = card && (
    <>
      <b className={styles.word}>{ROLE[card.role].name}</b>
      <span className={styles.hint}>
        {card.partners.length
          ? `השותף/ה: ${card.partners.map(name).join(', ')}`
          : ROLE[card.role].job}
      </span>
    </>
  );
  const small = front && <SecretCard>{front}</SecretCard>;

  if (view.stage === 'setup')
    return (
      <Center>
        <span className={styles.emoji}>🏘️</span>
        <h2>עיירה</h2>
        <p>בוחרים בטלוויזיה כמה רוצחים יהיו</p>
      </Center>
    );
  if (view.stage === 'dealing') {
    if (!view.dealt || !card) return <Countdown now={view.now} endsAt={view.endsAt} />;
    return (
      <Center>
        <h2>התפקיד הסודי שלך</h2>
        <SecretCard big onPeeked={() => onAction({ type: 'seen' })}>
          {front}
        </SecretCard>
        <p>מכסים את המסך עם היד השנייה, מציצים ומשחררים</p>
      </Center>
    );
  }
  if (view.stage === 'over' && view.result) {
    const { winner, killers, cop } = view.result;
    const won = winner !== null && (winner === 'killers') === killers.includes(meId);
    return (
      <Center>
        <span className={styles.emoji}>{winner === null ? '🤝' : won ? '🏆' : '😵'}</span>
        <h2>{winner === null ? 'נגמר בלי מנצחים' : won ? 'ניצחת!' : 'הפעם לא'}</h2>
        <p>
          {winner === 'town'
            ? 'העיירה העיפה את כל הרוצחים'
            : winner === 'killers'
              ? killers.length > 1
                ? 'הרוצחים השתלטו על העיירה'
                : 'הרוצח/ת השתלט/ה על העיירה'
              : 'אף אחד לא מקבל פרס'}
        </p>
        <p className={styles.big}>
          {killers.length > 1 ? 'הרוצחים' : 'הרוצח/ת'}: <b>{killers.map(name).join(', ')}</b>
        </p>
        <p className={styles.big}>
          השוטר/ת: <b>{name(cop)}</b>
        </p>
      </Center>
    );
  }
  if (view.out.includes(meId))
    return (
      <Center>
        <span className={styles.emoji}>👻</span>
        <h2 className={styles.outTitle}>את/ה בחוץ</h2>
        <p className={styles.big}>לא מדברים ולא מגלים כלום!</p>
        <p>ממשיכים לראות הכל בטלוויזיה.</p>
      </Center>
    );
  if (view.vote)
    return (
      <Shell
        card={small}
        title={view.vote.runoff ? '⚖️ תיקו! מצביעים שוב' : '🗳️ מי הרוצח/ת?'}
        sub={<Left view={view} />}
      >
        <VotePick
          vote={view.vote}
          meId={meId}
          myVote={me?.myVote ?? null}
          byId={byId}
          onVote={(target) => onAction({ type: 'vote', target })}
        />
      </Shell>
    );
  if (view.stage === 'night' && me?.night && card)
    return (
      <Shell card={small} title="🌙 לילה" sub={<Left view={view} />}>
        <NightPick
          key={view.night}
          meId={meId}
          view={view}
          role={card.role}
          partners={card.partners}
          night={me.night}
          byId={byId}
          onAction={onAction}
        />
      </Shell>
    );
  if (view.stage === 'talk')
    return (
      <Shell card={small} title="💬 מדברים" sub={<Left view={view} />}>
        <Center>
          <span className={styles.emoji}>🤔</span>
          <h2>מי הרוצח/ת?</h2>
          <p>מתווכחים בקול, ואז מצביעים</p>
        </Center>
      </Shell>
    );
  return (
    <Shell card={small} title="📺 מסתכלים בטלוויזיה">
      <Center>
        <span className={styles.emoji}>{view.stage === 'morning' ? '🌅' : '🥁'}</span>
      </Center>
    </Shell>
  );
}

function Left({ view }: { view: PublicTownState }) {
  const now = useHostClock(view.now, true, 250);
  return <>עוד {Math.max(0, Math.ceil(((view.endsAt ?? now) - now) / 1000))} שניות</>;
}

function NightPick({
  meId,
  view,
  role,
  partners,
  night,
  byId,
  onAction,
}: {
  meId: string;
  view: PublicTownState;
  role: TownRole;
  partners: string[];
  night: NonNullable<PrivateTownState['night']>;
  byId: Map<string, PublicPlayer>;
  onAction: (action: unknown) => void;
}) {
  const [asked, setAsked] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const words = ROLE[role];
  const alive = view.playerIds.filter((id) => !view.out.includes(id));
  const mate = partners.find((id) => alive.includes(id));
  const waiting = !!mate && night.suggester !== meId;
  const suggested = waiting && !night.done ? night.suggestion : null;
  const turn = `${night.suggester}:${night.done}`;
  useEffect(() => {
    setAsked(null);
    setNote(null);
  }, [turn]);

  const problem = (id: string): string | null => {
    if (role === 'killer') {
      if (night.done && mate) return 'כבר הוחלט הלילה';
      if (waiting) return 'מחכים להצעה של השותף/ה';
      if (id === meId || partners.includes(id)) return 'אי אפשר לבחור רוצח/ת';
      return null;
    }
    if (role === 'cop') return id === night.notAgain ? 'לא אותו אדם פעמיים ברצף' : null;
    return id === meId ? 'אי אפשר לבחור את עצמך' : null;
  };

  const target = suggested ?? asked;
  if (target)
    return (
      <div className={town.ask}>
        <span className={town.face}>
          <Avatar value={byId.get(target)?.avatar ?? '❔'} color={byId.get(target)?.color} />
        </span>
        <h2>
          {words.ask} <bdi>{byId.get(target)?.name}</bdi>?
        </h2>
        <div className={town.two}>
          {[true, false].map((yes) => (
            <button
              key={String(yes)}
              type="button"
              onClick={() => {
                if (suggested)
                  onAction({ type: 'answer', night: view.night, target: suggested, yes });
                else if (yes) onAction({ type: 'pick', night: view.night, target });
                setAsked(null);
              }}
            >
              {yes ? words.yes : words.no}
            </button>
          ))}
        </div>
      </div>
    );

  const picked = night.pick ? byId.get(night.pick)?.name : null;
  const line =
    note ??
    (picked
      ? mate && role === 'killer'
        ? night.done
          ? `הוחלט: ${picked}`
          : `הצעת: ${picked}. מחכים לתשובה`
        : `בחרת: ${picked}. אפשר לשנות`
      : waiting
        ? 'השותף/ה מציע/ה ראשון/ה'
        : role === 'killer'
          ? 'את מי להרוג?'
          : role === 'cop'
            ? 'על מי לשמור?'
            : 'במי את/ה חושד/ת?');
  return (
    <>
      <p className={town.line}>{line}</p>
      <div className={styles.people} data-many={alive.length > 6 ? '' : undefined}>
        {alive.map((id) => {
          const p = byId.get(id);
          return (
            <button
              key={id}
              type="button"
              style={{ ['--c' as string]: p?.color }}
              onClick={() => {
                const no = problem(id);
                setNote(no);
                if (!no) setAsked(id);
              }}
            >
              <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
              <span>{p?.name ?? '?'}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
