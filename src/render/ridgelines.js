// @ts-check
import { TAU, cross, normalize, subtract } from '../core/math.js';
import { Shape } from '../core/shape.js';
import { ridgeProfiles } from '../data/map-assets.js';
import { mapDefinition } from '../data/maps.js';

/** Two folded slopes anchored outside the survey. Moving around the map
 * changes their relative bearing and reveals the valleys between them.
 * No gameplay mesh, world random stream, shadow or collision registration.
 * @param {string} campus @returns {Shape | null} */
export function ridgelines(campus) {
  const profile = ridgeProfiles[campus];
  const bounds = mapDefinition(campus)?.display.bounds;
  if (!profile || !bounds) return null;
  const { minX,maxX,minZ,maxZ } = bounds;
  const x=(maxX+minX)/2,z=(maxZ+minZ)/2;
  const radius=Math.hypot(maxX-minX,maxZ-minZ)/2;
  const shape=new Shape(), steps=176;
  /** @param {number[]} a @param {number[]} b @param {number[]} c @param {string} color */
  const face=(a,b,c,color)=>shape.triangle(a,b,c,color,normalize(cross(subtract(b,a),subtract(c,a))));
  for (let band=0;band<2;band++) {
    const phase=profile.phase+band*1.94;
    const r=radius+(band ? 1520 : 780);
    const h=profile.height*(band ? 1.22 : .58);
    const dark=band ? '#465976' : '#305354', light=band ? '#849097' : '#667f70';
    const foot=[],fold=[],crest=[];
    for (let i=0;i<steps;i++) {
      const a=i*TAU/steps, c=Math.cos(a), s=Math.sin(a);
      const height=h*(.61+.19*Math.sin(3*a+phase)+.14*Math.cos(7*a-2*phase)
        +.086*Math.cos(15*a+phase)+.048*Math.sin(33*a+phase)+.029*Math.cos(71*a-phase));
      const run=r+97*Math.sin(5*a+phase)+43*Math.cos(13*a-phase);
      const ridge=run-123-49*Math.sin(17*a+phase);
      crest.push([x+run*c,height,z+run*s]);
      fold.push([x+ridge*c,height*(.54+.16*Math.sin(a*19-phase)),z+ridge*s]);
      foot.push([x+(r-340)*c,-68,z+(r-340)*s]);
    }
    for(let i=0;i<steps;i++) {
      const j=(i+1)%steps;
      face(foot[i],fold[j],fold[i],dark);
      face(foot[i],foot[j],fold[j],dark);
      face(fold[i],crest[j],crest[i],light);
      face(fold[i],fold[j],crest[j],light);
    }
  }
  return shape;
}
