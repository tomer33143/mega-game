'use client';

import React, { useEffect, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { CELL_LABEL, coord, countText, TEAM, winnerText } from '@/components/clue/clueStyle';
import {
  ClueCell,
  ClueTeam,
  PrivateClueState,
  PublicClueState,
  PublicPlayer,
} from '@/lib/protocol';
import { triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './CluePhone.module.css';

/** A long word gets smaller letters, so it never breaks in the middle. */
const longWord = (w: string) =>
  Math.max(...w.split(/[\s-]/).map((x) => x.length)) >= 8 ? '' : undefined;

/**
 * Stage 5, "מבצע רמז" on the phone: picking a team and the commander, the
 * commander's secret map with the clue form, and the agents' proposals and votes.
 */
export function CluePhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicClueState;
  me: PrivateClueState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const myTeam = (view.teams[meId] ?? null) as ClueTeam | null;

  // Buzz when the turn comes to my team.
  const myTurn = myTeam !== null && view.turn === myTeam && view.stage !== 'teams';
  useEffect(() => {
    if (myTurn && view.stage === 'clue') vibrate([30, 40, 30]);
  }, [myTurn, view.stage, view.history.length]);

  if (view.stage === 'teams')
    return <Teams view={view} meId={meId} byId={byId} onAction={onAction} />;

  const isCaptain = !!me?.captain && !!me.key;
  const over = view.stage === 'over';

  return (
    <div className={styles.root} data-team={myTeam ?? undefined}>
      <Header view={view} myTeam={myTeam} captain={isCaptain} />
      {over ? (
        <Over view={view} myTeam={myTeam} />
      ) : isCaptain ? (
        <Commander view={view} keyMap={me!.key!} myTurn={myTurn} onAction={onAction} />
      ) : myTeam ? (
        <Agent
          view={view}
          meId={meId}
          myTeam={myTeam}
          myTurn={myTurn}
          myVote={me?.myVote ?? null}
          players={players}
          byId={byId}
          onAction={onAction}
        />
      ) : (
        <p className={styles.wait}>👀 צופים הפעם. הביטו בטלוויזיה!</p>
      )}
      {!over &&
        myTeam &&
        !isCaptain &&
        view.captains[myTeam] &&
        !byId.get(view.captains[myTeam]!)?.connected && (
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() => onAction({ type: 'captain' })}
          >
            🎖️ המפקד/ת התנתק/ה. אני מחליף/ה
          </button>
        )}
    </div>
  );
}

function Header({
  view,
  myTeam,
  captain,
}: {
  view: PublicClueState;
  myTeam: ClueTeam | null;
  captain: boolean;
}) {
  const turn = TEAM[view.turn];
  return (
    <div className={styles.head}>
      {myTeam && (
        <span className={styles.role} style={{ ['--tc' as string]: TEAM[myTeam].color }}>
          {captain ? '🎖️ מפקד/ת' : '🕵️ סוכן/ת'} · {TEAM[myTeam].short}
        </span>
      )}
      <span className={styles.score}>
        <b style={{ color: TEAM.red.color }}>{view.left.red}</b>
        <span>:</span>
        <b style={{ color: TEAM.blue.color }}>{view.left.blue}</b>
      </span>
      {view.stage !== 'over' && (
        <span className={styles.turn} style={{ ['--tc' as string]: turn.color }}>
          {view.stage === 'board' ? '🎲 תור הלוח' : `תור ה${turn.short}`}
        </span>
      )}
    </div>
  );
}

// --- picking teams -------------------------------------------------------------------

function Teams({
  view,
  meId,
  byId,
  onAction,
}: {
  view: PublicClueState;
  meId: string;
  byId: Map<string, PublicPlayer>;
  onAction: (action: unknown) => void;
}) {
  const mine = view.teams[meId] ?? null;
  const ready = view.teamsProblem === null;
  return (
    <div className={styles.root}>
      <h2 className={styles.title}>🕵️ מבצע רמז: בוחרים צד</h2>
      <div className={styles.teams}>
        {(['red', 'blue'] as ClueTeam[]).map((t) => {
          const members = Object.keys(view.teams).filter((id) => view.teams[id] === t);
          const cap = view.captains[t];
          const amCap = cap === meId;
          return (
            <section
              key={t}
              className={styles.teamCard}
              style={{ ['--tc' as string]: TEAM[t].color }}
              data-mine={mine === t ? '' : undefined}
            >
              <h3>{TEAM[t].name}</h3>
              <ul className={styles.members}>
                {members.length === 0 && <li className={styles.empty}>עוד אין אף אחד</li>}
                {members.map((id) => {
                  const p = byId.get(id);
                  return (
                    <li key={id} data-me={id === meId ? '' : undefined}>
                      <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
                      <span className={styles.memberName}>{p?.name ?? '?'}</span>
                      {cap === id && <span className={styles.capBadge}>🎖️</span>}
                    </li>
                  );
                })}
              </ul>
              <div className={styles.teamBtns}>
                <button
                  type="button"
                  className={styles.joinBtn}
                  disabled={mine === t && !amCap}
                  onClick={() => {
                    vibrate(15);
                    onAction({ type: 'team', team: t, captain: false });
                  }}
                >
                  {mine === t ? (amCap ? 'להיות סוכן/ת' : '✓ בקבוצה') : 'להצטרף'}
                </button>
                <button
                  type="button"
                  className={styles.capBtn}
                  disabled={!!cap && !amCap}
                  data-on={amCap ? '' : undefined}
                  onClick={() => {
                    vibrate(15);
                    onAction({ type: 'team', team: t, captain: true });
                  }}
                >
                  {amCap
                    ? '🎖️ אני המפקד/ת'
                    : cap
                      ? `🎖️ ${byId.get(cap)?.name ?? ''}`
                      : '🎖️ אני המפקד/ת'}
                </button>
              </div>
            </section>
          );
        })}
      </div>
      <p className={styles.rules}>
        המפקד/ת רואה את המפה הסודית ונותן/ת רמז של מילה אחת ומספר. הסוכנים מציעים מילים ומצביעים,
        ורוב מחליט. צריך שתי קבוצות, ובכל אחת לפחות שניים.
      </p>
      <div className={styles.startRow}>
        {mine && (
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() => onAction({ type: 'team', team: null })}
          >
            לצפות מהצד
          </button>
        )}
        <button
          type="button"
          className={styles.startBtn}
          disabled={!ready || !mine}
          onClick={() => {
            triggerSuccessHaptic();
            onAction({ type: 'start' });
          }}
        >
          {ready ? '🚀 יוצאים למבצע!' : view.teamsProblem}
        </button>
      </div>
    </div>
  );
}

// --- the commander ---------------------------------------------------------------------

function Commander({
  view,
  keyMap,
  myTurn,
  onAction,
}: {
  view: PublicClueState;
  keyMap: ClueCell[];
  myTurn: boolean;
  onAction: (action: unknown) => void;
}) {
  const [hidden, setHidden] = useState(false);
  const [word, setWord] = useState('');
  const [count, setCount] = useState(1);
  const canClue = myTurn && view.stage === 'clue';
  const trimmed = word.trim();
  const onBoard = view.words.some(
    (w, i) =>
      view.revealed[i] === null && w.replace(/["'״׳]/g, '') === trimmed.replace(/["'״׳]/g, ''),
  );
  const problem = !trimmed
    ? null
    : /\s/.test(trimmed)
      ? 'מילה אחת בלבד'
      : /[0-9]/.test(trimmed)
        ? 'בלי מספרים'
        : onBoard
          ? 'המילה נמצאת על הלוח'
          : null;
  useEffect(() => {
    if (!canClue) setWord('');
  }, [canClue]);

  return (
    <div className={styles.commander}>
      <div className={styles.mapWrap} data-hidden={hidden ? '' : undefined}>
        <div className={styles.mapHead} style={{ ['--tc' as string]: TEAM[view.starting].color }}>
          <span>🗺️ מפה סודית</span>
          <span className={styles.starts}>מתחילים: {TEAM[view.starting].short}</span>
          <button type="button" className={styles.peek} onClick={() => setHidden((h) => !h)}>
            {hidden ? '👁 להציג' : '🙈 להסתיר'}
          </button>
        </div>
        <div className={styles.map} style={{ ['--tc' as string]: TEAM[view.starting].color }}>
          {view.words.map((w, i) => {
            const cell = keyMap[i];
            const done = view.revealed[i] !== null;
            return (
              <div
                key={i}
                className={styles.mapCell}
                data-cell={cell}
                data-done={done ? '' : undefined}
              >
                <span className={styles.coord}>{coord(i)}</span>
                {cell === 'bomb' && <span className={styles.skull}>💣</span>}
                <span className={styles.mapWord} data-long={longWord(w)}>
                  {w}
                </span>
                {done && <span className={styles.check}>✓</span>}
              </div>
            );
          })}
        </div>
        {hidden && <div className={styles.cover}>🙈 המפה מוסתרת. לחצו &quot;להציג&quot;</div>}
      </div>

      {canClue ? (
        <form
          className={styles.clueForm}
          onSubmit={(e) => {
            e.preventDefault();
            if (!trimmed || problem) return;
            triggerSuccessHaptic();
            onAction({ type: 'clue', word: trimmed, count });
          }}
        >
          <input
            className={styles.clueInput}
            value={word}
            onChange={(e) => setWord(e.target.value)}
            placeholder="מילת הרמז"
            maxLength={24}
            enterKeyHint="send"
            autoComplete="off"
          />
          <div className={styles.counts}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => (
              <button
                key={n}
                type="button"
                data-on={count === n ? '' : undefined}
                onClick={() => setCount(n)}
              >
                {countText(n)}
              </button>
            ))}
          </div>
          {problem && <p className={styles.problem}>{problem}</p>}
          <button type="submit" className={styles.startBtn} disabled={!trimmed || !!problem}>
            📡 שולחים: {trimmed || '...'} · {countText(count)}
          </button>
        </form>
      ) : (
        <p className={styles.wait}>
          {view.stage === 'guess' && view.clue
            ? `${myTurn ? 'הסוכנים שלך' : 'היריבים'} מנחשים: "${view.clue.word}" · ${countText(view.clue.count)}`
            : view.stage === 'board'
              ? '🎲 הלוח הופך קלף...'
              : 'המפקד/ת של היריבים חושב/ת על רמז...'}
        </p>
      )}
    </div>
  );
}

// --- the agents ---------------------------------------------------------------------------

function Agent({
  view,
  meId,
  myTeam,
  myTurn,
  myVote,
  players,
  byId,
  onAction,
}: {
  view: PublicClueState;
  meId: string;
  myTeam: ClueTeam;
  myTurn: boolean;
  myVote: boolean | null;
  players: PublicPlayer[];
  byId: Map<string, PublicPlayer>;
  onAction: (action: unknown) => void;
}) {
  const [pick, setPick] = useState<number | null>(null);
  const guessing = myTurn && view.stage === 'guess' && !!view.clue;
  const vote = view.vote;
  const uncovered = view.revealed.filter((c) => c !== null).length;
  useEffect(() => {
    setPick(null);
  }, [uncovered, view.turn, view.stage]);
  const voteKey = vote ? `${vote.target}:${vote.by}` : '';
  const othersVote = !!vote && vote.by !== meId;
  useEffect(() => {
    if (voteKey && guessing && othersVote) vibrate(25);
  }, [voteKey, guessing, othersVote]);

  const captain = view.captains[myTeam];
  const agents = Object.keys(view.teams).filter(
    (id) => view.teams[id] === myTeam && id !== captain,
  );
  const live = agents.filter((id) => players.find((p) => p.id === id)?.connected);
  const voters = live.length ? live.length : agents.length;
  const needed = Math.floor(voters / 2) + 1;

  return (
    <div className={styles.agent}>
      {guessing && view.clue ? (
        <div className={styles.clueBanner} style={{ ['--tc' as string]: TEAM[myTeam].color }}>
          <span className={styles.clueWord}>{view.clue.word}</span>
          <span className={styles.clueCount}>{countText(view.clue.count)}</span>
          <span className={styles.left}>
            {view.guessesLeft === null ? 'בלי הגבלה' : `נשארו ${view.guessesLeft} ניחושים`}
          </span>
        </div>
      ) : (
        <p className={styles.wait}>
          {myTurn
            ? '🎖️ המפקד/ת שלך חושב/ת על רמז...'
            : view.stage === 'board'
              ? '🎲 הלוח הופך קלף...'
              : `תור ה${TEAM[view.turn].short}. הביטו בטלוויזיה`}
        </p>
      )}

      {vote && guessing ? (
        <div className={styles.vote}>
          <p className={styles.voteWho}>
            <Avatar value={byId.get(vote.by)?.avatar ?? '❔'} color={byId.get(vote.by)?.color} />
            {byId.get(vote.by)?.name} מציע/ה:
          </p>
          <p className={styles.voteWord}>
            {vote.target === 'end' ? '⏹ לסיים את התור' : view.words[vote.target]}
          </p>
          <div className={styles.meter}>
            <span style={{ width: `${Math.min(100, (vote.yes.length / needed) * 100)}%` }} />
          </div>
          <p className={styles.tally}>
            בעד {vote.yes.length}/{needed} · נגד {vote.no.length}
          </p>
          <div className={styles.voteBtns}>
            <button
              type="button"
              className={styles.yes}
              data-on={myVote === true ? '' : undefined}
              onClick={() => {
                vibrate(20);
                onAction({ type: 'vote', yes: true });
              }}
            >
              👍 בעד
            </button>
            <button
              type="button"
              className={styles.no}
              data-on={myVote === false ? '' : undefined}
              onClick={() => {
                vibrate(20);
                onAction({ type: 'vote', yes: false });
              }}
            >
              👎 נגד
            </button>
          </div>
          {vote.by === meId && (
            <button
              type="button"
              className={styles.ghostBtn}
              onClick={() => onAction({ type: 'cancel' })}
            >
              לבטל את ההצעה
            </button>
          )}
        </div>
      ) : (
        <>
          <div className={styles.board} data-active={guessing ? '' : undefined}>
            {view.words.map((w, i) => {
              const cell = view.revealed[i];
              return (
                <button
                  key={i}
                  type="button"
                  className={styles.word}
                  data-long={longWord(w)}
                  data-cell={cell ?? undefined}
                  data-pick={pick === i ? '' : undefined}
                  disabled={!guessing || cell !== null}
                  onClick={() => {
                    vibrate(8);
                    setPick(pick === i ? null : i);
                  }}
                >
                  {w}
                </button>
              );
            })}
          </div>
          {guessing && (
            <div className={styles.proposeRow}>
              <button
                type="button"
                className={styles.ghostBtn}
                disabled={!view.clue || view.clue.picks.length === 0}
                onClick={() => onAction({ type: 'propose', target: 'end' })}
              >
                ⏹ לסיים תור
              </button>
              <button
                type="button"
                className={styles.startBtn}
                disabled={pick === null}
                onClick={() => {
                  if (pick === null) return;
                  triggerSuccessHaptic();
                  onAction({ type: 'propose', target: pick });
                }}
              >
                {pick === null ? 'בוחרים מילה' : `🗳️ להציע: ${view.words[pick]}`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Over({ view, myTeam }: { view: PublicClueState; myTeam: ClueTeam | null }) {
  const won = myTeam !== null && view.winner === myTeam;
  useEffect(() => {
    if (won) triggerSuccessHaptic();
    else vibrate([80, 60, 80]);
  }, [won]);
  const reason =
    view.winReason === 'bomb'
      ? '💣 מישהו פגע בפצצה'
      : view.winReason === 'board'
        ? '🎲 הלוח גילה את כל המילים שלו קודם'
        : view.winReason === 'stopped'
          ? 'המשחק נעצר'
          : 'כל המילים נמצאו';
  return (
    <div className={styles.over} data-won={won ? '' : undefined}>
      <p className={styles.overIcon}>{view.winner === null ? '🤝' : won ? '🏆' : '😵'}</p>
      <p className={styles.overTitle}>
        {view.winner === null
          ? 'אין מנצחים הפעם'
          : won
            ? 'המבצע הצליח!'
            : winnerText(view.winner, view.solo)}
      </p>
      <p className={styles.overSub}>{reason}</p>
      <p className={styles.overSub}>המפה המלאה על הטלוויזיה</p>
      <p className={styles.legend}>
        {(['red', 'blue', 'neutral', 'bomb'] as const).map((c) => (
          <span key={c} data-cell={c}>
            {CELL_LABEL[c]}
          </span>
        ))}
      </p>
    </div>
  );
}
