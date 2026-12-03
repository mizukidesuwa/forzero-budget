// @ts-check
import { knownLaunchMode } from '../data/modes.js';
import { knownAiCount, knownAiDifficulty, knownRaceMode } from './rivals.js';

/**
 * @param {{ online?: boolean, mode?: string, difficulty?: string, aiCount?: number | string }} selection
 */
export function raceLaunchOptions({ online = false, mode, difficulty, aiCount }) {
  const launchMode = knownLaunchMode(online ? 'solo' : mode);
  return {
    launchMode,
    blind: launchMode === 'blind' || launchMode === 'blind-random',
    raceMode: knownRaceMode(launchMode),
    aiDifficulty: launchMode === 'chase' && difficulty !== 'strong' ? 'standard' :
      knownAiDifficulty(online ? 'standard' : difficulty),
    aiCount: knownAiCount(aiCount),
  };
}
