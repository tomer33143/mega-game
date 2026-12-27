'use client';

import React from 'react';
import { Avatar } from '@/components/avatar';
import { chipsText, lengthText, PICKER_WORDS, POWER_WORDS } from '@/components/full/words';
import { GameIcon } from '@/components/games/GameIcon';
import { Button } from '@/components/ui';
import { CATEGORIES, CategoryId } from '@/lib/evening/categories';
import { gameTitle } from '@/lib/evening/games';
import type { PublicEveningState, PublicGameOption, PublicPlayer } from '@/lib/protocol';
import type { PublicFull } from '@/lib/protocol/full';
import { useWheelHighlight } from '../GameVote';
import styles from './Full.module.css';

type Choice = NonNullable<PublicEveningState['choice']>;

const Face = ({ p, big }: { p?: PublicPlayer; big?: boolean }) => (
  <span className={big ? styles.faceBig : styles.face}>
    <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
  </span>
);

/**
 * Stage 20: the three cards everyone votes on, with no clock. Under them, who the vote
 * waits for and "להתחיל בלעדיהם". When one player picks, the TV says who and why.
 */
export function FullCards({
  choice,
  full,
  players,
  byId,
  onAdvance,
}: {
  choice: Choice;
  full: PublicFull;
  players: PublicPlayer[];
  byId: Map<string, PublicPlayer>;
  onAdvance?: () => void;
}) {
  const highlight = useWheelHighlight(choice);
  const { picker, power, picked } = choice;
  const spinning = !!highlight && highlight !== picked;
  const settled = !!picked && !spinning;
  const owner = byId.get((picker ?? power)?.id ?? '');
  const game = choice.options.find((o) => o.id === picked);
  const name = game ? gameTitle(game) : '';

  if (picker && !picked) {
    const w = PICKER_WORDS[picker.why];
    return (
      <div className={styles.root}>
        {full.lastRound && <LastRound />}
        <div className={styles.turn}>
          <span className={styles.turnTag}>
            {w.emoji} {w.name}
          </span>
          <Face p={owner} big />
          <h2 className={styles.title}>{owner?.name} בוחר/ת את המשחק הבא</h2>
          <p className={styles.lead}>
            {picker.why === 'leader'
              ? `מכל המשחקים. אבל יש פרס על הראש: כל מי שמסיים/ת מעל ${owner?.name} מקבל/ת ${chipsText(full.boost.bounty?.chips ?? 0)} צ׳יפים`
              : `מכל ${choice.options.length} המשחקים שמתאימים לזמן שנשאר`}
          </p>
        </div>
        {onAdvance && (
          <Button variant="ghost" size="lg" onClick={onAdvance} data-remote-main="">
            ⏭ לוותר על התור ולעבור להצבעה
          </Button>
        )}
      </div>
    );
  }

  // One player picked out of everything: that game alone, big, with who picked it.
  const chosen = picker && picked ? choice.options.find((o) => o.id === picked) : null;
  if (picker && chosen) {
    const w = PICKER_WORDS[picker.why];
    return (
      <div className={styles.root}>
        {full.lastRound && <LastRound />}
        <span className={styles.turnTag}>
          {w.emoji} {w.name}
        </span>
        <h2 className={styles.title} data-final="">
          {owner?.name} בחר/ה!
        </h2>
        <div className={styles.chosen}>
          <Face p={owner} big />
          <GameCard
            option={chosen}
            index={0}
            lit={false}
            leading={false}
            dim={false}
            picked
            voters={[]}
          />
        </div>
      </div>
    );
  }

  const top = Math.max(0, ...choice.options.map((o) => o.votes));
  return (
    <div className={styles.root}>
      {full.lastRound && <LastRound />}
      <h2 className={styles.title} data-final={settled ? '' : undefined}>
        {!picked
          ? power?.open
            ? `🚫 ${owner?.name} מוחק/ת קלף אחד`
            : '🗳️ מה משחקים עכשיו?'
          : spinning
            ? '🎡 תיקו! הגלגל מכריע...'
            : choice.again
              ? `🔁 עוד פעם: ${name}!`
              : `${name}!`}
      </h2>
      <div className={styles.cards}>
        {choice.options.map((o, i) => (
          <GameCard
            key={o.id}
            option={o}
            index={i}
            leading={!picked && o.votes > 0 && o.votes === top}
            lit={highlight === o.id}
            picked={settled && picked === o.id}
            dim={settled && picked !== o.id}
            voters={Object.entries(choice.votes)
              .filter(([, g]) => g === o.id)
              .map(([id]) => byId.get(id))}
          />
        ))}
      </div>
      {!picked && power && (
        <div className={styles.power}>
          <Face p={owner} />
          <b>{owner?.name}</b>
          <span>
            {POWER_WORDS[power.kind].emoji} כוח למקום האחרון: {POWER_WORDS[power.kind].tv}
          </span>
        </div>
      )}
      {!picked && (
        <VoteWait
          choice={choice}
          full={full}
          players={players}
          open={!!power?.open}
          onAdvance={onAdvance}
        />
      )}
    </div>
  );
}

/** The round before the king duel. */
const LastRound = () => (
  <span className={styles.lastRound}>🏁 הסיבוב האחרון! הקופה כפולה, ואחריו דו-קרב המלך</span>
);

function GameCard({
  option: o,
  index,
  leading,
  lit,
  picked,
  dim,
  voters,
}: {
  option: PublicGameOption;
  index: number;
  leading: boolean;
  lit: boolean;
  picked: boolean;
  dim: boolean;
  voters: Array<PublicPlayer | undefined>;
}) {
  const cat = CATEGORIES[o.category as CategoryId];
  const closed = !cat;
  return (
    <div
      className={styles.card}
      data-closed={closed ? '' : undefined}
      data-leading={leading ? '' : undefined}
      data-hl={lit ? '' : undefined}
      data-picked={picked ? '' : undefined}
      data-dim={dim ? '' : undefined}
      style={{
        ['--cat' as string]: cat?.color ?? '#ffcf4a',
        animationDelay: `${index * 0.12}s`,
      }}
    >
      <span className={styles.cat}>{cat ? `${cat.emoji} ${cat.name}` : '❔ קלף מסתורי'}</span>
      <span className={styles.icon}>{closed ? '❔' : <GameIcon id={o.id} />}</span>
      <span className={styles.name}>{gameTitle(o)}</span>
      {o.card?.minutes ? <span className={styles.len}>⏱ {lengthText(o.card.minutes)}</span> : null}
      <span className={styles.facts}>
        <span>
          {closed
            ? '🪙 קופה כפולה!'
            : o.card?.pot
              ? `🪙 ${chipsText(o.card.pot)}`
              : o.kind === 'house'
                ? '🏦 נגד הבית'
                : '💰 שולחן הימורים'}
        </span>
      </span>
      <span className={styles.voters}>
        {voters.map((p, i) => (
          <Face key={p?.id ?? i} p={p} />
        ))}
      </span>
    </div>
  );
}

/** Who the vote waits for, by name, and the way to go on without them. */
function VoteWait({
  choice,
  full,
  players,
  open,
  onAdvance,
}: {
  choice: Choice;
  full: PublicFull;
  players: PublicPlayer[];
  open: boolean;
  onAdvance?: () => void;
}) {
  const missing = players.filter(
    (p) => p.connected && !(p.id in choice.votes) && !full.asleep.includes(p.id),
  );
  const asleep = players.filter((p) => full.asleep.includes(p.id));
  return (
    <div className={styles.wait}>
      {open ? (
        <span>ואז כולם מצביעים בטלפון</span>
      ) : missing.length ? (
        <span className={styles.waitWho}>
          מחכים ל:
          {missing.map((p) => (
            <span key={p.id} className={styles.waitOne}>
              <Face p={p} /> {p.name}
            </span>
          ))}
        </span>
      ) : null}
      {asleep.length > 0 && (
        <span className={styles.waitWho} data-asleep="">
          💤
          {asleep.map((p) => (
            <span key={p.id} className={styles.waitOne}>
              <Face p={p} /> {p.name}
            </span>
          ))}
        </span>
      )}
      {onAdvance && (open || full.canClose) && (
        <Button variant="secondary" size="lg" onClick={onAdvance} data-remote-main="">
          {open ? '⏭ בלי למחוק' : '⏭ להתחיל בלעדיהם'}
        </Button>
      )}
    </div>
  );
}
