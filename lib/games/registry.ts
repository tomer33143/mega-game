import { coinFlipModule } from './coinFlipModule';
import { crashModule } from './crash/module';
import { rouletteModule } from './roulette/module';
import { blackjackModule } from './blackjack/module';
import { dummyHouseModule } from './dummyHouse';
import { dummyPureModule } from './dummyPure';
import { pokerModule } from './poker/module';
import { triviaModule } from './trivia/module';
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
  crash: crashModule,
  roulette: rouletteModule,
  blackjack: blackjackModule,
};

export function getGameModule(id: string): GameModule<any, any, any> | null {
  return MODULES[id] ?? null;
}

/** Adds a module (used by later games and by tests). */
export function registerGameModule(mod: GameModule<any, any, any>): void {
  MODULES[mod.id] = mod;
}
