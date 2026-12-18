import { coinFlipModule } from './coinFlipModule';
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

/**
 * Every game that runs through the common interface, by GameId. A game missing
 * here (the ranked "dummy") is played by the host's dummy timer instead.
 */
const MODULES: Record<string, GameModule<any, any, any>> = {
  coin_flip: coinFlipModule,
  dummy_pure: dummyPureModule,
  dummy_house: dummyHouseModule,
  poker: pokerModule,
  trivia: triviaModule,
  trivia_geography: makeTriviaModule('geography'),
  trivia_history: makeTriviaModule('history'),
  trivia_bible: makeTriviaModule('bible'),
  trivia_israel: makeTriviaModule('israel'),
  trivia_sports: makeTriviaModule('sports'),
  trivia_math: makeTriviaModule('math'),
  trivia_mix: makeTriviaModule('mix'),
  crash: crashModule,
  roulette: rouletteModule,
  blackjack: blackjackModule,
  clue: clueModule,
  triples: triplesModule,
  grab: grabModule,
  liar: liarModule,
  yaniv: yanivModule,
  queen: queenModule,
  cheat: cheatModule,
  president: presidentModule,
};

export function getGameModule(id: string): GameModule<any, any, any> | null {
  return MODULES[id] ?? null;
}

/** Adds a module (used by later games and by tests). */
export function registerGameModule(mod: GameModule<any, any, any>): void {
  MODULES[mod.id] = mod;
}
