// @ts-check
import assert from 'node:assert/strict';
import { PHYSICS_STEP } from '../../src/core/clock.js';
import { campusId, revision } from '../../src/data/bloomsbury.js';
import { getCourseVariant } from '../../src/race/course-variants.js';
import { stepRivals } from '../../src/race/rivals.js';
import { TimeTrial } from '../../src/race/time-trial.js';
import { riderBodyDimensions } from '../../src/ride/rider-contact.js';
import { stockBike } from '../../src/ride/vehicles.js';
import { createWorldQuery } from '../../src/world/query.js';
import { getCampusProvider } from '../../src/world/registry.js';

/** Exercise the installed map with the same team launch and clocks as a race. */
export function verifyLondonRivals() {
  const provider=getCampusProvider(campusId,revision);
  assert(provider);
  const query=createWorldQuery(campusId,revision);
  /** @type {ReturnType<typeof import('../../src/world/maps/bloomsbury-layout.js').makeRides>} */
  const courses=provider.getCourses();
  const lanes=provider.prepareRivalLine;
  assert.equal(typeof lanes,'function');
  const fitzroy=courses.find(e=>e.id==='fitzroy');
  assert(fitzroy);
  const {path}=fitzroy;
  const bike=riderBodyDimensions('bike');
  const dry=lanes(path,query,bike,'day');
  const wet=lanes(path,query,bike,'rain');
  const wide=lanes(path,query,riderBodyDimensions('trail'),'day');
  let narrow=0,rain=0,body=0;
  for(let d=0;d<path.length;d+=.5) {
    const limit=Math.abs(dry(d,-2,0));
    if(limit<1.45) narrow++;
    if(Math.abs(wet(d,-2,0))<limit-.1) rain++;
    if(Math.abs(wide(d,-2,0))<limit-.01) body++;
  }
  assert(narrow&&rain&&body,'Fitzrovia mews need clearance, rain and vehicle-dependent lines');

  for(const [id,weather,vehicle,direction] of /** @type {const} */ ([
    ['malet','rain','trail','forward'],['fitzroy','day','bike','forward'],
    ['argyle','cycle','chair','reverse'],['malet','day','ebike','reverse'],
  ])) {
    const course=courses.find(e=>e.id===id);
    assert(course);
    const event=getCourseVariant(course,{direction});
    const trial=new TimeTrial(event,stockBike,vehicle);
    Object.assign(trial,{raceMode:'team',aiCount:3,aiDifficulty:'strong'});
    assert.notEqual(trial.start({weather}),false);
    assert.equal(trial.rideEnvironment?.weather,weather);
    assert.equal(trial.rivals.length,3);
    const {front,rear,halfWidth}=riderBodyDimensions(vehicle);
    for(let i=0;i<180/PHYSICS_STEP&&trial.rivals.some(actor=>actor.finished===null);i++) {
      trial.trafficElapsed+=PHYSICS_STEP;
      stepRivals(trial,PHYSICS_STEP);
      trial.elapsed+=PHYSICS_STEP*1000;
      for(const actor of trial.rivals) {
        assert(actor.pose&&actor.limitLane&&actor.vehicle===vehicle);
        const {position:[x,,z],heading}=actor.pose;
        assert(query.safeToRide(x,z));
        for(const m of [-rear,0,front]) {
          const u=x+Math.cos(heading)*m,v=z+Math.sin(heading)*m;
          assert(!query.buildingAt(u,v,halfWidth)&&!query.treeBlocks(u,v,halfWidth),
            id+' '+actor.name+' at '+actor.progress+'m');
        }
      }
    }
    for(const actor of trial.rivals) {
      assert(Number.isFinite(actor.finished));
      assert.equal(actor.splits.length,event.gates.length);
    }
    trial.freeRide();
    console.log('London 3 rivals',id,vehicle,weather,direction,event.gates.length,'gates');
  }
}
