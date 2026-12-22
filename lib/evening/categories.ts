/**
 * Game categories (stage 4). A category sets a game's colour and mood on the
 * screens, and whether betting is allowed in it. New categories go here only.
 */
export type CategoryId = 'casino' | 'trivia' | 'board' | 'cards' | 'mini' | 'detective';

export interface CategoryDefinition {
  id: CategoryId;
  name: string;
  emoji: string;
  /** Neon colour of the category's row, cards and stage. */
  color: string;
  /** Betting is allowed in this category's games. */
  betting: boolean;
  /** One line under the row title on the TV picker. */
  tagline: string;
}

export const CATEGORIES: Readonly<Record<CategoryId, CategoryDefinition>> = {
  casino: {
    id: 'casino',
    name: 'קזינו',
    emoji: '🎰',
    color: '#ffb800',
    betting: true,
    tagline: 'מהמרים נגד הבית ונגד החברים',
  },
  trivia: {
    id: 'trivia',
    name: 'טריוויה',
    emoji: '🧠',
    color: '#00f0ff',
    betting: false,
    tagline: 'בלי הימורים: עונים נכון ומתחלקים בפרס',
  },
  // Stage 5: team and party games played on the phones, no betting.
  board: {
    id: 'board',
    name: 'משחקי קופסה',
    emoji: '🧩',
    color: '#ff4fd8',
    betting: false,
    tagline: 'קבוצות, מילים ושיתוף פעולה',
  },
  // Stage 8: classic card games, each player's hand on the phone.
  cards: {
    id: 'cards',
    name: 'משחקי קלפים',
    emoji: '♠️',
    color: '#7cff4f',
    betting: false,
    tagline: 'יד בטלפון, שולחן בטלוויזיה',
  },
  // Stage 11: realtime action, the phone is a joystick and the TV is the arena.
  mini: {
    id: 'mini',
    name: 'מיני גיימס',
    emoji: '🕹️',
    color: '#ff8a1f',
    betting: false,
    tagline: 'ג׳ויסטיק בטלפון, זירה בטלוויזיה',
  },
  // Stage 13: secret roles, talking and voting. People only, no bots.
  detective: {
    id: 'detective',
    name: 'משחקי בלשים',
    emoji: '🔎',
    color: '#ff4d6d',
    betting: false,
    tagline: 'מישהו כאן לא כמו כולם. מי?',
  },
};

/** Row order on the picker. */
export const CATEGORY_ORDER: CategoryId[] = [
  'casino',
  'trivia',
  'board',
  'cards',
  'mini',
  'detective',
];
