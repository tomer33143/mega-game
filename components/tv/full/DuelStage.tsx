'use client';

import React, { useEffect } from 'react';
import { Avatar } from '@/components/avatar';
import { chipsText, DUEL_WORDS } from '@/components/full/words';
import { GameIcon } from '@/components/games/GameIcon';
import { Button } from '@/components/ui';
import type { PublicEveningState, PublicPlayer } from '@/lib/protocol';
import type { PublicDuel } from '@/lib/protocol/full';
import { soundManager } from '@/lib/sound';
import { useWheelHighlight } from '../GameVote';
import styles from './Full.module.css';

/** Stage 20: everything around the game of a duel: who, against whom, for how much. */
export function DuelStage({
  duel: d,
  extras,
  wallets,
  byId,
  onAdvance,
}: {
  duel: PublicDuel;
  extras: PublicEveningState['extras'];
  wallets: Record<string, number>;
  byId: Map<string, PublicPlayer>;
  onAdvance?: () => void;
}) {
  const w = DUEL_WORDS[d.kind];
  const a = byId.get(d.a);
  // A robbery has one possible victim, so it is shown from the start.
  const rival = d.b ?? (d.kind === 'rob' ? d.candidates[0] : null);
  const b = rival ? byId.get(rival) : undefined;
  const name = (id: string | null) => (id ? (byId.get(id)?.name ?? '?') : '');
  const game = d.games[d.games.length - 1];
  const spin = useWheelHighlight({
    picked: d.step === 'draw' ? game?.id : null,
    pickedBy: 'wheel',
    wheelFrom: d.step === 'draw' ? d.options.map((o) => o.id) : null,
  });
  const king = d.kind === 'king';

  useEffect(() => {
    if (d.step === 'intro') soundManager.effect(king ? 'drumroll' : 'riser');
    else if (d.step === 'done' && d.winner) soundManager.effect(king ? 'jackpot' : 'coins');
    else if (d.step === 'done') soundManager.effect('aww');
  }, [d.step, d.winner, king]);

  const title = (() => {
    switch (d.step) {
      case 'intro':
        if (king) return 'מי ייקח/תיקח את הכתר?';
        return d.kind === 'rob'
          ? `${name(d.a)} שודד/ת את ${name(d.candidates[0])}!`
          : `${name(d.a)} מזמין/ה לדו-קרב!`;
      case 'opponent':
        return `${name(d.a)} בוחר/ת יריב/ה...`;
      case 'game':
        return `${name(d.picker)} בוחר/ת משחק...`;
      case 'draw':
        return '🎡 הגלגל בוחר את המשחק';
      case 'between':
        return `${d.drawn ? 'תיקו, וההגרלה הכריעה: ' : ''}${name(d.lastWinner)} לוקח/ת את המשחק!`;
      case 'done':
        return d.cancelled
          ? 'הדו-קרב בוטל. אף צ׳יפ לא זז'
          : d.winner
            ? `🏆 ${name(d.winner)} ניצח/ה!`
            : 'תיקו! אף צ׳יפ לא זז';
      default:
        return (
          <>
            <GameIcon id={game?.id} /> {game?.name}
          </>
        );
    }
  })();

  const side = (id: string | null, p: PublicPlayer | undefined) => {
    const backers = id
      ? Object.entries(extras.audience.bets).filter(([, bet]) => bet.targetId === id)
      : [];
    return (
      <div
        className={styles.side}
        style={{ ['--c' as string]: p?.color ?? '#6e799e' }}
        data-won={d.step === 'done' && d.winner === id && id ? '' : undefined}
        data-lost={d.step === 'done' && d.winner && d.winner !== id ? '' : undefined}
      >
        <span className={styles.sideFace}>
          {p ? <Avatar value={p.avatar} color={p.color} /> : '❔'}
        </span>
        <b>{p?.name ?? 'נגד מי?'}</b>
        {id && <span className={styles.sideChips}>🪙 {chipsText(wallets[id] ?? 0)}</span>}
        {king && id && (
          <span className={styles.wins} aria-label={`${d.wins[id] ?? 0} ניצחונות`}>
            {[0, 1].map((i) => (
              <i key={i} data-on={(d.wins[id] ?? 0) > i ? '' : undefined}>
                ★
              </i>
            ))}
          </span>
        )}
        {backers.length > 0 && (
          <span className={styles.backers}>
            {backers.map(([who, bet]) => (
              <span key={who}>
                <Avatar value={byId.get(who)?.avatar ?? '❔'} color={byId.get(who)?.color} />
                {bet.amount}
              </span>
            ))}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className={styles.root} data-duel={d.kind}>
      <span className={styles.turnTag} data-big={d.step === 'intro' ? '' : undefined}>
        {w.emoji} {king ? w.name : `דו-קרב ${w.name}`}
      </span>
      <h2 className={styles.title} key={d.step}>
        {title}
      </h2>
      <div className={styles.versus}>
        {side(d.a, a)}
        <div className={styles.stake}>
          <span className={styles.swords}>⚔️</span>
          {d.amount > 0 && (
            <>
              <strong>{chipsText(d.step === 'done' && d.winner ? d.paid : d.amount)}</strong>
              <small>
                {d.step === 'done' && d.winner ? `עברו אל ${name(d.winner)}` : 'צ׳יפים'}
              </small>
            </>
          )}
          {d.bonus > 0 && <small>ועוד {chipsText(d.bonus)} מהבית</small>}
        </div>
        {side(rival, b)}
      </div>

      {d.step === 'draw' && (
        <div className={styles.drawRow}>
          {d.options.map((o) => (
            <span key={o.id} data-hl={spin === o.id ? '' : undefined}>
              <GameIcon id={o.id} />
              {o.name}
            </span>
          ))}
        </div>
      )}
      {king && d.step === 'intro' && (
        <p className={styles.upset} data-on={d.upset ? '' : undefined}>
          {d.upset
            ? `🔥 מהפך אפשרי! אם ${name(d.b)} מנצח/ת, הסדר בצמרת מתהפך`
            : `הפער גדול מדי למהפך, אבל ${chipsText(d.amount)} צ׳יפים על השולחן`}
        </p>
      )}
      {['intro', 'opponent'].includes(d.step) && (
        <ol className={styles.how}>
          {w.how.map((line, i) => (
            <li key={line} style={{ animationDelay: `${0.5 + i * 0.7}s` }}>
              <b>{i + 1}</b> {line}
            </li>
          ))}
        </ol>
      )}
      {extras.audience.open && (
        <p className={styles.lead}>
          🎟️ כל השאר מהמרים בטלפון: מי ינצח/תנצח? ({extras.audience.min}–{extras.audience.max})
        </p>
      )}
      {onAdvance && ['opponent', 'game'].includes(d.step) && (
        <Button variant="ghost" onClick={onAdvance} data-remote-main="">
          🎲 שהמזל יבחר
        </Button>
      )}
      {onAdvance && ['between', 'done'].includes(d.step) && (
        <Button variant="secondary" onClick={onAdvance} data-remote-main="">
          ⏭ להמשיך
        </Button>
      )}
    </div>
  );
}
