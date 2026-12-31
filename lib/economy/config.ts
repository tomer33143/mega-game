/**
 * Tunable economy values (stage 2). These are starting points and will be tuned
 * after real play-tests — keep every magic number here.
 */

/** Every evening starts fresh: chips do not carry over between evenings. */
export const STARTING_CHIPS = 1000;

/** Minimum bet (or the whole wallet when fewer chips remain). */
export const MIN_BET = 10;

/**
 * Dynamic bet cap by wallet size, checked top-down.
 * A wallet of exactly `minWallet` belongs to that tier.
 */
export const BET_CAP_TIERS: ReadonlyArray<{ minWallet: number; capRatio: number }> = [
  { minWallet: 601, capRatio: 0.3 }, // above 600 → 30%
  { minWallet: 200, capRatio: 0.5 }, // 200–600 → 50%
  { minWallet: 0, capRatio: 1 }, // below 200 → up to 100% (all-in allowed)
];

/** Bet timer length on the host (seconds). */
export const BET_TIMER_SECONDS = 18;

/**
 * Stake multiplier for the final game. Stage 4: the "all or nothing" final game is
 * off (the host ends the evening with a button), so 1 = no doubling.
 */
export const FINAL_GAME_CAP_MULTIPLIER = 1;

/**
 * Bankrupt wheel prizes. Chances must sum to 1. Expected value 66 chips, as the
 * plan's text asks (M7 tuning: the plan's original table gave only 55.25, and the
 * simulation showed the wheel cannot inflate the economy, so we raised it).
 */
export const BANKRUPT_WHEEL_PRIZES: ReadonlyArray<{ chips: number; chance: number }> = [
  { chips: 0, chance: 0.25 },
  { chips: 25, chance: 0.24 },
  { chips: 50, chance: 0.2 },
  { chips: 100, chance: 0.18 },
  { chips: 200, chance: 0.1 },
  { chips: 400, chance: 0.03 },
];

export const MAX_WHEEL_SPINS_PER_EVENING = 3;

/** Audience bets (players who did not bet on the game): small, fixed range. */
export const AUDIENCE_BET_MIN = 10;
export const AUDIENCE_BET_MAX = 50;
/** How long after the reveal audience bets stay open. */
export const AUDIENCE_BET_SECONDS = 10;

/** Head-to-head challenge stakes offered on the phone. */
export const CHALLENGE_AMOUNTS: ReadonlyArray<number> = [25, 50, 100];

/**
 * A player who joins in the middle of an evening enters at the next betting phase
 * with the table's average wallet, capped at the starting amount (so a newcomer
 * never beats the people who played all evening just by arriving late).
 */
export const LATE_JOIN_MAX_CHIPS = STARTING_CHIPS;
export const LATE_JOIN_MIN_CHIPS = 100;

/** Stage 3: everyone votes on the next game for this many seconds. */
export const GAME_VOTE_SECONDS = 15;

/**
 * Stage 3: buy-in of pure gambling games (poker). Each player picks an amount on
 * a slider between these; a wallet below the minimum enters with all of it.
 */
export const BUY_IN_MIN = 100;
export const BUY_IN_MAX = 400;
/** Length of the buy-in phase (seconds). */
export const BUY_IN_SECONDS = 20;
/**
 * Buy-in multiplier when a pure game is the evening's last game. Open decision
 * in the stage 3 plan; 1 = no doubling until decided after a real evening.
 */
export const FINAL_GAME_BUY_IN_MULTIPLIER = 1;

// --- Stage 4: casino (against the house) and trivia ------------------------------

// --- Stage 20: pots, casino table wallet, bonuses (docs/economy.md) ------------------------

/** Up to this many minutes a game is short, up to that many medium, and beyond long. */
export const SHORT_GAME_MINUTES = 4;
export const MEDIUM_GAME_MINUTES = 10;
export type GameLength = 'short' | 'medium' | 'long';

/** Chips each participant adds to the pot of a prize game, by its length. */
export const POT_PER_PLAYER: Readonly<Record<GameLength, number>> = {
  short: 100,
  medium: 200,
  long: 300,
};

/**
 * How long each game usually takes (minutes, about five players). It sets the pot, and
 * the evening clock until a game was really played here (`lib/evening/plan.ts`).
 */
export const GAME_MINUTES: Readonly<Record<string, number>> = {
  dummy: 1,
  poker: 12,
  blackjack: 8,
  roulette: 5,
  crash: 5,
  hilo: 5,
  scratch: 5,
  trivia: 7,
  trivia_geography: 7,
  trivia_history: 7,
  trivia_bible: 7,
  trivia_israel: 7,
  trivia_sports: 7,
  trivia_math: 7,
  trivia_mix: 7,
  clue: 12,
  triples: 5,
  grab: 6,
  liar: 8,
  memory: 6,
  double: 5,
  yaniv: 10,
  queen: 5,
  cheat: 7,
  president: 15,
  snake: 4,
  shooter: 3,
  brawl: 4,
  soccer: 4,
  race: 6,
  pong: 4,
  capture_flag: 4,
  hexfall: 4,
  volleyball: 4,
  perfect_stop: 3,
  cups: 3,
  impostor: 7,
  impostor_questions: 6,
  wavelength: 8,
  colour_cue: 8,
  sketch: 9,
  most_me: 9,
  town: 14,
};
export const DEFAULT_GAME_MINUTES = 6;

/** The calls over the live games: how long each shows, and what counts. */
export const LIVE_MOMENTS = {
  showMs: 2600,
  /** A new leader is news only after the opening. */
  leaderAfterMs: 15_000,
  /** Two falls by the same hand closer than this are "in a row". */
  comboMs: 5000,
  /** Volleyball: from this many times over the net the rally is counted aloud. */
  rallyFrom: 6,
} as const;
/** Waiting for the last players between games: after this long the TV calls them by name. */
export const WAIT_NUDGE_SECONDS = 8;
/** The mouse pointer leaves the TV picture after this long without moving. */
export const TV_CURSOR_HIDE_SECONDS = 3;

export function gameLength(minutes: number): GameLength {
  if (minutes <= SHORT_GAME_MINUTES) return 'short';
  return minutes <= MEDIUM_GAME_MINUTES ? 'medium' : 'long';
}

/** The one place that says how big a pot is: chips per participant for this many minutes. */
export function potPerPlayer(minutes: number): number {
  return POT_PER_PLAYER[gameLength(minutes)];
}

export function gameMinutes(gameId: string): number {
  return GAME_MINUTES[gameId] ?? DEFAULT_GAME_MINUTES;
}

/** This share of a pot is split equally among everyone who played. */
export const POT_EQUAL_SHARE = 0.3;
/** The rest by place: first, second, … and the last weight for every place beyond. */
export const PLACE_WEIGHTS: ReadonlyArray<number> = [100, 60, 40, 30, 20, 15, 10, 5];

/** A beautiful moment (a "בול", a flag brought home…) pays this, up to a cap per game. */
export const MOMENT_BONUS = 25;
export const MOMENT_BONUS_MAX = 100;
/** Which number in a game's stats counts its beautiful moments. */
export const MOMENT_STATS: Readonly<Record<string, string>> = {
  perfect_stop: 'bulls',
  cups: 'gold',
  capture_flag: 'flags',
  wavelength: 'bullseyes',
  colour_cue: 'bullseyes',
  soccer: 'goals',
  race: 'wins',
  brawl: 'wins',
  hexfall: 'wins',
  volleyball: 'spikes',
  town: 'rescues',
};

/** Casino: a player sits down with this share of their chips (at least the minimum). */
export const TABLE_WALLET_SHARE = 0.25;
export const TABLE_WALLET_MIN = 100;
/** The most one casino game can win: this many table wallets, and never above the cap. */
export const TABLE_WIN_FACTOR = 4;
export const TABLE_WIN_MAX = 1500;

/** The losers' wheel grows with the room: median chips ÷ this, never below ×1. */
export const WHEEL_MEDIAN_BASE = 1000;
/** Wheel prizes stay round numbers. */
export const WHEEL_PRIZE_STEP = 5;

/** Trivia (stage 4): points by level (easy / medium / hard). */
export const TRIVIA_LEVEL_POINTS: Readonly<Record<1 | 2 | 3, number>> = { 1: 100, 2: 200, 3: 300 };
/** A correct answer gets up to this much extra for speed (0.5 = +50% when instant). */
export const TRIVIA_SPEED_BONUS = 0.5;
/** Levels of the 10 questions, in order. */
export const TRIVIA_LEVELS: ReadonlyArray<1 | 2 | 3> = [1, 1, 1, 2, 2, 2, 2, 3, 3, 3];
/** How many slider and true/false questions each game has (the rest are multiple choice). */
export const TRIVIA_SLIDER_COUNT = 2;
export const TRIVIA_TF_COUNT = 2;
/** Answer time (seconds). */
export const TRIVIA_ANSWER_SECONDS = 20;
export const TRIVIA_SLIDER_SECONDS = 25;
/** Stage 4.5: answer time for a chronological-order question and a number keypad (seconds). */
export const TRIVIA_ORDER_SECONDS = 30;
export const TRIVIA_KEYPAD_SECONDS = 20;
/** Order question: each pair in the wrong order takes off this share; from `TRIVIA_ORDER_ZERO_AT` wrong pairs, 0. */
export const TRIVIA_ORDER_PAIR_PENALTY = 1 / 3;
export const TRIVIA_ORDER_ZERO_AT = 2;
/** "Mix" trivia: at most this many questions from one category. */
export const TRIVIA_MIX_PER_CATEGORY = 2;
/** Math (stage 4.5): multiple-choice exercises per game (the rest: type the number) and the hard level's time. */
export const MATH_MC_COUNT = 3;
export const MATH_HARD_SECONDS = 30;
/** An inexact slider answer gets at most this share, down to 0 at `TRIVIA_SLIDER_ZERO_AT` of the range. */
export const TRIVIA_SLIDER_NEAR_SHARE = 0.5;
export const TRIVIA_SLIDER_ZERO_AT = 0.1;
/** Screen times between questions (seconds). */
export const TRIVIA_LEVEL_INTRO_SECONDS = 3.5;
export const TRIVIA_REVEAL_SECONDS = 7;
export const TRIVIA_BOARD_SECONDS = 5;
export const TRIVIA_FINAL_SECONDS = 6;

/** Crash (stage 4): rounds per session, and phase lengths (seconds). */
export const CRASH_ROUNDS = 5;
export const CRASH_BET_SECONDS = 15;
export const CRASH_LAUNCH_SECONDS = 3;
export const CRASH_RESULT_SECONDS = 6;
/** Return to player: P(reach x) = CRASH_RTP / x, so the house edge is 3% and 3% of rounds crash at 1.00x. */
export const CRASH_RTP = 0.97;
/** Hard cap: whoever is still in at this multiplier gets it. */
export const CRASH_MAX_MULTIPLIER = 50;
/** Exponential growth per second: 2× after ~8.7 s, 10× after 29 s. */
export const CRASH_GROWTH_PER_SECOND = Math.log(10) / 29;
/** Lowest auto cash-out target. */
export const CRASH_MIN_AUTO = 1.01;

/**
 * גבוה או נמוך (against the house): seven cards, one open, six guesses. A right guess doubles
 * the chips on it, a wrong one (or the same card) loses them and is a strike. The player
 * knows more than the house here, so what may be brought in is only part of the table wallet:
 * a careful player still ends with about double (docs/casino.md).
 */
export const HILO_CARDS = 7;
export const HILO_STRIKES = 2;
/** The most to bring in: this share of the table wallet, and never less than the floor. */
export const HILO_BUY_IN_SHARE = 0.5;
export const HILO_BUY_IN_FLOOR = 100;
export const HILO_BUY_IN_SECONDS = 25;
export const HILO_DEAL_SECONDS = 4.5;
export const HILO_GUESS_SECONDS = 22;
/** Everyone's guess is on the TV, and the card still waits. */
export const HILO_LOCK_SECONDS = 3.2;
export const HILO_REVEAL_SECONDS = 6;
/** In the reveal: when the face of the card is seen (the results wait for it). */
export const HILO_FLIP_SECONDS = 1.1;
export const HILO_OVER_SECONDS = 10;

/**
 * כרטיסי גירוד: a shop, not a contest (prices and prizes in lib/games/scratch/cards.ts).
 * It closes when everyone is done, or when nobody touched anything for a while.
 */
export const SCRATCH_IDLE_SECONDS = 150;
export const SCRATCH_WARN_SECONDS = 30;
/** After the last pick of a card where one chooses: opened by itself if the phone is silent. */
export const SCRATCH_FINISH_SECONDS = 12;
/** A last win stays on the TV this long before the shop closes. */
export const SCRATCH_CLOSE_SECONDS = 5;

/** Roulette (stage 4, European single zero): rounds and phase lengths (seconds). */
export const ROULETTE_ROUNDS = 6;
export const ROULETTE_BET_SECONDS = 20;
/** The ball circles (result still undrawn) before it starts to settle. */
export const ROULETTE_SPIN_SECONDS = 6;
/** The ball settles into the drawn pocket during the first part of the result. */
export const ROULETTE_SETTLE_SECONDS = 3.5;
/** The whole result stage, settling included. */
export const ROULETTE_RESULT_SECONDS = 11;
/** Chip values on the phone. */
export const ROULETTE_CHIPS = [10, 25, 50, 100] as const;

/** Blackjack (stage 4): hands per session, decks in the shoe and phase lengths (seconds). */
export const BLACKJACK_HANDS = 8;
export const BLACKJACK_DECKS = 6;
/** Reshuffle before a hand when less than this share of the shoe is left. */
export const BLACKJACK_RESHUFFLE_AT = 0.25;
export const BLACKJACK_BET_SECONDS = 15;
export const BLACKJACK_DECISION_SECONDS = 15;
/** Dealing animation: base plus a little per card. */
export const BLACKJACK_DEAL_SECONDS = 2.8;
export const BLACKJACK_DEAL_PER_CARD_SECONDS = 0.45;
/** The hole card turns slowly before the dealer draws. */
export const BLACKJACK_HOLE_REVEAL_SECONDS = 3;
/** A breath after the last player's card lands, before the dealer's turn (inside the reveal stage). */
export const BLACKJACK_DEALER_PAUSE_SECONDS = 1.3;
/** Stage 8: the last player went bust: the hole card waits this much longer, to let it sink in. */
export const BLACKJACK_BUST_PAUSE_SECONDS = 2.2;
/** Each dealer card, with rising tension. */
export const BLACKJACK_DEALER_CARD_SECONDS = 2;
export const BLACKJACK_SETTLE_SECONDS = 7;

/** Stage 4.5 M6: emoji reactions from the phones (one per player per this long). */
export const REACTION_COOLDOWN_MS = 1500;
/** How long a reaction floats on the TV. */
export const REACTION_SHOW_MS = 2600;
/** Win banners on the results screen, by net chips won in one game. */
export const WIN_TIER_BIG = 250;
export const WIN_TIER_MEGA = 600;
export const WIN_TIER_EPIC = 1200;

/** A proposal (a word or "end the turn") that no majority settled in time is dropped. */
export const CLUE_VOTE_SECONDS = 25;
/** The whole key stays on the TV this long after the game ends. */
export const CLUE_OVER_SECONDS = 9;
/** The board's own turn when a whole team dropped out mid-game: one of the missing team's cards flips. */
export const CLUE_BOARD_TURN_SECONDS = 2.5;
/** Recently used words are kept out of the next boards (localStorage). */
export const CLUE_RECENT_WORDS = 200;
/** Stage 6.5: a commander whose phone sleeps this long hands the role to an awake agent. */
export const CLUE_CAPTAIN_SWAP_SECONDS = 20;

// --- Stage 6: the fast board games --------------------------------------------------
/** A wrong triple locks the player out of claiming for this long. */
export const TRIPLES_WRONG_LOCK_SECONDS = 4;
/** Points a wrong triple costs (0 = only the lock). */
export const TRIPLES_WRONG_PENALTY = 0;
/** The quick session ends after this many sets (or when the deck and the board run out). */
export const TRIPLES_SESSION_SETS = 15;
/** Hard end of a session, whatever the count. */
export const TRIPLES_MAX_SECONDS = 600;
/**
 * The two lengths the TV offers: a quick game to `TRIPLES_SESSION_SETS`, or the whole deck
 * (until no triple is left). `minutes` sets the pot, `seconds` is the hard end.
 */
export const TRIPLES_LENGTHS = {
  short: { minutes: 5, seconds: TRIPLES_MAX_SECONDS },
  all: { minutes: 12, seconds: 1500 },
} as const;
/** Nobody chose on the TV: the quick game starts after this. */
export const TRIPLES_SETUP_SECONDS = 20;
/** The opening card on the TV before the board opens. */
export const TRIPLES_INTRO_SECONDS = 4;
/** The final board and the scores stay this long. */
export const TRIPLES_OVER_SECONDS = 8;

/** A turn that does not draw in time draws by itself. */
export const GRAB_TURN_SECONDS = 4;
/** After a grab, the moment on the TV (who took it, who collects) before play goes on. */
export const GRAB_PAUSE_SECONDS = 2.8;
/** "Arrows in": how long the free grab waits for someone before play goes on. */
export const GRAB_FREE_SECONDS = 6;
/** "Arrows out": the beat before everyone draws at once. */
export const GRAB_OUT_DELAY_SECONDS = 1.2;
/** Hard end of a game; the fewest cards wins. */
export const GRAB_MAX_SECONDS = 480;
export const GRAB_INTRO_SECONDS = 4;
export const GRAB_OVER_SECONDS = 8;

/** Dice each player starts with (and the most a "בול!" can bring back). */
export const LIAR_START_DICE = 5;
/** With this many players or more, everyone starts with LIAR_BIG_TABLE_DICE instead. */
export const LIAR_BIG_TABLE_FROM = 7;
export const LIAR_BIG_TABLE_DICE = 4;
/** Seats at the table; more players watch. */
export const LIAR_MAX_SEATS = 8;
/** A turn: after it the smallest legal raise is made by itself (or "צ'יט!" if none). */
export const LIAR_TURN_SECONDS = 25;
/** A sleeping phone's turn is played by itself after this. */
export const LIAR_ASLEEP_TURN_SECONDS = 3;
/** "בול!" (exactly that many) is allowed. */
export const LIAR_CALZA = true;
/** Cups shaking at the start of a round. */
export const LIAR_ROLL_SECONDS = 2.5;
/** The cups lifting one by one, the count and the verdict. */
export const LIAR_REVEAL_SECONDS = 8;
export const LIAR_INTRO_SECONDS = 5;
export const LIAR_OVER_SECONDS = 8;
/** Hard end of a game; most dice left wins. */
export const LIAR_MAX_SECONDS = 1200;

// --- TV screen (stage 5.5) -------------------------------------------------------------
/**
 * The TV content shrinks to fit the screen (FitBox) down to this scale; below it
 * the screen is logged in ?debug=1 so its layout gets fixed.
 */
export const TV_MIN_SCALE = 0.35;

// --- Stage 6.5: sleeping phones -------------------------------------------------

/** A phone sends a heartbeat this often while its screen is on. */
export const PHONE_HEARTBEAT_SECONDS = 10;
/** The direct line is down for this long: the TV treats the phone as gone, until it is back. */
export const LINE_LOST_SECONDS = 8;
/**
 * The phone tries this long to open its line before it says that it cannot, and after that a
 * phone that was already in tries again by itself this often.
 */
export const LINE_GIVE_UP_SECONDS = 25;
export const LINE_REST_SECONDS = 60;
/** The first few of these rests are short: most phones only had a bad moment. */
export const LINE_QUICK_REST_SECONDS = 10;
export const LINE_QUICK_RESTS = 3;
/**
 * A line that has been good for this long needs no server any more: the phone hangs up there,
 * and only the TV stays (the free plan counts everybody who is connected at once).
 */
export const SERVER_LEAVE_SECONDS = 4;
/** Off the server, and the line is quiet for this long: back there for a new line. */
export const SERVER_BACK_MS = 1200;
/** The TV keeps a newcomer's place this long; only an open line really lets them in. */
export const LINE_SEAT_SECONDS = 40;
/**
 * The pass to the relay (`lib/net/relay.ts`): how long the first line waits for it, how long
 * until it is asked for again when there was none, and after what share of its life.
 */
export const RELAY_WAIT_MS = 2500;
export const RELAY_AGAIN_SECONDS = 120;
export const RELAY_RENEW_SHARE = 0.25;
/** The phone said it is going to sleep: asleep after this long unless it is heard again. */
export const SLEEP_AWAY_SECONDS = 4;
/** Every phone asleep this long: the TV shows "מחכים לשחקנים..." over the game. */
export const ALL_ASLEEP_SCREEN_SECONDS = 15;

// --- Stage 8: card games (יניב, מלכה שחורה, צ'יט) ---------------------------------------

/** Seats with one deck; up to YANIV_MAX_SEATS with two decks mixed. */
export const YANIV_ONE_DECK_SEATS = 6;
export const YANIV_MAX_SEATS = 8;
export const YANIV_HAND = 5;
/** "יניב!" is allowed with this hand value or less. */
export const YANIV_CALL_MAX = 7;
/** Penalty for the caller when someone has as little or less ("אסאף"). */
export const YANIV_ASSAF_PENALTY = 30;
/** Exactly this score resets to 0. */
export const YANIV_RESET_AT = 50;
/** Exactly this score drops to YANIV_HUNDRED_TO (50, or 0 in another house rule). */
export const YANIV_HUNDRED_AT = 100;
export const YANIV_HUNDRED_TO = 50;
/** Over this score a player is out. */
export const YANIV_OUT_OVER = 100;
export const YANIV_TURN_SECONDS = 30;
export const YANIV_ASLEEP_TURN_SECONDS = 3;
/** How long a slam-down ("הדבקה") stays open after drawing a matching card. */
export const YANIV_SLAM_SECONDS = 4;
export const YANIV_INTRO_SECONDS = 5;
export const YANIV_REVEAL_SECONDS = 9;
export const YANIV_OVER_SECONDS = 9;
export const YANIV_MAX_SECONDS = 1500;

export const QUEEN_MIN_SEATS = 3;
export const QUEEN_MAX_SEATS = 8;
/** Time to choose a card to offer (also each extra card asked for). */
export const QUEEN_OFFER_SECONDS = 25;
/** Time for the receiver to take or ask for another card. */
export const QUEEN_TAKE_SECONDS = 20;
export const QUEEN_ASLEEP_SECONDS = 3;
export const QUEEN_INTRO_SECONDS = 5;
/** The pass is shown (card flying) before the next turn. */
export const QUEEN_PASS_SECONDS = 2.2;
export const QUEEN_OVER_SECONDS = 10;
export const QUEEN_MAX_SECONDS = 1200;

export const CHEAT_MIN_SEATS = 3;
/** One deck up to this many seats, two decks above (8 cards each). */
export const CHEAT_ONE_DECK_SEATS = 6;
export const CHEAT_MAX_SEATS = 8;
export const CHEAT_HAND = 8;
export const CHEAT_TURN_SECONDS = 30;
export const CHEAT_ASLEEP_TURN_SECONDS = 3;
/**
 * Stage 10: only the next player may call "צ'יט!", any time during their own turn. After
 * someone lays their last card, the next player has this long to call or let them win.
 */
export const CHEAT_CALL_SECONDS = 10;
/** The called cards turn over and the pile flies. */
export const CHEAT_REVEAL_SECONDS = 5;
export const CHEAT_INTRO_SECONDS = 5;
export const CHEAT_OVER_SECONDS = 9;
export const CHEAT_MAX_SECONDS = 1200;

// --- Stage 9: פרזידנט (President) --------------------------------------------------------
export const PRES_MIN_SEATS = 3;
export const PRES_MAX_SEATS = 8;
/** Rounds in a session; the last one counts ×PRES_FINAL_MULTIPLIER. */
export const PRES_ROUNDS = 10;
/** This many cards of one value on the pile cut it (at once, or completed). */
export const PRES_QUAD = 4;
export const PRES_FINAL_MULTIPLIER = 3;
/** Points per round by title. */
export const PRES_POINTS_PRESIDENT = 4;
export const PRES_POINTS_VP = 3;
export const PRES_POINTS_CITIZEN = 2;
export const PRES_POINTS_VICE_ASSHOLE = 1;
export const PRES_POINTS_ASSHOLE = 0;
/** Cards the president / the vice president take (and give back). */
export const PRES_SWAP_PRESIDENT = 2;
export const PRES_SWAP_VP = 1;
export const PRES_TURN_SECONDS = 30;
export const PRES_ASLEEP_TURN_SECONDS = 3;
/** The whole exchange phase; then it finishes itself (best cards up, lowest back). */
export const PRES_EXCHANGE_SECONDS = 60;
export const PRES_INTRO_SECONDS = 5;
/** Everyone's 3s fly to the middle. The final round shows its banner here. */
export const PRES_THREES_SECONDS = 3;
export const PRES_FINAL_BANNER_SECONDS = 4;
export const PRES_ROUND_END_SECONDS = 7;
export const PRES_OVER_SECONDS = 10;

// --- Stage 10: bots ------------------------------------------------------------

/** Softmax temperature of the move choice: easy picks almost anything legal, shark always the best. */
export const BOT_TEMP_EASY = 1.5;
export const BOT_TEMP_NORMAL = 0.15;
/** Longest a bot thinks over a turn, and the random wobble on every think time (±30%). */
export const BOT_THINK_CAP_MS = 6000;
export const BOT_THINK_JITTER = 0.3;
/** Trivia knowledge per level, and how much one category differs from the bot's average. */
export const BOT_KNOWLEDGE_BASE = { easy: 0.3, normal: 0.52, shark: 0.8 } as const;
export const BOT_KNOWLEDGE_SPREAD = 0.2;
/** Each question level away from "medium" moves the chance to know by this much. */
export const BOT_TRIVIA_LEVEL_STEP = 0.12;
/** Nobody reads a question and answers in under 1.2 seconds. */
export const BOT_TRIVIA_MIN_MS = 1200;
/** A bot's bet in a casino game: 2%–15% of the wallet by aggression, never past half of it. */
export const BOT_BET_MIN_SHARE = 0.02;
export const BOT_BET_MAX_SHARE = 0.15;
export const BOT_BET_WALLET_CAP = 0.5;
/** Poker equity rollouts per decision after the flop. */
export const BOT_POKER_ROLLOUTS = { easy: 60, normal: 220, shark: 420 } as const;
/** Triples: search seconds on a 12-card board with one set, per level (more sets = faster). */
export const BOT_TRIPLES_SEARCH_S = {
  easy: [15, 35],
  normal: [8, 18],
  shark: [4, 9],
} as const;
/** Never faster than this to find a set. */
export const BOT_TRIPLES_FLOOR_MS = 2500;
/** Chance per board to miss the sets altogether / to claim a wrong one. */
export const BOT_TRIPLES_MISS = { easy: 0.3, normal: 0.12, shark: 0.04 } as const;
export const BOT_TRIPLES_WRONG = { easy: 0.12, normal: 0.05, shark: 0.02 } as const;
/**
 * חטוף!: reaction range from the moment a card is visible, ms, per level. Stage 11:
 * slower (they took the statue within a fraction of a second, before anyone saw the match).
 */
export const BOT_GRAB_REACTION_MS = {
  easy: [850, 1250],
  normal: [700, 1050],
  shark: [560, 850],
} as const;
/** The floor no bot reaction ever goes under (above the fastest people). */
export const BOT_REACTION_FLOOR_MS = 250;
/** Chance to grab by mistake on a near match (same colour, another symbol). */
export const BOT_GRAB_MISTAKE = { easy: 0.12, normal: 0.06, shark: 0.02 } as const;
/** Bots answer "continue" between games after 2.5–5 seconds. */
export const BOT_READY_MS = [2500, 5000] as const;

// --- Stage 11: mini games (realtime, joystick on the phone, arena on the TV) ----------
/** Simulation ticks per second on the TV (a timer, not requestAnimationFrame). */
export const MINI_TICK_HZ = 30;
/** A phone sends its joystick this often (WebRTC data channel), and at once on a change. */
export const MINI_INPUT_HZ = 30;
/** Changes between two beats go out at once, but not closer than this (ms). */
export const MINI_INPUT_GAP_MS = 25;
/** An input older than this counts as "let go" (the joystick back in the middle). */
export const MINI_INPUT_STALE_MS = 400;
/** The TV pings each link this often; a link silent for longer than the second is dead. */
export const MINI_PING_MS = 300;
export const MINI_LINK_SILENT_MS = 1200;
/**
 * A weak wifi on a phone (`LinkMeter`): over the last few seconds, too many of the TV's pings
 * lost or late, a hole of silence, or a slow round trip. The sign comes after `onMs` of that and
 * leaves after `offMs` of quiet.
 */
export const WEAK_NET = {
  windowMs: 4000,
  lostShare: 0.25,
  lateMs: 220,
  gapMs: 950,
  rttMs: 230,
  onMs: 900,
  offMs: 3000,
} as const;
/** No input at all for this long: the player is marked asleep (snake goes straight). */
export const MINI_ASLEEP_MS = 5000;
/** Round length, seconds. */
export const MINI_ROUND_SECONDS = 180;
/** Waiting for everyone to turn the phone (landscape) before the round, at most. */
export const MINI_READY_SECONDS = 20;
/** Countdown before the round starts, seconds. */
export const MINI_COUNTDOWN_SECONDS = 3;
/** The final scoreboard on the TV before the results, seconds. */
export const MINI_OVER_SECONDS = 4;
/** Back in the game after dying, seconds. */
export const MINI_RESPAWN_SECONDS = 3;
/** Team mini-games: this share of the prize is split equally; the rest by score. */
export const MINI_PRIZE_FLOOR = 0.3;
/** Most players in an arena (the rest watch). */
export const MINI_MAX_PLAYERS = 8;

/**
 * Snake: arena size in world units (16:9) for 4 players. Small enough that a snake
 * reads from the sofa when the whole arena is on screen. It grows (and shrinks) with
 * the players, by area per player, between `SNAKE_ARENA_SCALE` (`snakeArena`); the
 * food grows with the area.
 */
export const SNAKE_ARENA = { w: 1920, h: 1080 } as const;
export const SNAKE_ARENA_SCALE = { min: 0.85, max: 1.4 } as const;
/** Snake speed, units per second, and the boost multiplier. */
export const SNAKE_SPEED = 130;
export const SNAKE_BOOST = 1.8;
/** Most a snake turns in one tick, degrees (6 = a half turn in a second, like slither). */
export const SNAKE_TURN_DEG = 6;
/** Length at birth and the shortest length that may still boost, world units. */
export const SNAKE_START_LEN = 140;
export const SNAKE_MIN_BOOST_LEN = 80;
/** Length lost per second while boosting (dropped behind as food). */
export const SNAKE_BOOST_COST = 30;
/** Length one food unit adds. */
export const SNAKE_FOOD_LEN = 8;
/** Food pellets kept on the arena (constant density). */
export const SNAKE_FOOD_COUNT = 120;
/** Food is worth this much more in the last seconds of the round. */
export const SNAKE_FINAL_SECONDS = 30;
export const SNAKE_FINAL_FOOD_MULT = 2;

/**
 * Shooter: arena (a Tel Aviv rooftop), world units, up to 4 players; bigger with more
 * (`shooterArena`, up to ×1.35). Stage 16: made easy to hit (the plan's first version
 * was too hard): the shot finds the nearest enemy in sight by itself, bullets are
 * bigger and faster, the button is held to keep firing, and every hit is a point.
 */
export const SHOOTER_ARENA = { w: 1600, h: 900 } as const;
/** Walking speed at a full joystick, units per second. */
export const SHOOTER_SPEED = 185;
/** Bullets: speed, magazine, time between shots, reload. */
export const SHOOTER_BULLET_SPEED = 760;
export const SHOOTER_MAGAZINE = 8;
export const SHOOTER_FIRE_GAP_MS = 260;
export const SHOOTER_RELOAD_MS = 1400;
/** Not shooting for this long, bullets come back one by one, this often. */
export const SHOOTER_REST_MS = 900;
export const SHOOTER_REFILL_MS = 260;
/** How close to the middle of somebody a bullet already hits, beyond their body. */
export const SHOOTER_HIT_PAD = 12;
/**
 * Aim help: a tap shoots at the nearest enemy in sight within this range (one behind the
 * back counts as this much farther), a bit ahead of where they run; an aimed shot
 * (dragged) bends to an enemy up to this many degrees off.
 */
export const SHOOTER_AIM_RANGE = 900;
export const SHOOTER_AIM_BEHIND = 1.6;
export const SHOOTER_AIM_LEAD = 0.85;
export const SHOOTER_AIM_SNAP_DEG = 24;
/** The round is shorter than the other mini games' (`MINI_ROUND_SECONDS`). */
export const SHOOTER_ROUND_SECONDS = 140;
/** Points: a bullet that hits somebody else (whoever takes the last life too), and a death. */
export const SHOOTER_POINTS = { hit: 1, death: -1 } as const;
/** An ability's blast: the life it takes from everybody else in it, and the points for each. */
export const SHOOTER_BOMB = { lives: 3, points: 3 } as const;
export const SHOOTER_MISSILE = { lives: 2, points: 2 } as const;
/** Life points and the blinking immunity after coming back. */
export const SHOOTER_HP = 5;
export const SHOOTER_IMMUNE_MS = 1800;
/** Back on the roof after dying, seconds (shorter than the snakes). */
export const SHOOTER_RESPAWN_SECONDS = 2;
/** A new ability appears in the centre this often (when the centre is empty). */
export const SHOOTER_ABILITY_EVERY_S = 12;
/** Bomb fuse and the ricochet's length, seconds. */
export const SHOOTER_BOMB_SECONDS = 2;
export const SHOOTER_RICOCHET_SECONDS = 8;
/** Longest wait before the start: the TV picks the kind of fight and the roof, the phones a team. */
export const SHOOTER_READY_SECONDS = 35;
/**
 * The roof in teams (stage 23): rounds, first to `toWin`. Whoever loses every heart is out
 * until the next round, and the team with somebody left takes it. A round that drags on
 * (`stormAfter` seconds) takes a heart from everybody every `stormEvery`, so it always ends.
 */
export const SHOOTER_TEAM = {
  minPlayers: 4,
  hearts: 10,
  rounds: 5,
  toWin: 3,
  countdown: 3,
  table: 5,
  stormAfter: 70,
  stormEvery: 3,
} as const;
/** Three against two: how much of the missing player's strength the short team gets as hearts. */
export const SHOOTER_TEAM_SHORT = 1.66;
/** In teams: for the winners, for every round won, and for every rival put out. */
export const SHOOTER_TEAM_POINTS = { win: 12, round: 2, ko: 1 } as const;

/**
 * Soccer (stage 12): two teams, 4–10 players, the whole pitch on screen. The pitch for
 * 4 players (2:1, wider than the planned 3:2: with the nets beside it this fills the whole TV stage, which has no scoreboard beside it; world
 * units) grows by (players/4)^`SOCCER_PITCH_GROWTH` (not linear: it gets more crowded
 * with more players, so the players stay big enough to read from the sofa); the goal
 * mouth is a share of the pitch height, 18% for 4 up to 24% for 10. Both are fixed
 * when the round starts.
 */
export const SOCCER_PITCH = { w: 1600, h: 800 } as const;
export const SOCCER_PITCH_GROWTH = 0.28;
export const SOCCER_GOAL_SHARE = { min: 0.18, perPlayer: 0.01, max: 0.24 } as const;
export const SOCCER_MIN_PLAYERS = 4;
export const SOCCER_MAX_PLAYERS = 10;
/** Picking sides and turning the phone, at most (then the teams are evened out). */
export const SOCCER_READY_SECONDS = 35;
/** Running speed at a full joystick, units per second, and how fast it gets there. */
export const SOCCER_SPEED = 230;
export const SOCCER_ACCEL = 2600;
/** The smaller team (one player short) runs this much faster. */
export const SOCCER_SHORT_TEAM_BONUS = 0.06;
/**
 * Ball: friction per second (speed × this each second). The ball sticks to whoever
 * touches it, in front of them; a kick sends it exactly where they face.
 */
export const SOCCER_BALL_FRICTION = 0.45;
export const SOCCER_KICK_SPEED = 900;
/** An opponent stops a ball slower than this; a faster one bounces off him (a block). */
export const SOCCER_TRAP_SPEED = 560;
/** Running with the ball: this share of the full speed (so a defender can catch up). */
export const SOCCER_CARRY_SPEED = 0.86;
/** How fast the ball swings round the player when he turns, radians per second. */
export const SOCCER_HOLD_TURN = 20;
/**
 * A press of A this soon after getting the ball does not kick (it was meant to steal or
 * take it, and the button has only just turned into "kick").
 */
export const SOCCER_KICK_SETTLE_MS = 200;
/** The kicker cannot take the ball back this long after a kick (ms). */
export const SOCCER_KICK_REGRAB_MS = 300;
/** Steal: reach past touching the ball, a press counts this long, a miss cools down. */
export const SOCCER_REACH = 30;
export const SOCCER_PRESS_MS = 280;
export const SOCCER_STEAL_COOLDOWN_MS = 450;
/** Whoever just got the ball keeps it at least this long; the robbed staggers this long. */
export const SOCCER_STEAL_SAFE_MS = 700;
export const SOCCER_ROBBED_MS = 450;
/** The robbed player still runs, at this share of the speed (never frozen). */
export const SOCCER_ROBBED_SPEED = 0.55;
/** A press a little too early (cooling down, staggering, frozen) waits this long for its turn. */
export const SOCCER_BUFFER_MS = 250;
/** Dash: a burst forward (speed, how long), then a short cool down. */
export const SOCCER_DASH_SPEED = 600;
export const SOCCER_DASH_MS = 180;
export const SOCCER_DASH_COOLDOWN_MS = 1200;
/** After a goal: the celebration, then everyone back for the kick-off (seconds). */
export const SOCCER_GOAL_PAUSE_SECONDS = 4.4;
/** In it, the slow replay on the TV: from when, for how long, and how slow. */
export const SOCCER_REPLAY = { fromMs: 1500, ms: 2600, speed: 0.45, beforeMs: 950 } as const;
/** The clock stops for a goal, unless this little is left. */
export const SOCCER_CLOCK_STOP_MIN_MS = 1500;
export const SOCCER_KICKOFF_SECONDS = 1.2;
/** Prize points: a win, a draw, each goal and each assist (own goals give nothing). */
export const SOCCER_POINTS = { win: 12, draw: 6, goal: 4, assist: 2 } as const;
/** How long the end screen with the goal summary stays (other mini games: 4). */
export const SOCCER_OVER_SECONDS = 12;
/**
 * A match "with extra time and penalties": a draw after three minutes plays one more minute,
 * and a draw after that goes to a shootout (`lib/games/soccer/penalty.ts`).
 */
export const SOCCER_EXTRA_SECONDS = 60;
/** The sign between the parts, and how long a shot in the air may still land after time. */
export const SOCCER_BREAK_SECONDS = 4.5;
export const SOCCER_LAST_SHOT_MS = 900;
/** Kicks for each team, then one each until somebody misses; a draw after this many. */
export const PEN_KICKS = 5;
export const PEN_MAX_ROUNDS = 15;
/** The power meter: once up and down. */
export const PEN_METER_MS = 1150;
/** The steps of one kick, ms, and how fast the stick pushes the aim (metres a second). */
export const PEN = {
  firstReadyMs: 3600,
  readyMs: 2300,
  powerMs: 6000,
  aimMs: 4000,
  /** A phone's last word may come this much after its own time ran out. */
  graceMs: 700,
  asleepMs: 1500,
  runMs: 1000,
  flyMs: 1700,
  resultMs: 2300,
  lastResultMs: 4200,
  clockSlackMs: 1500,
  aimSpeedX: 4.3,
  aimSpeedY: 2.7,
} as const;
/**
 * The keeper's body, metres: how thick each part is, and how far the hands still stretch
 * toward a weak and toward a hard kick. Tuned so that 60-70% of the kicks go in
 * (`penalty.test.ts`).
 */
export const PEN_KEEPER = {
  hand: 0.24,
  arm: 0.14,
  body: 0.27,
  stretchWeak: 1.1,
  stretchHard: 0.45,
} as const;
/** Soccer bots decide more often than the other mini games (the ball is quick). */
export const BOT_SOCCER_DECIDE_MS = 250;

/**
 * Brawl ("זירת מכות", stage 16). Units: a player's radius is 1; times in ticks are 1/30 s.
 * Everything that sets the feel of a fight is here, in one place.
 */
export const BRAWL_ROUNDS = 5;
/** Countdown before rounds 2–5, and the table after each round (seconds). */
export const BRAWL_COUNTDOWN_SECONDS = 3;
export const BRAWL_TABLE_SECONDS = 6.5;
/** The final standings before the results (seconds). */
export const BRAWL_OVER_SECONDS = 8;
/** Walking speed (units per second), and the seconds to full speed and to a stop. */
export const BRAWL_SPEED = 7;
export const BRAWL_ACCEL_S = 0.15;
export const BRAWL_BRAKE_S = 0.12;
/** A punch: ticks of wind-up, of hitting and of recovery. */
export const BRAWL_PUNCH = { windup: 2, active: 5, recovery: 4 } as const;
/** Its reach from the middle of the puncher, half the arc (degrees), walking share meanwhile. */
export const BRAWL_REACH = 2.7;
export const BRAWL_ARC_DEG = 75;
export const BRAWL_PUNCH_WALK = 0.6;
/**
 * A punch helps itself to a target: somebody within `range` and up to `deg` degrees off the
 * way I face, or anybody within `near`, whichever way I face. The body turns to them and steps
 * in at `speed` (units per second), never closer to the edge than `edge`.
 */
export const BRAWL_AIM = { range: 4.6, deg: 100, near: 3, speed: 13, edge: 0.8 } as const;
/** Damage per hit (percent), its cap, and the push: base * (1 + percent / soft). */
export const BRAWL_DAMAGE = 12;
export const BRAWL_MAX_DAMAGE = 200;
export const BRAWL_PUSH = 12;
export const BRAWL_PUSH_SOFT = 50;
/** How far a push carries: speed * this many seconds (it dies out exponentially). */
export const BRAWL_PUSH_S = 0.35;
/** No control after a hit: min(base + percent / per, max) ticks. */
export const BRAWL_STUN = { base: 8, per: 8, max: 25 } as const;
/** Both freeze for a moment on a hit: ticks at 0% and at 100% and more. */
export const BRAWL_FREEZE = { min: 3, max: 5 } as const;
/** Dash: units, ticks, cool down (ticks from its start), ticks after it without a punch. */
export const BRAWL_DASH = { units: 5, ticks: 6, cooldown: 45, recovery: 0 } as const;
/** A press this many ticks too early waits for its turn; an earlier one is dropped. */
export const BRAWL_BUFFER_TICKS = 8;
/** The arena's radius over the fight: [second, radius], straight lines between. */
export const BRAWL_RADIUS: ReadonlyArray<readonly [number, number]> = [
  [0, 14],
  [25, 14],
  [70, 6],
  [90, 3],
  [95, 0],
];
/** The edge that falls next blinks this long before (seconds). */
export const BRAWL_WARN_SECONDS = 2;
/** Whoever hit last gets the knockout if the fall comes within this (seconds). */
export const BRAWL_CREDIT_SECONDS = 5;
/** Points per knockout (on top of players − place). */
export const BRAWL_KO_POINTS = 3;
/** Brawl bots: a decision this often. */
export const BOT_BRAWL_DECIDE_MS = 133;

/** Mini-game bots: a decision this often (staggered between bots), and how late they see. */
export const BOT_MINI_DECIDE_MS = 600;
export const BOT_MINI_LAG_MS = 250;
/** Snake bots look this many body lengths (segments) ahead, per level. */
export const BOT_SNAKE_LOOKAHEAD = { easy: 8, normal: 15, shark: 15 } as const;
/** Shooter bots: aim noise in degrees, per level. */
export const BOT_SHOOTER_AIM_NOISE = { easy: 24, normal: 15, shark: 8 } as const;

// --- Stage 13: the detective games (אימפוסטר מילה, אימפוסטר שאלות) ---------------------
/** What the impostors' side gets of the prize when it wins (the rest is never minted). */
export const IMPOSTOR_WORD_SHARE = 0.4;
/** Lower here: the impostor does not know and did nothing to win. */
export const IMPOSTOR_QUESTIONS_SHARE = 0.25;
/** From this many players, up to this many impostors may be picked. */
export const IMPOSTOR_COUNT_LIMITS = [
  { players: 4, max: 1 },
  { players: 7, max: 2 },
  { players: 10, max: 3 },
] as const;
/** Rounds of words before every vote. */
export const IMPOSTOR_WORD_ROUNDS = 1;
/** How many rounds (a new word or question each) the host may pick for one game. */
export const IMPOSTOR_MAX_ROUNDS = 5;
export const IMPOSTOR_WORD_MAX_CHARS = 20;
export const IMPOSTOR_TURN_SECONDS = 45;
/** The last word stays on its own before the next timer starts. */
export const IMPOSTOR_WORD_SHOW_SECONDS = 1.5;
/** After the last word of the round, before the vote opens. */
export const IMPOSTOR_ROUND_END_SECONDS = 3;
/** A sleeping phone's turn is passed after this. */
export const IMPOSTOR_ASLEEP_TURN_SECONDS = 3;
/** The countdown before every card lands together, and the time to look at it at most. */
export const IMPOSTOR_COUNTDOWN_SECONDS = 4;
export const IMPOSTOR_LOOK_SECONDS = 25;
/** The reveal: votes, then who is out, then the card turns; and when it ends. */
export const IMPOSTOR_REVEAL_STEPS_SECONDS = [3, 5.5] as const;
export const IMPOSTOR_REVEAL_SECONDS = 9.5;
/** A tie after the runoff: how long it says "no one is out". */
export const IMPOSTOR_SKIP_SECONDS = 6;
/** After this many skipped votes in a row the TV offers a draw, and waits this long. */
export const IMPOSTOR_SKIPS_TO_DRAW = 2;
export const IMPOSTOR_DRAW_OFFER_SECONDS = 25;
/** The end screen with every role. */
export const IMPOSTOR_OVER_SECONDS = 20;
/** The same screen when another round follows. */
export const IMPOSTOR_NEXT_ROUND_SECONDS = 14;
/** Everyone's question is on the TV beside the answers: talk this long, then vote. */
export const QUESTIONS_TALK_SECONDS = 30;
export const QUESTIONS_ANSWER_MAX_CHARS = 40;
/** Votes → who is out → everyone's question → (two seconds) → the impostor's question. */
export const QUESTIONS_REVEAL_STEPS_SECONDS = [3, 5.5] as const;
export const QUESTIONS_REVEAL_SECONDS = 10.5;

// --- הכי אני: a question about one player, the others answer, that player picks ----------------
/** Rounds (everyone gets one question in each) the host may pick. */
export const MOST_ME_MAX_ROUNDS = 5;
export const MOST_ME_ANSWER_MAX_CHARS = 60;
/** For the "about X minutes" on the setup screen. */
export const MOST_ME_TURN_MINUTES = 1.3;
/** The answers come up one by one: before the first, and between them. */
export const MOST_ME_FIRST_SECONDS = 1.6;
export const MOST_ME_STEP_SECONDS = 2.8;
/** Picked: the winning answer alone, then who wrote each one. */
export const MOST_ME_NAMES_SECONDS = 2.4;
export const MOST_ME_REVEAL_SECONDS = 12;
/** The phone we wait for is asleep: go on after this. */
export const MOST_ME_ASLEEP_SECONDS = 20;
export const MOST_ME_SKIP_SECONDS = 4;
export const MOST_ME_OVER_SECONDS = 14;

// --- Stage 15: the aim games (על הסקאלה, רמז הצבע): one clue, everyone guesses -------------
/** Rounds (everyone gives one clue in each): 12 turns in all, at least one round. */
export const AIM_TOTAL_TURNS = 12;
export const AIM_MAX_ROUNDS = 3;
/** The opening screen: the order of turns, and the host may change the rounds. */
export const AIM_SETUP_SECONDS = 15;
export const AIM_CLUE_SECONDS = 45;
export const AIM_GUESS_SECONDS = 30;
export const AIM_CLUE_MAX_WORDS = 3;
export const AIM_CLUE_MAX_CHARS = 24;
/** The clue giver's phone fell asleep: the turn passes after this. */
export const AIM_ASLEEP_SECONDS = 8;
/** "No clue, next one": how long it shows. */
export const AIM_SKIP_SECONDS = 4;
/** The reveal: every guess together, then the target, then the points; and when it ends. */
export const AIM_REVEAL_STEPS_SECONDS = [1.1, 2.6] as const;
export const AIM_REVEAL_SECONDS = 10;
/** The full table between rounds, and at the end. */
export const AIM_TABLE_SECONDS = 7;
export const AIM_OVER_SECONDS = 12;
/** A guess of this many points or more counts as a hit for the clue giver. */
export const AIM_HIT_POINTS = 7;
/** רמז הצבע: the clue giver's points when everyone understood. */
export const AIM_CLUE_POINTS = 15;
/** על הסקאלה, the distance on a scale of 0–100 → points. */
export const WAVE_BANDS = [
  { within: 4, points: 10 },
  { within: 10, points: 7 },
  { within: 18, points: 4 },
  { within: 28, points: 2 },
] as const;
/** The target never sits right at an end. */
export const WAVE_TARGET_MIN = 8;
export const WAVE_TARGET_MAX = 92;
/** על הסקאלה: the clue giver gets the guessers' average times this (15 when all are spot on). */
export const WAVE_CLUE_FACTOR = 1.5;
/** רמז הצבע, tiles away on the honeycomb → points. */
export const COLOUR_BANDS = [
  { within: 0, points: 10 },
  { within: 1, points: 7 },
  { within: 2, points: 4 },
  { within: 3, points: 2 },
] as const;

// --- Stage 17: memory (זיכרון) -------------------------------------------------------------
/** The boards the host picks from, with an estimate for about five players. */
export const MEMORY_BOARDS = [
  { size: 5, minutes: 4 },
  { size: 6, minutes: 6 },
  { size: 7, minutes: 8 },
  { size: 8, minutes: 11 },
] as const;
export const MEMORY_DEFAULT_SIZE = 6;
/** Nobody picked a board: the default one starts after this. */
export const MEMORY_SETUP_SECONDS = 60;
/** The deal: the board fills with cards before the first turn. */
export const MEMORY_INTRO_SECONDS = 3;
/** Time for each player's turn (two cards); then random cards are opened, never skipped. */
export const MEMORY_TURN_SECONDS = 20;
/** Between the random first card and the random second one. */
export const MEMORY_AUTO_GAP_SECONDS = 1.1;
/** Two different cards stay open this long: enough to remember, short enough to be hard. */
export const MEMORY_MISS_SECONDS = 2;
/** A pair: pulse, and the cards fly to their owner. */
export const MEMORY_MATCH_SECONDS = 1.5;
/** The phone in turn fell asleep: the turn passes after this. */
export const MEMORY_ASLEEP_SECONDS = 4;
export const MEMORY_OVER_SECONDS = 9;
/** The phone's arrows: a held one repeats after this, at this pace. */
export const MEMORY_REPEAT_DELAY_MS = 260;
export const MEMORY_REPEAT_MS = 105;
/**
 * A bot remembers a card it saw with this chance (rolled once, when the card opened), and
 * for this many turns on a board of `MEMORY_BOT_FULL_PAIRS` pairs or more (fewer below it).
 */
export const BOT_MEMORY = {
  easy: { keep: 0.45, turns: 4 },
  normal: { keep: 0.7, turns: 8 },
  shark: { keep: 0.9, turns: 20 },
} as const;
export const MEMORY_BOT_FULL_PAIRS = 24;

// --- Stage 17: the car race (מרוץ מכוניות), a mini game. Lengths in car lengths. ------------
/** How many races the host may pick, with an estimate in minutes. */
export const RACE_COUNTS = [
  { races: 1, minutes: 2 },
  { races: 3, minutes: 6 },
  { races: 5, minutes: 9 },
] as const;
export const RACE_DEFAULT_COUNT = 3;
export const RACE_READY_SECONDS = 45;
/**
 * How far a race is; every track takes as many whole laps as come closest (4–6). The whole
 * track is on the screen, so a lap is short (8–13 seconds), and a race is about a minute.
 */
export const RACE_DISTANCE = 600;
/** Three lights a second apart, then a second of silence, then green. */
export const RACE_GRID_SECONDS = 4;
/** After the first car finishes, the others have this long; then their progress counts. */
export const RACE_GRACE_SECONDS = 20;
/** Gaps in the live table are shown in seconds at this speed. */
export const RACE_GAP_SPEED = 10;
export const RACE_TABLE_SECONDS = 8;
/** No race is longer than this, even when every phone sleeps. */
export const RACE_MAX_SECONDS = 150;
export const RACE_OVER_SECONDS = 9;
/**
 * The driving: the wheel points where the car should go, one pedal is gas and one is
 * brake. Top speed, what the gas adds, what the brake takes, what letting go costs
 * (units per second, per second).
 */
export const RACE_TOP = 13;
export const RACE_ACCEL = 11;
export const RACE_BRAKE = 22;
export const RACE_COAST = 5;
/** A car turning as hard as it can keeps 1 − this of the top speed. */
export const RACE_GRIP_LOSS = 0.1;
/**
 * Radians per second the car turns toward the wheel: `slow` up to speed `from`, down to
 * `fast` at the top speed (so braking before a bend turns tighter). `snap`: how eagerly it
 * closes the last bit.
 */
export const RACE_TURN = { slow: 6.5, fast: 2.3, from: 4, snap: 14 } as const;
/**
 * A hand on the wheel: when it points about along the road (within `deg`), the car is
 * pulled this share of the way to the road itself. Pointing elsewhere is never touched.
 */
export const RACE_ASSIST = { pull: 0.4, deg: 45, look: 2.2 } as const;
/** The top speed on the grass (no damage). */
export const RACE_GRASS = 0.55;
/** A boost raises the ceiling, not the speed: in a bend the grip still eats it. */
export const RACE_BOOST = { factor: 1.6, seconds: 1.5, accel: 2.5, max: 3 } as const;
export const RACE_BOLT_SECONDS = 8;
/** From the middle of the bolt: a little more than car and bolt look on the screen. */
export const RACE_BOLT_REACH = 1.45;
export const RACE_CAR_RADIUS = 0.42;
/** What a bump leaves of both cars' speed. */
export const RACE_BUMP_KEEP = 0.9;
/** Grass between the road and the wall on both sides (less where two roads are close). */
export const RACE_VERGE = 1.5;
/** How fast a car that pushes straight into a wall loses its speed (share per second). */
export const RACE_WALL_DRAG = 4;
/** Facing this far off the track's direction is the wrong way. */
export const RACE_WRONG_DEG = 120;
/** Rows of the live table swap only when the gap is this big for this long. */
export const RACE_SWAP = { gap: 0.3, seconds: 0.25 } as const;
export const RACE_WIN_BONUS = 2;
/** The race's phones send faster than the other mini games: at most every this many ms... */
export const RACE_INPUT_GAP_MS = 12;
/** ...and this often even when nothing moved (a lost message is replaced within a frame). */
export const RACE_INPUT_HZ = 60;
/** The TV draws a car this far ahead of the last step at most (a late step, a pause). */
export const RACE_PREDICT_MAX_MS = 80;
export const BOT_RACE_DECIDE_MS = 100;

// --- The manager's remote (docs/protocol.md 8.11) -----------------------------------------
/** The ring and the pointer disappear from the TV this long after the last touch. */
export const REMOTE_HIDE_SECONDS = 10;
/** How often the mouse leaves the phone. */
export const REMOTE_SEND_MS = 33;

// --- Stage 18: עצירה מושלמת --------------------------------------------------------------
export const STOP_ROUNDS = 4;
/** Targets in hundredths of a second: the first is short, two are medium, one is long. */
export const STOP_TARGETS = {
  first: [400, 800],
  medium: [400, 2000],
  long: [2000, 3000],
  longCount: 1,
  /** Two targets of one game are at least this far apart. */
  gap: 60,
} as const;
/** The target alone, then 3, 2, 1. */
export const STOP_LEAD_SECONDS = 5.5;
export const STOP_COUNT_SECONDS = 3;
/** The timer is completely hidden this long after it started. */
export const STOP_HIDE_SECONDS = [1.2, 1.9] as const;
/** The hiding itself takes the last part of that. */
export const STOP_HIDE_MS = 650;
/** Nobody waits longer than this past the target. */
export const STOP_LATE_SECONDS = 8;
/** A press may claim to be this much older than its arrival; more, and the arrival counts. */
export const STOP_TRUST_MS = 1500;
/** Within this (hundredths): "בול!" and a bonus. */
export const STOP_BULL = { within: 10, points: 2 } as const;
/** The reveal: the axis, then one player at a time from far to near, then the points. */
export const STOP_REVEAL = { start: 0.9, each: 0.42, after: 5 } as const;
export const STOP_OVER_SECONDS = 9;
/** Before every round a phone asks the TV for the time: how many times, how far apart. */
export const CLOCK_PINGS = 5;
export const CLOCK_PING_GAP_MS = 380;
/** How far a bot is usually off, as a share of the target. */
export const BOT_STOP_ERROR = { easy: 0.08, normal: 0.055, shark: 0.03 } as const;

// --- Stage 23: הכוסות של הקוסם (docs/minigames.md) ----------------------------------------
/**
 * The rounds: moves in the shuffle, how long one takes and the breath between two, which
 * kinds of moves there are, and what finding the ball is worth.
 */
export const CUPS_ROUNDS: ReadonlyArray<{
  moves: number;
  ms: number;
  gap: number;
  kinds: ReadonlyArray<'near' | 'far' | 'double' | 'trio'>;
  points: number;
}> = [
  { moves: 7, ms: 740, gap: 110, kinds: ['near', 'far'], points: 10 },
  { moves: 12, ms: 570, gap: 70, kinds: ['near', 'far', 'double'], points: 20 },
  { moves: 18, ms: 450, gap: 45, kinds: ['near', 'far', 'double', 'trio'], points: 30 },
  { moves: 27, ms: 365, gap: 25, kinds: ['near', 'far', 'double', 'trio'], points: 40 },
  { moves: 38, ms: 300, gap: 15, kinds: ['near', 'far', 'far', 'double', 'trio'], points: 60 },
];
/** How often a move takes the cup with the ball, and the most moves in a row without it. */
export const CUPS_BALL_MOVES = 0.62;
export const CUPS_TIRED = 2;
/** The ball in its cup; the red ball turning to gold; the cups coming down. */
export const CUPS_LOOK_SECONDS = 2.8;
export const CUPS_GOLD_SECONDS = 2.6;
export const CUPS_COVER_SECONDS = 1.3;
/** The cups stand still for a moment before the phones open. */
export const CUPS_REST_SECONDS = 0.4;
export const CUPS_PICK_SECONDS = 10;
/** Once everyone chose, this long to change a choice. */
export const CUPS_LAST_CHANGE_SECONDS = 1.2;
export const CUPS_REVEAL_SECONDS = 6.8;
/** In the reveal: the first empty cup goes up, and then the cup with the ball. */
export const CUPS_REVEAL = { empty: 1, ball: 2.7 } as const;
export const CUPS_OVER_SECONDS = 9;
/** How often a bot still knows where the ball is, by round. */
export const BOT_CUPS_RIGHT = {
  easy: [0.7, 0.52, 0.36, 0.24, 0.2],
  normal: [0.88, 0.72, 0.55, 0.4, 0.28],
  shark: [0.96, 0.87, 0.74, 0.6, 0.46],
} as const;
export const BOT_CUPS_THINK_MS = [900, 3200] as const;

// --- Stage 18: פונג זירה (docs/minigames.md) ---------------------------------------------

export const PONG_MAX_PLAYERS = 12;
export const PONG_LIVES = 3;
/** Added to the winner's points (players − place). */
export const PONG_WIN_BONUS = 2;
/** The paddle's length as a share of the lane, the same for every number of players. */
export const PADDLE_RATIO = 0.28;
/** A paddle goes from one end of its lane to the other in this many seconds. */
export const PADDLE_SECONDS = 0.9;
/** The first ball crosses the arena in this many seconds; each paddle speeds it up. */
export const PONG_CROSS_SECONDS = 2.2;
export const PONG_SPEED_UP = 1.04;
export const PONG_SPEED_MAX = 2;
/** The widest angle off a paddle, degrees from the way to the centre. */
export const PONG_ANGLE_DEG = 55;
/** The arrow before a serve, the breath after a miss, the arena closing up, the final's 3-2-1. */
export const PONG_AIM_SECONDS = 1.5;
export const PONG_MISS_SECONDS = 0.9;
export const PONG_MORPH_SECONDS = 1.5;
export const PONG_FINAL_SECONDS = 3;
/** A silent phone's arc is a wall after this long, and out of the game after this long more. */
export const PONG_WALL_AFTER_SECONDS = 2;
export const PONG_GONE_SECONDS = 20;
/** The longest game (then the hearts decide), and the end screen. */
export const PONG_PLAY_SECONDS = 420;
export const PONG_OVER_SECONDS = 9;
export const BOT_PONG_DECIDE_MS = 130;
/** The bot looks up this long after each hit, ms: [least, most] by level. */
export const BOT_PONG_REACT_MS = {
  easy: [260, 350],
  normal: [200, 300],
  shark: [150, 220],
} as const;
/** How far off it reads the ball at the first speed with four players (1 = half a lane);
 * grows with the speed, and in a narrow lane. */
export const BOT_PONG_ERROR = { easy: 0.42, normal: 0.32, shark: 0.24 } as const;

// --- Stage 18: תפוס ת׳דגל (docs/minigames.md) ---------------------------------------------
// Lengths are in player radii: the same numbers for every size of pitch.

export const FLAG_MIN_PLAYERS = 4;
export const FLAG_MAX_PLAYERS = 12;
export const FLAG_READY_SECONDS = 35;
export const FLAG_OVER_SECONDS = 10;
/** First to this many flags, or the most after the time; a tie plays on to the next flag. */
export const FLAG_WIN_SCORE = 3;
export const FLAG_SECONDS = 240;
export const FLAG_GOLDEN_SECONDS = 90;
/** The pitch for four players; the width grows with the square root of the players. */
export const FLAG_PITCH_W = 40;
export const FLAG_PITCH_RATIO = 0.4;
/** From one end to the other, at every size. */
export const FLAG_CROSS_SECONDS = 5;
export const FLAG_CARRY_SPEED = 0.9;
/** `bufferMs`: a tap this long before the dash is ready again still counts. */
export const FLAG_DASH = { speed: 3, ms: 180, cooldownMs: 1700, bufferMs: 350 } as const;
/** How far a hand reaches (centre to centre), and how long a press keeps trying. */
export const FLAG_REACH = 3.2;
export const FLAG_PRESS_MS = 320;
export const FLAG_MISS_LOCK_MS = 350;
/** Running into the flag this close takes it, with no button at all. */
export const FLAG_TOUCH = 2;
/** The circle round a flag: its size, and how long it protects an attacker. */
export const FLAG_HOME_R = 4;
export const FLAG_SHELTER_MS = 3000;
/** Caught: back after `base` seconds and `per` more for every player (4: 5 s, 12: 9 s). */
export const FLAG_OUT_SECONDS = { base: 3, per: 0.5 } as const;
/**
 * A team that is short of players runs faster and comes back sooner. Both grow with how
 * short it is (2 against 3: a half, 5 against 6: a fifth; `speed` with its square), up to
 * `most`. Two against three: 14% faster and back in 40% less time.
 */
export const FLAG_SHORT = { speed: 0.55, out: 0.8, most: 0.5 } as const;
export const FLAG_POINTS = { flag: 5, catch: 1, win: 3 } as const;
export const BOT_FLAG_DECIDE_MS = 160;
/** How long the bot looks before it catches, ms: [least, most]. */
export const BOT_FLAG_REACT_MS = {
  easy: [320, 520],
  normal: [200, 360],
  shark: [120, 220],
} as const;

// --- Stage 18: רמז הציור (docs/aim-games.md) ----------------------------------------------
export const SKETCH_MAX_ROUNDS = 3;
export const SKETCH_SETUP_SECONDS = 20;
/** To read the word, swap it once and turn the phone; then the drawing starts by itself. */
export const SKETCH_WORD_SECONDS = 15;
export const SKETCH_DRAW_SECONDS = 80;
/** The word and everybody's points. */
export const SKETCH_REVEAL_SECONDS = 4;
/** The drawer's phone is gone this long: the turn is off, without points. */
export const SKETCH_ASLEEP_SECONDS = 10;
export const SKETCH_SKIP_SECONDS = 3;
export const SKETCH_OVER_SECONDS = 12;
/** A right guess: `base`, and up to `fast` more for the time left. Nobody guessed: `none`. */
export const SKETCH_POINTS = { base: 50, fast: 150, none: 20 } as const;
export const SKETCH_GUESS_MAX_CHARS = 20;
export const SKETCH_GUESS_GAP_MS = 1500;
export const SKETCH_BUBBLE_SECONDS = 3;
/** How often strokes leave the drawer's phone. */
export const SKETCH_SEND_MS = 50;
/** Strokes the TV did not confirm by then: the whole drawing is sent again. */
export const SKETCH_RESEND_MS = 2500;
/** Points kept in one drawing. */
export const SKETCH_MAX_POINTS = 12_000;
/** How often each level comes up. */
export const SKETCH_LEVELS = { 1: 0.45, 2: 0.37, 3: 0.18 } as const;

// --- Stage 19: סמל כפול (docs/board-games.md) --------------------------------------------------
/** The decks: cards of the plane of this order (7: 57 cards of 8 symbols, 5: 31 of 6). */
export const DOUBLE_DECKS = {
  full: { order: 7, minutes: 5 },
  short: { order: 5, minutes: 3 },
} as const;
/** Nobody picked a deck: the full one starts after this. */
export const DOUBLE_SETUP_SECONDS = 60;
/** Every phone has its card; 3-2-1, and the middle card opens. */
export const DOUBLE_COUNT_SECONDS = 4;
/** After the first right touch arrives, an earlier touch may still come in for this long. */
export const DOUBLE_WINDOW_MS = 200;
/** A touch may claim to be this much older than its arrival; more, and the arrival counts. */
export const DOUBLE_TRUST_MS = 1500;
/** Nobody reads a card this fast: such a touch was meant for the card before. */
export const DOUBLE_GRACE_MS = 350;
export const DOUBLE_LOCK_SECONDS = 5;
/** The shared symbol shines and the card flies to whoever took it. */
export const DOUBLE_TAKEN_SECONDS = 1.9;
/** Nobody found it: another card. */
export const DOUBLE_CARD_SECONDS = 60;
export const DOUBLE_OVER_SECONDS = 10;
/** A bot finds the symbol after 2–6 seconds: this range by level, inside it by its nature. */
export const BOT_DOUBLE_SECONDS = { easy: [3.6, 6], normal: [2.8, 5], shark: [2, 3.8] } as const;
export const BOT_DOUBLE_MISTAKE = 0.1;

// --- Stage 19: עיירה (docs/role-games.md) ---------------------------------------------------
/** What the killers' side gets of the prize when it wins (the rest is never minted). */
export const TOWN_KILLERS_SHARE = 0.4;
/** Two killers may be picked from this many players, and are recommended from this many. */
export const TOWN_TWO_KILLERS = { from: 7, recommended: 9 } as const;
export const TOWN_COUNTDOWN_SECONDS = 4;
export const TOWN_LOOK_SECONDS = 25;
/** A night lasts at least and at most this long, whoever is awake in it. */
export const TOWN_NIGHT_MIN_SECONDS = 12;
export const TOWN_NIGHT_SECONDS = 45;
/** The killer who should suggest is asleep: the other one suggests after this. */
export const TOWN_ASLEEP_KILLER_SECONDS = 6;
/** The morning: when the scene splits into death or rescue, and when it ends. */
export const TOWN_SCENE_SPLIT_SECONDS = 4;
export const TOWN_SCENE_SECONDS = 9.5;
export const TOWN_QUIET_MORNING_SECONDS = 5;
export const TOWN_TALK_SECONDS = 30;
export const TOWN_TALK_MORE_SECONDS = 30;
export const TOWN_VOTE_SECONDS = 45;
/** After a vote: the lines, then who is out, then what they were; and when it ends. */
export const TOWN_REVEAL_STEPS_SECONDS = [4, 6] as const;
export const TOWN_REVEAL_SECONDS = 10;
/** The same screen when it was a tie. */
export const TOWN_TIE_SECONDS = 6;
/** A phone that is gone this long leaves the town, as if voted out. */
export const TOWN_GONE_SECONDS = 90;
export const TOWN_OVER_SECONDS = 25;

// --- Stage 22: הרצפה בורחת (docs/minigames.md) ---------------------------------------------
// Lengths in player radii (about), times in ticks of 1/30 s.

export const HEX_ROUNDS = 4;
export const HEX_COUNTDOWN_SECONDS = 3;
export const HEX_TABLE_SECONDS = 6;
export const HEX_OVER_SECONDS = 9;
/** From the middle of a tile to its corner. */
export const HEX_SIZE = 2.1;
/** Rings of tiles round the middle one, by the number of players. */
export const HEX_RINGS: ReadonlyArray<{ players: number; rings: number }> = [
  { players: 3, rings: 4 },
  { players: 6, rings: 5 },
  { players: 9, rings: 6 },
  { players: 99, rings: 7 },
];
export const HEX_LAYERS = 3;
/** A layer that was stepped on breaks after this long. */
export const HEX_CRACK_TICKS = 45;
export const HEX_SPEED = 6.6;
export const HEX_ACCEL_S = 0.07;
/** In the air the stick still turns the jump, in about this long. */
export const HEX_AIR_S = 0.3;
/**
 * Walking close to a hole: `look` ahead for the floor's end, glide along it when the stick
 * is within `turn` degrees of a way that holds, and slow down to `slow` when it is not.
 */
export const HEX_BRINK = { look: 1.15, turn: 40, slow: 0.5 } as const;
/** A jump: how long, how high, and how much faster than running (it clears one tile). */
export const HEX_JUMP = {
  ticks: 16,
  height: 1.9,
  speed: 1.28,
  cooldown: 7,
  bufferTicks: 9,
} as const;
/** Over a hole a foot this close to a tile still stands, and a late jump still counts. */
export const HEX_EDGE = 0.65;
/** A jump that lands this close to a tile is pulled onto it. */
export const HEX_LAND = 1.1;
export const HEX_LATE_TICKS = 7;
/** A light push: how far the hand reaches, how fast they slide, how long until the next. */
export const HEX_PUSH = {
  reach: 2.7,
  deg: 80,
  speed: 11,
  slideS: 0.22,
  cooldown: 33,
  ticks: 9,
} as const;
/** Whoever falls this soon after a push fell because of it. */
export const HEX_CREDIT_SECONDS = 2.5;
export const HEX_PUSH_POINTS = 1;
/** From here on the rim cracks by itself, faster and faster; nothing is left at `max`. */
export const HEX_RUSH = { from: 26, every: 0.5, max: 60 } as const;
export const BOT_HEX_DECIDE_MS = 130;

// --- Stage 22: כדורעף (docs/minigames.md) ---------------------------------------------------
// Lengths in metres, times in ticks of 1/30 s or seconds.

export const VOLLEY_MIN_PLAYERS = 2;
export const VOLLEY_MAX_PLAYERS = 12;
export const VOLLEY_READY_SECONDS = 35;
export const VOLLEY_OVER_SECONDS = 11;
/** First to `to`, two ahead, and never past `cap`; when the time is up the leader wins. */
export const VOLLEY_SCORE = { to: 9, lead: 2, cap: 12 } as const;
export const VOLLEY_SECONDS = 330;
/** Half a court by the players of the bigger team (1, 2, …, 6), and its depth. */
export const VOLLEY_HALF: ReadonlyArray<number> = [5, 6, 6.8, 7.5, 8.2, 8.8];
export const VOLLEY_DEPTH = 1.02;
export const VOLLEY_NET = 2.35;
export const VOLLEY_SPEED = 5.6;
export const VOLLEY_ACCEL_S = 0.09;
export const VOLLEY_GRAVITY = 14;
/** A jump: how long, how high, and a press this early waits for a ball that is on its way. */
export const VOLLEY_JUMP = { ticks: 22, height: 1.1, waitTicks: 30, bufferTicks: 7 } as const;
/** A press of the big button waits this long for the ball. */
export const VOLLEY_PRESS_TICKS = 20;
/** How far the hands reach: standing, diving, and in the air. */
export const VOLLEY_REACH = { stand: 1.35, dive: 2.3, air: 1.5 } as const;
/** The same against a spike: that is what makes it hard to save. */
export const VOLLEY_SPIKE_REACH = { stand: 1, dive: 1.6 } as const;
/** Seconds in the air: to a team mate, over the net (and more for every metre), a serve. */
export const VOLLEY_FLIGHT = {
  set: 1.5,
  over: 1.12,
  perMetre: 0.022,
  serve: 1.3,
  save: 1.6,
} as const;
/** A spike: metres a second, and the shortest flight. */
export const VOLLEY_SPIKE = { speed: 14, min: 0.42, height: 3.1 } as const;
/** Every time the ball crosses the net it is this much quicker, down to `least`. */
/** The match opens with a ball this much slower (`extra`), and is at full speed after `seconds`. */
export const VOLLEY_SLOW = { extra: 0.25, seconds: 120 } as const;
export const VOLLEY_PACE = { step: 0.02, least: 0.8 } as const;
/** A block: how close to the net, how far to the side, how high the hands are over the feet. */
export const VOLLEY_BLOCK = { net: 1.7, side: 1.25, over: 2.1, flight: 0.75 } as const;
export const VOLLEY_POINT_SECONDS = 3;
/** The server aims and presses; by itself after this. */
export const VOLLEY_SERVE_SECONDS = 6;
export const VOLLEY_POINTS = { win: 10, spike: 3, block: 3, ace: 2, assist: 2, save: 1 } as const;
export const BOT_VOLLEY_DECIDE_MS = 120;

// --- Stage 20: the full evening (docs/evening.md) -------------------------------------------
export const FULL_MINUTES_MIN = 30;
export const FULL_MINUTES_MAX = 300;
export const FULL_MINUTES_STEP = 15;
export const FULL_MINUTES_SHORTCUTS: ReadonlyArray<number> = [60, 120, 180];
export const FULL_MINUTES_DEFAULT = 120;
/** Kept free at the end of the evening for the king duel. */
export const FULL_KING_RESERVE_MINUTES = 5;
/** Every round also has a vote, the rules and the results. */
export const FULL_ROUND_EXTRA_MINUTES = 1.5;
/** Kept free before the king duel for the last round (a short game and its vote). */
export const FULL_LAST_ROUND_MINUTES = 5.5;
/** This late the last round is skipped, and the king duel starts. */
export const FULL_LAST_ROUND_LATE_MINUTES = 3;
/** The cards of the last round are drawn from this many games that end closest to on time. */
export const FULL_LAST_ROUND_POOL = 6;
/** The pot of the last round. */
export const FULL_LAST_ROUND_POT = 2;
/** Cards in every vote. */
export const FULL_CARDS = 3;
/** A game's length is the median of this many last times it was really played. */
export const FULL_LENGTH_MEMORY = 5;
/** About once in this many rounds one of the cards is closed, and its pot is doubled. */
export const FULL_MYSTERY_EVERY = 5;
export const FULL_MYSTERY_POT = 2;
/** About once in this many rounds the last place gets a power (if the gap is big enough). */
export const FULL_POWER_EVERY = 3;
/** The gap from the median player (as a share of it) from which each power is given. */
export const FULL_POWER_DOUBLE_GAP = 0.2;
export const FULL_POWER_VETO_GAP = 0.4;
export const FULL_POWER_PICK_GAP = 0.6;
/** About once in this many rounds first place picks the game, and there is a bounty on them. */
export const FULL_LEADER_EVERY = 5;
export const FULL_BOUNTY = 150;
/** Duels: about once in 4–5 games, never before this many games. */
export const FULL_DUEL_EVERY = 5;
export const FULL_DUEL_MIN_GAMES = 2;
/** The one who invites comes from the lower half of the table this often. */
export const DUEL_LOWER_HALF = 0.75;
/** What a duel is on: this share of the gap between the two, within these limits. */
export const DUEL_GAP_SHARE = 0.2;
export const DUEL_MIN = 150;
export const DUEL_MAX = 400;
/** The blind duel is on this much more. */
export const DUEL_BLIND_FACTOR = 1.5;
/** A hunter who beats the prey they picked gets this from the house too. */
export const DUEL_HEAD_BONUS = 100;
/** Games the one who invites picks from. */
export const DUEL_GAME_OPTIONS = 3;
/** The short two-player games. */
export const DUEL_GAMES: ReadonlyArray<string> = [
  'perfect_stop',
  'pong',
  'brawl',
  'double',
  'race',
  'shooter',
  'hexfall',
];
/**
 * A page that broke starts over by itself after `waitMs`. Crashes within `windowMs` count
 * together: the first goes on, the second drops the running game, the third stops to ask.
 * The new start skips its question for `resumeMs`; the last `keep` crashes are remembered.
 */
export const RECOVERY = { waitMs: 1200, windowMs: 60_000, resumeMs: 15_000, keep: 5 };
/** The short versions: rounds of perfect stop, cards of double, rounds of the running floor. */
export const DUEL_STOP_ROUNDS = 3;
export const DUEL_HEX_ROUNDS = 3;
export const DUEL_DOUBLE_CARDS = 5;
/** Time to read what kind of duel it is. */
export const DUEL_INTRO_SECONDS = 11;
/** Nobody picked an opponent or a game: a random one after this. */
export const DUEL_PICK_SECONDS = 30;
/** The others bet on the duel. */
export const DUEL_STAKES_SECONDS = 15;
/** The wheel draws a game (the blind duel, the third game of the king duel). */
export const DUEL_DRAW_SECONDS = 9;
export const DUEL_RESULT_SECONDS = 9;
/** A side whose phone is gone this long: the duel is off, and no chips move. */
export const DUEL_ASLEEP_SECONDS = 15;
/** The king duel is on this share of first place's chips, best of this many games. */
export const KING_SHARE = 0.2;
export const KING_WINS = 2;
export const KING_INTRO_SECONDS = 10;
/** Halftime: how many of the last places spin the wheel (up to 5, up to 8, and more players). */
export const HALFTIME_SPINS: ReadonlyArray<{ players: number; spins: number }> = [
  { players: 5, spins: 1 },
  { players: 8, spins: 2 },
  { players: 99, spins: 3 },
];
