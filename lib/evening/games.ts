import { GameKind } from '@/lib/economy';
import { Rng, shuffle } from '@/lib/random';
import { CATEGORIES, CategoryId } from './categories';

export type GameId =
  | 'dummy'
  | 'dummy_pure'
  | 'dummy_house'
  | 'trivia'
  | 'trivia_geography'
  | 'trivia_history'
  | 'trivia_bible'
  | 'trivia_israel'
  | 'trivia_sports'
  | 'trivia_math'
  | 'trivia_mix'
  | 'crash'
  | 'roulette'
  | 'blackjack'
  | 'hilo'
  | 'scratch'
  | 'clue'
  | 'triples'
  | 'grab'
  | 'liar'
  | 'yaniv'
  | 'queen'
  | 'cheat'
  | 'president'
  | 'snake'
  | 'shooter'
  | 'soccer'
  | 'brawl'
  | 'memory'
  | 'race'
  | 'perfect_stop'
  | 'cups'
  | 'pong'
  | 'capture_flag'
  | 'hexfall'
  | 'volleyball'
  | 'impostor'
  | 'impostor_questions'
  | 'wavelength'
  | 'colour_cue'
  | 'sketch'
  | 'most_me'
  | 'poker'
  | 'double'
  | 'town';

export interface GameDefinition {
  id: GameId;
  name: string;
  emoji: string;
  kind: GameKind;
  /** Stage 4: the picker row it belongs to (colour, mood, betting). */
  category: CategoryId;
  /** Playable in the current build. */
  available: boolean;
  /** Fewest players with chips needed to start it (pure games) or players at all (ranked). */
  minPlayers: number;
  /** One line for the choice cards. */
  blurb: string;
  /**
   * Stage 10: a game that needs free talk between people (Black Queen) or reading
   * people's words (מבצע רמז): bots sit it out and watch, and it opens only with enough
   * people.
   */
  noBots?: boolean;
  /**
   * Stage 13: false = the game cannot start with a bot in the room at all (the detective
   * games: everyone at the table is a suspect). `noBots` only sends them to watch.
   */
  botsSupported?: false;
  /**
   * Stage 11: a realtime mini game (snake, shooter): the TV advances it 30 times a
   * second and the phones send a joystick (`lib/minigames/`).
   */
  realtime?: boolean;
  /**
   * A shop and not a contest (כרטיסי גירוד): the whole wallet is open instead of a table
   * wallet, and neither a full evening nor "תפתיעו אותנו" ever picks it.
   */
  shop?: boolean;
}

/** Stage 11: is this game a realtime mini game? */
export const isRealtimeGame = (id: string | null | undefined): boolean =>
  !!id && !!(GAME_CATALOG as Record<string, GameDefinition>)[id]?.realtime;

/** Stage 10: bots get ids `bot_…` (`lib/bots/roster.ts`); people's ids have no `_`. */
export const isBotId = (id: string): boolean => id.startsWith('bot_');

function triviaGame(id: GameId, name: string, emoji: string, blurb: string): GameDefinition {
  return {
    id,
    name,
    emoji,
    kind: 'prize',
    category: 'trivia',
    available: true,
    minPlayers: 1,
    blurb,
  };
}

/**
 * A game's name where its category is not all around it (the cards of the full evening):
 * "טריוויה: תנ״ך", because "תנ״ך" alone does not say what will be played.
 */
export const gameTitle = (g: { name: string; category?: string }): string =>
  g.category === 'trivia' && !g.name.startsWith('טריוויה') ? `טריוויה: ${g.name}` : g.name;

export const GAME_CATALOG: Readonly<Record<GameId, GameDefinition>> = {
  dummy: {
    id: 'dummy',
    name: 'משחק דמה',
    emoji: '🧪',
    kind: 'ranked',
    category: 'casino',
    available: false,
    minPlayers: 1,
    blurb: 'דירוג אקראי',
  },
  dummy_pure: {
    id: 'dummy_pure',
    name: 'שולחן דמה',
    emoji: '⚗️',
    kind: 'pure',
    category: 'casino',
    available: false,
    minPlayers: 2,
    blurb: 'הצ׳יפים מתערבבים באקראי',
  },
  poker: {
    id: 'poker',
    name: 'פוקר',
    emoji: '🃏',
    kind: 'pure',
    category: 'casino',
    available: true,
    minPlayers: 2,
    blurb: 'טקסס הולדם, 10 ידיים',
  },
  trivia: {
    id: 'trivia',
    name: 'טריוויה כללית',
    emoji: '🧠',
    kind: 'prize',
    category: 'trivia',
    available: true,
    minPlayers: 1,
    blurb: '10 שאלות, פרס לפי הניקוד',
  },
  // Stage 4.5: a game per trivia category (bank + look in lib/games/trivia/categories.ts).
  trivia_geography: triviaGame('trivia_geography', 'גאוגרפיה', '🌍', 'דגלים, ארצות, ערים והרים'),
  trivia_history: triviaGame('trivia_history', 'היסטוריה', '🏛️', 'מלכים, מלחמות, ומה קרה קודם'),
  trivia_bible: triviaGame('trivia_bible', 'תנ״ך', '📜', 'דמויות, ספרים ופסוקים'),
  trivia_israel: triviaGame('trivia_israel', 'ישראל', '🕎', 'המדינה, המפה והאנשים'),
  trivia_sports: triviaGame('trivia_sports', 'ספורט', '⚽', 'כדורגל, אולימפיאדות ושיאים'),
  trivia_math: triviaGame('trivia_math', 'מתמטיקה', '➗', 'חשבון מהיר: מקישים את המספר'),
  trivia_mix: triviaGame('trivia_mix', 'מיקס', '🔀', 'קצת מכל קטגוריה'),
  // Stage 17: a race on ten tracks; the phone is a steering wheel.
  race: {
    id: 'race',
    name: 'מרוץ מכוניות',
    emoji: '🏎️',
    kind: 'prize',
    category: 'mini',
    available: true,
    minPlayers: 2,
    blurb: '10 מסלולים, גז, ברקס ובוסט ברגע הנכון',
    realtime: true,
  },
  impostor: {
    id: 'impostor',
    name: 'אימפוסטר מילה',
    emoji: '🎭',
    kind: 'prize',
    category: 'detective',
    available: true,
    minPlayers: 4,
    blurb: 'לכולם אותה מילה, חוץ מהאימפוסטר. מי מזייף/ת?',
    botsSupported: false,
  },
  impostor_questions: {
    id: 'impostor_questions',
    name: 'אימפוסטר שאלות',
    emoji: '❓',
    kind: 'prize',
    category: 'detective',
    available: true,
    minPlayers: 4,
    blurb: 'אחד/ת מכם קיבל/ה שאלה אחרת, ולא יודע/ת את זה',
    botsSupported: false,
  },
  // Stage 15: one gives a clue, everyone aims at what they meant (lib/games/aim/).
  wavelength: {
    id: 'wavelength',
    name: 'על הסקאלה',
    emoji: '📻',
    kind: 'prize',
    category: 'detective',
    available: true,
    minPlayers: 4,
    blurb: 'רמז אחד בין שני קצוות. איפה הוא נמצא על הסקאלה?',
  },
  colour_cue: {
    id: 'colour_cue',
    name: 'רמז הצבע',
    emoji: '🎨',
    kind: 'prize',
    category: 'detective',
    available: true,
    minPlayers: 4,
    blurb: 'כוורת צבעים ורמז אחד במילים',
  },
  // Stage 18: one draws on the phone, everyone types what it is (lib/games/sketch/).
  sketch: {
    id: 'sketch',
    name: 'רמז הציור',
    emoji: '✏️',
    kind: 'prize',
    category: 'detective',
    available: true,
    minPlayers: 3,
    blurb: 'אחד/ת מצייר/ת בטלפון, וכולם ממהרים לכתוב מה זה',
  },
  // A question about one of you; the others answer, and that player picks (lib/games/mostme/).
  most_me: {
    id: 'most_me',
    name: 'הכי אני',
    emoji: '🙋',
    kind: 'prize',
    category: 'detective',
    available: true,
    minPlayers: 3,
    blurb: 'שאלה על אחד/ת מכם. כולם עונים במקומו/ה, ורק הוא/היא בוחר/ת',
  },
  // Stage 19: secret killers, a cop, and a vote every day (lib/games/town/).
  town: {
    id: 'town',
    name: 'עיירה',
    emoji: '🏘️',
    kind: 'prize',
    category: 'detective',
    available: true,
    minPlayers: 5,
    blurb: 'רוצחים מסתתרים בעיירה, ושוטר אחד מנסה להציל',
    botsSupported: false,
  },
  crash: {
    id: 'crash',
    name: 'קראש',
    emoji: '🚀',
    kind: 'house',
    category: 'casino',
    available: true,
    minPlayers: 1,
    blurb: 'הרקטה עולה. קחו לפני הפיצוץ!',
  },
  roulette: {
    id: 'roulette',
    name: 'רולטה',
    emoji: '🔴',
    kind: 'house',
    category: 'casino',
    available: true,
    minPlayers: 1,
    blurb: 'רולטה אירופית, 6 סיבובים',
  },
  blackjack: {
    id: 'blackjack',
    name: 'בלאק ג׳ק',
    emoji: '🂡',
    kind: 'house',
    category: 'casino',
    available: true,
    minPlayers: 1,
    blurb: 'כולם נגד הדילר, 8 ידיים',
  },
  // Seven cards in a row: is the next one higher or lower? (lib/games/hilo/)
  hilo: {
    id: 'hilo',
    name: 'גבוה או נמוך',
    emoji: '↕️',
    kind: 'house',
    category: 'casino',
    available: true,
    minPlayers: 1,
    blurb: '7 קלפים. הבא גבוה או נמוך? צדקת: ההימור מוכפל',
  },
  // A shop of six scratch cards, each with a little game of its own (lib/games/scratch/).
  scratch: {
    id: 'scratch',
    name: 'כרטיסי גירוד',
    emoji: '🎟️',
    kind: 'house',
    category: 'casino',
    available: true,
    minPlayers: 1,
    blurb: 'חנות עם 6 כרטיסים. קונים, מגרדים בטלפון, ואולי זוכים',
    shop: true,
  },
  // Stage 5: the board games category.
  clue: {
    id: 'clue',
    name: 'מבצע רמז',
    emoji: '🕵️',
    kind: 'prize',
    category: 'board',
    available: true,
    minPlayers: 4,
    blurb: 'שתי קבוצות, מפקד/ת אחד/ת ורמז של מילה אחת',
    // Stage 10: the bots could not give and read clues like people, even with a language
    // model; a model in every TV's browser was not possible, so people only.
    noBots: true,
  },
  // Stage 6: the fast board games.
  triples: {
    id: 'triples',
    name: 'שלישייה',
    emoji: '🔺',
    kind: 'prize',
    category: 'board',
    available: true,
    minPlayers: 2,
    blurb: 'כולם מחפשים שלישיות על אותו שולחן, הכי מהיר לוקח',
  },
  // Stage 17: the classic, on a board the host picks.
  memory: {
    id: 'memory',
    name: 'זיכרון',
    emoji: '🐘',
    kind: 'prize',
    category: 'board',
    available: true,
    minPlayers: 2,
    blurb: 'הופכים שני קלפים. זוג? לוקחים ומשחקים שוב',
  },
  // Stage 19: any two cards share exactly one symbol.
  double: {
    id: 'double',
    name: 'סמל כפול',
    emoji: '👯',
    kind: 'prize',
    category: 'board',
    available: true,
    minPlayers: 2,
    blurb: 'לכל שני קלפים סמל אחד משותף. מי רואה אותו ראשון?',
  },
  // Stage 11: realtime mini games, a joystick on the phone and the arena on the TV.
  snake: {
    id: 'snake',
    name: 'נחשים',
    emoji: '🐍',
    kind: 'prize',
    category: 'mini',
    available: true,
    realtime: true,
    minPlayers: 2,
    blurb: 'אוכלים, גדלים וחותכים את כולם. ג׳ויסטיק בטלפון',
  },
  shooter: {
    id: 'shooter',
    name: 'קרב על הגג',
    emoji: '🔫',
    kind: 'prize',
    category: 'mini',
    available: true,
    realtime: true,
    minPlayers: 2,
    blurb: 'יורים ומתחבאים על שישה גגות. כל אחד לעצמו, או בקבוצות',
  },
  // Stage 12: the first team game in the category.
  soccer: {
    id: 'soccer',
    name: 'כדורגל',
    emoji: '🥅',
    kind: 'prize',
    category: 'mini',
    available: true,
    realtime: true,
    minPlayers: 4,
    blurb: 'אדומים נגד כחולים: בועטים, מוסרים וחוטפים',
  },
  // Stage 18: pong on a circle for the whole room.
  pong: {
    id: 'pong',
    name: 'פונג זירה',
    emoji: '🏓',
    kind: 'prize',
    category: 'mini',
    available: true,
    minPlayers: 2,
    blurb: 'שומרים על הקשת שלכם. 3 החמצות וחוץ',
    realtime: true,
  },
  // Stage 18: two teams, two flags.
  capture_flag: {
    id: 'capture_flag',
    name: 'תפוס ת׳דגל',
    emoji: '🚩',
    kind: 'prize',
    category: 'mini',
    available: true,
    minPlayers: 4,
    blurb: 'שתי קבוצות. חוטפים דגל וחוזרים הביתה בלי שיתפסו',
    realtime: true,
  },
  // Stage 22: a floor that breaks under the feet, and two teams over a net.
  hexfall: {
    id: 'hexfall',
    name: 'הרצפה בורחת',
    emoji: '🕳️',
    kind: 'prize',
    category: 'mini',
    available: true,
    minPlayers: 2,
    blurb: 'כל אריח נשבר מתחת לרגליים. רצים, קופצים, ונשארים אחרונים',
    realtime: true,
  },
  volleyball: {
    id: 'volleyball',
    name: 'כדורעף',
    emoji: '🏐',
    kind: 'prize',
    category: 'mini',
    available: true,
    minPlayers: 2,
    blurb: 'שתי קבוצות ורשת. מרימים לחבר/ה, קופצים ומנחיתים',
    realtime: true,
  },
  // Stage 18: a timer that hides, and one press.
  perfect_stop: {
    id: 'perfect_stop',
    name: 'עצירה מושלמת',
    emoji: '⏱️',
    kind: 'prize',
    category: 'mini',
    available: true,
    minPlayers: 2,
    blurb: 'השעון נעלם. מי יעצור הכי קרוב לזמן?',
  },
  // Stage 23: a magician, five cups and one ball.
  cups: {
    id: 'cups',
    name: 'הכוסות של הקוסם',
    emoji: '🪄',
    kind: 'prize',
    category: 'mini',
    available: true,
    minPlayers: 2,
    blurb: 'הקוסם מערבב חמש כוסות. מי עוד יודע איפה הכדור?',
  },
  // Stage 16: a round arena in the air; the more percent, the farther you fly.
  brawl: {
    id: 'brawl',
    name: 'זירת מכות',
    emoji: '🥊',
    kind: 'prize',
    category: 'mini',
    available: true,
    realtime: true,
    minPlayers: 2,
    blurb: 'מכה, דאש, ומעיפים את כולם מהזירה',
  },
  grab: {
    id: 'grab',
    name: 'חטוף!',
    emoji: '🐱',
    kind: 'prize',
    category: 'board',
    available: true,
    minPlayers: 3,
    blurb: 'הופכים קלפים בתור, ובסמל זהה חוטפים את החתול או הכלב',
  },
  liar: {
    id: 'liar',
    name: 'שקרן!',
    emoji: '🎲',
    kind: 'prize',
    category: 'board',
    available: true,
    minPlayers: 2,
    blurb: 'קוביות בכוס, מעלים טענות ומבלפים. צ׳יט! או בול!',
  },
  yaniv: {
    id: 'yaniv',
    name: 'יניב',
    emoji: '🀄',
    kind: 'prize',
    category: 'cards',
    available: true,
    minPlayers: 2,
    blurb: 'זורקים קבוצות, מורידים את היד ל-7 וקוראים יניב!',
  },
  queen: {
    id: 'queen',
    name: 'מלכה שחורה',
    emoji: '👸',
    kind: 'prize',
    category: 'cards',
    available: true,
    minPlayers: 3,
    blurb: 'אוספים רביעייה ומעבירים קלפים. מי שנשאר עם המלכה מפסיד',
    noBots: true,
  },
  cheat: {
    id: 'cheat',
    name: 'צ׳יט',
    emoji: '🤥',
    kind: 'prize',
    category: 'cards',
    available: true,
    minPlayers: 3,
    blurb: 'מניחים קלפים הפוכים ומצהירים. צ׳יט! תופס את השקרנים',
  },
  president: {
    id: 'president',
    name: 'פרזידנט',
    emoji: '🎩',
    kind: 'prize',
    category: 'cards',
    available: true,
    minPlayers: 3,
    blurb: 'נפטרים מהקלפים ראשונים. 2 חותך, פרזידנט לוקח מהאסול',
  },
  dummy_house: {
    id: 'dummy_house',
    name: 'בית דמה',
    emoji: '🏦',
    kind: 'house',
    category: 'casino',
    available: false,
    minPlayers: 1,
    blurb: 'הימורים אקראיים נגד הבית (בדיקות)',
  },
};

/** Every game the build offers (ranked and pure), in catalog order. */
export function getPlayableGames(catalog = GAME_CATALOG): GameId[] {
  return Object.values(catalog)
    .filter((g) => g.available)
    .map((g) => g.id);
}

/** Stage 15: do the bots sit this game out (its own flag, or its category's)? */
export function peopleOnly(id: GameId): boolean {
  const g = GAME_CATALOG[id];
  return g.botsSupported === false || (g.noBots ?? CATEGORIES[g.category].noBots ?? false);
}

/** Why a game cannot be picked right now, or null when it can. */
export function unavailableReason(
  gameId: GameId,
  ctx: {
    /** Players in the evening. */
    players: number;
    /** Players with chips in their wallet. */
    withChips: number;
    /** People (not bots) in the evening, for `noBots` games. */
    people?: number;
    /** Bots in the evening, for `botsSupported: false` games. */
    bots?: number;
  },
): string | null {
  // Stage 6.5: no repeat block. The host may pick the same game twice in a row; the
  // picker only tags the last one ("האחרון").
  const g = GAME_CATALOG[gameId];
  if (g.botsSupported === false && ctx.bots) return 'להסיר את הבוטים כדי לשחק';
  if (peopleOnly(gameId) && ctx.people !== undefined && ctx.people < g.minPlayers)
    return `בלי בוטים: צריך לפחות ${g.minPlayers} אנשים`;
  if ((g.kind === 'pure' || g.kind === 'house') && ctx.withChips < g.minPlayers)
    return g.minPlayers === 1
      ? 'אין לאף אחד צ׳יפים'
      : `צריך לפחות ${g.minPlayers} שחקנים עם צ׳יפים`;
  if ((g.kind === 'ranked' || g.kind === 'prize') && ctx.players < g.minPlayers)
    return `צריך לפחות ${g.minPlayers} שחקנים`;
  return null;
}

/** A random pick among `options` (the wheel). */
export function wheelPick<T>(rng: Rng, options: ReadonlyArray<T>): T {
  return shuffle(options, rng)[0];
}

/**
 * Dummy game: a random ranking with occasional ties. Used to run a whole
 * evening end to end before real games exist.
 */
export function generateDummyRanking(playerIds: ReadonlyArray<string>, rng: Rng): string[][] {
  const groups: string[][] = [];
  for (const id of shuffle(playerIds, rng)) {
    if (groups.length > 0 && rng() < 0.25) groups[groups.length - 1].push(id);
    else groups.push([id]);
  }
  return groups;
}
