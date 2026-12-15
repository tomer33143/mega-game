'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { PublicEveningState, PublicPlayer } from '@/lib/protocol';
import { soundManager, vibrate } from '@/lib/sound';
import { PhoneSheet } from './PhoneSheet';
import styles from './ExtrasPhone.module.css';
import { PlayerTag } from '@/components/avatar';

const chips = (n: number) => n.toLocaleString('he-IL');

interface Common {
  evening: PublicEveningState;
  meId: string;
  players: PublicPlayer[];
  balance: number;
}

const others = (players: PublicPlayer[], meId: string) => players.filter((p) => p.id !== meId);

/* ------------------------------------------------------------------------- */
/* Head-to-head challenges (betting phase)                                    */
/* ------------------------------------------------------------------------- */

export function ChallengeBox({
  evening,
  meId,
  players,
  balance,
  onSend,
  onRespond,
}: Common & {
  onSend: (toId: string, amount: number) => void;
  onRespond: (challengeId: string, accept: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const { challenges, challengeAmounts } = evening.extras;
  const nameOf = (id: string) => players.find((p) => p.id === id);
  const incoming = challenges.filter((c) => c.toId === meId && c.status === 'pending');
  const mine = challenges.find(
    (c) =>
      (c.fromId === meId && ['pending', 'accepted'].includes(c.status)) ||
      (c.toId === meId && c.status === 'accepted'),
  );
  const lastMine = [...challenges].reverse().find((c) => c.fromId === meId);

  useEffect(() => {
    if (incoming.length) vibrate([40, 60, 40]);
  }, [incoming.length]);

  return (
    <div className={styles.box}>
      <PhoneSheet open={incoming.length > 0} tone="red" title="⚔️ הוזמנת לדו-קרב!">
        {incoming.map((c) => {
          const from = nameOf(c.fromId);
          return (
            <div key={c.id} className={styles.incoming}>
              <p>
                ⚔️{' '}
                <strong>
                  <PlayerTag player={from} />
                </strong>{' '}
                מאתגר/ת אותך לדו-קרב על <strong>{chips(c.amount)}</strong> 🪙
              </p>
              <p className={styles.small}>מי שמסיים/ת גבוה יותר בדירוג לוקח/ת את שניהם</p>
              <div className={styles.row}>
                <button
                  type="button"
                  className={styles.accept}
                  disabled={balance < c.amount}
                  onClick={() => {
                    vibrate([30, 30, 80]);
                    soundManager.effect('fire');
                    onRespond(c.id, true);
                  }}
                >
                  {balance < c.amount ? 'אין מספיק צ׳יפים' : 'מקבל/ת! ⚔️'}
                </button>
                <button
                  type="button"
                  className={styles.decline}
                  onClick={() => onRespond(c.id, false)}
                >
                  לא הפעם
                </button>
              </div>
            </div>
          );
        })}
      </PhoneSheet>

      {mine ? (
        <p className={styles.status} data-live={mine.status === 'accepted' ? '' : undefined}>
          {mine.status === 'accepted'
            ? `⚔️ דו-קרב מול ${nameOf(mine.fromId === meId ? mine.toId : mine.fromId)?.name} על ${chips(mine.amount)}!`
            : `⏳ מחכים ש${nameOf(mine.toId)?.name} יענה/תענה...`}
        </p>
      ) : (
        <>
          {lastMine?.status === 'declined' && (
            <p className={styles.small}>{nameOf(lastMine.toId)?.name} סירב/ה לאתגר 🐔</p>
          )}
          <button
            type="button"
            className={styles.challengeBtn}
            disabled={balance < challengeAmounts[0]}
            onClick={() => setOpen(true)}
          >
            ⚔️ אתגר מישהו לדו-קרב
          </button>
          <PhoneSheet open={open} tone="red" title="⚔️ דו-קרב" onClose={() => setOpen(false)}>
            <div className={styles.picker}>
              <p className={styles.small}>את מי?</p>
              <div className={styles.players}>
                {others(players, meId).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    data-on={target === p.id ? '' : undefined}
                    style={{ ['--c' as string]: p.color }}
                    onClick={() => setTarget(p.id)}
                  >
                    <PlayerTag player={p} />
                  </button>
                ))}
              </div>
              <p className={styles.small}>על כמה?</p>
              <div className={styles.row}>
                {challengeAmounts.map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={styles.amount}
                    disabled={!target || balance < a}
                    onClick={() => {
                      if (!target) return;
                      vibrate(20);
                      onSend(target, a);
                      setOpen(false);
                    }}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
          </PhoneSheet>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Audience bets (non-bettors, right after the reveal)                        */
/* ------------------------------------------------------------------------- */

export function AudienceBox({
  evening,
  meId,
  players,
  balance,
  onBet,
}: Common & { onBet: (targetId: string, amount: number) => void }) {
  const a = evening.extras.audience;
  const myBet = a.bets[meId];
  const seated = evening.table?.buyIns ? Object.keys(evening.table.buyIns) : null;
  const iBetOnGame =
    (evening.betting?.amounts?.[meId] ?? 0) > 0 || (seated?.includes(meId) ?? false);
  const [target, setTarget] = useState<string | null>(null);
  const [amount, setAmount] = useState(a.min);
  const [sheetOpen, setSheetOpen] = useState(false);
  const closesAt = useMemo(
    () => (a.remainingMs === null ? null : Date.now() + a.remainingMs),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [a.open, a.remainingMs === null],
  );
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const secondsLeft = closesAt === null ? 0 : Math.max(0, Math.ceil((closesAt - now) / 1000));
  const nameOf = (id: string) => players.find((p) => p.id === id);

  if (myBet) {
    const t = nameOf(myBet.targetId);
    return (
      <div className={styles.box}>
        <p className={styles.status} data-live="">
          🎟️ הימור קהל: {chips(myBet.amount)} על <PlayerTag player={t} />
        </p>
      </div>
    );
  }
  const max = Math.min(a.max, balance);
  if (iBetOnGame || !a.open || secondsLeft === 0 || max < a.min) return null;

  return (
    <>
      <button type="button" className={styles.audienceBtn} onClick={() => setSheetOpen(true)}>
        🎟️ {seated ? 'הימור צופים: מי ירוויח הכי הרבה?' : 'הימור קהל: מי ינצח?'}
        <span className={styles.timer}>{secondsLeft}</span>
      </button>
      <PhoneSheet
        open={sheetOpen}
        tone="purple"
        title={
          <>
            🎟️ {seated ? 'צופים? נחשו מי ירוויח הכי הרבה!' : 'לא הימרת? נחשו מי ינצח!'}{' '}
            <span className={styles.timer}>{secondsLeft}</span>
          </>
        }
        onClose={() => setSheetOpen(false)}
      >
        <div className={styles.box} data-audience="">
          <div className={styles.players}>
            {others(players, meId)
              .filter((p) => !seated || seated.includes(p.id))
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-on={target === p.id ? '' : undefined}
                  style={{ ['--c' as string]: p.color }}
                  onClick={() => {
                    vibrate(8);
                    setTarget(p.id);
                  }}
                >
                  <PlayerTag player={p} />
                </button>
              ))}
          </div>
          <div className={styles.row}>
            {[a.min, Math.round((a.min + max) / 2), max]
              .filter((v, i, xs) => xs.indexOf(v) === i)
              .map((v) => (
                <button
                  key={v}
                  type="button"
                  className={styles.amount}
                  data-on={amount === v ? '' : undefined}
                  onClick={() => setAmount(v)}
                >
                  {v}
                </button>
              ))}
            <button
              type="button"
              className={styles.accept}
              disabled={!target}
              onClick={() => {
                if (!target) return;
                vibrate([20, 30, 60]);
                soundManager.chip(0.6);
                onBet(target, Math.min(max, amount));
                setSheetOpen(false);
              }}
            >
              המר!
            </button>
          </div>
          <p className={styles.small}>
            הקופה של הקהל מתחלקת בין מי שצדק. אף אחד לא צדק? כולם מקבלים בחזרה.
          </p>
        </div>
      </PhoneSheet>
    </>
  );
}

/* ------------------------------------------------------------------------- */
/* Results: near miss, duel and audience outcome for me                       */
/* ------------------------------------------------------------------------- */

export function ExtrasResultLines({
  evening,
  meId,
  players,
}: {
  evening: PublicEveningState;
  meId: string;
  players: PublicPlayer[];
}) {
  const x = evening.result?.extras;
  if (!x) return null;
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? '?';
  const lines: Array<{ key: string; text: string; tone: 'good' | 'bad' | 'meh' }> = [];

  if (x.nearMiss.includes(meId)) {
    lines.push({ key: 'near', text: '😱 כמעט! פספסת את הקופה במקום אחד', tone: 'bad' });
  }
  for (const c of x.challenges) {
    if (c.fromId !== meId && c.toId !== meId) continue;
    const rival = nameOf(c.fromId === meId ? c.toId : c.fromId);
    if (c.status === 'settled')
      lines.push(
        c.winnerId === meId
          ? { key: c.id, text: `⚔️ ניצחת בדו-קרב מול ${rival}: +${chips(c.amount)}`, tone: 'good' }
          : { key: c.id, text: `⚔️ הפסדת בדו-קרב מול ${rival}: −${chips(c.amount)}`, tone: 'bad' },
      );
    else if (c.status === 'refunded')
      lines.push({ key: c.id, text: `⚔️ תיקו בדו-קרב מול ${rival}, ההימור הוחזר`, tone: 'meh' });
  }
  const mine = x.audience?.bets[meId];
  if (x.audience && mine) {
    const back = x.audience.payouts[meId] ?? 0;
    const net = back - mine.amount;
    lines.push(
      x.audience.refunded
        ? {
            key: 'aud',
            text:
              Object.keys(x.audience.bets).length < 2
                ? '🎟️ רק את/ה הימרת מהקהל, ההימור הוחזר'
                : '🎟️ אף אחד מהקהל לא צדק, ההימור הוחזר',
            tone: 'meh',
          }
        : net >= 0
          ? {
              key: 'aud',
              text: `🎟️ צדקת על ${nameOf(mine.targetId)}! +${chips(net)}`,
              tone: 'good',
            }
          : {
              key: 'aud',
              text: `🎟️ ${nameOf(mine.targetId)} לא ניצח/ה: −${chips(-net)}`,
              tone: 'bad',
            },
    );
  }
  if (lines.length === 0) return null;
  return (
    <div className={styles.results}>
      {lines.map((l) => (
        <p key={l.key} data-tone={l.tone}>
          {l.text}
        </p>
      ))}
    </div>
  );
}

/** "🔥×3" next to my name while I'm on a winning streak. */
export function StreakBadge({ streak }: { streak: number }) {
  if (streak < 2) return null;
  return <span className={styles.streak}>🔥×{streak}</span>;
}
