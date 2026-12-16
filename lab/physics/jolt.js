// @ts-check
// Configuration and ownership follow Jorrit Rouwe's JoltPhysics.js motorcycle
// and proper_cleanup examples (MIT, see JOLT-LICENSE.txt). The controller,
// collision casts, suspension, contact solver and lean servo all run in WASM.
import init from 'jolt-physics/wasm';
import { PHYSICS_STEP } from '../../src/core/clock.js';
import { steeringAxis } from '../../src/ride/control-state.js';
import { collider } from './course.js';

/** @typedef {Awaited<ReturnType<typeof init>>} Library */
/** @typedef {import('../../src/simulation/step.js').DriveInput} DriveInput */
/** @typedef {ReturnType<typeof import('./course.js').buildCourse>} Course */
// Two concurrent JoltInterface instances on one 1.1.2 heap leave native
// allocations behind. Share one heap for retries, separate heaps for overlap.
const busy = new WeakSet();
export function initializeJolt() { return init(); }

/** @param {Library} J */
export function heap(J) {
  const total = J.JoltInterface.prototype.sGetTotalMemory();
  return { capacity: total, allocated: total - J.JoltInterface.prototype.sGetFreeMemory() };
}

/** @param {Library} J */
function world(J) {
  const options = new J.JoltSettings();
  options.mMaxBodies = 128;
  options.mMaxBodyPairs = 512;
  options.mMaxContactConstraints = 128;
  const layers = new J.ObjectLayerPairFilterTable(2);
  layers.EnableCollision(0, 1);
  const broad = new J.BroadPhaseLayerInterfaceTable(2, 2);
  for (const layer of [0, 1]) {
    const b = new J.BroadPhaseLayer(layer);
    broad.MapObjectToBroadPhaseLayer(layer, b);
    J.destroy(b);
  }
  // JoltInterface owns all three filters after construction.
  options.mObjectLayerPairFilter = layers;
  options.mBroadPhaseLayerInterface = broad;
  options.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(broad, 2, layers, 2);
  const simulation = new J.JoltInterface(options);
  J.destroy(options);
  return simulation;
}

// Match the existing makeTrailBike wheel mounts; the Jolt chassis faces local +Z.
const anchor = -.158, chassisY = .805, radius = .317;
/** @param {Library} J @param {InstanceType<Library['Body']>} body */
function motorcycle(J, body) {
  const vehicle = new J.VehicleConstraintSettings();
  vehicle.mMaxPitchRollAngle = Math.PI / 3;
  for (const front of [true, false]) {
    const wheel = new J.WheelSettingsWV();
    const point = new J.Vec3(0, anchor, front ? .751 : -.68);
    wheel.mPosition = point;
    J.destroy(point);
    wheel.mMaxSteerAngle = front ? .436 : 0;
    wheel.mRadius = radius;
    wheel.mWidth = .092;
    wheel.mInertia = .48;
    wheel.mSuspensionMinLength = .22;
    wheel.mSuspensionMaxLength = .41;
    wheel.mSuspensionSpring.mFrequency = 2.85;
    wheel.mSuspensionSpring.mDamping = .78;
    wheel.mMaxBrakeTorque = front ? 590 : 280;
    vehicle.mWheels.push_back(wheel);
  }
  const settings = new J.MotorcycleControllerSettings();
  vehicle.mController = settings;
  settings.mMaxLeanAngle = .75;
  settings.mEngine.mMaxTorque = 72;
  settings.mEngine.mAngularDamping = .04;
  settings.mEngine.mInertia = .15;
  settings.mEngine.mMinRPM = 1000;
  settings.mEngine.mMaxRPM = 9500;
  settings.mTransmission.mShiftDownRPM = 2600;
  settings.mTransmission.mShiftUpRPM = 7000;
  settings.mTransmission.mClutchStrength = 2;
  settings.mDifferentials.clear();
  const diff = new J.VehicleDifferentialSettings();
  diff.mLeftWheel = -1;
  diff.mRightWheel = 1;
  diff.mDifferentialRatio = 5.5;
  settings.mDifferentials.push_back(diff);
  J.destroy(diff);
  const constraint = new J.VehicleConstraint(body, vehicle);
  J.destroy(vehicle);
  constraint.SetVehicleCollisionTester(new J.VehicleCollisionTesterCastCylinder(1, 1));
  return constraint;
}

/** @param {Library} J @param {Course} road @param {boolean} rain */
export function createMotorcycle(J, road, rain) {
  if (busy.has(J)) throw new Error('Each active Jolt ride needs its own WASM instance');
  const sim = world(J);
  busy.add(J);
  const system = sim.GetPhysicsSystem();
  const bodies = system.GetBodyInterface();
  /** @type {InstanceType<Library['Body']>[]} */
  const owned = [];
  /** @param {InstanceType<Library['BodyCreationSettings']>} spec */
  function add(spec) {
    const body = bodies.CreateBody(spec);
    owned.push(body);
    bodies.AddBody(body.GetID(), J.EActivation_Activate);
    J.destroy(spec);
    return body;
  }
  for (const strip of [...road.strips, ...(road.wall ? [road.wall] : [])]) {
    const c = collider(strip);
    const extents = new J.Vec3(c.length/2, c.thickness/2, c.width/2);
    const p = new J.RVec3(c.x, c.y, 0);
    const q = new J.Quat(0, 0, Math.sin(c.angle/2), Math.cos(c.angle/2));
    const spec = new J.BodyCreationSettings(new J.BoxShape(extents, .004), p, q, J.EMotionType_Static, 0);
    spec.mFriction = (strip.kind === 'gravel' ? .39 : 1) * (rain ? .55 : 1);
    add(spec);
    J.destroy(q);
    J.destroy(p);
    J.destroy(extents);
  }
  const size = new J.Vec3(.17, .265, .628);
  const offset = new J.Vec3(0, -.22, 0);
  const shape = new J.OffsetCenterOfMassShape(new J.BoxShape(size), offset);
  const start = new J.RVec3(0, chassisY, 0);
  const rotation = new J.Quat(0, Math.SQRT1_2, 0, Math.SQRT1_2);
  const spec = new J.BodyCreationSettings(shape, start, rotation, J.EMotionType_Dynamic, 1);
  spec.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia;
  spec.mMassPropertiesOverride.mMass = 210;
  spec.mAllowSleeping = false;
  const body = add(spec);
  for (const temp of [size, offset, start, rotation]) J.destroy(temp);
  const constraint = motorcycle(J, body);
  system.AddConstraint(constraint);
  const listener = new J.VehicleConstraintStepListener(constraint);
  system.AddStepListener(listener);
  const controller = J.castObject(constraint.GetController(), J.MotorcycleController);
  const front = constraint.GetWheel(0), rear = constraint.GetWheel(1);
  let steer = 0, disposed = false;
  /** @param {DriveInput} input */
  function step(input) {
    if (disposed) throw new Error('Jolt scene already released');
    const v = body.GetLinearVelocity();
    const speed = Math.hypot(v.GetX(), v.GetZ());
    const target = steeringAxis(input) * Math.min(1, 8 / Math.max(.1,speed));
    steer += Math.max(-.024, Math.min(.024, target - steer));
    const throttle = input.gas && !input.brake ? Math.min(1,Math.max(0,(22-speed)/1.6)) : 0;
    controller.SetDriverInput(throttle, steer, input.brake ? 1 : 0, 0);
    sim.Step(PHYSICS_STEP, 1);
  }
  function snapshot() {
    if (disposed) throw new Error('Jolt scene already released');
    // Consume borrowed getters immediately; never retain a WASM pointer in a snapshot.
    const p = body.GetPosition();
    const x = p.GetX(), y = p.GetY(), z = p.GetZ();
    const q = body.GetRotation();
    const a = q.GetX(), b = q.GetY(), c = q.GetZ(), d = q.GetW();
    const fx = 2*(a*c+b*d), fy = 2*(b*c-a*d), fz = 1-2*(a*a+b*b);
    const heading = Math.atan2(fz,fx);
    const rightY = 2*(a*b+c*d);
    const lean = Math.atan2(rightY, 1-2*(a*a+c*c));
    const pitch = Math.atan2(fy, Math.hypot(fx,fz));
    const v = body.GetLinearVelocity();
    const speed = fx*v.GetX() + fy*v.GetY() + fz*v.GetZ();
    const lateral = v.GetZ()*Math.cos(heading) - v.GetX()*Math.sin(heading);
    return {
      x, y: y - chassisY, z, heading, pitch, lean, speed, lateral,
      steering: -front.GetSteerAngle() / .25,
      frontY: chassisY + anchor - front.GetSuspensionLength(),
      rearY: chassisY + anchor - rear.GetSuspensionLength(),
      frontAngle: front.GetRotationAngle(), rearAngle: rear.GetRotationAngle(),
      frontGround: front.HasContact() ? front.GetContactPosition().GetY() : null,
      rearGround: rear.HasContact() ? rear.GetContactPosition().GetY() : null,
      front: front.HasContact(), rear: rear.HasContact(),
      quaternion: [a,b,c,d],
    };
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    system.RemoveStepListener(listener);
    J.destroy(listener);
    system.RemoveConstraint(constraint);
    for (const item of owned) {
      bodies.RemoveBody(item.GetID());
      bodies.DestroyBody(item.GetID());
    }
    J.destroy(sim);
    busy.delete(J);
  }
  return { step, snapshot, dispose, chassisY, wheelBase: controller.GetWheelBase(), assisted: controller.IsLeanControllerEnabled() };
}
