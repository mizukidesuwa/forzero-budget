// @ts-check
import { createPointRoadPlanner } from './road-guidance.js';

/** @typedef {import('./road-guidance.js').RoadGraph} Graph */
/** @typedef {import('./road-guidance.js').HeightSampler} Height */

/** One planner per active order. Reuse the shared turn thresholds and the workshop road graph.
 * @param {Graph | null} graph @param {number[]} target @param {Height} height
 */
export function courierDirections(graph, target, height) {
  return createPointRoadPlanner(graph, target, height);
}
