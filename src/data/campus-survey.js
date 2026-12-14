// @ts-check

export const campusGeometry = Object.freeze({
  brick:'#b45943', brickTrim:'#f5d7ae', concrete:'#c5bdab', limestone:'#e9e0cb',
  glazing:'#57787f', granite:'#ad9281', clockHeight:56, towerFace:'#da7252',
  bridgeAllowance:.28, hillStep:4, hillTaper:12, hillTrees:11.5, banks:9, roadPaint:'#efe5c7',
  planeTolerance:1e-11, pavingSides:12, walk:1.75, curb:'#c5c4b6', pathTrim:'#e1d6b6', lampPitch:52, treePitch:16,
  ramp:87, clearance:5.6, tolerance:.35, runIn:16, gateHalf:3.4,
  minimum:480, maximum:2350, grass:'#8eaa72', path:'#bcb8a8', asphalt:'#576268',
  terraceRadius:12, terraceFlat:7, channelDepth:.65, channelBlend:8, trailSpacing:1.7,
  trailHalf:3.2, trailBlend:35, hillsideGrade:.305, trailMargin:1.8, trailGate:2.95, trailLift:.023, trailPaintLift:.008,
  fernPitch:10, groveDetailInterval:4, trailSignInset:12, postOffset:1.15, trailPostPitch:32.5, trailChips:1.35,
  trailTint:'#c69d69', trailEdge:'#977858', scree:['#e0c89e','#967352','#ad875c'],
  shallows:4.8, deepUv:.42, foamUv:.98, floorHeight:3.7,
});

export const campusEdges={
  fade:[236,324], cell:192,
  bayPitch:72, blockPitch:94, skylinePitch:78, setback:8.6, frontage:26, skyline:68,
  gdut:{accent:'#147a78',streets:['东区校道','东区南路','生活东区西门','环教路','知行大道','生活西区中路']},
  zzu:{accent:'#ad4939',streets:['厚德大道','天健大道','东门广场','南门广场','秋实路','桃李路','仁和大道西侧']},
};

export const campusTraffic=Object.freeze({
  roadSpeed:10.5, roadLength:580, lane:.48, formation:{sparse:3,standard:6,gap:34,sightDistance:110,sightDot:.66},
  terminalFade:21, reentryDistance:55, collisionOpacity:.7,
  cars:['#437687','#ddd7c9','#ac5942','#546465','#d8ba64','#f4efd8'],
});

/** @typedef {[number,number]} Pair */
/** @typedef {{name:string,half:number,nodes:string[],kind:'street'|'path'|'bridge'|'city'|'deck'}} CampusRoad */
/** @typedef {{zone:string,name:string,form:string,x:number,z:number,w:number,depth:number,floors:number,yaw:number}} CampusLot */
/** @typedef {{id:string,name:string,description:string,nodes:string[],stops:[string,string][]}} CampusRoute */
/** @typedef {{id:string,name:string,description:string,points:Pair[],heights:number[],gates:[number,string][]}} CampusTrail */
/** @typedef {ReturnType<typeof createSurvey>} Survey */

/**
 * Coordinates in the annotated campus plans are measured right and down.
 * Roads, parcels and shores use the same transform. Never connect by proximity.
 * @param {number} u0 @param {number} v0 @param {number} scale metres per plan unit
 * @param {(v:number)=>number} [northing] optional correction of diagram distortion
 */
export function createSurvey(u0, v0, scale, northing=v=>v) {
  /** @type {Record<string, Pair>} */
  const nodes = Object.create(null);
  /** @type {CampusRoad[]} */
  const roads = [];
  /** @type {{x:number,z:number,rx:number,rz:number,h:number}[]} */
  const hills=[];
  /** @param {number} u @param {number} v @param {number} rx @param {number} rz @param {number} h */
  function rise(u,v,rx,rz,h) {
    const [x,z]=point(u,v);
    hills.push({x,z,rx:rx*scale,rz:rz*scale,h});
  }
  /** @type {CampusTrail[]} */
  const trails=[];
  /** @type {{x:number,z:number,half:number,y:number}[]} */
  const cascade=[];
  /** @type {{center:Pair,y:number}[]} */
  const pavilions=[];
  /** Trail controls are plan coordinates with game elevations in metres.
   * The route is independent of the surveyed street graph and its seed order.
   * @param {string} id @param {string} name @param {string} description
   * @param {[number,number,number][]} controls @param {[number,string][]} gates */
  function trail(id,name,description,controls,gates) {
    trails.push({id,name,description,points:controls.map(([u,v])=>point(u,v)),heights:controls.map(p=>p[2]),gates});
  }
  /** @type {CampusLot[]} */
  const lots = [];
  /** @type {Pair[][]} */
  const lakes = [];
  /** @type {CampusRoute[]} */
  const routes = [];
  /** @type {{x:number,z:number,rx:number,rz:number,form:string}[]} */
  const courts=[];
  /** @type {[string,number,number][]} */
  const labels=[];
  /** @param {number} u @param {number} v @param {number} w @param {number} d @param {string} [form] */
  function court(u,v,w,d,form='stone') {
    const [x,z]=point(u,v);
    courts.push({x,z,rx:w*scale/2,rz:d*scale/2,form});
  }
  /** @param {number} u @param {number} v @returns {Pair} */
  const point = (u, v) => [(u - u0) * scale, (northing(v) - v0) * scale];
  /** @param {string} name @param {number} half @param {CampusRoad['kind']} kind @param {...(string|[string,number,number])} chain */
  function link(name, half, kind, ...chain) {
    const ids = chain.map(entry => {
      if (typeof entry === 'string') {
        if (!nodes[entry]) throw new Error('Undefined junction ' + entry);
        return entry;
      }
      const [key,u,v] = entry;
      if (nodes[key]) throw new Error('Repeated junction ' + key);
      nodes[key] = point(u,v);
      return key;
    });
    roads.push({name,half,kind,nodes:ids});
  }
  /** @param {string} zone @param {string} name @param {string} form @param {number} u @param {number} v @param {number} width @param {number} depth @param {number} floors @param {number} [yaw] */
  function lot(zone,name,form,u,v,width,depth,floors,yaw = 0) {
    const [x,z] = point(u,v);
    if (form==='pool') lake([u-width/2,v-depth/2],[u+width/2,v-depth/2],[u+width/2,v+depth/2],[u-width/2,v+depth/2]);
    lots.push({zone,name,form,x,z,w:width*scale,depth:depth*scale,floors,yaw});
  }
  /** @param {...Pair} outline */
  function lake(...outline) {
    lakes.push([...outline,outline[0]].map(([u,v]) => point(u,v)));
  }
  /** @param {string} id @param {string} name @param {string} description @param {string} chain @param {[string,string][]} stops */
  function route(id,name,description,chain,stops) {
    routes.push({id,name,description,nodes:chain.split(' '),stops});
  }
  return {cycleParking:new Set(/** @type {string[]} */ ([])),u0,v0,scale,point,nodes,roads,lots,lakes,hills,rise,trails,trail,cascade,pavilions,routes,labels,courts,court,link,lot,lake,route};
}
