// @ts-check
import { Shape } from '../core/shape.js';
import { clamp, lerpPoint, multiply, placement, scale, transform } from '../core/math.js';
import { bicyclePaints } from '../ride/vehicles.js';
import { bicycleTrim, isEverydayRider } from '../ride/models.js';
import { createTrailTubes } from '../ride/everyday-rider-mesh.js';
import { analyzeSkinLimbs, emitGripSkin } from '../ride/skin-animation.js';
import { trailKit, trailRiderLimbs } from '../data/rider-skin-trail.js';
import { firstPersonGrip, speedDial } from '../data/ride-presentation.js';

/** @typedef {{vehicle:string, heading:number, speed:number, lean:number, travel:number, brake:number, throttle:number,
 * airPitch?:number, airYaw?:number, chairRoll?:number, edgeRoll?:number, frontLift?:number, rearLift?:number,
 * tuck?:number, stand?:number,
 * pedalPhase?:number, slideAngle?:number, accel?:number}} Rider
 * @typedef {{steering:number,vibration:number,brakePitch:number,compression:number,frontTravel?:number,rearTravel?:number,weightShift?:number}} Motion
 * @typedef {{eye:number[],back:number[],up:number[],right:number[],tangent:number[]}} Camera
 * @typedef {{look?:{category:string,trim:keyof typeof bicycleTrim},paint?:keyof typeof bicyclePaints,grip:number[]}} Rig
 * @typedef {Readonly<import('../ride/rider-skin.js').SkinSpec>} Skin
 * @typedef {{dispose:()=>void}} Mesh
 * @typedef {{Mesh:new(shape:Shape)=>Mesh}} Device
 */

/** Keep the rider on the vehicle. Only deliberate airborne controls can rotate the rig.
 * @param {Rider} rider @param {number[]} p @param {number} heading @param {number} lean
 * @param {number} pitch @param {Motion} visual @param {boolean} reduced
 * @param {boolean} [axleFeedback] With axle suspension, only the sprung parts dive. */
export function rideTransform(rider,p,heading,lean,pitch,visual,reduced,axleFeedback=false) {
  const bike = rider.vehicle === 'bike';
  const lift = reduced ? 0 : (rider.frontLift ?? 0) - (rider.rearLift ?? 0);
  const pedal = bike && !reduced && rider.speed > 3 ? (rider.stand ?? 0) * Math.sin(rider.pedalPhase ?? 0) * .048 : 0;
  const roll = reduced ? 0 : (rider.edgeRoll ?? 0) + (rider.chairRoll ?? 0);
  const heave = Math.abs(lift) * .53 + Math.abs(roll) * .24;
  const grounded = bike || reduced || axleFeedback;
  const pos = [p[0],p[1] + .004 + heave - (grounded ? 0 : visual.compression),p[2]];
  const dive = grounded ? 0 : -.9 * visual.brakePitch + clamp((rider.accel ?? 0) * .002,-.01,.02);
  return placement(pos, lean + visual.vibration + roll + pedal, -heading - (reduced ? 0 : rider.airYaw ?? 0),
    pitch + lift + dive + (reduced ? 0 : rider.airPitch ?? 0));
}

/** Physical dial in the instrument housing. Only the needle has a moving mesh.
 * @param {Shape} frame @param {boolean} trail */
function buildSpeedDial(frame,trail) {
  const mount = placement(speedDial.center,0,0,speedDial.pitch);
  const radius = trail ? .077 : .069, accent = trail ? '#f27038' : '#6dc9bb';
  /** @param {number} y @param {number} [r] @param {number} [a] */
  const point = (y,r=0,a=0) => transform(mount,[r*Math.cos(a),y,r*Math.sin(a)]);
  frame.tube(point(-.037),point(-.004),radius*.91,radius,'#242e37',24);
  frame.tube(point(-.004),point(.002),radius,radius,'#a0afa9',24);
  frame.tube(point(.002),point(.004),radius-.005,radius-.007,'#17262f',24);
  for (let i=0;i<=20;i++) {
    const angle = speedDial.arc * (i/10 - 1), width = i%2 ? .0011 : .0022;
    frame.tube(point(.005,radius-(i%2 ? .018 : .025),angle),point(.005,radius-.013,angle),
      width,width,i>=17 ? accent : '#e0e9d9',5);
  }
  const needle = new Shape();
  needle.tube([-.014,.010,0],[radius-.017,.010,0],.0045,.0026,accent,6);
  needle.tube([0,.005,0],[0,.014,0],.011,.008,'#d1d7cd',10);
  return {mount,needle};
}

/** @param {Device} gpu @param {string} vehicle @param {Rig} rig @param {Skin} skin */
function buildControls(gpu,vehicle,rig,skin) {
  const chair = vehicle === 'chair', bike = vehicle === 'bike', trail = vehicle === 'trail';
  const rim = '#293235', metal = '#99a9ab', rubber = '#20262b';
  const paint = bike ? bicyclePaints[rig.paint ?? 'classic'].color : trail ? '#cc5a34' : '#287474';
  const standard = isEverydayRider(skin);
  const { armParts } = analyzeSkinLimbs(standard ? trailRiderLimbs : skin);
  const stick = new Shape();
  const hub = new Shape(), frame = new Shape();
  const dial = !chair && !bike ? buildSpeedDial(frame,trail) : null;
  const width = chair ? .245 : bike ? rig.grip[2] : trail ? .316 : .275;
  const drop = bike && rig.look?.category !== 'campus';
  if (!chair) {
    frame.tube([-.18,-.2,0],[0,-.036,0],.039,.028,paint,12);
    frame.tube([-.56,-.59,0],[-.18,-.2,0],.052,.039,paint,12);
    hub.tube([0,-.08,0],[0,.016,0],.033,.028,rim,14);
    hub.tube([0,.016,0],[0,.02,0],.015,.015,metal,12);
    hub.tube([0,.020,0],[0,.021,0],.007,.007,rim,6);
    if (bike) {
      hub.beveledBox([.013,.002,0],[.04,.038,.104],rim,.16);
      for (const s of [-1,1]) hub.tube([.009,.019,s*.039],[.009,.024,s*.039],.006,.005,metal,6);
    } else {
      frame.beveledBox([.058,-.025,0],[.12,.040,.202],paint,.16);
      if (trail) {
        frame.beveledBox([.239,-.095,0],[.27,.036,.13],paint,.19);
        frame.beveledBox([.39,-.086,0],[.11,.037,.091],paint,.15);
        frame.beveledBox([.06,-.22,0],[.112,.062,.205],paint,.18);
        for (const s of [-1,1]) {
          frame.tube([.055,-.225,s*.082],[.052,.006,s*.082],.028,.029,metal);
          frame.tube([.055,-.215,s*.082],[.056,-.405,s*.082],.032,.030,rim);
          frame.tube([.052,.003,s*.082],[.052,.016,s*.082],.021,.020,rim,12);
          frame.tube([.052,.016,s*.082],[.052,.023,s*.082],.012,.011,'#c99b59',6);
          hub.beveledBox([.052,.036,s*.30],[.074,.052,.178],paint,.19);
          hub.beveledBox([.013,.039,s*.30],[.009,.025,.135],rubber,.19);
          hub.tube([.008,.039,s*.359],[.003,.039,s*.359],.007,.006,metal,6);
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
      frame.tube([-.117,-.078,z],[-.6,-.44,z],.029,.031,rim);
      frame.tube([-.16,-.21,.112*side],[.16,-.125,.107*side],.083,.061,'#344253');
      frame.tube([-.50,-.5,.102*side],[-.16,-.21,.112*side],.094,.083,'#344253');
      frame.ellipsoid([.228,-.117,.106*side],[.098,.054,.059],rim);
      if (side>0) {
        hub.beveledBox([0,-.025,z],[.129,.038,.082],rim,.16);
        hub.tube([0,-.009,z],[0,-.002,z],.032,.026,rubber,14);
        for (let i=-1;i<=1;i++) hub.box([.046,-.004,z+i*.016],[.010,.005,.009],i===0?'#70cfac':metal);
        const top = [0,firstPersonGrip.stickLength,0];
        stick.tube([0,0,0],top,.014,.009,rubber);
        stick.ellipsoid(top,[.025,.021,.025],metal);
      }
    } else {
      const finish = bike ? bicycleTrim[rig.look?.trim ?? 'coal'] : rubber;
      hub.tube([0,0,0],[.026,.007,z*.65],.015,.014,metal,12);
      hub.tube([.026,.007,z*.65],[0,0,z],.015,.014,finish,12);
      hub.tube([0,0,z*.82],[0,0,z*1.22],.021,.021,finish,12);
      for (const k of [.68,.74,1.18]) hub.tube([0,0,z*k],[0,0,z*(k+.025)],.022,.022,metal,12);
      hub.beveledBox([.009,.008,z*.742],[.045,.038,.046],rubber,.19);
      hub.tube([.006,.026,z*.742],[.006,.030,z*.742],.007,.007,metal,6);
      hub.box([-.015,.011,z*.742],[.007,.012,.022],side<0 ? '#8bafa8' : '#da714b');
      hub.tube([.024,.011,z*.742],[.135,.019,z*.48],.004,.004,rim,6);
      hub.tube([.135,.019,z*.48],[.165,-.072,z*.27],.004,.004,rim,6);
      hub.tube([.165,-.072,z*.27],[.056,-.114,0],.004,.004,rim,6);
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
    const tubes = standard ? createTrailTubes() : null;
    emitGripSkin(grip,arm,side<0 ? armParts.left : armParts.right,side,tubes?.append);
    tubes?.draw(arm);
    if (standard) {
      const {palm,elbow} = firstPersonGrip;
      const joint = [elbow[0],elbow[1],side*elbow[2]];
      const a = lerpPoint(palm,joint,.105), b = lerpPoint(palm,joint,.257);
      arm.tube(joint,lerpPoint(palm,joint,2.65),.047,.062,trailKit.skin,9);
      arm.tube(a,b,.037,.040,trailKit.glove,10);
      arm.tube(b,lerpPoint(palm,joint,.287),.040,.039,trailKit.crown,10);
      arm.tube(lerpPoint(palm,joint,.291),lerpPoint(palm,joint,.308),.039,.039,trailKit.liner,10);
    }
    return {side,z, hand:grip.indices.length ? new gpu.Mesh(grip) : null,
      arm:arm.indices.length ? new gpu.Mesh(arm) : null, lever:chair ? null : new gpu.Mesh(lever)};
  });
  return {frame:new gpu.Mesh(frame), hub:new gpu.Mesh(hub), stick:chair ? new gpu.Mesh(stick) : null, sides, width,
    dial:dial ? {mount:dial.mount,needle:new gpu.Mesh(dial.needle)} : null};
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
        parts.frame.dispose(); parts.hub.dispose(); parts.stick?.dispose(); parts.dial?.needle.dispose();
        for (const s of parts.sides) { s.hand?.dispose(); s.arm?.dispose(); s.lever?.dispose(); }
      }
      parts = next; lastVehicle = vehicle; lastRig = rig; lastSkin = skin;
    }
    const chair = vehicle === 'chair';
    const [tx,ty] = camera.tangent;
    const portrait = tx < ty;
    // Scale in all three axes to keep the dial circular and gloves in proportion.
    // Place the grips above the touch controls without changing the road camera.
    const size = Math.min(1, tx * (portrait ? .34 / parts.width : 1.26));
    const basis = new Float32Array([...scale(camera.back,-size),0,...scale(camera.up,size),0,
      ...scale(camera.right,size),0,...camera.eye,1]);
    const shift = reduced ? 0 : (motion.weightShift ?? 0) * (chair ? .4 : 1);
    const stroke = reduced ? 0 : clamp((motion.frontTravel ?? 0) - (motion.rearTravel ?? 0),-.08,.08);
    const heave = reduced ? 0 : motion.compression * .64 - motion.brakePitch * .48 - stroke*.26 + shift*.012 +
      (rider.tuck ?? 0)*.016 - (rider.stand ?? 0)*.018 + (rider.frontLift ?? 0)*.12 + motion.vibration*.4;
    const roll = reduced ? 0 : clamp(rider.lean*.17 + (rider.chairRoll ?? 0)*.26,-.12,.12);
    const offsetY = (portrait ? -.174 : -.247)*ty/.56;
    const root = multiply(basis,placement([(.67-shift*.042)/size,offsetY/size+heave,0],roll));
    const turn = chair ? root : multiply(root,placement([0,0,0],0,-motion.steering*.27));
    /** @type {[Mesh,Float32Array][]} */
    const result = [[parts.frame,root]];
    if (parts.hub) result.push([parts.hub,turn]);
    if (parts.dial) {
      const k = clamp(Math.abs(rider.speed)*3.6/speedDial.maxKmh,0,1);
      const needle = placement([0,0,0],0,speedDial.arc*(1-2*k));
      result.push([parts.dial.needle,multiply(root,multiply(parts.dial.mount,needle))]);
    }
    for (const s of parts.sides) {
      let y = 0, z = s.z;
      if (parts.stick && s.side>0) {
        const {stickBase,stickAngle,stickLength} = firstPersonGrip;
        const angle = motion.steering*stickAngle;
        result.push([parts.stick,multiply(turn,placement([0,stickBase,z],angle))]);
        y = stickBase + Math.cos(angle)*stickLength;
        z += Math.sin(angle)*stickLength;
      }
      const grip = multiply(turn,placement([0,y,z]));
      const twist = !chair && s.side>0 && vehicle!=='bike' ? -rider.throttle*.33 : 0;
      const hand = twist ? multiply(grip,placement([0,0,0],0,0,twist)) : grip;
      if (s.arm) {
        // Open the elbows under braking and flex on impact, rotating at the
        // same palm as the throttle instead of sliding the wrist off the grip.
        const flex = reduced ? 0 : shift*.17 - motion.brakePitch*4.5 + motion.compression*3 + stroke*.72;
        const bend = placement(firstPersonGrip.palm,0,0,flex-twist);
        const socket = multiply(bend,placement(scale(firstPersonGrip.palm,-1)));
        result.push([s.arm,multiply(hand,socket)]);
      }
      if (s.hand) result.push([s.hand,hand]);
      if (s.lever) result.push([s.lever,multiply(grip,placement([0,0,0],0,s.side*rider.brake*.29))]);
    }
    return result;
  };
}
