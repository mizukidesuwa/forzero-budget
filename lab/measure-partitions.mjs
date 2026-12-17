// @ts-check
// Build with the shipping light and foliage flags, then exercise one visual
// layer in isolation. Nothing is included in the client or a release manifest.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {openTestBrowser} from '../scripts/browser-runner.mjs';
import {partitionCache} from './partition-cache.js';

const dir=resolve('dist-v2/foliage-experiment');
await mkdir(dir,{recursive:true});
const outfile=resolve(dir,'scene.mjs');
await build({stdin:{resolveDir:process.cwd(),contents:`
  import './src/world/bundled-maps.js';
  export {setActiveCampus} from './src/core/state.js';
  export {along} from './src/world/geometry.js';
  export {mapDefinition} from './src/data/maps.js';
  export {canopyLod} from './src/data/lighting-field.js';
  export {buildRidingScene,courseByCampus} from './src/world/scene-builder.js';
  export {uploadRidingScene,disposeRidingScene} from './src/render/scene-upload.js';
  export {packStaticMesh} from './src/render/static-vertices.js';
  export {releaseStaging} from './src/render/mesh-resources.js';`},
  outfile,format:'esm',platform:'node',bundle:true,define:{'import.meta.forzeroSix':'true'}});
const game=await import(pathToFileURL(outfile).href);
/** @typedef {{offset:number,count:number,bounds:{low:number[],high:number[]}}} Range
 * @typedef {Range & {distantEntry?:[Range,unknown]}} MeshRange
 * @typedef {{vertices:Uint8Array,indices:Uint32Array,stride:number}} Packed
 * @typedef {{packed:Packed,ranges:{near:MeshRange,far?:Range}[],ms:number}} Prepared
 * @typedef {ReturnType<typeof bake>} Bake
 * @typedef {Bake['header']['cells'][number]} Tile
 * @typedef {{header:Bake['header'],offset:number,data:Buffer}} Loaded */
/** @param {Uint8Array} bytes */
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
/** @param {string} id @returns {Prepared} */
function prepare(id) {
  game.setActiveCampus(id);
  game.buildRidingScene(id,{upload:true});
  let start=0,ms=0;
  /** @type {{packed?:Packed}} */
  const output={};
  const gpu={
    hlod:true,voxelLight:false,bake(){},
    /** @param {unknown[]} entries */
    instanceMeshes(entries){return {meshes:entries.map(()=>({})),dispose(){}};},
    Mesh:class {
      /** @param {{cellBuffer?:boolean,vertices:Float32Array,indices:Uint32Array,layers?:number[]}} shape @param {number} material */
      constructor(shape,material){
        if(!shape.cellBuffer)return;
        const {vertices,indices}=shape;
        const data=game.packStaticMesh(vertices,indices,material,shape.layers);
        if(material===6) {
          assert.ok(data);
          output.packed={stride:data.stride,vertices:data.data,indices};
        } else {
          game.releaseStaging(vertices);
          game.releaseStaging(indices);
        }
      }
      dispose(){}
    },
  };
  const {world,cars}=game.uploadRidingScene(gpu,id,(/** @type {string} */ stage)=>{
    if(stage==='trees')start=performance.now();
    if(stage==='ground')ms=performance.now()-start;
  });
  const ranges=world.foliage.map((/** @type {[MeshRange,unknown]} */ [mesh])=>({near:mesh,far:mesh.distantEntry?.[0]}));
  game.disposeRidingScene(world,cars,new Map());
  assert.ok(output.packed && ms>0);
  return {ms,packed:output.packed,ranges};
}

// Store independent vertex and index views for each exact range. A cell with
// no approved proxy keeps its full geometry resident. Never create a new LOD.
/** @param {string} id @param {Prepared} source */
function bake(id,{packed:{vertices,indices,stride},ranges}){
  /** @type {Buffer[]} */
  const parts=[];
  let size=0;
  /** @param {Range} range */
  function piece({offset,count}){
    const map=new Map(),unique=[];
    const local=new Uint32Array(count);
    for(let i=0;i<count;i++){
      const index=indices[offset/4+i];
      if(!map.has(index)){map.set(index,map.size);unique.push(index);}
      local[i]=map.get(index);
    }
    const data=Buffer.alloc(unique.length*stride);
    for(const [i,index] of unique.entries())data.set(vertices.subarray(index*stride,(index+1)*stride),i*stride);
    const start=size;
    const elements=unique.length<=65535?new Uint16Array(local):local;
    const indexWidth=elements.BYTES_PER_ELEMENT;
    parts.push(data,Buffer.from(elements.buffer));
    size+=data.length+elements.byteLength;
    return {start,count,indexWidth,vertexBytes:data.length,bytes:size-start};
  }
  const cells=ranges.map(({near,far})=>{
    const base=piece(far??near),full=far?piece(near):null;
    return {bounds:near.bounds,base,full,detail:full?.bytes??0};
  });
  const header={version:2,id,revision:game.mapDefinition(id).mapRevision,material:6,stride,cells};
  const meta=Buffer.from(JSON.stringify(header)),prefix=Buffer.alloc(4+Math.ceil(meta.length/4)*4,32);
  prefix.writeUInt32LE(prefix.length);
  meta.copy(prefix,4);
  const bytes=Buffer.concat([prefix,...parts]);
  return {header,bytes,hash:sha(bytes)};
}

/** @template T
 * @param {string} id @param {Buffer|null} file @param {string} hash
 * @param {()=>T} generate Called if the lab artifact is absent, invalid or stale.
 * @returns {Loaded|T} */
function unpack(id,file,hash,generate){
  if(!file || file.length<4 || sha(file)!==hash)return generate();
  const offset=file.readUInt32LE();
  if(offset<4||offset>file.length||offset%4)return generate();
  let header;
  try {header=JSON.parse(file.toString('utf8',4,offset));} catch {return generate();}
  if(header?.id!==id||!Array.isArray(header.cells)||header.revision!==game.mapDefinition(id).mapRevision||header.version!==2||
      header.material!==6||![20,28].includes(header.stride))return generate();
  let cursor=0;
  for(const cell of header.cells){
    if(!cell?.base||cell.detail!==(cell.full?.bytes??0))return generate();
    for(const side of [cell.bounds?.low,cell.bounds?.high]){
      if(!Array.isArray(side)||side.length!==3||!side.every(Number.isFinite))return generate();
    }
    for(const part of [cell.base,cell.full]){
      if(!part)continue;
      if(part.start!==cursor||!Number.isSafeInteger(part.vertexBytes)||part.vertexBytes<=0||
          part.vertexBytes%header.stride||!Number.isSafeInteger(part.count)||part.count<=0||part.count%3||
          ![2,4].includes(part.indexWidth)||part.bytes!==part.vertexBytes+part.indexWidth*part.count)return generate();
      cursor+=part.bytes;
    }
  }
  if(offset+cursor!==file.length)return generate();
  return {header,offset,data:file.subarray(offset)};
}

/** @param {Loaded} loaded @param {Prepared} generated */
function verify({header:{cells,stride},data},{packed,ranges}){
  assert.equal(cells.length,ranges.length);
  const source=Buffer.from(packed.vertices.buffer,packed.vertices.byteOffset,packed.vertices.byteLength);
  for(const [i,{base,full,bounds}] of cells.entries()){
    const {near,far}=ranges[i];
    assert.deepEqual(bounds,near.bounds);
    /** @type {[Range|undefined,Tile['base']][]} */
    const pairs=[[near,full??base],[far,base]];
    for(const [mesh,part] of pairs){
      if(!mesh)continue;
      assert.equal(part.count,mesh.count);
      for(let j=0;j<part.count;j++){
        /** @type {number} */
        const a=packed.indices[mesh.offset/4+j]*stride;
        const b=part.start+data.readUIntLE(part.start+part.vertexBytes+j*part.indexWidth,part.indexWidth)*stride;
        assert.ok(b+stride<=part.start+part.vertexBytes);
        assert.equal(source.compare(data,b,b+stride,a,a+stride),0);
      }
    }
  }
}

// In an isolated local page, replay real WebGL2 allocations. This tests buffer
// lifetime only. There are no draws or simulated claims of visible frames.
/** @param {string} original @param {string} encoded @param {number} offset @param {Tile[]} cells
 * @param {import('./partition-cache.js').View[]} views @param {import('./partition-cache.js').Limits[]} limits
 * @param {number} split @param {typeof partitionCache} makeCache */
function exercise(original,encoded,offset,cells,views,limits,split,makeCache){
  const context=document.createElement('canvas').getContext('webgl2');
  if(!context)throw Error('WebGL2 required');
  const gl=context;
  /** @param {string} text */
  const decode=text=>'fromBase64' in Uint8Array && typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(text):Uint8Array.from(atob(text),c=>c.charCodeAt(0));
  const raw=decode(original);
  let live=0,peak=0;
  /** @param {Uint8Array} vertices @param {Uint8Array} indices */
  function upload(vertices,indices){
    const v=gl.createBuffer(),i=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,v);gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,i);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    const bytes=vertices.byteLength+indices.byteLength;
    live+=bytes;peak=Math.max(peak,live);
    return {v,i,bytes};
  }
  /** @param {ReturnType<typeof upload>} handle */
  function drop({v,i,bytes}){gl.deleteBuffer(v);gl.deleteBuffer(i);live-=bytes;}
  const start=performance.now(),originalHandle=upload(raw.subarray(0,split),raw.subarray(split));
  const originalMs=performance.now()-start,originalBytes=live;
  drop(originalHandle);
  const at=performance.now(),data=decode(encoded).subarray(offset),decoded=performance.now();
  /** @param {Tile['base']} tile */
  function load({start,vertexBytes,bytes}){
    return upload(data.subarray(start,start+vertexBytes),data.subarray(start+vertexBytes,start+bytes));
  }
  const coarse=cells.map(c=>load(c.base));
  const baseMs=performance.now()-decoded,baseBytes=live;
  const runs=[];
  for(const limit of limits){
    peak=live;
    const cache=makeCache(cells,limit,index=>{const tile=cells[index].full;if(!tile)throw Error('detail missing');return load(tile);},drop);
    const passes=[];
    for(let lap=0;lap<2;lap++){
      let maxUpload=0,miss=0,reuse=0,requested=0;
      for(const view of views){
        const row=cache.step(view);
        if(row.bytes>limit.resident||row.submitted>limit.perFrame)throw Error('partition budget');
        maxUpload=Math.max(maxUpload,row.submitted);
        if(row.missing)miss++;
        requested+=row.submitted;reuse+=row.reused;
      }
      passes.push({miss,reuse,maxUpload,requested,live});
      cache.clear();
      if(live!==baseBytes)throw Error('detail release');
    }
    runs.push({limit,peak,passes});
  }
  coarse.forEach(drop);
  return {originalMs,originalBytes,baseMs,baseBytes,decodeMs:decoded-at,live,runs,error:gl.getError()};
}

/** @param {string} id @param {Bake} baked @param {Loaded} loaded @param {Prepared} prepared */
async function replay(id,baked,loaded,prepared){
  const {vertices,indices,stride}=prepared.packed;
  const originalIndex=vertices.length/stride<=65535?new Uint16Array(indices):indices;
  const raw=Buffer.concat([vertices,Buffer.from(originalIndex.buffer,originalIndex.byteOffset,originalIndex.byteLength)]);
  const {path}=game.courseByCampus[id];
  const views=[];
  // A 30 m/s sweep at 60 Hz, then reverse and teleport half a course.
  const span=Math.min(path.length,320);
  for(const [from,to] of [[0,span],[span,0],[path.length/2,path.length/2+60]]){
    const direction=Math.sign(to-from);
    for(let n=0;n<Math.abs(to-from)*2;n++){
      const d=from+direction*n/2;
      views.push({point:game.along(path,d),ahead:game.along(path,d+direction*30)});
    }
  }
  const {cells}=loaded.header;
  const largest=Math.max(...cells.map(cell=>cell.detail));
  const limits=[1,4].flatMap(n=>[.25,.4].map(fraction=>({
    resident:Math.max(largest,Math.ceil(raw.length*fraction)),perFrame:largest*n,delay:30,range:game.canopyLod.enter,
  })));
  const args=[raw.toString('base64'),baked.bytes.toString('base64'),loaded.offset,cells,views,limits,vertices.byteLength];
  const file=resolve(dir,id+'.html');
  await writeFile(file,`<!doctype html><meta charset="utf-8"><script>
    try { window.report=(${exercise.toString()})(...${JSON.stringify(args)},${partitionCache.toString()}); }
    catch(e){ window.report={failure:e.stack}; }
  </script>`);
  const {rpc,close}=await openTestBrowser({hardwarePreferred:true});
  try{
    const {targetId}=await rpc('Target.createTarget',{url:pathToFileURL(file).href});
    const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
    for(let step=0;step<300;step++){
      const {result}=await rpc('Runtime.evaluate',{expression:'window.report',returnByValue:true},sessionId);
      if(result.value){
        /** @type {ReturnType<typeof exercise> & {failure?:string}} */
        const report=result.value;
        assert.ok(!report.failure,report.failure);
        assert.equal(report.error,0);
        assert.equal(report.live,0);
        for(const run of report.runs)assert.deepEqual(run.passes[0],run.passes[1]);
        return {steps:views.length,largest,...report};
      }
      await new Promise(done=>setTimeout(done,50));
    }
    throw Error('WebGL replay timeout');
  }finally{await close();}
}

const results=[];
for(const id of ['tai-tam-tuk','bloomsbury','yuehai']){
  const first=prepare(id),baked=bake(id,first);
  const file=resolve(dir,id+'.bin');
  await writeFile(file,baked.bytes);
  const repeat=prepare(id);
  const bytes=await readFile(file);
  const start=performance.now();
  const loaded=unpack(id,bytes,baked.hash,()=>prepare(id));
  const validateMs=performance.now()-start;
  assert.ok('data' in loaded);
  verify(loaded,first);
  verify(loaded,repeat);
  const bad=Buffer.from(bytes);
  bad[bad.length-1]^=1;
  assert.equal(unpack(id,bad,baked.hash,()=>null),null);
  assert.equal(unpack(id,null,baked.hash,()=>null),null);
  const malformed=Buffer.from(bytes);
  malformed[4]=0;
  assert.equal(unpack(id,malformed,sha(malformed),()=>null),null);
  for(const patch of [{version:1},{revision:''}]){
    const invalid=Buffer.from(bytes);
    const json=JSON.stringify({...baked.header,...patch});
    invalid.fill(32,4,loaded.offset);
    invalid.write(json,4);
    assert.equal(unpack(id,invalid,sha(invalid),()=>null),null);
  }
  const fallback=unpack(id,bad,baked.hash,()=>prepare(id));
  assert.ok('packed' in fallback);
  verify(loaded,fallback);
  const gpu=await replay(id,baked,loaded,first);
  const row={id,revision:baked.header.revision,hash:baked.hash,bytes:bytes.length,base64Bytes:Math.ceil(bytes.length/3)*4,
    firstMs:first.ms,repeatMs:repeat.ms,validateMs,cells:baked.header.cells.length,
    proxies:baked.header.cells.filter(c=>c.full).length,gpu};
  results.push(row);
  console.log(id,row.cells,row.proxies,row.bytes,gpu.originalBytes,gpu.baseBytes,gpu.runs.map(r=>r.peak));
  await writeFile(resolve(dir,'measurements.json'),JSON.stringify(results,null,2));
}
