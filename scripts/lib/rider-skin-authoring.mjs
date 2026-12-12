import assert from 'node:assert/strict';
import { skinReferences } from '../fixtures/rider-skin-reference.mjs';
import { Shape } from '../../src/core/shape.js';
import { identity, multiply, placement, rgb, scale, transform } from '../../src/core/math.js';
import { riderSkinPrompt, riderSkinRefinePrompt, riderSkinTemplate } from '../../src/data/rider-skin-prompt.js';
import sharedRules from '../../src/data/shared-rules.cjs';
import { riderContacts } from '../../src/data/vehicles.js';
import { defaultRiderSkin } from '../../src/data/rider-skins.js';
import { createRiderPoseMesh } from '../../src/render/pose-stream.js';
import {
  CRANK, CRANK_RADIUS, fittedSkinChains, grips, makeEbike, makeRiderSkinBody, makeTrailBike, makeWheelchair,
  movingParts, movingPoweredSkinArms, poweredRiderPose, riderSkinBodyCache, vehicleSkinTransform,
} from '../../src/ride/models.js';
import { analyzeSkinLimbs } from '../../src/ride/skin-animation.js';
import { inspectSkinImport } from '../../src/ui/workshop-skin-import.js';

const { SKIN_CONSTANTS:rules, skinTriangleCount } = sharedRules;

function verifyPrompts() {
  const sample = riderSkinTemplate();
  for (const tier of ['low','medium','high']) {
    const prompts = ['zh','en'].map(lang => riderSkinPrompt(lang,tier));
    assert.notEqual(...prompts);
    for (const prompt of prompts) {
      const example = prompt.split('\n').find(line=>line.startsWith('{"spec"'));
      assert.deepEqual(JSON.parse(example),sample);
      assert.ok(inspectSkinImport(example).spec);
      for (const key of ['proportionRules','boundsRules','modelTriangleCosts']) assert.ok(prompt.includes(JSON.stringify(rules[key])));
      for (const key of ['skinIdPattern','partIdPattern','materialPattern','forbiddenPartPattern']) assert.ok(prompt.includes(rules[key]));
    }
  }
  for (const [mode, from, to] of [['refine-face','draft','head'],['complete-body','head','medium']]) {
    const keep = p => (p.id === 'head' || p.anchor === 'head') === (mode === 'complete-body');
    const before = skinReferences[from].spec, after = skinReferences[to].spec;
    const locked = before.model.parts.filter(keep);
    assert.deepEqual(after.model.parts.filter(keep),locked);
    assert.notDeepEqual(after.model.parts.filter(p=>!keep(p)),before.model.parts.filter(p=>!keep(p)));
    for (const p of locked) assert.equal(before.palette[p.material], after.palette[p.material]);
    const colors = new Set(locked.map(p=>p.material));
    const available = [rules.maxModelParts-locked.length, rules.maxTriangleBudget-skinTriangleCount(locked),
      rules.maxPaletteEntries-colors.size].join(' / ');
    for (const lang of ['zh','en']) for (const draft of [before,skinReferences[from]]) {
      const prompt = riderSkinRefinePrompt(lang,mode,JSON.stringify(draft));
      assert.ok(prompt.includes(available),mode+' remaining budget after locking');
      assert.ok(prompt.includes(JSON.stringify(draft)));
      assert.ok(!prompt.includes('"id":"river"'),'Do not include a competing example when the draft has the complete rig');
    }
  }
  for (const id of ['default',...rules.retiredIds]) {
    const reserved = structuredClone(sample);
    reserved.spec.id = id;
    assert.equal(inspectSkinImport(JSON.stringify(reserved)).diagnostics[0].path,'spec.id');
  }
  for (const invalid of [['primitive',['ellipsoid']],['primitive',{toString:null}],['yaw',{toString:null}]]) {
    const wrong = structuredClone(sample);
    wrong.spec.model.parts[0][invalid[0]] = invalid[1];
    assert.equal(inspectSkinImport(JSON.stringify(wrong)).diagnostics[0].path,'spec.model.parts[0].'+invalid[0]);
  }
}

function near(actual, expected) {
  for (let i=0;i<3;i++) assert.ok(Math.abs(actual[i]-expected[i])<1e-5,
    'Expected contact '+expected+', got '+actual);
}

function verifyContacts() {
  const raw = riderSkinTemplate().spec;
  Object.assign(raw.palette,{glove:'#615200',sole:'#450010'});
  Object.assign(raw.proportions,{bodyDepthScale:.95,bodyWidthScale:1.1,heightScale:1.03});
  for (const p of raw.model.parts) if (p.id.endsWith('_hand')) p.material = 'glove';
  const spec = inspectSkinImport(JSON.stringify(raw)).spec;
  assert.ok(spec);
  let count = 0;
  class Mesh {
    constructor(shape) { this.shape=shape; count++; }
    dispose() { count--; }
  }
  class Contacts extends Shape {
    hands = [];
    shoes = [];
    beveledBox(p,size,color,bevel,yaw,roll) {
      if (color===raw.palette.glove) this.hands.push(p);
      if (color===raw.palette.sole) this.shoes.push(transform(placement(p,0,yaw,roll),[size[0]*.18,-size[1]/2,0]));
      super.beveledBox(p,size,color,bevel,yaw,roll);
    }
  }
  const cache=riderSkinBodyCache({Mesh},1), entry=cache.prepare(spec);
  assert.equal(count,0,'Do not allocate unused vehicle poses');
  const turn=placement([0,0,0],0,.21,0);
  for (const phase of [0,1,2,3,4,5]) {
    const probe = new Contacts();
    movingParts(0,turn,grips,{skin:spec,pedalPhase:phase,tuck:.4,stand:.3,brakePitch:.07},probe);
    assert.equal(probe.hands.length,2);
    assert.equal(probe.shoes.length,2);
    for (const side of [-1,1]) {
      const index=side<0?0:1, a=phase+(index?0:Math.PI);
      near(probe.hands[index],transform(turn,[grips[0],grips[1]+.016,side*grips[2]]));
      near(probe.shoes[index],[CRANK[0]+CRANK_RADIUS*Math.cos(a),CRANK[1]+CRANK_RADIUS*Math.sin(a)+.014,side*.146]);
    }
  }
  for (const kind of ['ebike','trail','chair']) {
    const mount = vehicleSkinTransform(kind), mesh = entry.mounted(kind);
    assert.equal(cache.prepare(spec).mounted(kind),mesh,'Reuse mounted limbs');
    const vertices=mesh.shape.vertices;
    assert.ok(vertices.every(Number.isFinite));
    // Extract actual GPU positions by the unique colors assigned above.
    function bounds(material,side) {
      const color = rgb(raw.palette[material]), lo=[Infinity,Infinity,Infinity], hi=lo.map(x=>-x);
      for (let i=0;i<vertices.length;i+=11) {
        if (vertices[i+2]*side<0 || !color.every((v,k)=>vertices[i+6+k]===v)) continue;
        const p=transform(mount,vertices.slice(i,i+3));
        for (let k=0;k<3;k++) { lo[k]=Math.min(lo[k],p[k]); hi[k]=Math.max(hi[k],p[k]); }
      }
      return { center:lo.map((v,i)=>(v+hi[i])/2), bottom:lo[1] };
    }
    const contact = riderContacts[kind];
    for (const side of [-1,1]) {
      const shoe = bounds('sole',side);
      near([shoe.center[0],shoe.bottom,shoe.center[2]],[contact.sole[0],contact.sole[1],side*contact.sole[2]]);
      if (kind==='chair') near(bounds('glove',side).center,side<0?contact.left:contact.right);
    }
    const rig={...({ebike:makeEbike,trail:makeTrailBike,chair:makeWheelchair}[kind]()),kind,skinTransform:mount};
    for (const brakePitch of [0,.04]) {
      const probe = new Contacts();
      const limbs = {mesh:probe,arms:(rig,skin,steer,pitch)=>movingPoweredSkinArms(skin,rig,steer,probe,pitch)};
      const pose = poweredRiderPose(rig,identity(),{steering:.8,travel:1,brakePitch},entry,limbs);
      const [sx,sy,sz] = contact.sole;
      for (const side of [-1,1]) {
        const p = [sx,sy,side*sz];
        near(transform(pose[1][1],p.map((v,i)=>(v-mount[12+i])/mount[0])),p);
      }
      if (kind==='chair') { assert.deepEqual(pose[1][1],mount); continue; }
      const steer=multiply(placement(rig.pivot,0,-.2),placement(scale(rig.pivot,-1)));
      assert.equal(probe.hands.length,2);
      const [x,y,z]=rig.grip;
      probe.hands.forEach((p,i)=>near(transform(pose[2][1],p),transform(steer,[x,y,i?z:-z])));
    }
  }
  assert.equal(count,3,'One GPU mesh per mounted vehicle');
  cache.prepare(skinReferences.low.spec);
  assert.equal(count,0,'Dispose all mounted variants on eviction');
  raw.model.parts.find(p=>p.id==='left_forearm').from[0]=-.4;
  const old=inspectSkinImport(JSON.stringify(raw)).spec;
  assert.equal(fittedSkinChains(analyzeSkinLimbs(old)),3);
  assert.ok(movingParts(0,identity(),grips,{skin:old}).shape.vertices.every(Number.isFinite));
}

function verifyPoseStreams() {
  const gpu = { Mesh:class {
    update(shape) { this.shape=shape; this.data=null; }
    updatePositions(data) { this.data=data; }
  } };
  const stream = createRiderPoseMesh(gpu);
  function compare(shape) {
    assert.deepEqual(stream.mesh.shape.indices,shape.indices);
    const data = new Float32Array(shape.vertices.length / 11 * 6);
    for (let v=0,j=0;v<shape.vertices.length;v+=11) {
      for (let k=0;k<6;k++) data[j++]=shape.vertices[v+k];
    }
    assert.deepEqual(new Uint8Array(stream.mesh.data.buffer),new Uint8Array(data.buffer));
  }
  const bike={grip:grips}, ebike={...makeEbike(),kind:'ebike'};
  const raw=riderSkinTemplate().spec;
  const custom=raw.model.parts.find(part=>part.id==='right_shoe');
  custom.size=[.218,.074,.10];
  custom.roll=.063;
  const asymmetric=inspectSkinImport(JSON.stringify(raw)).spec;
  const standard=inspectSkinImport(JSON.stringify(riderSkinTemplate())).spec;
  assert.ok(standard && asymmetric);
  for (const skin of [defaultRiderSkin,standard,asymmetric,standard]) {
    stream.bicycle(bike,skin,0,identity(),0);
    for (const phase of [.1,.88,2,4.05]) {
      const turn=.22*Math.sin(phase), steer=placement([0,0,0],0,turn);
      const options={pedalPhase:phase,stand:.3,tuck:.1,brakePitch:.02};
      stream.bicycle(bike,skin,turn,steer,phase,options);
      compare(movingParts(phase,steer,grips,{...options,skin}).shape);
    }
    stream.arms(ebike,skin,0);
    for (const turn of [.34,-.61]) {
      const pitch=skin===defaultRiderSkin?0:.04;
      stream.arms(ebike,skin,turn,pitch);
      compare(movingPoweredSkinArms(skin,ebike,turn,new Shape(),pitch));
    }
  }
}

export function verifySkinAuthoring() {
  verifyPoseStreams();
  verifyPrompts();
  verifyContacts();
  for (const [id,proposal] of Object.entries(skinReferences)) {
    const {spec,diagnostics}=inspectSkinImport(JSON.stringify(proposal));
    assert.ok(spec,id+JSON.stringify(diagnostics));
    const info=analyzeSkinLimbs(spec);
    assert.equal(fittedSkinChains(info),4,id);
    const triangles=skinTriangleCount(spec.model.parts);
    assert.equal(makeRiderSkinBody(spec).indices.length,triangles*3,id);
    assert.ok(triangles<=spec.triangleBudget);
  }
}
