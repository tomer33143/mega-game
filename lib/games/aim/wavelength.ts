import { WAVE_BANDS, WAVE_TARGET_MAX, WAVE_TARGET_MIN } from '@/lib/economy/config';
import { randomInt } from '@/lib/random';
import { drawUnused } from '../impostor/bank';
import { SPECTRA } from './bank';
import { makeAimModule } from './round';
import { clueScore, waveTooEasy } from './score';

/**
 * Stage 15, "אורך גל": a scale between two ends, a hidden place on it (0–100, never shown
 * as a number), one clue. Best when everyone understands but one.
 */
export const wavelengthModule = makeAimModule({
  id: 'wavelength',
  draw(rng) {
    const { left, right } = drawUnused(SPECTRA, rng);
    return {
      target: WAVE_TARGET_MIN + randomInt(rng, WAVE_TARGET_MAX - WAVE_TARGET_MIN + 1),
      // Only which side each end is drawn on; the numbers always run from `left`.
      scale: { left, right, flip: rng() < 0.5 },
    };
  },
  readGuess: (raw) =>
    typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 100
      ? Math.round(raw)
      : null,
  distance: (guess, target) => Math.abs(guess - target),
  bands: WAVE_BANDS,
  tooEasy: waveTooEasy,
  clueScore,
});
