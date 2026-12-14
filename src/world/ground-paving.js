// @ts-check
import { mix, UP } from '../core/math.js';

/** @param {number[][]} points */
function streetArea(points) {
  let twiceArea=0;
  for(let i=0;i<points.length;i++) {
    const a=points[i],b=points[(i+1)%points.length];
    twiceArea+=a[0]*b[1]-a[1]*b[0];
  }
  return twiceArea/2;
}

/** @param {number[][]} points @param {number[]} a @param {number[]} b @param {number} side */
function streetHalfPlane(points,a,b,side) {
  if(!points.length) return points;
  const distance=(/** @type {number[]} */ p)=>side*((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]));
  const result=[];
  let previous=points[points.length - 1],before=distance(previous);
  for(const point of points) {
    const after=distance(point);
    if((before>=0)!==(after>=0)) {
      const t=before/(before-after);
      result.push([mix(previous[0],point[0],t),mix(previous[1],point[1],t)]);
    }
    if(after>=0) result.push(point);
    previous=point;
    before=after;
  }
  return result;
}

/** @param {number[][]} points @param {number[][]} cover */
export function streetMinus(points,cover) {
  let shared=points;
  for(let i=0;i<cover.length&&shared.length>=3;i++)
    shared=streetHalfPlane(shared,cover[i],cover[(i+1)%cover.length],1);
  if(shared.length<3||streetArea(shared)<.000003) return [points];

  const exposed=[];
  let inside=points;
  for(let i=0;i<cover.length&&inside.length>=3;i++) {
    const a=cover[i],b=cover[(i+1)%cover.length];
    const outside=streetHalfPlane(inside,a,b,-1);
    if(outside.length>=3&&streetArea(outside)>.000003) exposed.push(outside);
    inside=streetHalfPlane(inside,a,b,1);
  }
  return exposed;
}

/** Draw convex ground polygons in priority order. Only uncovered pieces reach the mesh. */
export function createPavingSurface() {
  const occupied=new Map(),tile=14;
  /** @param {Pick<import('../core/shape.js').Shape, 'triangle'>} mesh @param {number[][]} vertices @param {number} y @param {string} color */
  function surface(mesh,vertices,y,color) {
    const area=streetArea(vertices);
    // A tight bend can invert one corner of a road ribbon. Cut along the
    // interior diagonal before using it as a convex clipping boundary.
    if (vertices.length === 4 && vertices.some((p,i) =>
      streetArea([p,vertices[(i+1)%4],vertices[(i+2)%4]]) * area < 0)) {
      const [a,b,c,d] = vertices;
      const split = [[a,b,c],[a,c,d]];
      const triangles = split.every(part=>streetArea(part)*area>0) ? split : [[a,b,d],[b,c,d]];
      for (const part of triangles) surface(mesh,part,y,color);
      return;
    }
    if(Math.abs(area)<.000003) return;
    if(area<0) vertices.reverse();
    const xs=vertices.map(p=>p[0]),zs=vertices.map(p=>p[1]);
    const left=Math.min(...xs),right=Math.max(...xs),near=Math.min(...zs),far=Math.max(...zs);
    const cells=[],overlaps=new Set();
    for(let x=Math.floor(left/tile);x<=Math.floor(right/tile);x++) {
      for(let z=Math.floor(near/tile);z<=Math.floor(far/tile);z++) {
        const key=x*4096+z;
        if(!occupied.has(key)) occupied.set(key,[]);
        const cell=occupied.get(key);
        cells.push(cell);
        for(const region of cell) {
          if(right>region.left+1e-6&&left<region.right-1e-6&&far>region.near+1e-6&&near<region.far-1e-6)
            overlaps.add(region);
        }
      }
    }
    let pieces=[vertices];
    for(const cover of overlaps) {
      pieces=pieces.flatMap(polygon=>streetMinus(polygon,cover.vertices));
      if(!pieces.length) return;
    }
    for(const outline of pieces) {
      const points=outline.map(([x,z])=>[x,y,z]);
      for(let i=1;i<points.length-1;i++) mesh.triangle(points[0],points[i+1],points[i],color,UP);
    }
    const region={vertices,left,right,near,far};
    for(const cell of cells) cell.push(region);
  }

  return surface;
}
