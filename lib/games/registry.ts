import { dummyRankedModule } from './dummyRanked';
import { crashModule } from './crash/module';
import { rouletteModule } from './roulette/module';
import { blackjackModule } from './blackjack/module';
import { clueModule } from './clue/module';
import { grabModule } from './grab/module';
import { liarModule } from './liar/module';
import { yanivModule } from './yaniv/module';
import { queenModule } from './queen/module';
import { cheatModule } from './cheat/module';
import { presidentModule } from './president/module';
import { triplesModule } from './triples/module';
import { dummyHouseModule } from './dummyHouse';
import { dummyPureModule } from './dummyPure';
import { pokerModule } from './poker/module';
import { makeTriviaModule, triviaModule } from './trivia/module';
import { GameModule } from './types';
import type { GameId } from '@/lib/evening/games';
import type { BotModule } from '@/lib/bots/brain';
import { crashBot } from './crash/bot';
import { rouletteBot } from './roulette/bot';
import { blackjackBot } from './blackjack/bot';
import { clueBot } from './clue/bot';
import { grabBot, triplesBot } from './speedBots';
import { liarBot } from './liar/bot';
import { cheatBot, presidentBot, queenBot, yanivBot } from './cards/bots';
import { pokerBot } from './poker/botBrain';
import { triviaBot } from './trivia/bot';
import { snakeModule } from './snake/module';
import { snakeBot } from './snake/bot';
import { shooterModule } from './shooter/module';
import { shooterBot } from './shooter/bot';
import { soccerModule } from './soccer/module';
import { soccerBot } from './soccer/bot';
import { brawlModule } from './brawl/module';
import { brawlBot } from './brawl/bot';
import { memoryModule } from './memory/module';
import { memoryBot } from './memory/bot';
import { raceModule } from './race/module';
import { raceBot } from './race/bot';
import { flagModule } from './flag/module';
import { flagBot } from './flag/bot';
import { hexModule } from './hexfall/module';
import { hexBot } from './hexfall/bot';
import { volleyModule } from './volleyball/module';
import { volleyBot } from './volleyball/bot';
import { pongModule } from './pong/module';
import { pongBot } from './pong/bot';
import { stopModule } from './stop/module';
import { stopBot } from './stop/bot';
import { doubleModule } from './double/module';
import { cupsBot } from './cups/bot';
import { hiloBot } from './hilo/bot';
import { hiloModule } from './hilo/module';
import { scratchBot } from './scratch/bot';
import { scratchModule } from './scratch/module';
import { cupsModule } from './cups/module';
import { doubleBot } from './double/bot';
import { townModule } from './town/module';
import { impostorModule } from './impostor/module';
import { impostorQuestionsModule } from './impostor/questions';
import { mostMeModule } from './mostme/module';
import { sketchModule } from './sketch/module';
import { wavelengthModule } from './aim/wavelength';
import { colourCueModule } from './aim/colour';

/**
 * Stage 10: a game and its bot are registered together, and the record is keyed
 * by every runnable GameId, so a game without a bot does not compile. (The
 * ranked "dummy" runs on the host's dummy timer.)
 *
 * Stage 13: a game may do without a bot only by saying why, from a closed list.
 * Never add a "later" to it: a missing bot must stay a decision, not an accident.
 */
export type RunnableGameId = GameId;

/**
 * 'social_deduction': the game is looking people in the eye; a bot would be noise.
 * 'knowing_people' (stage 15): the game is guessing how a friend thinks.
 */
export type NoBotReason = 'social_deduction' | 'knowing_people';

export type GameEntry = {
  game: GameModule<any, any, any>;
  /**
   * The one sanctioned look past the views, given to the bot lazily (trivia:
   * the right answer, used only after the bot rolled whether it knows it).
   */
  hint?: (state: any) => unknown;
} & ({ bot: BotModule; noBot?: undefined } | { bot?: undefined; noBot: NoBotReason });

export function registerGame(entry: GameEntry): GameEntry {
  return entry;
}

/** Test games: they play themselves, the bot only sits there. */
const idleBot = (gameId: string): BotModule => ({ gameId, decide: () => null });

const triviaHint = (s: { questions: Array<{ correct: unknown }>; index: number }) =>
  s.questions[s.index]?.correct;

const trivia = (game: GameModule<any, any, any>) =>
  registerGame({ game, bot: { ...triviaBot, gameId: game.id }, hint: triviaHint });

const ENTRIES: Record<string, GameEntry> & Record<RunnableGameId, GameEntry> = {
  dummy: registerGame({ game: dummyRankedModule, bot: idleBot('dummy') }),
  dummy_pure: registerGame({ game: dummyPureModule, bot: idleBot('dummy_pure') }),
  dummy_house: registerGame({ game: dummyHouseModule, bot: idleBot('dummy_house') }),
  poker: registerGame({ game: pokerModule, bot: pokerBot }),
  trivia: trivia(triviaModule),
  trivia_geography: trivia(makeTriviaModule('geography')),
  trivia_history: trivia(makeTriviaModule('history')),
  trivia_bible: trivia(makeTriviaModule('bible')),
  trivia_israel: trivia(makeTriviaModule('israel')),
  trivia_sports: trivia(makeTriviaModule('sports')),
  trivia_math: trivia(makeTriviaModule('math')),
  trivia_mix: trivia(makeTriviaModule('mix')),
  crash: registerGame({ game: crashModule, bot: crashBot }),
  roulette: registerGame({ game: rouletteModule, bot: rouletteBot }),
  blackjack: registerGame({ game: blackjackModule, bot: blackjackBot }),
  clue: registerGame({ game: clueModule, bot: clueBot }),
  triples: registerGame({ game: triplesModule, bot: triplesBot }),
  grab: registerGame({ game: grabModule, bot: grabBot }),
  liar: registerGame({ game: liarModule, bot: liarBot }),
  yaniv: registerGame({ game: yanivModule, bot: yanivBot }),
  queen: registerGame({ game: queenModule, bot: queenBot }),
  cheat: registerGame({ game: cheatModule, bot: cheatBot }),
  president: registerGame({ game: presidentModule, bot: presidentBot }),
  snake: registerGame({ game: snakeModule, bot: snakeBot }),
  shooter: registerGame({ game: shooterModule, bot: shooterBot }),
  soccer: registerGame({ game: soccerModule, bot: soccerBot }),
  brawl: registerGame({ game: brawlModule, bot: brawlBot }),
  memory: registerGame({ game: memoryModule, bot: memoryBot }),
  race: registerGame({ game: raceModule, bot: raceBot }),
  capture_flag: registerGame({ game: flagModule, bot: flagBot }),
  hexfall: registerGame({ game: hexModule, bot: hexBot }),
  volleyball: registerGame({ game: volleyModule, bot: volleyBot }),
  pong: registerGame({ game: pongModule, bot: pongBot }),
  perfect_stop: registerGame({ game: stopModule, bot: stopBot }),
  hilo: registerGame({ game: hiloModule, bot: hiloBot }),
  scratch: registerGame({ game: scratchModule, bot: scratchBot }),
  cups: registerGame({ game: cupsModule, bot: cupsBot }),
  double: registerGame({ game: doubleModule, bot: doubleBot }),
  town: registerGame({ game: townModule, noBot: 'social_deduction' }),
  impostor: registerGame({ game: impostorModule, noBot: 'social_deduction' }),
  impostor_questions: registerGame({ game: impostorQuestionsModule, noBot: 'social_deduction' }),
  wavelength: registerGame({ game: wavelengthModule, noBot: 'knowing_people' }),
  colour_cue: registerGame({ game: colourCueModule, noBot: 'knowing_people' }),
  sketch: registerGame({ game: sketchModule, noBot: 'knowing_people' }),
  most_me: registerGame({ game: mostMeModule, noBot: 'knowing_people' }),
};

export function getGameEntry(id: string): GameEntry | null {
  return ENTRIES[id] ?? null;
}

export function getGameModule(id: string): GameModule<any, any, any> | null {
  return ENTRIES[id]?.game ?? null;
}

export function getBotModule(id: string): BotModule | null {
  return ENTRIES[id]?.bot ?? null;
}

/** Every registered game id (the bot catalog test walks these). */
export const registeredGameIds = (): string[] => Object.keys(ENTRIES);

/** Adds a game (used by tests); a bot is required here too. */
export function registerGameModule(mod: GameModule<any, any, any>, bot?: BotModule): void {
  ENTRIES[mod.id] = { game: mod, bot: bot ?? idleBot(mod.id) };
}
