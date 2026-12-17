import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { campusControls, compareCampusCodes, openCampusBuild } from './lib/campus-browser.mjs';
import * as game from '../src/test-exports.js';
import { road,water } from '../src/world/geometry.js';
import { indexSurfaceTriangles,sampleMeshSurface } from '../src/world/mesh-surface.js';
import { englishText } from '../src/data/english-text.js';
import { mapDefinition } from '../src/data/maps.js';
import { getCourseVariant, courseIsLoop } from '../src/race/course-variants.js';
import { stepRivals } from '../src/race/rivals.js';
import { driveFixedCourse } from './lib/drive-fixed-course.mjs';
import { rideStreetWaypoints } from './lib/verify-cycle-crossing.mjs';
import { campusLayout, itinerary } from '../src/world/maps/campuses/layout.js';
import { campusGateStations } from '../src/world/maps/campuses/checkpoints.js';
import { openTestBrowser } from './browser-runner.mjs';

import { searchSeedTrack } from '../src/world/seed-courses.js';
import { weeklySeed } from '../src/race/seed-code.js';
import { crossesRaceLine } from '../src/race/records.js';
import { routeRules } from '../src/data/routes.js';

const resolvers={makeSeedCourse:game.makeSeedCourse,networkFor:game.networkForCampus,makeNetworkCourse:game.makeNetworkCourse};
const targets=process.argv.includes('--whut')?['whut']:['gdut','zzu'];
const out=resolve(process.argv.find(arg=>arg.startsWith('--out='))?.slice(6)??'dist-v2/campus-evidence');
const results={};
const views={
  whut:[
    ['canteen',303,244,339,229],['zhiyuan',222,241,230,223,'first'],['classBreak',1162,167,1190,146],
    ['northLife',1405,-68,1437,-87],['eastLife',1711,-340,1730,-333],['shopLife',-67,1001,-34,1009,'third','night'],
    ['nanhu',558,273,577,174],['library',570,265,543,368],['dorm',274,263,228,250,'third','night'],
    ['north',1125,-77,1078,5],['northGate',1231,-122,1170,-87],['jianhu',1165,309,1182,111],['west',1469,-503,1487,-520],['westTrack',1440,-284,1389,-295],['northCourt',1111,2,1157,-14],['eastDoor',1665,-504,1748,-504],
    ['east',1777,-402,1817,-385],['eastApproach',1778,-461,1813,-391],['bole',665,276,682,283],['mall',-39,1048,-11,944,'third','night'],
    ['nanhuEntry',825,160,900,85],['nanhuNight',863,122,933,52,'third','night'],
    ['nanhuRain',889,96,800,185,'third','rain'],['westEntry',1266,-143.5,1392,-238],
    ['westRain',1310,-176.5,1392,-238,'third','rain'],['westNight',1326,-188.5,1232,-118,'third','night'],
  ],
  gdut:[
    ['groveEntry',445,393,465,390],['groveClimb',465,389,478,375,'first'],['groveCrest',488,374,511,365,'third','sunset'],
    ['groveReverse',520,369,496,367,'third','rain'],
    ['arcade',713,561,698,574,'first'],['courtDusk',698,580,713,569,'third','night'],
    ['arena',355,310,318,313,'first'],['westHall',282,203,244,202],['administration',679,590,654,569],['rear',753,554,753,573,'first'],
    ['lab',788,553,836,536],['dining',498,200,461,202],['parking',614,241,615,229],
    ['lakeWide',680,485,585,486,'third','sunset'],['deck',542,268,590,268,'second'],['garden',611,383,611,436],
    ['court',699,580,710,562,'first'],['under',753,588,753,558,'first'],['canopy',698,589,722,570,'third','sunset'],
    ['gate',680,684,694,644],['tunnel',553,242,553,294,'first'],['east',580,221,599,177],['west',171,181,275,181],
    ['sports',265,343,331,316],['teaching',680,346,581,366],['dusk',788,553,788,444,'second','sunset'],
    ['lake',680,526,618,497,'first','rain'],['outer',810,635,680,680],
    ['approach',697,599,746,573],['gongyi',753,617,753,573],['portico',733,589,753,572,'first'],
    ['return',788,589,753,573],['cube',668,438,611,436],['evening',753,612,753,573,'third','night'],
    ['wet',753,617,753,573,'third','rain'],['lowSun',753,617,753,573,'third','sunset'],['dark',753,617,753,573,'third','night'],
  ],
  zzu:[
    ['trailEntry',472,554,472,530],['falls',485,496,489,456,'first'],['cascade',498,501,488,462,'first'],['upperPool',481,446,488,457,'first'],
    ['ridge',486,441,515,431],['eastDescent',520,425,545,430,'third','sunset'],['pineClimb',447,445,469,434,'third','rain'],
    ['westStand',126,894,245,894,'first'],['eastStand',339,891,245,894,'third'],['liu',249,1318,249,1262],['ju',190,667,222,620],['lakeWide',350,820,458,880,'first','sunset'],
    ['bank',394,903,355,910],['north',510,74,509,99],['hillWest',432,535,487,450],
    ['southRoad',454,1701,397,1663],['towerApproach',609,1075,576,907,'third'],['medical',598,374,655,311],
    ['onHill',467,462,433,539,'first'],['dormitory',347,1455,344,1436],['eastFacade',773,911,676,911,'first','sunset'],
    ['clockEast',618,926,576,907,'third'],['pond',614,897,675,918,'first'],['fountain',464,1467,465,1391],
    ['gate',454,1690,454,1650],['admin',454,1642,465,1391],['bridge',349,967,424,975,'first'],
    ['hill',489,556,486,450],['arts',736,846,699,771],['science',730,983,733,1139],
    ['tech',568,1254,673,1311],['he',330,1123,330,1032],['song',282,360,281,444,'first','rain'],
    ['stadium',350,820,242,894,'third','sunset'],['east',886,926,842,923],['reverse',521,976,611,975,'second'],
    ['clock',601,1031,576,905,'first'],['yuanhe',611,930,540,899,'first'],['library',788,917,675,911],
    ['libraryWest',610,914,675,911],['core',609,878,477,895],['evening',601,1031,576,905,'third','night'],
    ['wet',601,1031,576,905,'first','rain'],['lowSun',601,1031,576,905,'first','sunset'],['dark',601,1031,576,905,'first','night'],
  ],
};
await mkdir(out,{recursive:true});

// A second, flat campus floor would double-cover the hill footprint.
// Integrate the XZ projection of every terrain face and independently
// compare rendered triangles with the original ride-height sampler.
function checkTerrain(id,query,bounds) {
  const {indices,vertices}=game.terrain;
  const {minX,maxX,minZ,maxZ}=bounds;
  let area=0;
  for(let i=0;i<indices.length;i+=3) {
    const a=indices[i]*11,b=indices[i+1]*11,c=indices[i+2]*11;
    const dx=vertices[b]-vertices[a],dz=vertices[b+2]-vertices[a+2];
    const ex=vertices[c]-vertices[a],ez=vertices[c+2]-vertices[a+2];
    const twice=dz*ex-dx*ez;
    assert.ok(twice>0,id+' inverted ground face');
    area+=twice*.5;
    for(const index of [a,b,c]) {
      assert.ok(vertices[index]>=minX && vertices[index]<=maxX &&
        vertices[index+2]>=minZ && vertices[index+2]<=maxZ);
    }
    const x=vertices[a]+(dx+ex)/3,z=vertices[a+2]+(dz+ez)/3;
    const y=(vertices[a+1]+vertices[b+1]+vertices[c+1])/3;
    assert.ok(Math.abs(y-query.rideElevation(x,z))<1e-7,id+' unequal terrain at '+[x,z]);
  }
  if(id==='whut') {
    const {tunnels}=campusLayout(game.getCampusProvider(id).getCampusPlan());
    assert.equal(tunnels.length,2);
    for(const {cut:[a,b,c]} of tunnels)area+=Math.hypot(a[0]-b[0],a[1]-b[1])*Math.hypot(b[0]-c[0],b[1]-c[1]);
  }
  assert.ok(Math.abs(area-(maxX-minX)*(maxZ-minZ))<.001,id+' ground overlap or gap');
}

// Check decorations after the same chunking and float conversion as WebGL.
// Fixed-course riding alone would miss a buried banner or braking ribbon.
function checkTrailMarkers(event,query) {
  const buffers=[],decals=[];
  game.courseDecor({Mesh:class{constructor(geometry,material,canvas) {
    if(canvas) decals.push(geometry);
    buffers.push(geometry);
  }}},event);
  assert.equal(decals.length,event.gates.length*2);
  let inspected=0;
  for(const {vertices:v} of buffers) for(let i=0;i<v.length;i+=11) {
    const gap=v[i+1]-query.rideElevation(v[i],v[i+2]);
    assert.ok(gap>=-1e-4 && gap<6.1,event.id+' decor clearance '+gap);
    inspected++;
  }
  for(const {vertices:v} of decals) {
    assert.equal(v.length,44);
    // The 53 cm sign is centred 5.31 metres over the surface.
    for(let i=0;i<v.length;i+=11) {
      const expected=5.31+(i<22?-.265:.265);
      assert.ok(Math.abs(v[i+1]-query.rideElevation(v[i],v[i+2])-expected)<1e-4,'Banner edge height');
    }
  }
  for(const {vertices:v,indices} of buffers.slice(-2)) {
    assert.ok(indices.length>0);
    for(let k=0;k<indices.length;k+=3) {
      const [a,b,c]=[indices[k]*11,indices[k+1]*11,indices[k+2]*11];
      const [x,y,z]=[0,1,2].map(i=>(v[a+i]+v[b+i]+v[c+i])/3);
      const gap=y-query.rideElevation(x,z);
      assert.ok(gap>game.ROAD_Y && gap<.1,event.id+' road guidance clearance '+gap);
    }
  }
  return inspected;
}

function checkGround(id) {
  game.setActiveCampus(id);
  game.buildRidingScene(id);
  const query=game.createWorldQuery(id);
  const provider=game.getCampusProvider(id);
  const {display,mapRevision}=mapDefinition(id);
  checkTerrain(id,query,display.bounds);
  const {roads,lots,nodes,routes,labels,trails}=provider.getCampusPlan();
  for(const value of [...lots,...roads].map(item=>item.name).concat(labels.map(([key])=>key),
    trails.flatMap(r=>[r.name,r.description,...r.gates.map(([,name])=>name)]),
    routes.flatMap(r=>[r.name,r.description,...r.stops.map(([,name])=>name)]),
    game.courierLandmarks(id).flatMap(site=>[site.name,site.district]))) {
    assert.ok(englishText[value] && !/[\u4e00-\u9fff]/.test(englishText[value]),value+' needs English text');
  }
  const [x,,z]=display.arrival;
  assert.ok(query.safeToRide(x,z,true) && query.surfaceAt(x,z,true));
  let samples=0;
  for(const [i,path] of provider.getReplayPaths().entries()) {
    for(let d=0;d<=path.length;d+=.8) {
      const frame=game.courseFrame(path,d);
      for (const offset of [-.92*path.width,-1.1,0,1.1,.92*path.width]) {
        const [x,,z]=game.offsetVertex(frame,offset,0);
        const deck=query.flyoverAt(x,z);
        if(roads[i].kind==='tunnel') {
          assert.ok(query.rideElevation(x,z)<=0 && query.rideElevation(x,z)>=-5.2);
          if(query.rideElevation(x,z)<-.001)assert.equal(query.terrainMeshHeight(x,z),null);
        } else if(id==='whut'&&deck!==null) assert.equal(query.trafficElevation(x,z,frame.f),0);
        else assert.equal(query.rideElevation(x,z),0,id+' raised pavement '+[x,z]);
        assert.ok(query.terrainMeshHeight(x,z)<game.ROAD_Y,id+' exposed terrain '+[x,z]);
        const info=()=>id+' '+roads[i].name+' '+[x,z]+' '+JSON.stringify(query.buildingAt(x,z));
        if(roads[i].kind==='deck') {
          assert.ok(deck!==null && !query.buildingAt(x,z,.38,deck),info());
          assert.equal(query.surfaceKindAt(x,z,true,true),'paved');
          if (deck<.3) assert.ok(query.safeToRide(x,z,true),info());
        } else if(!query.safeToRide(x,z,true) || !query.surfaceAt(x,z,true)) assert.fail(info());
        samples++;
      }
    }
  }
  const triangles=game.worldShapes.reduce((sum,mesh)=>sum+mesh.indices.length/3,0);
  // Geometry and hardware budgets are evaluated per map by map-assets-perf.
  assert.ok(Number.isSafeInteger(triangles) && triangles>0,id+' invalid geometry');
  const graph={mapRevision,triangles,roads:roads.length,junctions:Object.keys(nodes).length,lots:lots.length,samples};
  console.log(id,JSON.stringify(graph));
  const links=Object.fromEntries(Object.entries(nodes).map(([key,[x,z]])=>[key,{
    x,z,roads:roads.filter(r=>r.nodes.includes(key)).map(r=>r.name),
  }]));
  return {...graph,links,segments:roads,parcels:lots,runs:[]};
}

function checkTrail(id) {
  const query=game.createWorldQuery(id);
  const survey=game.getCampusProvider(id).getCampusPlan();
  assert.equal(survey.trails.length,1);
  const {path,id:courseId}=survey.trails[0];
  const event=game.coursesByCampus[id].find(e=>e.id===courseId);
  const expected=id==='whut'?{peak:7.8,gates:6}:id==='gdut'?{peak:7.6,gates:5}:{peak:15,gates:7};
  assert.equal(event.gates.length,expected.gates);
  const decorVertices=['forward','reverse'].map(direction=>checkTrailMarkers(getCourseVariant(event,{direction}),query));
  assert.ok(Math.abs(event.elevation.gain-expected.peak)<.25);
  assert.ok(Math.abs(event.elevation.loss-expected.peak)<.25);
  assert.equal(getCourseVariant(event,{direction:'reverse'}).elevation.gain,event.elevation.loss);
  const mesh=indexSurfaceTriangles(road,0,road.indices.length);
  let peak=0,up=0,down=0,samples=0;
  for(let d=0;d<=path.length;d+=.3) {
    const frame=game.courseFrame(path,d);
    const grade=query.riderGrade(frame.p,Math.atan2(frame.f[2],frame.f[0]));
    peak=Math.max(peak,query.rideElevation(frame.p[0],frame.p[2]));
    up=Math.max(up,grade); down=Math.min(down,grade);
    for(const offset of [-2.95,-1.5,0,1.5,2.95]) {
      const [x,,z]=game.offsetVertex(frame,offset,0);
      const y=query.rideElevation(x,z);
      const surface=sampleMeshSurface(mesh,x,z);
      assert.ok(query.safeToRide(x,z,true),courseId+' blocked '+[d,offset]);
      assert.ok(Math.abs(y-query.terrainMeshHeight(x,z))<1e-7);
      assert.ok(surface && surface.height>y && surface.height<=y+.05,courseId+' missing trail '+[d,offset]);
      if(d>=10 && d<=path.length-10) assert.equal(query.surfaceKindAt(x,z),'gravel');
      if(d===0 || path.length-d<.3) assert.equal(query.surfaceKindAt(x,z),'paved');
      samples++;
    }
  }
  assert.ok(peak>expected.peak-.2 && peak<expected.peak+.2);
  assert.ok(up>.07 && up<.17 && down<-.07 && down>-.17);
  const points=path.rows.filter((_,i)=>i%3===0).map(r=>r.p);
  if(points.at(-1)!==path.rows.at(-1).p) points.push(path.rows.at(-1).p);
  const free=[points,points.slice().reverse()].map(waypoints=>{
    const ride=rideStreetWaypoints(waypoints,query,event,courseId,150);
    assert.ok(ride.highest>peak-.1 && ride.finish<.08 && ride.meters>path.length-2);
    return ride;
  });
  const falls=survey.cascade;
  let waterSamples=0;
  if(id==='zzu') {
    const stream=indexSurfaceTriangles(water,0,water.indices.length);
    assert.ok(falls.length>=4 && falls[0].y>=14 && falls.at(-1).y===0);
    for(let i=1;i<falls.length;i++) {
      const a=falls[i-1],b=falls[i];
      assert.ok(b.z>a.z && b.y<=a.y);
      for(const u of [.1,.3,.5,.7,.9]) for(const side of [-.8,0,.8]) {
        const x=(a.x+side*a.half)*(1-u)+(b.x+side*b.half)*u,z=a.z*(1-u)+b.z*u;
        const surface=sampleMeshSurface(stream,x,z);
        assert.ok(query.waterHazardAt(x,z) && !query.safeToRide(x,z,true));
        assert.ok(surface && surface.height>query.terrainMeshHeight(x,z),'Buried stream '+[i,u,side]);
        waterSamples++;
      }
    }
    const trial=new game.TimeTrial(event,game.stockBike,'bike',null,query);
    const {x,half,z}=falls[1],start=x-half-.28;
    assert.ok(query.safeToRide(start,z,true));
    Object.assign(trial.rider,{position:[start,query.rideElevation(start,z)+game.ROAD_Y,z],heading:0,speed:6});
    for(let i=0;i<20 && !trial.freeHazardNotice;i++) trial.step({gas:true});
    assert.match(trial.freeHazardNotice?.text??'',/落水/);
    const [px,py,pz]=trial.rider.position;
    assert.ok(query.safeToRide(px,pz,true));
    assert.equal(query.surfaceKindAt(px,pz),'gravel');
    assert.ok(py>10 && Math.abs(py-query.rideElevation(px,pz)-game.ROAD_Y)<1e-6);
    assert.equal(survey.pavilions.length,2);
    for(const {center:[x,z]} of survey.pavilions) for(let i=0;i<6;i++) {
      const u=x+3.18*Math.cos(i*Math.PI/3),v=z+3.18*Math.sin(i*Math.PI/3);
      assert.ok(query.buildingAt(u,v) && Math.abs(query.rideElevation(x,z)-query.rideElevation(u,v))<.01);
    }
  }
  return {courseId,samples,peak,up,down,free,waterSamples,decorVertices,gain:event.elevation.gain,loss:event.elevation.loss};
}

function checkObstacles(id) {
  const query=game.createWorldQuery(id);
  const lots=game.getCampusProvider(id).getBuildings();
  const event=game.coursesByCampus[id][0];
  const gdut=id==='gdut';
  const probes=[
    ['gate',lots.find(b=>gdut ? b.name==='广东工业大学' && b.x>367 : b.name==='郑州大学'),1,0],
    ['lamp',lots.find(b=>b.w===.21 && b.height===3.55),0,1],
    ['shelter',lots.find(b=>b.w===6.4 && b.height===2.52),0,1],
    ['stairs',lots.find(b=>b.name==='图书馆' && b.height===(gdut?7.51:5.3)),0,1],
    ...gdut ? [
      ['pier',lots.find(b=>b.height===5.16),1,0],
      ['planter',lots.find(b=>b.height===.24),0,-1],
    ] : [
      ['rail',lots.find(b=>!b.name && b.height===1.13),0,1],
      ['arcade',lots.find(b=>!b.name && b.height===4.64),0,-1],
    ],
  ];
  return probes.map(([label,b,u,v])=>{
    assert.ok(b,id+' missing '+label);
    const dx=b.c*u+b.s*v,dz=-b.s*u+b.c*v;
    const radius=Math.abs(u)*b.w/2+Math.abs(v)*b.depth/2;
    const x=b.x+dx*(radius+3),z=b.z+dz*(radius+3);
    assert.ok(query.safeToRide(x,z,true),id+' approach '+label+' '+[x,z]);
    const rider=game.makeCyclist(event,game.stockBike,'bike',null,query);
    rider.position=[x,game.ROAD_Y+query.rideElevation(x,z),z];
    rider.heading=Math.atan2(-dz,-dx);
    const drive=controls=>{
      for(let i=0;i<360;i++) {
        game.moveCyclist(rider,controls,game.PHYSICS_STEP,true,null,null,[],query);
        assert.ok(query.safeToRide(rider.position[0],rider.position[2],true),id+' blocked '+label);
      }
      return (rider.position[0]-b.x)*dx+(rider.position[2]-b.z)*dz-radius;
    };
    const stopped=drive({gas:true}),reversed=drive({brake:true});
    assert.ok(stopped>=.38-1e-6 && stopped<.45 && reversed>stopped+1,id+' '+label+' '+[stopped,reversed]);
    return {label,start:[x,z],stopped,reversed};
  });
}

// Ride both road edges and cross the crown diagonally. Keep bridge entry and exit on land.
function checkRoadEdges(id) {
  const provider=game.getCampusProvider(id);
  const query=game.createWorldQuery(id);
  const rides=[];
  for (const [i,path] of provider.getReplayPaths().entries()) {
    const {name,kind}=provider.getCampusPlan().roads[i];
    if (kind!=='bridge' && !['知行大道','天健大道','广工通道'].includes(name)) continue;
    const count=Math.max(7,Math.ceil((path.length-4)/16));
    for(const side of [-1,1]) {
      const points=Array.from({length:count+1},(_,k)=>{
        const frame=game.courseFrame(path,2+k*(path.length-4)/count);
        return game.offsetVertex(frame,(Math.floor(4*k/(count+1))%2===0?side:-side)*path.width*.88,0);
      });
      if (side===-1) points.reverse();
      const result=rideStreetWaypoints(points,query,game.coursesByCampus[id][0],name,Math.ceil(path.length/3)+30);
      assert.ok(result.meters>path.length-6 && result.highest<.08);
      rides.push({name,side,...result});
    }
  }
  assert.equal(rides.length,id==='gdut'?4:10);
  return rides;
}

const tours={
  gdut:[
    'eastTwo eastDining dormSE dormSouth bridgeN bridgeS tunnelS westClass culture central bookN library arts southArts complex admin cs',
    'south plaza admin complex southArts arts library teach quad square library arts southArts complex admin plaza gateSide approach cs',
    'westCentre westOut westJoin sportsGate pondRd cricket oval stadium sportsN sportsGate westJoin westOut westCentre',
    'park eastJoin rampW rampE midGate metro',
    'eastEntry eastNorth east8 dormNW dormW eastCourt eastGreen eastDining dormSE dormSouth',
    'westClub westDining diningPath westPath westPond',
    'westL westM w10 w9 westCentre w4 w17 westDining',
    'gym gymEast gymCourt courtEast tennis trackE sportsE tunnelS',
    'approach cs csEast lab1 arch1 studio1 studio2 studio3 studio4 arch4 lab4 artsFront square quad northQuad',
  ],
  zzu:[
    'south southR fiveE tech sci pei towerE yu coreN core',
    'heFood heMid shops peach he jadeE lingE coreS core',
    'east eastGate seGate se science sci pei peiEast qimingS qiming east',
    'suiW suiE eastHedgeE eastHedgeW fields suiW',
    'lingW lingE jadeE he lingW',
    'north hospitalW northSports renW renE med hou hill ju songSouth songMid lodge',
    'northBath pineTwo northWest nw songFood activity juN juLane juFood',
    'pool canteen liuFood liuMid newBo heMid heN shopsN he',
    'garden mech mechCourt lab chem boEast science peiEast artsS artsN wen',
    'southWest qingji sport fiveW centre fiveE mech studios spring southEast',
    'coreS core yuanSW yuanS towerE yuanN yuanNW core coreN',
  ],
};

function checkWuhan() {
  const q=game.createWorldQuery('whut');
  const plan=game.getCampusProvider('whut').getCampusPlan();
  const {graph,tunnels}=campusLayout(plan);
  const seen=new Set(['dorm']);
  for(const node of seen)for(const {to} of graph.edges.get(node))seen.add(to);
  assert.equal(seen.size,Object.keys(plan.nodes).length);
  const rides=[];
  const event=game.coursesByCampus.whut.find(e=>e.id==='avenue');
  for(const t of tunnels) {
    const [x,z]=t.plan(t.length/2,0);
    assert.ok(q.flyoverAt(x,z)>0&&q.rideElevation(x,z)<-5);
    assert.ok(q.nearestSafeRoad(x,z,0).p[1]>0&&q.nearestSafeRoad(x,z,-5).p[1]<-5);
    assert.ok(!graph.edges.get('exit').some(edge=>edge.to==='xGate'));
    const upper=event.markers.find(m=>Math.hypot(m.p[0]-x,m.p[2]-z)<3);
    assert.ok(upper?.rise>5);
    const frame=game.courseFrame(event.path,upper.distance);
    const gate={...frame,half:3.4,rise:upper.rise};
    const at=(d,y)=>[frame.p[0]+frame.f[0]*d,y,frame.p[2]+frame.f[2]*d];
    assert.ok(crossesRaceLine(gate,at(-1,.041),at(1,.041),event,q)!==null);
    assert.equal(crossesRaceLine(gate,at(-1,-5.16),at(1,-5.16),event,q),null);
    // Force the regular race recovery mechanism at both heights.
    for(const course of [event,game.coursesByCampus.whut.find(c=>c.id===(t.half>4?'morning':'campus-link'))]) {
      const trial=new game.TimeTrial(course,game.stockBike,'bike',q);
      assert.notEqual(trial.start(),false);
      while(trial.phase==='count')trial.step();
      let d=0,best=Infinity;
      for(let m=0;m<course.length;m+=.25) {
        const [u,,v]=game.along(course.path,m);
        const gap=Math.hypot(u-x,v-z);
        if(gap<best){best=gap;d=m;}
      }
      assert.ok(best<3);
      trial.nextGate=course.gates.findIndex(g=>g.distance>d);
      assert.ok(trial.nextGate>0);
      trial.routeAnchor=d+3.1;
      trial.rejoin();
      const [u,y,v]=trial.rider.position;
      assert.ok(Math.hypot(u-x,v-z)<4 && (course===event?y>0:y<-5),course.id+' rejoin '+trial.rider.position);
      trial.freeRide();
    }
    const levels=[0,t.length/2,t.length].map(d=>{const [x,z]=t.plan(d,0);return [x,0,z];});
    for(const direction of [1,-1]){
      const lower=rideStreetWaypoints(direction>0?levels:levels.slice().reverse(),q,event,'tunnel',100);
      assert.ok(lower.lowest<-5.1&&lower.finish>0);
      const surface=rideStreetWaypoints([at(-28*direction,0),at(28*direction,0)],q,event,'avenue',35);
      assert.ok(surface.lowest>-.02&&surface.finish>0);
      rides.push({lower,surface});
    }
  }
  const tour=['dorm','nh','west','boW','bo','boE','ridge','east','circle','portal','mouth','exit','turn','plaza','bend',
    'jh','jhWest','jhN','ballN','inc','parkN','parking','gate1','trackE','rose','dining','pegW','horse','wut','westBus',
    'luo','eastDoor','eastPlaza','eastClass','teach4','eastBus','youth','eastGym'];
  itinerary(graph,tour);
  const points=tour.map(id=>{const [x,z]=plan.nodes[id];return [x,.041,z];});
  for(const path of [points,points.slice().reverse()]) {
    const ride=rideStreetWaypoints(path,q,event,'WHUT tour',1300,null,7.8);
    assert.ok(ride.meters>3000&&ride.lowest<-5);
    rides.push(ride);
  }
  return rides;
}

function checkTours(id) {
  const query=game.createWorldQuery(id);
  const survey=game.getCampusProvider(id).getCampusPlan();
  const {graph}=campusLayout(survey);
  const accessible=new Set(['south']);
  for(const node of accessible) for(const edge of graph.edges.get(node)) accessible.add(edge.to);
  assert.equal(accessible.size,Object.keys(survey.nodes).length);
  if(id==='gdut') {
    const [x]=survey.nodes.bridgeN, z=survey.nodes.rampE[1];
    assert.ok(query.flyoverAt(x,z)>5 && query.safeToRide(x,z,true));
    assert.ok(query.buildingAt(x+8.4,z,.3,0) && !query.buildingAt(x+8.4,z,.3,5.6));
    const upper=game.coursesByCampus[id].find(e=>e.id==='outer-ring');
    const gate=upper.gates.find(g=>g.rise>5);
    assert.ok(gate && Math.hypot(gate.p[0]-x,gate.p[2]-z)<.2);
    const side=(d,y)=>[gate.p[0]+gate.f[0]*d,y,gate.p[2]+gate.f[2]*d];
    const pass=(a,b,y)=>crossesRaceLine(gate,side(a,y),side(b,y),upper,query);
    assert.equal(pass(-1,1,gate.rise),.5);
    assert.equal(pass(-1,1,0),null);
    assert.equal(pass(1,-1,gate.rise),null);
    assert.throws(()=>itinerary(graph,['rampW','bridgeN']),/Missing campus link/);
  }
  const journeys=[];
  for (const [i,chain] of tours[id].entries()) for(const reverse of [false,true]) {
    const names=chain.split(' ');
    if (reverse) names.reverse();
    const length=itinerary(graph,names).reduce((sum,e)=>sum+e.span,0);
    const points=names.map(n=>[survey.nodes[n][0],0,survey.nodes[n][1]]);
    const ride=rideStreetWaypoints(points,query,game.coursesByCampus[id][0],names.join(' → '),length/3+35);
    assert.ok(ride.meters>length*.965);
    if (id==='gdut' && i===3) assert.ok(ride.highest>5.6 && ride.finish<.08);
    else assert.ok(ride.highest<.08);
    journeys.push({names,...ride});
    console.log(id,'tour',i+1,reverse?'return':'outbound',ride.meters.toFixed(1));
  }
  // Unmarked passages and open ground, outside the route builder graph.
  const passages=id==='gdut' ? [[753,589,553],[645,385,355],[698,580,549]] :
    [[467,535,407],[449,513,396],[501,508,404]];
  for(const [u,from,to] of passages) for(const reverse of [false,true]){
    const ends=reverse?[to,from]:[from,to];
    const points=ends.map(v=>{
      const [x,z]=survey.point(u,v);
      return [x,query.rideElevation(x,z)+game.ROAD_Y,z];
    });
    const ride=rideStreetWaypoints(points,query,game.coursesByCampus[id][0],'ground '+id+' '+u,150);
    assert.ok(ride.meters>=Math.abs(from-to)*survey.scale-1);
    if(id==='zzu')assert.ok(ride.highest>8);
    else assert.ok(ride.highest<.08);
    journeys.push({offNetwork:true,u,ends,...ride});
  }
  return journeys;
}

// Ride a chord that misses the old gate, touches grass and rejoins the exit.
// The same junction must work in both directions and in a workshop race.
function checkCornerCuts(id) {
  const survey=game.getCampusProvider(id).getCampusPlan();
  const query=game.createWorldQuery(id);
  const cuts={
    whut:[['morning','east',28],['campus-link','ballN',26]],
    gdut:[['dorm-express','eastTwo',24]],
    zzu:[['meihu','lingW',24]],
  };
  for(const [course,node,reach] of cuts[id]) {
    const route=survey.routes.find(r=>r.id===course);
    const fixed=game.coursesByCampus[id].find(c=>c.id===course);
    const draft=game.buildCustomNetworkRoute(id,route.nodes);
    const workshop=game.resolveRouteRef(draft.code,resolvers).event;
    for(const base of [fixed,workshop]) {
      const index=base===fixed?route.stops.findIndex(([at])=>at===node):route.nodes.indexOf(node);
      const junction=game.pointDistance(base.path,survey.nodes[node]);
      for(const direction of ['forward','reverse']) {
        const event=getCourseVariant(base,{direction}),reverse=direction==='reverse';
        const d=reverse?event.length-junction:junction;
        // A workshop gate follows a bend, independent of how many survey nodes preceded it.
        const gate=base===fixed?event.gates.at(reverse?-1-index:index):event.gates.find(g=>g.distance>=d);
        assert.ok(gate && gate.index<event.gates.length-1);
        const old={...game.courseFrame(event.path,d),half:gate.half,rise:0};
        assert.ok(gate.distance>d+18,course+' '+direction+' needs room to rejoin');
        const from=game.along(event.path,d-reach),to=game.along(event.path,d+reach);
        const trial=new game.TimeTrial(event,game.stockBike,'bike',query);
        assert.notEqual(trial.start(),false);
        while(trial.phase==='count') trial.step();
        trial.nextGate=gate.index;
        trial.routeAnchor=d-reach;
        Object.assign(trial.rider,{position:from,heading:Math.atan2(to[2]-from[2],to[0]-from[0]),speed:10});
        let grass=0;
        for(let tick=0;tick<8/game.PHYSICS_STEP && trial.nextGate===gate.index;tick++) {
          const previous=trial.rider.position.slice();
          trial.step({gas:true});
          const [x,,z]=trial.rider.position;
          if(query.surfaceKindAt(x,z)==='grass') grass++;
          assert.equal(crossesRaceLine(old,previous,trial.rider.position,event,query),null);
        }
        assert.ok(grass>0,course+' should cross grass');
        assert.equal(trial.nextGate,gate.index+1);
        assert.equal(trial.lastRejoin,-Infinity);
        trial.freeRide();
      }
    }
  }
  // The first bend is only 12 degrees and the next gate is 14 m away.
  const path=game.travelTable([[0,0,0],[40,0,0],[54,0,3],[68,0,6],[120,0,17.14]]);
  const anchors=path.rows.map(r=>r.distance);
  const {forward,reverse}=campusGateStations(path,anchors);
  assert.ok(forward[1]>anchors[1] && forward[1] <= (anchors[1]+anchors[2])/2);
  assert.ok(reverse[1]>path.length-anchors[1]);
  for(const i of [0,2,3,4]) {
    assert.equal(forward[i],anchors[i]);
    assert.equal(reverse[i],path.length-anchors[i]);
  }
}

function timed(id,event,vehicle='bike',opponents=0,difficulty='standard') {
  const ref=game.routeRefForCourse(event,event.variant);
  const roundTrip=game.resolveRouteRef(ref.code,resolvers);
  assert.deepEqual(roundTrip?.route.variant,ref.route.variant);
  assert.equal(roundTrip?.mapRevision,mapDefinition(id).mapRevision);
  assert.equal(roundTrip?.layout,ref.route.layout);
  const trial=new game.TimeTrial(event,game.stockBike,vehicle,game.createWorldQuery(id));
  if (opponents) Object.assign(trial,{raceMode:'team',aiCount:opponents,aiDifficulty:difficulty});
  assert.notEqual(trial.start(),false);
  const run=driveFixedCourse(trial,game,{limitSeconds:Math.ceil(event.length/5)+40});
  assert.equal(trial.rivals.length,opponents);
  if(opponents) {
    trial.rider.position=mapDefinition(id).display.arrival.slice();
    for(let i=0;i<75/game.PHYSICS_STEP && trial.rivals.some(actor=>actor.finished===null);i++) {
      trial.trafficElapsed+=game.PHYSICS_STEP;
      stepRivals(trial,game.PHYSICS_STEP);
      trial.elapsed+=game.PHYSICS_STEP*1000;
    }
  }
  const rivals=trial.rivals.map(actor=>({name:actor.name,timeMs:actor.finished,gates:actor.splits.length}));
  const result={vehicle,opponents,difficulty,rivals,code:ref.code,layout:roundTrip.layout,length:event.length,phase:trial.phase,
    passed:trial.nextGate,gates:event.gates.length,missed:event.gates.length-trial.nextGate,rescues:Number.isFinite(trial.lastRejoin)?1:0,timeMs:run?.time};
  console.log(JSON.stringify(result));
  assert.equal(trial.phase,'done',JSON.stringify(trial.rider.position));
  assert.equal(trial.nextGate,event.gates.length);
  assert.equal(run.splits.length,event.gates.length);
  assert.equal(run.splits.at(-1),run.time);
  assert.equal(trial.lastRejoin,-Infinity,'No recovery on '+ref.code);
  for (const rival of rivals) {
    assert.ok(Number.isFinite(rival.timeMs),rival.name+' did not finish '+ref.code);
    assert.equal(rival.gates,result.gates);
  }
  return result;
}

function checkGenerated(id) {
  game.setActiveCampus(id);
  game.buildRidingScene(id);
  const network=game.networkForCampus(id);
  const survey=game.getCampusProvider(id).getCampusPlan();
  const other=targets.find(key=>key!==id)??'gdut';
  const runs=[],seeds=[];
  const open=game.coursesByCampus[id][0];
  assert.equal(game.routeRefForCourse(open,{laps:2}),null);
  assert.equal(game.resolveRouteRef(game.routeRefForCourse(open).code.replace(/1$/,'2')),null);
  function rejects(reference) {
    const {code,route}=reference;
    assert.equal(game.resolveRouteRef({...route,layout:'ffffffff'},resolvers),null);
    assert.equal(game.resolveRouteRef({...route,mapRevision:id+'-0'},resolvers),null);
    assert.equal(game.resolveRouteRef({...route,campus:other},resolvers),null);
    assert.equal(game.resolveRouteRef(code.replace('R1.','R9.'),resolvers),null);
    assert.equal(game.resolveRouteRef(code.padEnd(routeRules.maxCodeLength+1,'0'),resolvers),null);
  }
  rejects(game.routeRefForCourse(open));
  for(const {nodes} of survey.routes) {
    const draft=game.buildCustomNetworkRoute(id,nodes,network);
    assert.ok(draft.valid,draft.error);
    const resolved=game.resolveRouteRef(draft.code,resolvers);
    rejects(resolved);
    const {route,event}=resolved;
    assert.equal(route.edges.length,nodes.length-1);
    const broken=[route.edges[0],...route.edges.slice(2)];
    for(const patch of [{networkRevision:id+'-network-v0'},{edges:broken},
      {edges:Array(routeRules.maxEdges+1).fill(route.edges[0])},{edges:[{id:'missing',direction:1},...route.edges]}]) {
      assert.equal(game.resolveRouteRef({...route,layout:null,...patch},resolvers),null);
    }
    if(courseIsLoop(event)){
      const repeats=Math.ceil(network.maximum/event.length)+1;
      const long=game.buildCustomNetworkRoute(id,[nodes[0],...Array(repeats).fill(nodes.slice(1)).flat()],network);
      assert.equal(long.valid,false);
    }
    for(const direction of ['forward','reverse'])runs.push(timed(id,getCourseVariant(event,{direction})));
  }
  if(id==='gdut'){
    const nodes=['midGate','rampE','rampW','bridgeN','bridgeS','tunnelS','westClass'];
    const {code}=game.buildCustomNetworkRoute(id,nodes,network);
    const {event}=game.resolveRouteRef(code,resolvers);
    const [x]=survey.nodes.bridgeN,z=survey.nodes.rampW[1];
    for(const direction of ['forward','reverse']) {
      const mixed=getCourseVariant(event,{direction});
      const crossing=mixed.markers.filter(m=>Math.hypot(m.p[0]-x,m.p[2]-z)<5);
      assert.ok(crossing.some(m=>m.rise===0) && crossing.some(m=>m.rise>5));
      const buffers=[];
      game.courseDecor({Mesh:class{constructor(geometry){buffers.push(geometry);}}},mixed);
      for(const {vertices} of buffers.slice(-2)){
        const heights=[];
        for(let i=0;i<vertices.length;i+=11) {
          if(Math.hypot(vertices[i]-x,vertices[i+2]-z)<5)heights.push(vertices[i+1]);
        }
        assert.ok(heights.some(y=>y>5.6) && heights.some(y=>y<.1),'Paint must remain visible on both levels');
      }
      runs.push(timed(id,mixed,'bike',3));
    }
  }
  const monday=weeklySeed(id,new Date(2026,10,29));
  assert.equal(monday,game.readSeedCode('W20261123',id));
  assert.equal(game.readSeedCode(monday,other),null);
  assert.equal(game.makeSeedCourse(monday,other),null);
  assert.equal(searchSeedTrack({...network,minimum:network.maximum+1,edges:new Map([...network.edges.keys()].map(k=>[k,[]]))},game.randomSource(3),id),null);
  for(const token of ['326','72',monday]) {
    const event=game.makeSeedCourse(game.readSeedCode(token,id),id);
    const ref=game.routeRefForCourse(event);
    rejects(ref);
    game.setActiveCampus(other);
    game.buildRidingScene(other);
    assert.equal(game.makeSeedCourse(event.seed,id),null);
    game.setActiveCampus(id);
    game.buildRidingScene(id);
    const rebuilt=game.resolveRouteRef(ref.code,resolvers);
    assert.deepEqual(rebuilt.event.environment,event.environment);
    assert.equal(rebuilt.layout,ref.route.layout);
    if(token===monday) assert.equal(event.environment.seed,monday);
    seeds.push({...timed(id,rebuilt.event),environment:event.environment});
  }
  assert.equal(new Set(seeds.map(s=>s.layout)).size,3);
  return {runs,seeds};
}

if (process.argv.includes('--activities')) {
  const { campusActivities,commuteChecks }=await import('./lib/campus-activities.mjs');
  commuteChecks();
  for(const id of targets) results[id]=campusActivities(id);
  await writeFile(resolve(out,'activities.json'),JSON.stringify(results,null,2));
} else if (process.argv.includes('--generated')) {
  for(const id of targets) results[id]=checkGenerated(id);
  await writeFile(resolve(out,'generated.json'),JSON.stringify(results,null,2));
} else if (process.argv.includes('--opponents')) {
  for(const id of targets) {
    game.setActiveCampus(id);
    game.buildRidingScene(id);
    const courses=game.coursesByCampus[id];
    results[id]=[];
    for(const base of courses) for(const direction of ['forward','reverse']) {
      const event=getCourseVariant(base,{direction});
      results[id].push(timed(id,event,'bike',3));
    }
    for (const vehicle of ['bike','ebike','chair','trail']) results[id].push(timed(id,courses[0],vehicle));
    for(const direction of ['forward','reverse']) for(const vehicle of ['bike','ebike','chair','trail'])
      results[id].push(timed(id,getCourseVariant(courses.at(-1),{direction}),vehicle));
    results[id].push(timed(id,courses[1],'bike',1,'strong'),timed(id,courses[0],'bike',2,'elite'));
  }
  await writeFile(resolve(out,'opponents.json'),JSON.stringify(results,null,2));
} else if(!process.argv.includes('--browser')) {
  for(const id of targets) {
    results[id]=checkGround(id);
    checkCornerCuts(id);
    results[id].trail=checkTrail(id);
    if(id==='whut') results[id].tours=checkWuhan();
    else {
      results[id].contacts=checkObstacles(id);
      results[id].edges=checkRoadEdges(id);
      results[id].tours=checkTours(id);
    }
    for (const base of game.coursesByCampus[id]) {
      for(const direction of ['forward','reverse']) {
        for(const laps of courseIsLoop(base)?[1,2,3]:[1]) {
          results[id].runs.push(timed(id,getCourseVariant(base,{direction,laps})));
        }
      }
    }
  }
  await writeFile(resolve(out,'rides.json'),JSON.stringify(results,null,2));
} else {
  const platform=process.argv.find(arg=>arg.startsWith('--platform='))?.slice(11)??'desktop';
  const root=resolve(process.argv.find(arg=>arg.startsWith('--build='))?.slice(8)??process.env.FORZERO_BUILD_DIR??'dist-v2');
  const {rpc,close}=await openTestBrowser({timeoutMs:60000});
  const build=await openCampusBuild(platform,root);
  try {
    const {targetId}=await rpc('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await rpc('Target.attachToTarget',{targetId,flatten:true});
    const call=(method,params={})=>rpc(method,params,sessionId);
    async function evaluate(expression) {
      const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(exceptionDetails) throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
      return result.value;
    }
    async function wait(test) {
      const deadline=Date.now()+45000;
      while(!await evaluate(test)) {
        if(Date.now()>deadline) assert.fail(test+' '+JSON.stringify(await evaluate('window.issues')));
        await delay(80);
      }
    }
    await call('Page.enable');
    const mobile=platform==='mobile';
    const wide=process.argv.includes('--views')&&!mobile;
    await call('Emulation.setDeviceMetricsOverride',{width:mobile?844:wide?1600:1280,height:mobile?390:wide?1020:720,deviceScaleFactor:1,mobile});
    if(mobile)await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    const controls=campusControls({call,evaluate,wait,out,platform});
    await call('Page.addScriptToEvaluateOnNewDocument',{source:`
      window.issues=[];
      addEventListener('error',e=>issues.push(e.message));
      addEventListener('unhandledrejection',e=>issues.push(String(e.reason)));
    `});
    await call('Page.navigate',{url:build.url});
    await wait('globalThis.__FORZERO__?.ready');
    await evaluate('window.f=__FORZERO__; window.ui=f.ui; void 0');
    assert.equal(await evaluate('f.activeCampus'),'tai-tam-tuk');
    for(const id of [...targets,'shunde',...targets]) {
      const rollback=process.argv.includes('--exchange')&&id!=='shunde'&&!results[id]?await controls.failArrival(id):null;
      await evaluate(`ui.exitActivity.click(); f.arriveAtStation(); ui.travel.click();
        if(!ui.travelDialog.open) ui.travel.click();
        ui.travelChoices.querySelector('[data-destination="${id}"]').click()`);
      await wait(`f.activeCampus==='${id}'&&!f.pendingCampus`);
      const map=mapDefinition(id);
      const arrival=await evaluate(`[ui.campusName.textContent,f.race.event.campus,f.race.event.mapRevision,
        f.race.event.id,f.createWorldQuery().safeToRide(f.race.rider.position[0],f.race.rider.position[2],true)]`);
      console.log('Travel',arrival);
      assert.deepEqual(arrival,[id==='shunde'?'顺峰山公园':map.display.name.replace(' · ',''),id,map.mapRevision,map.fixedCourses[0],true]);
      if(id==='shunde') continue;
      if(results[id]) {
        if(process.argv.includes('--views') || process.argv.includes('--transfer')) continue;
        const trail=game.coursesByCampus[id].at(-1);
        const trailCode=game.routeRefForCourse(trail).code;
        await evaluate(`ui.exitActivity.click(); f.race.freeRide();
          document.getElementById('menuButton').click();document.getElementById('raceCenter').click();ui.routeCodeButton.click();
          ui.seedInput.value='${trailCode}';ui.seedForm.requestSubmit();f.updateHud();void 0`);
        await wait(`f.race.event.id==='${trail.id}' && ui.coursePicker.value==='${trail.id}'`);
        assert.ok((await evaluate("document.getElementById('rcConditions').textContent")).includes(trail.elevation.gain.toFixed(1)));
        await controls.startTrial();
        const run=await evaluate(`(()=>{
          const trial=f.race,run=(${driveFixedCourse.toString()})(trial,f,{limitSeconds:140});
          return {phase:trial.phase,gates:trial.nextGate,time:run?.time,rejoined:Number.isFinite(trial.lastRejoin)};
        })()`);
        assert.equal(run.phase,'done');
        assert.equal(run.gates,trail.gates.length);
        assert.equal(run.rejoined,false);
        await delay(350);
        const trailScore=await controls.review(id,'trail-');
        assert.notEqual(trailScore.key,results[id].score.key);
        assert.equal(trailScore.score,run.time);
        const duel=process.argv.includes('--exchange')?await controls.exchange(id,trailScore,trail):undefined;
        results[id].trail={trailCode,run,trailScore,duel};
        console.log(trailCode,run);
        continue;
      }
      if(process.argv.includes('--transfer')) {
        assert.equal(platform,'desktop');
        game.setActiveCampus(id);
        game.buildRidingScene(id);
        const loop=game.coursesByCampus[id].find(courseIsLoop);
        const seeded=game.makeSeedCourse(game.readSeedCode('326',id),id);
        const stops=game.getCampusProvider(id).getCampusPlan().routes[0].nodes;
        const draft=game.buildCustomNetworkRoute(id,stops,game.networkForCampus(id));
        const custom=game.resolveRouteRef(draft.code,resolvers).event;
        const refs=[loop,seeded,custom].map((event,i)=>game.routeRefForCourse(event,{direction:'reverse',laps:i?1:2}));
        results[id]=await compareCampusCodes(rpc,root,id,refs,evaluate);
        console.log(id,results[id].transferred);
        continue;
      }
      if(process.argv.includes('--views')) {
        const s=game.getCampusProvider(id).getCampusPlan();
        const pictures=[];
        await evaluate('f.race.freeRide(); f.stage.focus(); void 0');
        game.setActiveCampus(id);
        game.buildRidingScene(id);
        const seed=await evaluate(`(async()=>{
          f.preferences.traffic='rush';
          f.race.freeTraffic=null;
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
          return f.race.freeTraffic.seed;
        })()`);
        assert.match(seed,/^dc1-/);
        const traffic=game.makeTrafficFormation(game.trafficSources(),'rush',seed);
        for(const kind of ['shared','shuttle','ebike']) {
          const subject=traffic.find(actor=>actor.kind===kind && game.trafficPosition(actor,0)?.opacity===1);
          const {frame,point}=game.trafficPosition(subject,0);
          const heading=Math.atan2(frame.f[2]*subject.direction,frame.f[0]*subject.direction);
          const [x,,z]=point;
          const shot=await evaluate(`(async()=>{
            const {race,canvas}=f,q=f.createWorldQuery(),heading=${heading};
            Object.assign(f.preferences,{cameraView:'first',cameraMotion:false,collision:false,traffic:'rush',weather:'day'});
            const x=${x}-Math.cos(heading)*7,z=${z}-Math.sin(heading)*7;
            Object.assign(race.rider,{position:[x,q.rideElevation(x,z)+.043,z],heading,speed:0});
            race.moved=true;race.previousRiderPose=null;f.cameraRevision++;race.freeClock=0;
            for(let i=0;i<8;i++)await new Promise(requestAnimationFrame);
            return {mode:race.freeTraffic.mode,count:race.freeTraffic.vehicles.length,
              glError:canvas.getContext('webgl2').getError(),png:canvas.toDataURL().split(',')[1]};
          })()`);
          assert.equal(shot.glError,0);
          assert.equal(shot.mode,'rush');
          assert.equal(shot.count,traffic.length);
          const file=id+'-'+kind+'.png';
          await writeFile(resolve(out,file),Buffer.from(shot.png,'base64'));
          pictures.push({file,kind,heading,x,z});
        }
        await evaluate("f.preferences.traffic='sparse'");
        for(const [label,u,v,a,b,camera='third',weather='day'] of views[id]) {
          const [x,z]=s.point(u,v),heading=Math.atan2(b-v,a-u);
          const shot=await evaluate(`(async()=>{
            const {race,canvas}=f;
            Object.assign(f.preferences,{cameraView:'${camera}',sound:false,weather:'${weather}',cameraMotion:false});
            f.setActiveWeather('${weather}');
            const q=f.createWorldQuery(),x=${x},z=${z},deck=q.flyoverAt(x,z);
            if('${label}'==='deck' && !(deck>5))throw Error('Upper viewpoint off deck');
            if(!q.safeToRide(x,z,true))throw Error('Obstructed viewpoint ${id}/${label}');
            Object.assign(race.rider,{position:[x,'${label}'==='deck'?deck+.01:q.rideElevation(x,z)+.043,z],heading:${heading},speed:0});
            race.moved=true;race.previousRiderPose=null;f.cameraRevision++;
            for(let i=0;i<9;i++)await new Promise(requestAnimationFrame);
            const gl=canvas.getContext('webgl2');
            return {position:race.rider.position,heading:race.rider.heading,camera:f.preferences.cameraView,
              weather:f.preferences.weather,glError:gl.getError(),size:[canvas.width,canvas.height],png:canvas.toDataURL().split(',')[1]};
          })()`);
          assert.equal(shot.glError,0);
          const {png,...details}=shot;
          const file=id+'-'+label+'.png';
          await writeFile(resolve(out,file),Buffer.from(png,'base64'));
          console.log(file,details.size,png.length);
          pictures.push({file,...details});
        }
        await evaluate("f.preferences.weather='day';f.setActiveWeather('day'); f.arriveAtStation()");
        results[id]={arrival,pictures};
        continue;
      }
      const code=game.routeRefForCourse(game.coursesByCampus[id][0]).code;
      const controlsReport=await controls.explore(id,map,code);
      await evaluate("document.getElementById('menuButton').click();document.getElementById('rcNav-explore').click();document.getElementById('rcMap').click()");
      assert.equal(await evaluate('ui.mapTitle.textContent'),map.labels.title);
      await evaluate("ui.mapReturn.click();document.getElementById('menuButton').click();document.getElementById('raceCenter').click();ui.routeCodeButton.click()");
      assert.equal(await evaluate('ui.currentRouteCode.value'),code);
      await evaluate(`ui.seedInput.value='${code}';ui.seedForm.requestSubmit()`);
      assert.equal(await evaluate('!ui.seedDialog.open && ui.coursePicker.value'),map.fixedCourses[0]);
      await controls.startTrial();
      await wait("f.race.phase==='race'");
      const finish=await evaluate(`(()=>{
        const trial=f.race;
        const run=(${driveFixedCourse.toString()})(trial,f,{limitSeconds:450});
        return {phase:trial.phase,gates:trial.nextGate,total:trial.event.gates.length,time:run?.time,splits:run?.splits};
      })()`);
      console.log(id,code,finish);
      assert.equal(finish.phase,'done');
      assert.equal(finish.gates,finish.total);
      assert.equal(finish.time,finish.splits.at(-1));
      await delay(350);
      const score=await controls.review(id);
      const exchange=process.argv.includes('--exchange')?await controls.exchange(id,score):undefined;
      results[id]={arrival,code,finish,controlsReport,score,exchange,rollback};
    }
    if(!process.argv.includes('--views') && !process.argv.includes('--transfer')){
      const restored=await evaluate(`(async()=>{
        const data=await f.buildSaveSnapshot();
        await f.applySaveSnapshot(data);
        const next=await f.buildSaveSnapshot();
        return ${JSON.stringify(targets.flatMap(id=>[results[id].score.key,results[id].trail.trailScore.key]))}.map(key=>JSON.parse(next.storage[key]).time);
      })()`);
      assert.deepEqual(restored,targets.flatMap(id=>[results[id].finish.time,results[id].trail.run.time]));
    }
    assert.deepEqual(await evaluate('issues'),[]);
    await writeFile(resolve(out,process.argv.includes('--transfer')?'transfer.json':process.argv.includes('--views')?'views.json':'browser-'+platform+'.json'),JSON.stringify(results,null,2));
  } finally { build.close();await close(); }
}
