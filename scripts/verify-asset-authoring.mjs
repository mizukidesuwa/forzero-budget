import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import * as emitters from '../src/world/assets/index.js';
import { mapAssetDefinitions } from '../src/data/map-authoring.js';
import { parseMapPackage } from '../src/world/map-package-format.js';
import { Shape } from '../src/core/shape.js';
import { structureIssues } from '../src/ui/asset-structure.js';
import { worldShapes, treeSites, lampSites } from '../src/world/geometry.js';
import { exampleMap, inspectMap } from '../src/ui/asset-inspection.js';
import { assetIndex, search } from './lib/asset-index.mjs';
import { internalSample, recipes } from './lib/asset-examples.mjs';

const rows=assetIndex(), available=rows.filter(r=>r.kind==='public'), internal=rows.filter(r=>r.kind==='internal');
const layout=()=>[...worldShapes.map(s=>[s.vertices.length,s.indices.length]),treeSites.length,lampSites.length];
const before=layout();
assert.deepEqual(available.map(r=>r.id).sort(),Object.keys(mapAssetDefinitions).sort());
assert.deepEqual(internal.map(r=>r.symbol).sort(),Object.keys(recipes).sort());
assert.deepEqual([...available,...internal].map(r=>r.symbol).sort(),Object.keys(emitters).filter(s=>s.startsWith('emit')).sort());
for(const {id,definition,source} of available) {
  assert.equal(source.split(':')[0],definition.source);
  const map=exampleMap(id), json=JSON.stringify(map);
  const [report]=inspectMap(json);
  assert.equal(report.asset,id);
  assert.deepEqual(report.issues,[]);
  if(definition.since>1) assert.throws(()=>parseMapPackage(JSON.stringify({...map,assetVersion:definition.since-1})),/catalogue version/);
  for(const [name,rule] of Object.entries(definition.parameters)) if(rule.required) {
    const broken=JSON.parse(json);
    delete broken.assets[0][name];
    assert.throws(()=>parseMapPackage(JSON.stringify(broken)),/assets\[0\]/,id+'.'+name);
  }
}
for(const {symbol} of internal) {
  const {report}=internalSample(symbol);
  assert.deepEqual(report.issues,[]);
  const map=exampleMap('park-bench');
  assert.throws(()=>parseMapPackage(JSON.stringify({...map,assets:[{id:symbol,x:10,z:12}]})),/unknown public asset/);
}
assert.deepEqual(layout(),before,'Independent previews must leave live geometry and sites untouched');
for(const [query,want] of [['长椅','park-bench'],['public crane','portal-crane'],['双鲤','emitLeapingCarp'],['倒角','Shape.beveledBox']]) {
  assert.ok(search(rows,query).some(r=>r.id===want),query);
}

function cli(args,input,success=true) {
  const result=spawnSync(process.execPath,['scripts/assets.mjs',...args,'--json'],{cwd:resolve(import.meta.dirname,'..'),encoding:'utf8',input});
  assert.equal(result.status,success?0:1,result.stderr+result.stdout.slice(0,300));
  return JSON.parse(result.stdout);
}
assert.ok(cli(['describe','park-bench']).calls.some(f=>f.includes('shunde2.js:')));
const sample=cli(['example','masonry-arch']);
assert.equal(cli(['check','-'],JSON.stringify(sample)).results[0].footprints,1);
for(const [bad,part] of [[{...sample,width:undefined},'width'],[{...sample,yaw:90},'yaw'],[{...sample,typo:3},'typo'],[{...sample,id:'emitLeapingCarp'},'id']]) {
  const result=cli(['check','-'],JSON.stringify(bad),false);
  assert.equal(result.ok,false);
  const error=result.issues?.[0]??result.results[0].issues[0];
  assert.equal(error.part,'assets[0].'+part);
  for(const field of ['code','asset','part','input','actual','expected','hint']) assert.ok(Object.hasOwn(error,field));
}
console.log('Checked '+available.length+' public map assets and '+internal.length+' internal examples, strict input and isolated geometry.');

const full=cli(['check','all']);
assert.equal(full.cases,21);
assert.equal(full.count,available.length+internal.length);
const damaged=new Shape();
const spec={id:'emitCourtyardBench',x:0,z:0,yaw:Math.PI/4};
emitters.emitCourtyardBench(spec,{scenery:damaged});
for(let i=2;i<24*11;i+=11) damaged.vertices[i]+=3;
assert.equal(structureIssues(spec,damaged,[],()=>0)[0].code,'SEAT_CONTACT');
assert.throws(()=>emitters.localFrame({x:0,z:0,scale:0}),RangeError);
console.log('Verified 21 rotation, slope and crane clearance scenarios, including a detached-seat negative control.');
