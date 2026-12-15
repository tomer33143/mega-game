'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button, Card } from '@/components/ui';
import { EveningState, toPublicEvening } from '@/lib/evening';
import { PublicPlayer } from '@/lib/protocol';
import { TowerCard } from './BetReveal';
import { PotPile } from './PotPile';
import { CoinFlipStage } from './CoinFlipStage';
import { AudienceStrip, ChallengeStrip, ExtrasResults, FireAvatar } from './ExtrasTv';
import { WheelStage, isWheelPrizeHidden } from './WheelStage';
import styles from './EveningStage.module.css';

interface EveningStageProps {
  evening: EveningState;
  players: PublicPlayer[];
  onCancelGame: () => void;
  onEndEvening: () => void;
}

function useNow(intervalMs = 200): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

const chips = (n: number) => n.toLocaleString('he-IL');
const signed = (n: number) => (n > 0 ? `+${chips(n)}` : n < 0 ? `−${chips(-n)}` : '0');

export function EveningStage({ evening, players, onCancelGame, onEndEvening }: EveningStageProps) {
  const now = useNow();
  const pub = toPublicEvening(evening, now);
  const towerRowRef = useRef<HTMLDivElement | null>(null);
  const byId = new Map(players.map((p) => [p.id, p]));
  const nameOf = (id: string | null) => (id ? (byId.get(id)?.name ?? '?') : '');
  const secondsLeft = pub.remainingMs === null ? null : Math.ceil(pub.remainingMs / 1000);
  const progress =
    pub.remainingMs !== null && pub.phaseDurationMs
      ? Math.max(0, Math.min(1, pub.remainingMs / pub.phaseDurationMs))
      : null;
  // Don't let the scoreboard spoil the wheel before it stops.
  if (isWheelPrizeHidden(evening, now) && evening.wheel.current) {
    const { playerId, chips: won } = evening.wheel.current;
    pub.wallets = { ...pub.wallets, [playerId]: pub.wallets[playerId] - (won ?? 0) };
  }
  const standings = [...evening.playerIds].sort((a, b) => pub.wallets[b] - pub.wallets[a]);
  const canCancel = ['betting', 'reveal', 'playing'].includes(pub.phase);
  const streaks = pub.extras.streaks;

  const PlayerChip = ({ id, children }: { id: string; children?: React.ReactNode }) => {
    const p = byId.get(id);
    return (
      <div
        className={styles.playerChip}
        style={{ borderColor: p?.color, opacity: p?.connected === false ? 0.45 : 1 }}
      >
        <span className={styles.chipAvatar}>
          <FireAvatar avatar={p?.avatar ?? '❔'} streak={streaks[id] ?? 0} />
        </span>
        <span className={styles.chipName}>{p?.name ?? id}</span>
        {children}
      </div>
    );
  };

  return (
    <Card glow={pub.isFinalGame ? 'pink' : 'cyan'} className={styles.stage}>
      <header className={styles.header}>
        <div className={styles.gameCounter}>
          {pub.phase === 'finished'
            ? 'הערב הסתיים'
            : `משחק ${pub.gameNumber} מתוך ${pub.totalGames}`}
          {pub.currentGame && pub.phase !== 'finished' && (
            <span className={styles.gameName}>
              {pub.currentGame.emoji} {pub.currentGame.name}
            </span>
          )}
        </div>
        {pub.isFinalGame && pub.phase !== 'finished' && (
          <div className={styles.finalBadge}>🔥 הכל או כלום — תקרה כפולה</div>
        )}
        {secondsLeft !== null && (
          <div className={styles.timer} data-urgent={secondsLeft <= 5 ? '' : undefined}>
            <svg viewBox="0 0 36 36" className={styles.timerRing}>
              <circle cx="18" cy="18" r="16" className={styles.timerTrack} />
              <circle
                cx="18"
                cy="18"
                r="16"
                className={styles.timerFill}
                strokeDasharray={`${(progress ?? 0) * 100.5} 100.5`}
              />
            </svg>
            <span>{secondsLeft}</span>
          </div>
        )}
      </header>

      <section className={styles.body}>
        {pub.phase === 'choosing' && pub.choice && (
          <>
            <h2 className={styles.phaseTitle}>
              {pub.choice.picked
                ? pub.choice.pickedBy === 'wheel'
                  ? '🎡 הגלגל בחר!'
                  : `${nameOf(pub.choice.chooserId)} בחר/ה!`
                : `👑 ${nameOf(pub.choice.chooserId)} בוחר/ת את המשחק הבא`}
            </h2>
            <div className={styles.options}>
              {pub.choice.options.map((g) => (
                <div
                  key={g.id}
                  className={styles.option}
                  data-picked={pub.choice?.picked === g.id ? '' : undefined}
                  data-dim={pub.choice?.picked && pub.choice.picked !== g.id ? '' : undefined}
                >
                  <span className={styles.optionEmoji}>{g.emoji}</span>
                  <span>{g.name}</span>
                </div>
              ))}
            </div>
          </>
        )}

        {pub.phase === 'betting' && pub.betting && (
          <>
            <h2 className={styles.phaseTitle}>
              💰 הימרו בטלפון!{pub.isFinalGame ? ' התקרה כפולה 🔥' : ''}
            </h2>
            <div className={styles.towerRow}>
              {evening.playerIds.map((id) => (
                <TowerCard
                  key={id}
                  player={byId.get(id)}
                  mode={pub.betting?.status[id] === 'locked' ? 'locked' : 'choosing'}
                  wallet={pub.wallets[id]}
                  streak={streaks[id] ?? 0}
                />
              ))}
            </div>
            <ChallengeStrip challenges={pub.extras.challenges} byId={byId} />
          </>
        )}

        {pub.phase === 'reveal' && pub.betting?.amounts && (
          <>
            <PotPile amount={pub.betting.pot ?? 0} flyFrom={towerRowRef} />
            <div className={styles.towerRow} ref={towerRowRef}>
              {evening.playerIds.map((id) => (
                <TowerCard
                  key={id}
                  player={byId.get(id)}
                  mode="revealed"
                  amount={pub.betting!.amounts![id]}
                  maxAmount={Math.max(1, ...Object.values(pub.betting!.amounts!))}
                  streak={streaks[id] ?? 0}
                />
              ))}
            </div>
            <ChallengeStrip challenges={pub.extras.challenges} byId={byId} />
            <AudienceStrip audience={pub.extras.audience} byId={byId} />
          </>
        )}

        {pub.phase === 'playing' && evening.game && (
          <CoinFlipStage
            game={evening.game}
            players={evening.playerIds.map((id) => byId.get(id)).filter(Boolean) as PublicPlayer[]}
            pot={pub.betting?.pot ?? 0}
            bets={pub.betting?.amounts ?? {}}
            streaks={streaks}
          />
        )}

        {pub.phase === 'playing' && (
          <div className={styles.extrasRow}>
            <ChallengeStrip challenges={pub.extras.challenges} byId={byId} />
            <AudienceStrip audience={pub.extras.audience} byId={byId} />
          </div>
        )}

        {pub.phase === 'playing' && !evening.game && pub.betting?.amounts && (
          <>
            <PotPile amount={pub.betting.pot ?? 0} size="medium" />
            <p className={styles.playing}>🎲 המשחק רץ... (משחק דמה עם דירוג אקראי)</p>
          </>
        )}

        {pub.phase === 'results' && pub.result && (
          <>
            <h2 className={styles.phaseTitle}>
              {pub.result.refunded
                ? '↩️ המשחק בוטל — ההימורים הוחזרו'
                : `🏆 חלוקת הקופה (${chips(pub.result.potTotal)} 🪙)`}
            </h2>
            <table className={styles.resultsTable}>
              <thead>
                <tr>
                  <th>מקום</th>
                  <th>שחקן</th>
                  <th>הימור</th>
                  <th>זכייה</th>
                  <th>רווח</th>
                  <th>ארנק</th>
                </tr>
              </thead>
              <tbody>
                {pub.result.ranking.flatMap((group, gi) => {
                  const place = pub.result!.ranking.slice(0, gi).reduce((n, g) => n + g.length, 1);
                  return group.map((id) => {
                    const bet = pub.result!.bets[id];
                    const net = pub.result!.net[id];
                    return (
                      <tr
                        key={id}
                        data-winner={pub.result!.potWinnerId === id ? '' : undefined}
                        data-near={pub.result!.extras?.nearMiss.includes(id) ? '' : undefined}
                      >
                        <td>
                          {place}
                          {group.length > 1 ? ' (תיקו)' : ''}
                        </td>
                        <td>
                          <FireAvatar
                            avatar={byId.get(id)?.avatar ?? '❔'}
                            streak={streaks[id] ?? 0}
                          />{' '}
                          {nameOf(id)}
                          {pub.result!.potWinnerId === id ? ' 👑' : ''}
                          {pub.result!.extras?.nearMiss.includes(id) ? ' 😱' : ''}
                        </td>
                        <td>{bet ? chips(bet) : '—'}</td>
                        <td>{bet ? chips(pub.result!.payouts[id]) : '—'}</td>
                        <td data-sign={net > 0 ? 'up' : net < 0 ? 'down' : undefined}>
                          {bet ? signed(net) : '—'}
                        </td>
                        <td>{chips(pub.wallets[id])}</td>
                      </tr>
                    );
                  });
                })}
              </tbody>
            </table>
            {pub.result.extras && <ExtrasResults extras={pub.result.extras} byId={byId} />}
          </>
        )}

        {pub.phase === 'wheel' && pub.wheel?.current && (
          <WheelStage
            evening={evening}
            players={players}
            prizes={pub.wheel.prizes}
            chances={pub.wheel.chances}
          />
        )}

        {pub.phase === 'finished' && (
          <div className={styles.finished}>
            <h2 className={styles.phaseTitle}>👑 {nameOf(standings[0])} מנצח/ת את הערב!</h2>
          </div>
        )}
      </section>

      <footer className={styles.footer}>
        <div className={styles.standings}>
          {standings.map((id, i) => (
            <span key={id} className={styles.standing}>
              {i + 1}. {byId.get(id)?.avatar} {nameOf(id)}
              {(streaks[id] ?? 0) >= 2 ? ` 🔥×${streaks[id]}` : ''}{' '}
              <strong>{chips(pub.wallets[id])}</strong>
            </span>
          ))}
          {pub.pendingIds.length > 0 && (
            <span className={styles.standing}>
              ⏳ נכנסים במשחק הבא:{' '}
              {pub.pendingIds.map((id) => `${byId.get(id)?.avatar ?? ''} ${nameOf(id)}`).join(', ')}
            </span>
          )}
        </div>
        <div className={styles.hostControls}>
          {canCancel && (
            <Button variant="ghost" size="sm" onClick={onCancelGame}>
              ביטול משחק (החזר הימורים)
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (pub.phase === 'finished' || window.confirm('לסיים את הערב ולחזור ללובי?')) {
                onEndEvening();
              }
            }}
          >
            {pub.phase === 'finished' ? 'ערב חדש' : 'סיום ערב'}
          </Button>
        </div>
      </footer>
    </Card>
  );
}
