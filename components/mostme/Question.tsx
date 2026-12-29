import { inkOf } from '@/lib/avatar';
import React from 'react';
import type { PublicPlayer, PublicMostMeState } from '@/lib/protocol';

/** The question of הכי אני with the names in it, each in its player's colour. */
export function Question({ view, players }: { view: PublicMostMeState; players: PublicPlayer[] }) {
  const name = (id: string | null) => {
    const p = players.find((x) => x.id === id);
    return (
      <span dir="auto" style={{ color: inkOf(p?.color) }}>
        {p?.name ?? 'מישהו'}
      </span>
    );
  };
  return (
    <>
      {(view.question ?? '').split(/(\{name\}|\{other\})/).map((part, i) => (
        <React.Fragment key={i}>
          {part === '{name}' ? name(view.subject) : part === '{other}' ? name(view.other) : part}
        </React.Fragment>
      ))}
    </>
  );
}
