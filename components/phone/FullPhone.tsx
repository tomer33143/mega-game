'use client';

import React, { useState } from 'react';
import { PlayerTag } from '@/components/avatar';
import {
  chipsText,
  DUEL_WORDS,
  lengthText,
  PICKER_WORDS,
  POWER_WORDS,
} from '@/components/full/words';
import { GameIcon } from '@/components/games/GameIcon';
import { Button } from '@/components/ui';
import { CATEGORIES, CATEGORY_ORDER, CategoryId } from '@/lib/evening/categories';
import type { FullAction } from '@/lib/evening/full';
import { TITLES } from '@/lib/evening/titles';
import { ltr } from '@/lib/ltr';
import { gameTitle } from '@/lib/evening/games';
import type { PublicEveningState, PublicGameOption, PublicPlayer } from '@/lib/protocol';
import type { PublicFull, PublicFullSummary } from '@/lib/protocol/full';
import { triggerSuccessHaptic } from '@/lib/sound';
import { AudienceBox } from './ExtrasPhone';
import styles from './FullPhone.module.css';

interface Common {
  evening: PublicEveningState;
  full: PublicFull;
  meId: string;
  players: PublicPlayer[];
  onFull: (action: FullAction) => void;
}

const nameOf = (players: PublicPlayer[], id: string | null) =>
  players.find((p) => p.id === id)?.name ?? '?';

/** Slept through a vote: out until the "אני כאן" button. */
export function AsleepBar({ onFull }: Pick<Common, 'onFull'>) {
  return (
    <div className={styles.asleep} role="status">
      <span>💤 לא הצבעת, אז הפעם צופים</span>
      <Button variant="success" onClick={() => onFull({ type: 'here' })}>
        אני כאן!
      </Button>
    </div>
  );
}

/** The three cards, the veto, or the whole catalog when it is my turn to pick. */
export function FullChoosing({
  evening,
  full,
  meId,
  players,
  onFull,
  onChoose,
}: Common & { onChoose: (gameId: string) => void }) {
  const choice = evening.choice!;
  const { power, picker } = choice;
  const mine = choice.votes[meId] ?? null;

  if (choice.picked) {
    const game = choice.options.find((g) => g.id === choice.picked);
    return (
      <div className={styles.center}>
        <p className={styles.huge}>
          <GameIcon id={game?.id} />
        </p>
        <p className={styles.title}>{game && gameTitle(game)}</p>
        <p className={styles.sub}>
          {choice.again
            ? '🔁 עוד פעם!'
            : choice.pickedBy === 'player'
              ? `הבחירה של ${nameOf(players, picker?.id ?? null)}`
              : choice.wheelFrom
                ? '🎡 תיקו, הגלגל הכריע'
                : 'נבחר בהצבעה'}
        </p>
      </div>
    );
  }
  if (picker) {
    const w = PICKER_WORDS[picker.why];
    if (picker.id !== meId)
      return (
        <div className={styles.center}>
          <p className={styles.badge}>
            {w.emoji} {w.name}
          </p>
          <p className={styles.title}>{nameOf(players, picker.id)} בוחר/ת משחק...</p>
          {picker.why === 'leader' && full.boost.bounty && (
            <p className={styles.sub}>
              🎯 מסיימים מעליו/ה? מקבלים {chipsText(full.boost.bounty.chips)} צ׳יפים
            </p>
          )}
        </div>
      );
    return (
      <div className={styles.root}>
        <p className={styles.badge}>
          {w.emoji} {w.name}
        </p>
        <p className={styles.title}>בחר/י את המשחק הבא!</p>
        <PickFromAll options={choice.options} onPick={(game) => onFull({ type: 'pick', game })} />
      </div>
    );
  }
  const vetoing = !!power?.open;
  const myVeto = vetoing && power.id === meId;
  return (
    <div className={styles.root}>
      {full.lastRound && <p className={styles.badge}>🏁 הסיבוב האחרון: קופה כפולה!</p>}
      <p className={styles.title}>
        {myVeto
          ? POWER_WORDS.veto.phone
          : vetoing
            ? `🚫 ${nameOf(players, power.id)} מוחק/ת קלף...`
            : '🗳️ מה משחקים עכשיו?'}
      </p>
      {power?.id === meId && power.kind === 'double' && (
        <p className={styles.badge}>✌️ {POWER_WORDS.double.phone}</p>
      )}
      <div className={styles.cards}>
        {choice.options.map((g) => {
          const cat = CATEGORIES[g.category as CategoryId];
          return (
            <button
              key={g.id}
              type="button"
              className={styles.card}
              data-mine={mine === g.id ? '' : undefined}
              data-veto={myVeto ? '' : undefined}
              style={{ ['--cat' as string]: cat?.color ?? '#ffcf4a' }}
              disabled={vetoing && !myVeto}
              onClick={() => {
                triggerSuccessHaptic();
                if (myVeto) onFull({ type: 'veto', game: g.id });
                else onChoose(g.id);
              }}
            >
              <span className={styles.icon}>{cat ? <GameIcon id={g.id} /> : '❔'}</span>
              <span className={styles.name}>{gameTitle(g)}</span>
              <span className={styles.facts}>
                {g.card?.minutes ? `⏱ ${lengthText(g.card.minutes)} · ` : ''}
                {!cat
                  ? '🪙 קופה כפולה'
                  : g.card?.pot
                    ? `🪙 ${chipsText(g.card.pot)}`
                    : g.kind === 'house'
                      ? '🏦 נגד הבית'
                      : '💰 הימורים'}
              </span>
              {g.votes > 0 && <span className={styles.count}>{g.votes}</span>}
            </button>
          );
        })}
      </div>
      {!vetoing && (
        <p className={styles.sub}>
          {mine ? '✓ הצבעת. אפשר לשנות עד שכולם מצביעים' : 'מי שלא מצביע/ה לא נכנס/ת למשחק'}
        </p>
      )}
    </div>
  );
}

/** Every game that fits, a category at a time, so that nothing scrolls. */
function PickFromAll({
  options,
  onPick,
}: {
  options: PublicGameOption[];
  onPick: (gameId: string) => void;
}) {
  const cats = CATEGORY_ORDER.filter((c) => options.some((o) => o.category === c && !o.disabled));
  const [cat, setCat] = useState<CategoryId | null>(cats[0] ?? null);
  const open = cat && cats.includes(cat) ? cat : cats[0];
  return (
    <>
      <div className={styles.tabs} role="tablist">
        {cats.map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={c === open}
            style={{ ['--cat' as string]: CATEGORIES[c].color }}
            onClick={() => setCat(c)}
          >
            {CATEGORIES[c].emoji} {CATEGORIES[c].name}
          </button>
        ))}
      </div>
      <div className={styles.grid}>
        {options
          .filter((o) => o.category === open && !o.disabled)
          .map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => {
                triggerSuccessHaptic();
                onPick(o.id);
              }}
            >
              <span className={styles.icon}>
                <GameIcon id={o.id} />
              </span>
              <span className={styles.name}>{o.name}</span>
              {o.card?.minutes ? (
                <span className={styles.facts}>⏱ {lengthText(o.card.minutes)}</span>
              ) : null}
            </button>
          ))}
      </div>
    </>
  );
}

const JokerCard = () => (
  <i className={styles.jokerCard} aria-hidden>
    🃏
  </i>
);

/** On the rules screen: the joker (once an evening), and what is on this game. */
export function BeforeGame({ full, meId, players, onFull }: Common) {
  const played = full.boost.jokers.includes(meId);
  return (
    <div className={styles.before}>
      {full.boost.pot > 1 && (
        <p className={styles.badge}>
          {full.lastRound ? '🏁 הסיבוב האחרון: קופה כפולה!' : '❔ קופה כפולה!'}
        </p>
      )}
      {full.boost.bounty && full.boost.bounty.on !== meId && (
        <p className={styles.badge}>
          🎯 מעל {nameOf(players, full.boost.bounty.on)}: עוד {chipsText(full.boost.bounty.chips)}
        </p>
      )}
      {played ? (
        <div className={styles.joker} data-on="" role="status">
          <JokerCard />
          <span>
            <b>הג׳וקר על השולחן!</b>
            <small>הפרס שלך במשחק הזה כפול</small>
          </span>
        </div>
      ) : (
        full.jokers.includes(meId) && (
          <button
            type="button"
            className={styles.joker}
            onClick={() => {
              triggerSuccessHaptic();
              onFull({ type: 'joker' });
            }}
          >
            <JokerCard />
            <span>
              <b>הפעלת ג׳וקר</b>
              <small>פעם אחת בערב</small>
            </span>
            <em>×2</em>
          </button>
        )
      )}
    </div>
  );
}

/** "עוד פעם!", on the results screen. */
export function AgainButton({ full, meId, onFull }: Common) {
  if (full.again.on)
    return (
      <div className={styles.again}>
        <p className={styles.badge}>🔁 הרוב החליט: עוד פעם!</p>
      </div>
    );
  if (!full.again.open) return null;
  const mine = full.again.votes.includes(meId);
  return (
    <div className={styles.again}>
      <Button
        variant="secondary"
        fullWidth
        disabled={mine}
        onClick={() => onFull({ type: 'again' })}
      >
        {mine ? '✓ ביקשת עוד פעם' : '🔁 עוד פעם!'}
        {full.again.votes.length > 0 ? ` (${full.again.votes.length})` : ''}
      </Button>
    </div>
  );
}

/** A duel, around its game: my choices, or what the two are doing. */
export function DuelPhone({
  evening,
  full,
  meId,
  players,
  balance,
  onFull,
  onAudienceBet,
}: Common & { balance: number; onAudienceBet: (targetId: string, amount: number) => void }) {
  const d = full.duel;
  if (!d) return null;
  const w = DUEL_WORDS[d.kind];
  const inside = meId === d.a || meId === d.b;
  const rival = nameOf(players, meId === d.a ? d.b : d.a);
  const game = d.games[d.games.length - 1];

  if (d.step === 'opponent' && d.a === meId)
    return (
      <div className={styles.root}>
        <p className={styles.badge}>
          {w.emoji} {w.name}
        </p>
        <p className={styles.title}>{d.kind === 'head' ? 'את מי צדים?' : 'את מי מזמינים?'}</p>
        <div className={styles.people}>
          {d.candidates.map((id) => {
            const p = players.find((x) => x.id === id);
            return (
              <button
                key={id}
                type="button"
                style={{ ['--c' as string]: p?.color }}
                onClick={() => {
                  triggerSuccessHaptic();
                  onFull({ type: 'opponent', id });
                }}
              >
                <PlayerTag player={p} />
                <small>🪙 {chipsText(evening.wallets[id] ?? 0)}</small>
              </button>
            );
          })}
        </div>
      </div>
    );

  if (d.step === 'game' && d.picker === meId)
    return (
      <div className={styles.root}>
        <p className={styles.title}>באיזה משחק נלחמים?</p>
        <p className={styles.sub}>
          נגד {rival} על {chipsText(d.amount)} צ׳יפים
        </p>
        <div className={styles.cards}>
          {d.options.map((g) => (
            <button
              key={g.id}
              type="button"
              className={styles.card}
              style={{ ['--cat' as string]: '#ff7a4a' }}
              disabled={d.games.some((x) => x.id === g.id)}
              onClick={() => {
                triggerSuccessHaptic();
                onFull({ type: 'duel_game', game: g.id });
              }}
            >
              <span className={styles.icon}>
                <GameIcon id={g.id} />
              </span>
              <span className={styles.name}>{g.name}</span>
            </button>
          ))}
        </div>
      </div>
    );

  const sums = d.audience?.payouts[meId];
  return (
    <div className={styles.center}>
      <p className={styles.badge}>
        {w.emoji} {w.name}
      </p>
      <p className={styles.title}>
        {d.step === 'done'
          ? d.cancelled
            ? 'הדו-קרב בוטל'
            : !d.winner
              ? 'תיקו!'
              : d.winner === meId
                ? `ניצחת! ${ltr(`+${chipsText(d.paid + d.bonus)}`)}`
                : inside
                  ? `הפסדת ${chipsText(d.paid)} ל${rival}`
                  : `${nameOf(players, d.winner)} ניצח/ה`
          : d.step === 'between'
            ? `${d.lastWinner === meId ? 'לקחת' : `${nameOf(players, d.lastWinner)} לקח/ה`} את המשחק`
            : inside && d.b
              ? `את/ה נגד ${rival}!`
              : inside
                ? 'הדו-קרב שלך!'
                : `${nameOf(players, d.a)} נגד ${d.b ? nameOf(players, d.b) : '...'}`}
      </p>
      {d.step === 'intro' && (
        <ul className={styles.how}>
          {w.how.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {d.amount > 0 && d.step !== 'done' && (
        <p className={styles.amount}>🪙 {chipsText(d.amount)}</p>
      )}
      {game && ['stakes', 'play'].includes(d.step) && (
        <p className={styles.sub}>
          <GameIcon id={game.id} /> {game.name}
        </p>
      )}
      {d.kind === 'king' && d.b && (
        <p className={styles.sub}>
          {nameOf(players, d.a)}: {d.wins[d.a] ?? 0}, {nameOf(players, d.b)}: {d.wins[d.b] ?? 0}
        </p>
      )}
      {!inside && d.step === 'done' && sums !== undefined && sums > 0 && (
        <p className={styles.badge}>
          🎟️ {d.audience?.refunded ? 'ההימור חזר' : 'ניחשת נכון'}: {ltr(`+${chipsText(sums)}`)}
        </p>
      )}
      {!inside && d.b && (
        <AudienceBox
          evening={evening}
          meId={meId}
          players={players.filter((p) => p.id === d.a || p.id === d.b)}
          balance={balance}
          onBet={onAudienceBet}
        />
      )}
      {!evening.extras.audience.open && d.step !== 'done' && (
        <p className={styles.sub}>הביטו בטלוויזיה</p>
      )}
    </div>
  );
}

/** Halftime and the end: my place, my way, my title. */
export function MySummary({
  summary,
  meId,
  final,
  chips,
}: {
  summary: PublicFullSummary;
  meId: string;
  final?: boolean;
  chips: number;
}) {
  const row = summary.table.find((r) => r.id === meId);
  const title = summary.titles.find((t) => t.id === meId);
  const crowned = final && summary.king === meId;
  return (
    <div className={styles.center}>
      <p className={styles.badge}>{final ? '🏁 סוף הערב' : '⏳ מחצית'}</p>
      {crowned && <p className={styles.huge}>👑</p>}
      <p className={styles.title}>
        {crowned ? 'הכתר שלך!' : row ? `מקום ${row.place}` : 'סוף הערב'}
      </p>
      <p className={styles.amount}>🪙 {chipsText(chips)}</p>
      {row && row.up !== 0 && (
        <p className={styles.sub}>
          {row.up > 0 ? `▲ עלית ${row.up}` : `▼ ירדת ${-row.up}`}{' '}
          {Math.abs(row.up) === 1 ? 'מקום' : 'מקומות'}
        </p>
      )}
      {title && (
        <p className={styles.badge}>
          {TITLES[title.title].emoji} {TITLES[title.title].text}
        </p>
      )}
    </div>
  );
}

/** Against the house: what I brought to the table, and how much I may win. */
export function TableStrip({ evening, meId }: Pick<Common, 'evening' | 'meId'>) {
  const t = evening.tables?.[meId];
  // גבוה או נמוך shows its own chips: what is left on the side only confuses there.
  if (!t || evening.phase !== 'playing' || evening.game?.kind === 'hilo') return null;
  return (
    <div className={styles.table} data-capped={t.capped ? '' : undefined}>
      {t.capped ? (
        <span>🧢 הגעת לתקרת הזכייה! הצ׳יפים שמורים, וצופים עד הסוף</span>
      ) : (
        <>
          <span>🎒 על השולחן: {chipsText(t.stake)}</span>
          <span>תקרת זכייה: {chipsText(t.cap)}</span>
        </>
      )}
    </div>
  );
}
