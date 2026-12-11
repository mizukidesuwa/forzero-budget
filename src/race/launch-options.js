// @ts-check
import { knownLaunchMode } from '../data/modes.js';
import { knownAiCount, knownAiDifficulty } from './rivals.js';

/**
 * @param {{ online?: boolean, mode?: string, difficulty?: string, aiCount?: number | string }} selection
 */
export function raceLaunchOptions({ online = false, mode, difficulty, aiCount }) {
  const launchMode = knownLaunchMode(online ? 'solo' : mode);
  return {
    launchMode,
    raceMode: launchMode === 'team' ? 'team' : 'solo',
    aiDifficulty: launchMode === 'chase' && difficulty !== 'strong' ? 'standard' :
      knownAiDifficulty(online ? 'standard' : difficulty),
    aiCount: launchMode === 'team' && mode === 'duel' ? 1 : knownAiCount(aiCount),
  };
}
