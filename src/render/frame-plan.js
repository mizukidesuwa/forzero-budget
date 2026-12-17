// @ts-check

/** @typedef {'off'|'auto'|'full'} Effects
 * @typedef {{effects:Effects,rain:boolean,reduced:boolean,advanced:boolean,field:boolean}} FrameOptions
 * @typedef {{softSky:boolean,near:boolean,wet:boolean}} FramePlan */

/** Resolve mutually exclusive lighting paths before issuing any GPU work.
 * Rain has no hard key light. Where the local height cache is available it
 * provides the short-range diffuse occlusion, plus analytic wheel contact.
 * @param {FrameOptions} options @returns {FramePlan}
 */
export function planFrame({effects,rain,reduced,advanced,field}) {
  const softSky=advanced && field && rain && effects!=='full';
  return {softSky,near:!reduced&&!softSky,wet:advanced&&rain&&!reduced&&effects!=='off'};
}
