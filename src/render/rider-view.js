// @ts-check
import { Shape } from '../core/shape.js';
import { clamp, multiply, placement, scale } from '../core/math.js';
import { bicyclePaints } from '../ride/vehicles.js';
import { bicycleTrim } from '../ride/models.js';
import { traction } from '../data/dynamics.js';

/** @typedef {{vehicle:string, heading:number, speed:number, lean:number, travel:number, brake:number, throttle:number,
 * airPitch?:number, airYaw?:number, chairRoll?:number, edgeRoll?:number, frontLift?:number, rearLift?:number,
 * footStep?:number, crashTime?:number, crashSpeed?:number, crashSide?:number, tuck?:number, stand?:number,
 * pedalPhase?:number, slideAngle?:number, accel?:number}} Rider
 * @typedef {{steering:number,vibration:number,brakePitch:number,compression:number}} Motion
 * @typedef {{eye:number[],back:number[],up:number[],right:number[],tangent:number[]}} Camera
 * @typedef {{look?:{category:string,trim:keyof typeof bicycleTrim},paint?:keyof typeof bicyclePaints,grip:number[]}} Rig
 * @typedef {{palette?:Record<string,string>}} Skin
 * @typedef {{dispose:()=>void}} Mesh
 * @typedef {{Mesh:new(shape:Shape)=>Mesh}} Device
 */

/** Vehicle and rider have distinct transforms during a fall. Stay level for reduced motion.
 * @param {Rider} rider @param {number[]} p @param {number} heading @param {number} lean
 * @param {number} pitch @param {Motion} visual @param {boolean} reduced */
export function rideTransform(rider,p,heading,lean,pitch,visual,reduced) {
  const bike = rider.vehicle === 'bike';
  const lift = reduced ? 0 : (rider.frontLift ?? 0) - (rider.rearLift ?? 0);
  const pedal = bike && !reduced && rider.speed > 3 ? (rider.stand ?? 0) * Math.sin(rider.pedalPhase ?? 0) * .048 : 0;
  const roll = reduced ? 0 : (rider.edgeRoll ?? 0) + (rider.chairRoll ?? 0);
  const time = rider.crashTime ?? 0;
  const phase = time ? 1 - time / traction.recovery : 0;
  const fall = Math.sin(Math.PI * phase);
  const spin = reduced ? 0 : (rider.crashSide ?? 1) * ((rider.crashSpeed ?? 0) > 13 ? phase * Math.PI * 2 : fall * 1.44);
  const heave = Math.abs(lift) * .53 + Math.abs(roll) * .24 + Math.abs(Math.sin(spin)) * .29;
  const pos = [p[0],p[1] + .004 + heave - (bike ? 0 : visual.compression),p[2]];
  const dive = bike || reduced ? 0 : -.9 * visual.brakePitch + clamp((rider.accel ?? 0) * .002,-.01,.02);
  return placement(pos, lean + visual.vibration + roll + pedal + spin, -heading - (reduced ? 0 : rider.airYaw ?? 0),
    pitch + lift + dive + (reduced ? 0 : rider.airPitch ?? 0));
}

/** Move the mounted body and the matching limb stream together.
 * @param {Rider} rider @param {[Mesh,Float32Array][]} items @param {boolean} reduced */
export function dismount(rider,items,reduced) {
  const time = rider.crashTime ?? 0;
  if (!time || reduced || (rider.crashSpeed ?? 0) < 10) return;
  const t = 1 - time / traction.recovery, amount = Math.sin(Math.PI * t);
  const offset = (rider.crashSide ?? 1) * amount * .88;
  const transform = placement([amount * .44, .8 * amount, offset], -offset * 1.18,0,-.47 * amount);
  const start = rider.vehicle === 'bike' ? items.length - 2 : 1;
  const bodyTransform = items[start][1];
  const withArms = rider.vehicle === 'bike' || items[start+1]?.[1] === bodyTransform;
  for (let i=start; i<start+(withArms ? 2 : 1); i++) items[i][1] = multiply(items[i][1],transform);
}

/** @param {Device} gpu @param {string} vehicle @param {Rig} rig @param {Skin} skin */
function buildControls(gpu,vehicle,rig,skin) {
  const chair = vehicle === 'chair', bike = vehicle === 'bike', trail = vehicle === 'trail';
  const rim = '#293235', metal = '#99a9ab', rubber = '#20262b';
  const paint = bike ? bicyclePaints[rig.paint ?? 'classic'].color : trail ? '#cc5a34' : '#287474';
  const garment = skin?.palette?.body ?? skin?.palette?.jersey ?? '#286899';
  const hand = skin?.palette?.glove ?? skin?.palette?.accent ?? '#394347';
  const wrist = skin?.palette?.skin ?? '#d79977';
  const hub = new Shape(), frame = new Shape();
  const width = chair ? .245 : bike ? rig.grip[2] : trail ? .316 : .275;
  const drop = bike && rig.look?.category !== 'campus';
  if (!chair) {
    frame.tube([-.18,-.2,0],[0,-.036,0],.039,.028,paint,12);
    hub.tube([0,-.08,0],[0,.016,0],.033,.028,rim,14);
    hub.tube([0,.016,0],[0,.02,0],.015,.015,metal,12);
    hub.tube([0,.020,0],[0,.021,0],.007,.007,rim,6);
    if (!bike) {
      frame.beveledBox([.058,-.019,0],[.12,.052,.20],paint,.16);
      frame.beveledBox([.047,.013,0],[.10,.028,.164],rubber,.12);
      frame.box([.047,.028,0],[.078,.004,.135],'#6a9a9b');
      for (let i=0;i<7;i++) frame.box([.034,.031,.015*(i-3)],[.018,.002,.009], i<5?'#bdf7e2':rim);
      if (trail) {
        frame.beveledBox([.239,-.095,0],[.27,.036,.13],paint,.19);
        frame.beveledBox([.39,-.086,0],[.11,.037,.091],paint,.15);
        for (const s of [-1,1]) {
          frame.tube([.055,-.154,s*.082],[.052,.006,s*.082],.028,.029,metal);
          hub.beveledBox([.052,.036,s*.30],[.074,.052,.178],paint,.19);
          hub.tube([.052,.03,s*.37],[0,.008,s*.385],.011,.008,rim);
        }
      } else frame.beveledBox([.03,-.086,0],[.13,.098,.348],paint,.23);
    }
  }
  const sides = [-1,1].map(side => {
    const grip = new Shape(), lever = new Shape(), arm = new Shape();
    const z = width * side;
    if (chair) {
      frame.beveledBox([-.055,-.059,z],[.29,.064,.104],rubber,.14);
      frame.tube([-.16,-.21,.112*side],[.16,-.125,.107*side],.083,.061,'#344253');
      frame.ellipsoid([.228,-.117,.106*side],[.098,.054,.059],rim);
      if (side>0) {
        hub.beveledBox([0,-.025,z],[.129,.038,.082],rim,.16);
        grip.tube([0,-.03,0],[0,.054,0],.014,.009,rubber);
        grip.ellipsoid([0,.047,0],[.025,.021,.025],metal);
      }
    } else {
      const finish = bike ? bicycleTrim[rig.look?.trim ?? 'coal'] : rubber;
      hub.tube([0,0,0],[.026,.007,z*.65],.015,.014,metal,12);
      hub.tube([.026,.007,z*.65],[0,0,z],.015,.014,finish,12);
      hub.tube([0,0,z*.82],[0,0,z*1.22],.021,.021,finish,12);
      for (const k of [.68,.74,1.18]) hub.tube([0,0,z*k],[0,0,z*(k+.025)],.022,.022,metal,12);
      if (drop) {
        hub.tube([.03,.045,z],[0,0,z],.023,.021,finish);
        hub.tube([0,0,z],[-.066,-.057,z*1.08],.018,.016,finish);
      }
      hub.tube([.015,0,z*.74],[.11,-.067,z*.36],.004,.004,rim,6);
      hub.tube([.11,-.067,z*.36],[.04,-.12,0],.004,.004,rim,6);
      lever.tube([.013,.006,-side*.06],[.065,.007,-side*.032],.01,.008,metal);
      lever.tube([.065,.007,-side*.032],[.061,.002,side*.069],.008,.006,metal);
      lever.ellipsoid([.061,.002,side*.069],[.009,.009,.009],metal);
    }
    arm.tube([-.215,-.139,side*.145],[-.081,-.03,side*.041],.062,.038,garment,12);
    arm.tube([-.088,-.035,side*.047],[-.027,.004,side*.012],.038,.026,wrist,12);
    arm.tube([-.086,-.034,side*.046],[-.071,-.024,side*.036],.039,.038,rim,12);
    grip.ellipsoid([-.019,.009,0],[.053,.031,.049],hand,12,8);
    grip.beveledBox([-.021,.035,0],[.043,.012,.067],garment,.18);
    for (let k=0;k<4;k++) {
      const finger = side*(k-1.5)*.021;
      grip.tube([.005,.023,finger],[.031,.009,finger],.012,.010,hand,8);
      grip.tube([.031,.009,finger],[.027,-.014,finger],.010,.009,hand,8);
    }
    grip.ellipsoid([.001,-.005,-side*.043],[.026,.014,.016],hand);
    return {side,z, hand:new gpu.Mesh(grip), arm:new gpu.Mesh(arm), lever:chair?null:new gpu.Mesh(lever)};
  });
  return {frame:new gpu.Mesh(frame), hub:new gpu.Mesh(hub), sides, width};
}

/** Local +X points forward. Rescale the near objects only, leaving the road projection
 * untouched in portrait. Rebuild geometry only on equipment, skin or context changes.
 * @param {Device} gpu */
export function createRiderView(gpu) {
  /** @type {ReturnType<typeof buildControls>|undefined} */
  let parts;
  let lastVehicle = '';
  /** @type {Rig|undefined} */
  let lastRig;
  /** @type {Skin|undefined} */
  let lastSkin;
  /** @param {Camera} camera @param {Rider} rider @param {Motion} motion @param {Rig} rig
   * @param {Skin} skin @param {boolean} reduced */
  return (camera,rider,motion,rig,skin,reduced) => {
    const vehicle = rider.vehicle;
    if (!parts || lastVehicle !== vehicle || lastRig !== rig || lastSkin !== skin) {
      const next = buildControls(gpu,vehicle,rig,skin);
      if (parts) {
        parts.frame.dispose(); parts.hub?.dispose();
        for (const s of parts.sides) { s.hand.dispose(); s.arm.dispose(); s.lever?.dispose(); }
      }
      parts = next; lastVehicle = vehicle; lastRig = rig; lastSkin = skin;
    }
    const chair = vehicle === 'chair';
    const [tx,ty] = camera.tangent;
    const portrait = tx < ty;
    // Leave the outer quarters free for the portrait HUD, including wide trail bars.
    const across = Math.min(1, tx * (portrait ? .236 / parts.width : 1.26));
    const basis = new Float32Array([...scale(camera.back,-1),0,...scale(camera.up,ty/.56),0,
      ...scale(camera.right,across),0,...camera.eye,1]);
    const heave = reduced ? 0 : motion.compression - motion.brakePitch * .6 +
      (rider.tuck ?? 0)*.016 - (rider.stand ?? 0)*.018 + (rider.frontLift ?? 0)*.12 + motion.vibration*.4;
    const roll = reduced ? 0 : clamp(rider.lean*.17 + (rider.chairRoll ?? 0)*.26,-.12,.12);
    const root = multiply(basis,placement([.67,(portrait ? -.204 : -.247)+heave,0],roll));
    const turn = chair ? root : multiply(root,placement([0,0,0],0,-motion.steering*.27));
    /** @type {[Mesh,Float32Array][]} */
    const result = [[parts.frame,root]];
    if (parts.hub) result.push([parts.hub,turn]);
    for (const s of parts.sides) {
      const stick = chair && s.side>0;
      const grip = multiply(turn,placement([0,stick ? .051 : 0,s.z+(stick?motion.steering*.029:0)]));
      result.push([s.arm,grip], [s.hand,multiply(grip,placement([0,0,0],0,0,
        !chair && s.side>0 && vehicle!=='bike' ? -rider.throttle*.33 : 0))]);
      if (s.lever) result.push([s.lever,multiply(grip,placement([0,0,0],0,s.side*rider.brake*.29))]);
    }
    return result;
  };
}
