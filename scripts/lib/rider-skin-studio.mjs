// @ts-check
import assert from 'node:assert/strict';
import shared from '../../src/data/shared-rules.cjs';
import {inspectSkinImport} from '../../src/ui/workshop-skin-import.js';
import {analyzeSkinLimbs} from '../../src/ride/skin-animation.js';
import {fittedSkinChains,makeRiderSkinBody,movingParts} from '../../src/ride/models.js';
import {identity} from '../../src/core/math.js';
import {skinStudioPrompt,riderSkinTemplate} from '../../src/data/rider-skin-prompt.js';
import {editableSkin,unchangedParts,skinDocument} from '../../src/ride/skin-studio.js';
import {normalizeSkinSpec,skinSpecHash} from '../../src/ride/rider-skin.js';
import {cacheOnlineSkins} from '../../src/online/room-session.js';

/** Check the actual emitted topology and both serialized boundaries.
 * @param {any} input */
function roundTrip(input){
  const {spec,diagnostics}=inspectSkinImport(JSON.stringify(input));
  assert.ok(spec?.model,JSON.stringify(diagnostics));
  const wire=JSON.parse(JSON.stringify(spec)),hash=skinSpecHash(spec);
  const again=inspectSkinImport(skinDocument(spec)).spec;
  assert.ok(again);
  assert.equal(skinSpecHash(again),hash);
  const cache=new Map();
  cacheOnlineSkins(cache,{players:[{skinSpec:wire,skinId:spec.id,skinSpecHash:hash}]});
  assert.deepEqual(cache.get(hash),spec);
  const mesh=makeRiderSkinBody(again);
  assert.ok(mesh.vertices.every(Number.isFinite));
  assert.equal(mesh.indices.length/3,shared.skinTriangleCount(spec.model.parts));
  const stat=makeRiderSkinBody(again,{excludeLimbs:'all'});
  const idle=movingParts(0,identity(),undefined,{skin:again}).shape;
  const moved=movingParts(3,identity(),undefined,{skin:again}).shape;
  const cranks=movingParts(0,identity(),undefined,{skin:normalizeSkinSpec({schemaVersion:2,id:'still',base:{kind:'human',limbs:'none'}})}).shape;
  assert.equal(idle.indices.length,moved.indices.length);
  assert.equal(stat.indices.length+idle.indices.length-cranks.indices.length,mesh.indices.length,'one copy of every part');
  assert.ok(moved.vertices.every(Number.isFinite));
  return spec;
}

/** QSS 2 coverage supplements every legacy assertion. */
export function verifySkinStudio(){
  for(const lang of /** @type {const} */ (['zh','en']))for(const mode of /** @type {const} */ (['auto','low','medium','high'])){
    const text=skinStudioPrompt(lang,mode);
    roundTrip(JSON.parse(text.split('\n')[2]));
  }
  const start={schemaVersion:2,id:'sample',base:{kind:'human'}};
  for(const kind of shared.skinV2.options.kind.filter(k=>k!=='custom')){
    const spec=roundTrip({...start,base:{kind}});
    assert.equal(fittedSkinChains(analyzeSkinLimbs(spec)),kind==='alien'?0:4);
  }
  for(const [key,values] of Object.entries(shared.skinV2.options))if(key!=='kind')for(const choice of values){
    roundTrip({...start,base:{kind:['species','ears','tail'].includes(key)?'animal':'human',[key]:choice}});
  }
  const available=roundTrip({...start,base:{kind:'animal',species:'red-panda',outfit:'raincoat',ears:'fold-right'}});
  assert.equal(unchangedParts(available,available,['head']),true);
  assert.equal(unchangedParts(available,{...available,palette:{...available.palette,skin:'#111111'}},['head']),false);
  const old=normalizeSkinSpec(riderSkinTemplate().spec);
  assert.ok(old);
  const copy=editableSkin(old);
  assert.ok(copy&&copy.id!==old.id);
  assert.equal(copy.schemaVersion,2);
  assert.deepEqual(makeRiderSkinBody(old).vertices,makeRiderSkinBody(copy).vertices);
  const single={id:'body',material:'coat',primitive:'ellipsoid',center:[-.12,1.22,0],size:[.2,.26,.2]};
  const tri={id:'badge',primitive:'mesh',material:'trim',vertices:[[.08,1.17,0],[.09,1.22,.05],[.09,1.23,-.05]],faces:[[0,1,2]],vertexColors:['ink','trim','sole']};
  const patch={id:'label',primitive:'decal',material:'coat',corners:[[.12,1.21,0],[.12,1.23,0],[.12,1.23,.04],[.12,1.21,.04]],pixels:[['trim','coat'],['ink','sole']]};
  roundTrip({...start,base:{kind:'custom',limbs:'none'},parts:[single,tri,patch]});
  for(const primitive of ['arc','ring','cylinder','cone','prism','capsule','wedge','extrude']){
    const size=[.04,.04,.04],center=[.06,1.25,.11];
    const props=['ring','arc'].includes(primitive)?{center,radius:.04,width:.01}:primitive==='wedge'?{size,center}:
      primitive==='extrude'?{size,center,outline:[[-.5,-.5],[.5,-.5],[0,.5]]}:{from:center,to:[.09,1.29,.12],radius:.022};
    roundTrip({...start,parts:[{primitive,...props,id:'helmet',material:'trim',mirror:'backpack'}]});
  }
  roundTrip({...start,joints:[{id:'root',pivot:[0,1.3,0],axis:'x',amount:.05},{id:'tip',parent:'root',pivot:[0,1.37,0],axis:'y',amount:.06}],
    parts:[{...tri,joint:'tip',finish:'metal'}]});
  const cheap={id:'body',primitive:'box',center:[-.13,1.2,0],size:[.25,.4,.3],material:'coat'};
  const fill=Array.from({length:135},(_,i)=>({...cheap,id:'piece_'+i,primitive:'bevel-box',size:[.01,.02,.025]}));
  const exact={...start,base:{kind:'custom',limbs:'none'},parts:[cheap,...fill,...Array.from({length:4},(_,i)=>({...cheap,id:'end_'+i}))]};
  assert.equal(makeRiderSkinBody(roundTrip(exact)).indices.length/3,6000);
  const reject=/** @param {any} input */input=>{
    assert.equal(normalizeSkinSpec(input),null);
    assert.equal(shared.parseSkinV2(input).spec,null);
  };
  reject({...exact,parts:[...exact.parts,tri]});
  for(const bad of [{...tri,faces:[[0,1,3]]},{...tri,faces:[[0,1,1]]},{...tri,material:'missing'},{...patch,pixels:[['missing']]},
    {...patch,bend:[1,0,0]},{...tri,script:'no'},{...tri,anchor:'unknown'},{...tri,motion:{pivot:[0,0,0],axis:'z',amount:1}},
    {...single,center:[1,1,1]},{...single,finish:'glass'},{...single,sides:1000},{...single,material:'missing'}]){
    reject({...start,parts:[bad]});
  }
  reject({...start,parts:[tri,tri]});
  reject({...start,base:undefined});
  reject({...start,joints:[{id:'circle',parent:'circle'}]});
  reject({...start,triangleBudget:6001});
  reject({...start,parts:Array(193).fill(tri)});
  reject({...start,palette:Object.fromEntries(Array.from({length:65},(_,i)=>['c'+i,'#001122']))});
  reject({...start,parts:[{...patch,pixels:Array(33).fill(['ink'])}]});
  assert.equal(inspectSkinImport(' '.repeat(131073)).spec,null);
  console.log('QSS 2 bilingual recipes, contacts, geometry, edits, v1 copy, wire hashes and bounded inputs passed.');
}
