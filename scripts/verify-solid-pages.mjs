// The physical indices change when pages share one vertex store. Compare
// every referenced GPU attribute in submission order, including far ranges.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import '../src/world/bundled-maps.js';
import {setActiveCampus} from '../src/core/state.js';
import {PreparedShape} from '../src/core/shape.js';
import {getRandom} from '../src/core/math.js';
import {mapDefinition} from '../src/data/maps.js';
import {solidPages} from '../src/data/map-assets.js';
import {buildRidingScene,buildRidingSteps} from '../src/world/scene-builder.js';
import {createWorldQuery} from '../src/world/query.js';
import {createSolidPages} from '../src/render/solid-pages.js';
import {uploadRidingLayers,disposeRidingScene} from '../src/render/scene-upload.js';
import {packStaticMesh,staticStride} from '../src/render/static-vertices.js';
import {releaseStaging} from '../src/render/mesh-resources.js';

function inspect(id,paged) {
  setActiveCampus(id);
  const payload=[],other=createHash('sha256');
  let elements,disposed=0;
  const owner={dispose(){disposed++;}};
  const pages=paged?createSolidPages({
    append(bytes){payload.push(Buffer.from(bytes));},
    finish(indices){elements=indices.slice();return owner;},
    dispose(){throw Error('Committed buffer released twice');},
  }):undefined;
  if(pages){
    const previous=getRandom(),steps=buildRidingSteps(id,{upload:true,flushSolids:pages.flush});
    let pauses=0;
    while(!steps.next().done){
      assert.equal(previous,getRandom(),'Lost the caller random stream');
      pauses++;
    }
    assert.ok(pauses>0);
  }else buildRidingScene(id,{upload:true});
  const gpu={
    hlod:true,voxelLight:false,bake(){},
    Mesh:class {
      constructor(shape,material) {
        if(!shape.cellBuffer)return;
        const {vertices,indices}=shape;
        const packed=packStaticMesh(vertices,indices,material,shape.layers);
        if(material===0){
          assert.ok(!paged && packed && packed.stride===staticStride);
          payload.push(Buffer.from(packed.data));
          elements=indices.slice();
        }else other.update(packed?.data??vertices).update(indices);
        releaseStaging(vertices);
        releaseStaging(indices);
      }
      dispose(){}
    },
    instanceMeshes(entries){
      for(const entry of entries)other.update(entry.instances);
      return {meshes:entries.map(()=>({})),dispose(){}};
    },
  };
  const work=uploadRidingLayers(gpu,id,undefined,false,pages);
  let step;
  do {step=work.next();}while(!step.done);
  const {world,cars}=step.value;
  pages?.dispose();
  const bytes=Buffer.concat(payload);
  if(paged)assert.ok(bytes.length<=solidPages.capacity[id]*staticStride,id+' exceeded VBO estimate');
  const hash=createHash('sha256');
  hash.update(world.walls);
  const block=Buffer.alloc(4096*staticStride);
  let cursor=0;
  function digest(mesh){
    hash.update(JSON.stringify([mesh.offset,mesh.count,mesh.bounds]));
    for(let j=mesh.offset/4;j<mesh.offset/4+mesh.count;j++){
      const start=elements[j]*staticStride;
      assert.ok(start+staticStride<=bytes.length);
      bytes.copy(block,cursor,start,start+staticStride);
      cursor+=staticStride;
      if(cursor===block.length){hash.update(block);cursor=0;}
    }
    hash.update(block.subarray(0,cursor));
    cursor=0;
  }
  for(const [mesh] of world.solid) {
    if(paged)assert.equal(mesh.owner,owner);
    digest(mesh);
    if(mesh.distantEntry)digest(mesh.distantEntry[0]);
  }
  const query=createWorldQuery(id);
  const {minX,minZ,maxX,maxZ}=mapDefinition(id).display.bounds;
  const heights=new Float64Array(65536);
  for(let j=0;j<256;j++)for(let i=0;i<256;i++){
    heights[j*256+i]=query.terrainMeshHeight(minX+(maxX-minX)*i/255,minZ+(maxZ-minZ)*j/255)??-Infinity;
  }
  other.update(heights);
  disposeRidingScene(world,cars,new Map());
  assert.equal(disposed,Number(paged));
  return {id,bytes:bytes.length,pages:payload.length,indexBytes:elements.byteLength,
    solid:hash.digest('hex'),other:other.digest('hex')};
}

// A surface estimate is only a hint. Check the common case and a prefix
// that grows beyond its view while the suffix is still live.
function road(capacity,deferred){
  const shape=new PreparedShape();
  shape.beginUpload(0,0,true,capacity);
  const triangle=x=>shape.triangle([x,0,0],[x,0,1],[x+1,0,0],'#559caa');
  const draw=()=>{for(let x=1;x<=7;x++)triangle(x);};
  triangle(0);
  if(deferred)shape.visualPrefix(draw);
  else draw();
  triangle(8);
  triangle(9);
  const result=[shape.vertices.slice(),shape.indices.slice()];
  shape.clearGeometry();
  return result;
}
for(const capacity of [1,30,1024])assert.deepEqual(road(capacity,true),road(capacity,false));
for(const id of Object.keys(solidPages.capacity)){
  const control=inspect(id,false);
  for(let visit=0;visit<2;visit++){
    const result=inspect(id,true);
    assert.ok(result.pages>1);
    for(const key of ['solid','other','indexBytes'])assert.equal(result[key],control[key],id+' '+key);
    console.log(JSON.stringify({visit,prior:control.bytes,...result}));
  }
}
