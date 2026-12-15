// @ts-check
import { createNodeRoadPlanner, upcomingTurn } from './road-guidance.js';

export { upcomingTurn };

/** @typedef {import('./road-guidance.js').CampusNetwork} Network */
/** @typedef {import('./road-guidance.js').HeightSampler} HeightSampler */

/** Guidance reuses the workshop graph. Never change levels merely because two
 * road centre lines touch on the map.
 * @param {Network} graph @param {string} goal
 * @param {HeightSampler} height */
export function schoolDirections(graph, goal, height) {
  return createNodeRoadPlanner(graph, goal, height);
}
