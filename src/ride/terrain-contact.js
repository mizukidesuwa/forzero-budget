// @ts-check
import { clamp, mix } from '../core/math.js';
import { terrainContactRules as rules, terrainStepRules } from '../data/surfaces.js';

/** @typedef {{ position: number[], pitch: number, verticalSpeed: number, floor: number,
 *   front: boolean, rear: boolean, overDeck: boolean, offset: number,
 *   centerSurface: string, frontSurface: string | null, rearSurface: string | null,
 *   awaitingLanding: boolean, landing: number }} TerrainContact */

/** @param {{ position: number[], terrainContact?: TerrainContact }} rider */
export function currentTerrainContact(rider) {
  // The recovery, spawn and travel paths replace the position array.
  return rider.terrainContact?.position === rider.position ? rider.terrainContact : undefined;
}

/**
 * Advance the chassis in world space. Ground can support a loaded axle, but it
 * cannot pull an axle down when the road falls away underneath it.
 * @param {{ previous?: TerrainContact, position: number[], x: number, z: number, heading: number,
 *   speed: number, vehicle: string, center: number, initialOffset: number, overDeck: boolean, centerSurface: string, held: boolean,
 *   dt: number, supportAt: (x: number, z: number) => { height: number, useDeck: boolean },
 *   materialAt: (x: number, z: number, useDeck: boolean) => string }} step
 * @returns {TerrainContact}
 */
export function stepTerrainContact({ previous, position, x, z, heading, speed, vehicle, center, initialOffset, overDeck,
  centerSurface, held, dt, supportAt, materialAt }) {
  const [rearAxle, frontAxle] = rules.axles[/** @type {keyof typeof rules.axles} */ (vehicle)] ?? rules.axles.bike;
  const dx = Math.cos(heading), dz = Math.sin(heading);
  const rearX = x + dx * rearAxle, rearZ = z + dz * rearAxle;
  const frontX = x + dx * frontAxle, frontZ = z + dz * frontAxle;
  const rear = supportAt(rearX, rearZ), front = supportAt(frontX, frontZ);
  // A wheel probe beyond an uphill face must leave the horizontal step test in charge.
  const maxRise = center + terrainStepRules.maxStepUp;
  const rearHeight = rear.height <= maxRise ? rear.height : center;
  const frontHeight = front.height <= maxRise ? front.height : center;
  const axleGrade = (frontHeight - rearHeight) / (frontAxle - rearAxle);
  const targetPitch = clamp(Math.atan(axleGrade), -rules.maxPitch, rules.maxPitch);
  const wasSupported = !previous || previous.front || previous.rear;
  const airSpeed = previous?.verticalSpeed ?? clamp(axleGrade * speed, -rules.maxSupportSpeed, rules.maxSupportSpeed);
  const gravitySpeed = airSpeed - rules.gravity * dt;
  const predicted = position[1] + (airSpeed + gravitySpeed) * .5 * dt;
  const framePitch = previous?.pitch ?? targetPitch;
  const offset = held ? previous?.offset ?? initialOffset
    : mix(previous?.offset ?? clamp(initialOffset, rules.looseOffset, rules.pavedOffset),
      centerSurface === 'paved' ? rules.pavedOffset : rules.looseOffset, 1 - Math.exp(-rules.offsetRate * dt));
  // Keep pitch in flight. On the ground it follows the axle slope across the wheelbase.
  const pitch = wasSupported ? mix(framePitch, targetPitch, 1 - Math.exp(-rules.pitchRate * dt)) : framePitch;
  const tangent = Math.tan(pitch);
  const rearFloor = rearHeight - rearAxle * tangent + offset;
  const frontFloor = frontHeight - frontAxle * tangent + offset;
  const floor = Math.max(frontFloor, rearFloor, center + offset - rules.chassisClearance);
  const touching = predicted <= floor + rules.contactSlop;
  const y = touching ? floor : predicted;
  const rearLoaded = y - rearFloor <= rules.contactTravel;
  const frontLoaded = y - frontFloor <= rules.contactTravel;
  const land = touching && (previous?.awaitingLanding || gravitySpeed < -rules.landingSpeed);
  const supportSpeed = clamp((floor - (previous?.floor ?? position[1])) / dt, -rules.maxSupportSpeed, rules.maxSupportSpeed);
  const loadedVelocity = held ? 0 : mix(wasSupported && !land ? airSpeed : 0, supportSpeed,
    1 - Math.exp(-rules.supportVelocityRate * dt));
  return {
    position: [x, y, z],
    pitch, offset, floor, overDeck, front: frontLoaded, rear: rearLoaded,
    centerSurface,
    frontSurface: !frontLoaded ? null : front.height <= maxRise ? materialAt(frontX, frontZ, front.useDeck) : centerSurface,
    rearSurface: !rearLoaded ? null : rear.height <= maxRise ? materialAt(rearX, rearZ, rear.useDeck) : centerSurface,
    verticalSpeed: touching ? loadedVelocity : gravitySpeed,
    awaitingLanding: !touching && (!rearLoaded && !frontLoaded || Boolean(previous?.awaitingLanding)),
    landing: land ? clamp((supportSpeed - gravitySpeed) / rules.landingSpeed, 0, 1) : 0,
  };
}
