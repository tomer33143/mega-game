'use client';

import React from 'react';
import { Avatar } from './Avatar';

export { Avatar, CharacterSvg } from './Avatar';

interface Looks {
  avatar: string;
  color: string;
  name: string;
}

/** Avatar + name, for lines of text ("🦊 דנה"). */
export function PlayerTag({
  player,
  fallback = '?',
}: {
  player?: Looks | null;
  fallback?: string;
}) {
  if (!player) return <>{fallback}</>;
  return (
    <span style={{ whiteSpace: 'nowrap' }}>
      <Avatar value={player.avatar} color={player.color} /> {player.name}
    </span>
  );
}

/** Joins React nodes with a separator (like Array.join for text). */
export function joinNodes(nodes: React.ReactNode[], sep: React.ReactNode): React.ReactNode {
  return nodes.map((n, i) => (
    <React.Fragment key={i}>
      {i > 0 && sep}
      {n}
    </React.Fragment>
  ));
}
