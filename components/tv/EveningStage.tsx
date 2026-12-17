'use client';

import { ltr } from '@/lib/ltr';
import React, { useEffect, useRef, useState } from 'react';
import { Button, Card } from '@/components/ui';
import { houseProfit, triviaMinted } from '@/lib/economy';
import { EveningState, isCoinFlip, toPublicEvening } from '@/lib/evening';
import {
  PublicBlackjackState,
  PublicCrashState,
  PublicPlayer,
  PublicPokerState,
  PublicRouletteState,
  PublicTriviaState,
} from '@/lib/protocol';
import { TowerCard } from './BetReveal';
import { GameVote } from './GameVote';
import { GamePicker } from './GamePicker';
import { PokerStage } from './poker/PokerStage';
import { TriviaStage } from './trivia/TriviaStage';
import { ClueStage } from './clue/ClueStage';
import { TriplesStage } from './triples/TriplesStage';
import { GrabStage } from './grab/GrabStage';
import type { PublicClueState, PublicGrabState, PublicTriplesState } from '@/lib/protocol';
import { CrashStage } from './house/CrashStage';
import { RouletteStage } from './house/RouletteStage';
import { BlackjackStage } from './blackjack/BlackjackStage';
import { PotPile, payoutLandAt } from './PotPile';
import { useCountUp } from './BetReveal';
import { StageLights, FinalPodium } from './StageFx';
import { CoinFlipStage } from './CoinFlipStage';
import { AudienceStrip, ExtrasResults, FireAvatar } from './ExtrasTv';
import { WheelStage, isWheelPrizeHidden } from './WheelStage';
import { ReactionLayer, RollingNumber, TvFilm, useFlip, WalletRace, WinBanner } from './ShowFx';
import type { TvReaction } from './useEveningHost';
import styles from './EveningStage.module.css';
import { Avatar, joinNodes, PlayerTag } from '@/components/avatar';

interface EveningStageProps {
  evening: EveningState;
  players: PublicPlayer[];
  onCancelGame: () => void;
  /** Stage 4.5: "exit the game" (now between rounds, or at the end of this round). */
  onExitGame?: () => void;
  onEndEvening: () => void;
  /** Close the vote / leave the results without waiting for everyone. */
  onAdvance?: () => void;
  /** Stage 4: the host picks the next game. */
  onPickGame?: (gameId: string) => void;
  /** Stage 5: a game action from the TV itself ("start" in מבצע רמז). */
  onHostGameAction?: (action: unknown) => void;
  /** Stage 4.5 M6: emojis from the phones. */
  reactions?: TvReaction[];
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
const signed = (n: number) => (n > 0 ? ltr(`+${chips(n)}`) : n < 0 ? ltr(`−${chips(-n)}`) : '0');

/** A payout that counts up when its chips land in the row. */
function LandingAmount({ amount, landAt }: { amount: number; landAt: number | null }) {
  const shown = useCountUp(amount, 700, landAt === null ? 0 : landAt * 1000);
  return <>{chips(landAt === null ? amount : shown)}</>;
}

export function EveningStage({
  evening,
  players,
  onCancelGame,
  onExitGame,
  onEndEvening,
  onAdvance,
  onPickGame,
  onHostGameAction,
  reactions = [],
}: EveningStageProps) {
  const now = useNow();
  const pub = toPublicEvening(evening, now);
  const towerRowRef = useRef<HTMLDivElement | null>(null);
  const resultsRef = useRef<HTMLTableSectionElement | null>(null);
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
  const footerRef = useRef<HTMLDivElement | null>(null);
  useFlip(footerRef, standings.join(','));
  const canCancel = ['betting', 'buyin', 'reveal', 'playing'].includes(pub.phase);
  const [confirmExit, setConfirmExit] = useState(false);
  const exit = onExitGame ?? onCancelGame;
  // Esc opens the exit confirmation (or cancels a pending exit); Esc again closes it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !canCancel) return;
      if (pub.exitPending) exit();
      else setConfirmExit((c) => !c);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canCancel, pub.exitPending, exit]);
  useEffect(() => {
    if (!canCancel) setConfirmExit(false);
  }, [canCancel]);
  const streaks = pub.extras.streaks;

  const PlayerChip = ({ id, children }: { id: string; children?: React.ReactNode }) => {
    const p = byId.get(id);
    return (
      <div
        className={styles.playerChip}
        style={{ borderColor: p?.color, opacity: p?.connected === false ? 0.45 : 1 }}
      >
        <span className={styles.chipAvatar}>
          <FireAvatar avatar={p?.avatar ?? '❔'} color={p?.color} streak={streaks[id] ?? 0} />
        </span>
        <span className={styles.chipName}>{p?.name ?? id}</span>
        {children}
      </div>
    );
  };

  return (
    <Card glow="cyan" className={styles.stage}>
      <StageLights phase={pub.phase} final={false} />
      <TvFilm />
      {pub.exitPending && (
        <div className={styles.lastRound} role="status">
          🏁 סיבוב אחרון: בסוף הסיבוב יוצאים מהמשחק, והמארח בוחר משחק אחר
        </div>
      )}
      {confirmExit && canCancel && (
        <div className={styles.confirmExit} role="dialog" aria-modal="true">
          <div className={styles.confirmBox}>
            <h3>לצאת מהמשחק?</h3>
            <p>
              {pub.phase === 'playing'
                ? 'סיבוב שכבר התחיל נגמר ומשולם כרגיל, ואז חוזרים לבחירת משחק.'
                : 'המשחק עוד לא התחיל: כל ההימורים חוזרים לארנקים.'}
            </p>
            <div className={styles.confirmButtons}>
              <Button
                variant="primary"
                size="lg"
                autoFocus
                onClick={() => {
                  setConfirmExit(false);
                  exit();
                }}
              >
                כן, לצאת
              </Button>
              <Button variant="ghost" size="lg" onClick={() => setConfirmExit(false)}>
                להמשיך לשחק (Esc)
              </Button>
            </div>
          </div>
        </div>
      )}
      <header className={styles.header}>
        <div className={styles.gameCounter}>
          {pub.phase === 'finished' ? 'הערב הסתיים' : `משחק ${pub.gameNumber}`}
          {pub.currentGame && pub.phase !== 'finished' && (
            <span className={styles.gameName}>
              {pub.currentGame.emoji} {pub.currentGame.name}
            </span>
          )}
        </div>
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
        {pub.phase === 'choosing' &&
          pub.choice &&
          (pub.choice.chooser === 'host' ? (
            <GamePicker
              choice={pub.choice}
              onPick={onPickGame}
              players={Object.keys(pub.wallets).length}
            />
          ) : (
            <GameVote choice={pub.choice} byId={byId} />
          ))}
        {pub.waitForPlayers &&
          ((pub.phase === 'choosing' &&
            pub.choice &&
            !pub.choice.picked &&
            pub.choice.chooser !== 'host') ||
            pub.phase === 'results') && (
            <WaitBar
              title={
                pub.phase === 'choosing'
                  ? 'מצביעים בטלפון. כשכולם הצביעו, ממשיכים'
                  : 'לוחצים "המשך" בטלפון כשמוכנים למשחק הבא'
              }
              done={pub.phase === 'choosing' ? Object.keys(pub.choice?.votes ?? {}) : pub.readyIds}
              players={players.filter((p) => p.id in pub.wallets)}
              onAdvance={onAdvance}
            />
          )}

        {pub.phase === 'buyin' && pub.table && (
          <>
            <h2 className={styles.phaseTitle}>
              {pub.currentGame?.emoji} קונים צ׳יפים לשולחן! כמה מביאים?
            </h2>
            <div className={styles.towerRow}>
              {pub.table.seated.map((id) => (
                <TowerCard
                  key={id}
                  player={byId.get(id)}
                  mode={pub.table?.locked[id] ? 'locked' : 'choosing'}
                  wallet={pub.wallets[id]}
                  streak={streaks[id] ?? 0}
                />
              ))}
            </div>
            {pub.table.spectators.length > 0 && (
              <p className={styles.spectators}>
                👀 צופים:{' '}
                {joinNodes(
                  pub.table.spectators.map((id) => <PlayerTag key={id} player={byId.get(id)} />),
                  ' · ',
                )}
              </p>
            )}
          </>
        )}

        {pub.phase === 'betting' && pub.betting && (
          <>
            <h2 className={styles.phaseTitle}>💰 הימרו בטלפון!</h2>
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
            <AudienceStrip audience={pub.extras.audience} byId={byId} />
          </>
        )}

        {pub.phase === 'playing' && isCoinFlip(evening.game) && (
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
            <AudienceStrip audience={pub.extras.audience} byId={byId} />
          </div>
        )}

        {pub.phase === 'playing' && pub.game?.kind === 'blackjack' && (
          <BlackjackStage view={pub.game.view as PublicBlackjackState} players={players} />
        )}

        {pub.phase === 'playing' && pub.game?.kind === 'roulette' && (
          <RouletteStage view={pub.game.view as PublicRouletteState} players={players} />
        )}

        {pub.phase === 'playing' && pub.game?.kind === 'crash' && (
          <CrashStage view={pub.game.view as PublicCrashState} players={players} />
        )}

        {pub.phase === 'playing' && pub.game?.kind === 'trivia' && (
          <TriviaStage
            key={pub.gameNumber}
            view={pub.game.view as PublicTriviaState}
            players={players}
          />
        )}

        {pub.phase === 'playing' && pub.game?.kind === 'clue' && (
          <ClueStage
            key={pub.gameNumber}
            view={pub.game.view as PublicClueState}
            players={players}
            onHostAction={onHostGameAction}
          />
        )}

        {pub.phase === 'playing' && pub.game?.kind === 'triples' && (
          <TriplesStage
            key={pub.gameNumber}
            view={pub.game.view as PublicTriplesState}
            players={players}
          />
        )}

        {pub.phase === 'playing' && pub.game?.kind === 'grab' && (
          <GrabStage
            key={pub.gameNumber}
            view={pub.game.view as PublicGrabState}
            players={players}
          />
        )}

        {pub.phase === 'playing' && pub.game?.kind === 'poker' && (
          <PokerStage
            key={pub.gameNumber}
            view={pub.game.view as PublicPokerState}
            players={players}
          />
        )}

        {pub.phase === 'playing' && evening.game?.kind === 'dummy_pure' && pub.table?.buyIns && (
          <>
            <PotPile
              amount={Object.values(pub.table.buyIns).reduce((a, b) => a + b, 0)}
              size="medium"
            />
            <p className={styles.playing}>🎰 השולחן מערבב את הצ׳יפים...</p>
          </>
        )}

        {pub.phase === 'playing' && !evening.game && pub.betting?.amounts && (
          <>
            <PotPile amount={pub.betting.pot ?? 0} size="medium" />
            <p className={styles.playing}>🎲 המשחק רץ... (משחק דמה עם דירוג אקראי)</p>
          </>
        )}

        {pub.phase === 'results' &&
          pub.result &&
          (() => {
            const result = pub.result;
            const isHouse = result.mode === 'house';
            const isPrize = result.mode === 'prize';
            const paid = !result.refunded && result.potTotal > 0;
            // Payees in table order: their chips leave the pile one after the other.
            const payees = result.ranking.flat().filter((id) => paid && result.payouts[id] > 0);
            const dense = result.ranking.flat().length > 6;
            return (
              <>
                <div className={styles.resultsHead}>
                  {paid && <PotPile amount={result.potTotal} size="medium" flyTo={resultsRef} />}
                  <h2 className={styles.phaseTitle}>
                    {result.refunded
                      ? '↩️ המשחק בוטל — ההימורים הוחזרו'
                      : isPrize
                        ? `${result.game.emoji} חלוקת הפרס (${chips(result.potTotal)} 🪙)`
                        : isHouse
                          ? result.ranking.length === 0
                            ? `${result.game.emoji} אף אחד לא הימר הפעם`
                            : `🏦 סיכום מול הבית: ${(() => {
                                const n = Object.values(result.net).reduce((a, b) => a + b, 0);
                                return n >= 0
                                  ? `השחקנים לקחו ${chips(n)} 🪙`
                                  : `הבית לקח ${chips(-n)} 🪙`;
                              })()}`
                          : result.pure
                            ? `${result.game.emoji} השולחן נסגר: כל אחד לוקח את הערימה שלו`
                            : `🏆 חלוקת הקופה (${chips(result.potTotal)} 🪙)`}
                  </h2>
                </div>
                <table className={styles.resultsTable} data-dense={dense ? '' : undefined}>
                  <thead>
                    <tr>
                      <th>מקום</th>
                      <th>שחקן</th>
                      <th>
                        {isPrize ? 'ניקוד' : isHouse ? 'הימורים' : result.pure ? 'כניסה' : 'הימור'}
                      </th>
                      <th>{isPrize ? 'פרס' : isHouse ? 'חזר' : result.pure ? 'יציאה' : 'זכייה'}</th>
                      <th>רווח</th>
                      <th>ארנק</th>
                    </tr>
                  </thead>
                  <tbody ref={resultsRef}>
                    {result.ranking.flatMap((group, gi) => {
                      const place = result.ranking.slice(0, gi).reduce((n, g) => n + g.length, 1);
                      return group.map((id) => {
                        const bet = result.bets[id];
                        const net = result.net[id];
                        const payeeIndex = payees.indexOf(id);
                        const landAt = payeeIndex >= 0 ? payoutLandAt(payeeIndex) : null;
                        return (
                          <tr
                            key={id}
                            data-winner={result.potWinnerId === id ? '' : undefined}
                            data-near={result.extras?.nearMiss.includes(id) ? '' : undefined}
                            data-landing={landAt !== null ? '' : undefined}
                            style={
                              landAt !== null ? { ['--land' as string]: `${landAt}s` } : undefined
                            }
                          >
                            <td>
                              {place}
                              {group.length > 1 ? ' (תיקו)' : ''}
                            </td>
                            <td>
                              <FireAvatar
                                avatar={byId.get(id)?.avatar ?? '❔'}
                                color={byId.get(id)?.color}
                                streak={streaks[id] ?? 0}
                              />{' '}
                              {nameOf(id)}
                              {result.potWinnerId === id ? ' 👑' : ''}
                              {result.extras?.nearMiss.includes(id) ? ' 😱' : ''}
                            </td>
                            <td>
                              {isPrize ? chips(result.scores?.[id] ?? 0) : bet ? chips(bet) : '—'}
                            </td>
                            <td
                              data-payee={landAt !== null ? result.payouts[id] : undefined}
                              data-color={byId.get(id)?.color}
                            >
                              {bet || isPrize ? (
                                <LandingAmount amount={result.payouts[id]} landAt={landAt} />
                              ) : (
                                '—'
                              )}
                            </td>
                            <td data-sign={net > 0 ? 'up' : net < 0 ? 'down' : undefined}>
                              {bet || isPrize ? signed(net) : '—'}
                            </td>
                            <td>{chips(pub.wallets[id])}</td>
                          </tr>
                        );
                      });
                    })}
                  </tbody>
                </table>
                {result.extras && <ExtrasResults extras={result.extras} byId={byId} />}
                {!result.refunded && result.ranking.flat().length <= 8 && (
                  <WalletRace
                    key={`race${pub.gameNumber}`}
                    wallets={Object.fromEntries(
                      evening.playerIds.map((id) => [id, pub.wallets[id]]),
                    )}
                    net={result.net}
                    players={byId}
                  />
                )}
                {!result.refunded && (
                  <WinBanner net={result.net} players={byId} gameKey={`g${pub.gameNumber}`} />
                )}
              </>
            );
          })()}

        {pub.phase === 'wheel' && pub.wheel?.current && (
          <WheelStage
            evening={evening}
            players={players}
            prizes={pub.wheel.prizes}
            chances={pub.wheel.chances}
          />
        )}

        {pub.phase === 'finished' && (
          <FinalPodium
            standings={standings.slice(0, 3).map((id) => ({
              player: byId.get(id),
              chips: pub.wallets[id],
            }))}
          />
        )}
        {pub.phase === 'finished' && (
          <EveningSummary
            house={houseProfit(evening.economy)}
            trivia={triviaMinted(evening.economy)}
          />
        )}
      </section>

      <footer className={styles.footer}>
        <ReactionLayer reactions={reactions} anchor={footerRef} players={byId} />
        <div className={styles.standings} ref={footerRef}>
          {standings.map((id, i) => (
            <span key={id} className={styles.standing} data-pid={id}>
              {i + 1}. <PlayerTag player={byId.get(id)} />
              {(streaks[id] ?? 0) >= 2 ? ` 🔥×${streaks[id]}` : ''}{' '}
              <strong>
                <RollingNumber value={pub.wallets[id]} />
              </strong>
            </span>
          ))}
          {pub.pendingIds.length > 0 && (
            <span className={styles.standing}>
              ⏳ נכנסים במשחק הבא:{' '}
              {joinNodes(
                pub.pendingIds.map((id) => <PlayerTag key={id} player={byId.get(id)} />),
                ', ',
              )}
            </span>
          )}
        </div>
        <div className={styles.hostControls}>
          {canCancel && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => (pub.exitPending ? exit() : setConfirmExit(true))}
            >
              {pub.exitPending ? '↩ להישאר במשחק' : '🚪 יציאה מהמשחק'}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (
                pub.phase === 'finished' ||
                window.confirm('לסיים את הערב? משחק שרץ מתבטל וההימורים חוזרים, ואז הפודיום')
              ) {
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

/** Who we are still waiting for (no timer between games), with a host "go now" button. */
function WaitBar({
  title,
  done,
  players,
  onAdvance,
}: {
  title: string;
  done: string[];
  players: PublicPlayer[];
  onAdvance?: () => void;
}) {
  return (
    <div className={styles.waitBar}>
      <span className={styles.waitTitle}>{title}</span>
      <div className={styles.waitPlayers}>
        {players.map((p) => {
          const ok = done.includes(p.id);
          return (
            <span
              key={p.id}
              className={styles.waitPlayer}
              data-done={ok ? '' : undefined}
              data-off={p.connected ? undefined : ''}
              style={{ ['--c' as string]: p.color }}
              title={p.name}
            >
              <Avatar value={p.avatar} color={p.color} />
              <i>{ok ? '✓' : '…'}</i>
            </span>
          );
        })}
      </div>
      {onAdvance && (
        <Button variant="secondary" size="sm" onClick={onAdvance}>
          ⏭ להמשיך עכשיו
        </Button>
      )}
    </div>
  );
}

/** Under the podium: how the house did tonight and what trivia added (stage 4 M6). */
function EveningSummary({ house, trivia }: { house: number; trivia: number }) {
  if (house === 0 && trivia === 0) return null;
  return (
    <div className={styles.eveningSummary}>
      {house !== 0 && (
        <span>
          🏦 {house > 0 ? 'הבית הרוויח הערב' : 'הבית הפסיד הערב'}{' '}
          <strong>{Math.abs(house).toLocaleString('he-IL')}</strong> 🪙
        </span>
      )}
      {trivia > 0 && (
        <span>
          🧠 הטריוויה הוסיפה <strong>{trivia.toLocaleString('he-IL')}</strong> 🪙
        </span>
      )}
    </div>
  );
}
