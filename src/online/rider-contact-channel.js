// @ts-check
import { onlineContactRules as rules } from '../data/traffic.js';

export const riderContactChannel='ride-contact-v1';

/** @param {unknown} data @param {string} round @param {number} now @returns {[number,number] | null} */
export function readRiderContact(data,round,now) {
  if (typeof data!=='string'||data.length>200) return null;
  let packet;
  try { packet=JSON.parse(data); } catch { return null; }
  if (!Array.isArray(packet)||packet.length!==4||packet[0]!==round) return null;
  const [,at,x,z]=packet;
  if (![at,x,z].every(Number.isFinite) || Math.abs(now-at)>rules.packetAgeMs ||
      Math.hypot(x,z)>rules.maxImpulse+8*Number.EPSILON || (x===0&&z===0)) return null;
  return [x,z];
}
