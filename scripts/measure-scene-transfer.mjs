// Node preparation, excluding WebGL. Do not materialize deferred road prefixes
// or copy borrowed terrain while observing the upload writers.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv.find(x=>x.startsWith('--baseline='))?.slice(11);
assert.ok(root,'Pass --baseline=<source tree>');
const sameLight=process.argv.includes('--touch-standard');
const usePages=process.argv.includes('--pages');
const oldPages=process.argv.includes('--baseline-pages');
assert.ok(!usePages || sameLight,'Use --touch-standard for a page comparison');
assert.ok(!oldPages || usePages,'Use --pages with --baseline-pages');
async function load(dir,paged) {
  const module = file => import(pathToFileURL(resolve(dir,'src',file+'.js')).href);
  await module('world/bundled-maps');
  const [state,geometry,builder,scene,packing,storage,registry,lifecycle]=await Promise.all([
    'core/state','world/geometry','world/scene-builder','render/scene-upload','render/static-vertices',
    'render/mesh-resources','data/maps','runtime/world-lifecycle',
  ].map(module));
  const [stream,assets]=paged?await Promise.all([module('render/solid-pages'),module('data/map-assets')]):[];
  return {state,geometry,builder,scene,packing,storage,registry,lifecycle,stream,capacity:assets?.solidPages.capacity};
}
const [before,after]=await Promise.all([load(root,oldPages),load('.',usePages)]);
const names=['masonry','scenery','urban','foliage','road','pavement','water','terrain'];
function snapshot(geometry,mesh) {
  const buffers=new Set(), bytes={};
  function add(name, ...arrays) {
    for (const array of arrays) {
      const buffer=array?.buffer??array;
      if (!buffer?.byteLength || buffers.has(buffer)) continue;
      buffers.add(buffer);
      bytes[name]=(bytes[name]??0)+buffer.byteLength;
    }
  }
  if(mesh)add('mesh',mesh.vertices,mesh.indices,...(mesh.parts??[]));
  for(const name of names) {
    const shape=geometry[name];
    for(const layer of [shape.uploadLayer??shape,shape.prefix?.head]) {
      if(layer)add(name,layer.storage,layer.sharedUpload,layer.indexWriter?.storage,layer.pending);
    }
  }
  return {bytes,total:Object.values(bytes).reduce((a,b)=>a+b,0)};
}

// Observe two otherwise-hidden allocations between journal checkpoints.
// Keep the original draw function identity so size hints still work on revisit.
function watchOverlap({foliage,road},mark) {
  const begin=foliage.beginUpload,expand=foliage.expand;
  let primitives;
  foliage.expand=function(){
    primitives=this.pending;
    const raw=[this.storage,this.indexWriter?.storage,this.pending];
    const result=expand.call(this);
    mark('expanded',{parts:raw});
    return result;
  };
  const finish=road.finishPrefix;
  foliage.beginUpload=function(...args){
    const raw=this.written && this.indexWriter ? [this.storage,this.indexWriter.storage] : null;
    const result=begin.apply(this,args);
    if(raw)mark('expand-trees',{parts:[...raw,primitives]});
    return result;
  };
  road.finishPrefix=function(){
    if(!this.prefix)return finish.call(this);
    const suffix=this.uploadLayer,head=this.prefix.head;
    const clear=suffix.clearGeometry;
    suffix.clearGeometry=function(){
      mark('join-road',{parts:[this.storage,this.indexWriter?.storage,head.storage,head.indexWriter?.storage]});
      return clear.call(this);
    };
    return finish.call(this);
  };
  return ()=>{delete foliage.expand;delete foliage.beginUpload;delete road.finishPrefix;};
}

function measure(tree,id,enabled,rollback=false) {
  const {geometry,state,builder,scene,packing,storage,lifecycle}=tree;
  const points=[];
  const start=performance.now();
  let modelBytes=0, stage='',failed=false;
  function mark(name, mesh) {
    if(!mesh)stage=name;
    points.push({name,ms:performance.now()-start,...snapshot(geometry,mesh),modelBytes});
  }
  const unwatch=process.argv.includes('--overlap') && watchOverlap(geometry,mark);
  const gpu={
    voxelLight:true, hlod:true,
    Mesh:class {
      constructor(shape,material) {
        if(!shape.cellBuffer)return;
        mark(stage+'-pack',shape);
        const packed=packing.packStaticMesh(shape.vertices,shape.indices,material,shape.layers);
        this.bytes=(packed?.data??shape.vertices).byteLength+shape.indices.byteLength;
        modelBytes+=this.bytes;
        storage.releaseStaging(shape.vertices);
        storage.releaseStaging(shape.indices);
        if(rollback && !failed && material===6) {
          modelBytes-=this.bytes;
          failed=true;
          throw Error('test rollback');
        }
      }
      dispose(){ modelBytes-=this.bytes??0; this.bytes=0; }
    },
    bake(){},
    instanceMeshes(entries){return {meshes:entries.map(()=>({})),dispose(){}};},
  };
  const upload=map=>scene.uploadRidingScene(gpu,map,mark,enabled);
  const dispose=({world,cars})=>scene.disposeRidingScene(world,cars,new Map());
  mark('build');
  let result;
  if (rollback) {
    const old=state.getActiveCampus();
    const actors=geometry.trafficSources();
    const scenes=lifecycle.createWorldLifecycle({
      initial:null,upload,evictGeometry:()=>mark('evicted'),dispose:prior=>{ if(prior)dispose(prior); },
    });
    assert.throws(()=>scenes.travel(id,false,()=>{},true),/test rollback/);
    assert.equal(state.getActiveCampus(),old);
    assert.ok(scenes.drawable && failed && scenes.current);
    assert.equal(actors.length,geometry.trafficSources().length);
    geometry.trafficSources().forEach((actor,i)=>assert.equal(actor,actors[i]));
    result=scenes.current;
  } else {
    state.setActiveCampus(id);
    if(tree.stream && Object.hasOwn(tree.capacity,id)){
      let sent=0;
      const pages=tree.stream.createSolidPages({
        append(data){sent+=data.byteLength;},
        finish(indices){
          const bytes=sent+indices.byteLength;
          modelBytes+=bytes;
          return {dispose(){modelBytes-=bytes;}};
        },
        dispose(){},
      },(name,parts)=>mark(name,{parts}));
      try{
        builder.buildRidingScene(id,{upload:true,flushSolids:pages.flush});
        const work=scene.uploadRidingLayers(gpu,id,mark,false,pages);
        let step;
        do{step=work.next();}while(!step.done);
        result=step.value;
      } finally { pages.dispose(); }
    }else{
      builder.buildRidingScene(id,{upload:true});
      result=upload(id);
    }
  }
  mark('uploaded');
  const {radiance}=result.world;
  assert.equal(Boolean(radiance),enabled);
  const grid=radiance?.bytes??0, samples=radiance?.samples??0;
  dispose(result);
  mark('disposed');
  if(unwatch)unwatch();
  assert.equal(modelBytes,0);
  assert.equal(radiance?.bytes??0,0);
  return {id,revision:tree.registry.mapDefinition(id).mapRevision,enabled,grid,samples,points};
}
const rows=[];
const filter=process.argv.find(x=>x.startsWith('--maps='))?.slice(7).split(',');
for(const {id} of after.registry.mapDefinitions()) {
  if(filter && !filter.includes(id))continue;
  for(let visit=0;visit<5;visit++) {
    const order=visit%2?['after','before']:['before','after'];
    for(const side of order)rows.push({side,visit,...measure(side==='before'?before:after,id,!sameLight && side==='before')});
  }
}
if(filter)for(const id of filter)assert.ok(rows.some(r=>r.id===id),'Unknown map '+id);
const rollback=[];
for(const tree of [before,after]) {
  measure(tree,'tai-tam-tuk',!sameLight && tree===before);
  rollback.push(measure(tree,'bloomsbury',!sameLight && tree===before,true));
}
console.log(JSON.stringify({node:process.version,rows,rollback},null,2));
