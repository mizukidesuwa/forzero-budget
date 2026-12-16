// @ts-check
import { campusId, revision } from '../../data/bloomsbury.js';
import { stations } from '../../data/bloomsbury-stations.js';
import { quadContains } from '../../data/bloomsbury-wilkins.js';
import { registerCampus } from '../registry.js';
import { makeLayout, makeRides } from './bloomsbury-layout.js';
import { prepareLondonLine } from './bloomsbury-line.js';
import { createBloomsburyRoutes } from './bloomsbury-network.js';
import { buildLondon } from './bloomsbury-scene.js';
import { elevation } from './bloomsbury-terrain.js';
import { buildLondonTraffic } from './bloomsbury-traffic.js';

const layout=makeLayout();
const routes=createBloomsburyRoutes(layout);
registerCampus(campusId,{
  travelStops:stations,pitchRemoteRiders:true,
  prepareRivalLine:prepareLondonLine.bind(null,layout.paved),
  ...routes,
  /** @param {unknown} _frame @param {boolean} _city @param {number} width @param {number} [min] */
  timingSpan:(_frame,_city,width,min=0)=>({half:Math.max(min,Math.min(4.1,width-.1))}),
  visualSolids:true,visualRoads:true,
  getCourses:()=>courses,getBuildings:()=>layout.lots,getRoads:()=>layout.paths,
  getReplayPaths:()=>layout.paths,getCampusPlan:()=>layout.plan,
  buildScene:()=>buildLondon(layout),buildTraffic:()=>buildLondonTraffic(routes.buildNetwork()),
  rideElevation:elevation,buildingAt:layout.buildingAt,safeToRide:layout.safeToRide,
  inBounds:layout.inBounds,nearestSafeRoad:layout.nearestSafeRoad,
  /** @param {number} x @param {number} z */
  surfaceAt:(x,z)=>!layout.grass(x,z),
  /** @param {number} x @param {number} z */
  surfaceKindAt:(x,z)=>layout.grass(x,z)?'grass':'paved',
  detailAt:(x,z,kind)=>kind==='paved' && (quadContains(x,z)||!layout.paved(x,z))?'tiles':undefined,
  /** @param {number[]} p @param {number} yaw */
  riderGrade([u,,v],yaw) {
    const dx=Math.cos(yaw),dz=Math.sin(yaw);
    return (elevation(u+dx,v+dz)-elevation(u-dx,v-dz))*.5;
  },
  /** @param {{vertices: number[]|Float64Array}} mesh */
  raiseMesh({vertices}) {
    for(let i=0;i<vertices.length;i+=11)vertices[i+1]+=elevation(vertices[i],vertices[i+2]);
  },
},revision);
const courses=makeRides();
