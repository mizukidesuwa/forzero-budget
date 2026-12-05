// @ts-check

export const mapPackageFormat = 'forzero-map';
export const legacyMapPackageVersion = 1;
export const mapPackageVersion = 2;
export const legacyMapAssetCatalogVersion = 1;
export const mapAssetCatalogVersion = 6;
export const cycleBridgeStyle = Object.freeze({
  halfWidth: 1.85, rampLength: 49, height: 5.58,
  steel: '#365c59', concrete: '#b9bcaf', deck: '#ba9e82', accent: '#dca776',
});
export const streetTreeBedStyle = Object.freeze({
  width: 1.38, length: 2.36, rim: '#cabca4', soil: '#725a46', planting: '#607d50',
});
const fullTurn = Math.PI * 2;

export const mapAuthoringLimits = Object.freeze({
  bytes: 240_000,
  installedBytes: 1_500_000,
  installedRevisions: 16,
  mapCoordinate: 4000,
  minMapSpan: 20,
  maxAngle: fullTurn,
  terrainHeight: 400,
  terrainGrid: 33,
  roads: 48,
  roadNodes: 128,
  roadMeters: 10_000,
  minRoadNodeSeparation: 1,
  minRoadHalfWidth: 1.5,
  maxRoadHalfWidth: 12,
  courses: 16,
  sections: 32,
  gates: 64,
  assets: 160,
  resetPoints: 32,
  hazardRegions: 32,
  minHazardSpan: 0.5,
  courierSites: 32,
  label: 96,
  description: 160,
  minGateHalfWidth: 1,
  maxGateHalfWidth: 12,
  defaultGateHalfWidth: 3,
  id: 48,
  revision: 64,
  sectionConnection: 0.5,
  minCourseLength: 25,
  maxCourseLength: 8000,
  minGateSpacing: 5,
});

export const mapTerrainAppearance = Object.freeze({ ground: '#8d9b75', paved: '#4d585d', gravel: '#827766', water: '#6caa99' });
export const mapColliderMargin = 0.24;

export const barrierDefaults = Object.freeze({ yaw: 0, kind: 'works' });
export const quarryBlockStyle = Object.freeze({
  bevelFraction: .16,
  groundInset: .12,
  wall: '#ab9f8d',
  bevel: '#c2b6a2',
  top: '#d3c6af',
});
const propPlacement = Object.freeze({
  x: { type: 'number', unit: 'm', required: true },
  z: { type: 'number', unit: 'm', required: true },
  yaw: { type: 'number', unit: 'rad', default: 0, min: -fullTurn, max: fullTurn },
});
const facadePlacement = Object.freeze({
  ...propPlacement,
  y: { type: 'number', unit: 'm', default: 0, min: 0, max: 128 },
  width: { type: 'number', unit: 'm', required: true, min: .30, max: 24 },
  height: { type: 'number', unit: 'm', required: true, min: .30, max: 24 },
  collides: { type: 'boolean', default: false, values: [false] },
});
const facadeDefinition = Object.freeze({
  since: 4, source: 'src/world/assets/architectural-frontage.js', parameters: facadePlacement,
  collision: 'Visual facade component. The origin is the bottom centre. At yaw zero the outside faces +Z.',
});
export const facadeMaterials = Object.freeze({
  frame: '#d5c3a7', glass: '#52616a', sill: '#c0ab8f', apron: '#a96850', trim: '#cb9671', wall: '#a4634b',
});
export const mapAssetDefinitions = Object.freeze({
  'flowering-tree': Object.freeze({
    since: 6, name: 'Flowering orchid tree', emitter: 'emitFloweringTree', source: 'src/world/assets/trees.js',
    description: 'Five spreading branches with pink blossom clusters. The trunk blocks the rider.',
    collision: 'A narrow trunk footprint leaves the area under the canopy open.', parameters: propPlacement,
  }),
  'reed-clump': Object.freeze({
    since: 6, name: 'Waterside reeds', emitter: 'emitReedClump', source: 'src/world/assets/trees.js',
    description: 'A small patch of rushes and seed heads. Place at the waterline or on a damp bank.',
    collision: 'Decorative vegetation.', parameters: propPlacement,
  }),
  'park-pavilion': Object.freeze({
    since: 6, name: 'Hexagonal park pavilion', emitter: 'emitParkPavilion', source: 'src/world/assets/park-pavilion.js',
    description: 'Open timber pavilion with a swept tile roof. Place its centre on level ground with at least 4.65 m of roof clearance on every side.',
    collision: 'Six column bases block the rider. The interior and entrances are open.', parameters: propPlacement,
  }),
  'street-frontage': Object.freeze({...facadeDefinition,since:5,source:'src/world/assets/frontage-course.js',
    name:'Masonry window courses',emitter:'emitFrontageCourse',
    description:'A street wall with glazed window bays. Masonry finish and steel ribbon finish share the same placement.',
    parameters:Object.freeze({...facadePlacement,finish:{type:'enum',default:'brick',values:['brick','stone','steel']}})}),
  'boundary-rail': Object.freeze({since:5,name:'Stone and iron perimeter rail',emitter:'emitBoundaryRail',source:'src/world/assets/rail-fence.js',
    description:'A low stone kerb, square iron posts and two rails along local X. Adjacent runs may meet at either endpoint.',
    collision:'The entire rail span blocks the rider.',parameters:Object.freeze({...propPlacement,
      width:{type:'number',unit:'m',required:true,min:.5,max:64},collides:{type:'boolean',default:true,values:[true]}})}),
  'sash-window': Object.freeze({...facadeDefinition, name:'Sash window', emitter:'emitSashWindow',
    description:'Stone sill and two glazed sashes. Height above terrain is given by y.'}),
  'canted-bay': Object.freeze({...facadeDefinition, name:'Canted window bay', emitter:'emitCantedBay',
    description:'Three glazed faces with an apron and cornice. Projects one fifth of the width, up to 1.5 m.'}),
  'stepped-gable': Object.freeze({...facadeDefinition, name:'Stepped gable', emitter:'emitSteppedGable',
    description:'A stepped masonry parapet with a pediment, coping and attic light.'}),
  'campus-portal': Object.freeze({
    since: 3, name: 'Campus entry portal', emitter: 'emitCampusPortal', source: 'src/world/assets/street-furniture.js',
    description: 'Twin stone piers and a green entry header. The opening follows local Z.',
    collision: 'The two piers block the rider. The center stays open.',
    parameters: propPlacement,
  }),
  'cycle-footbridge': Object.freeze({
    since: 3, name: 'Cycle footbridge', emitter: 'emitCycleFootbridge', source: 'src/world/assets/cycle-footbridge.js',
    description: 'A raised crossing along local X. Both rideable ramps descend 49 m toward local +Z. Span is measured between the ramp centers.',
    collision: 'Riders can cross on the upper deck or pass below. Bridge piers block ground traffic.',
    parameters: Object.freeze({...propPlacement, span: { type: 'number', unit: 'm', default: 32, min: 12, max: 48 }}),
  }),
  'tree-planter': Object.freeze({
    since: 3, name: 'Street tree planter', emitter: 'emitStreetTreeBed', source: 'src/world/assets/street-furniture.js',
    description: 'A planted 2.36 m stone-edged tree bed. Its long axis follows local X. Includes a small street tree in author maps.',
    collision: 'The planted bed blocks ground traffic within its rim.',
    parameters: propPlacement,
  }),
  barrier: Object.freeze({
    since: 1,
    name: 'Construction barrier',
    emitter: 'emitBarrier',
    source: 'src/world/assets/barriers.js',
    description: 'Striped roadworks barrier or lower clearance barrier. At zero yaw its width lies on X. Positive yaw turns its +X end toward −Z.',
    collision: 'When collides is true, the same width and yaw register a footprint that blocks riders.',
    parameters: Object.freeze({
      x: { type: 'number', unit: 'm', required: true },
      z: { type: 'number', unit: 'm', required: true },
      width: { type: 'number', unit: 'm', required: true, min: 0.6, max: 14 },
      yaw: { type: 'number', unit: 'rad', default: barrierDefaults.yaw, min: -fullTurn, max: fullTurn },
      kind: { type: 'enum', values: ['works', 'clearance'], default: barrierDefaults.kind },
      collides: { type: 'boolean', default: false },
    }),
  }),
  'quarry-block': Object.freeze({
    since: 2,
    name: 'Cut quarry block',
    emitter: 'emitQuarryBlock',
    source: 'src/world/assets/quarry-block.js',
    description: 'A pale cut-stone block with bevelled upper edges. At zero yaw its width lies on X and its depth on Z.',
    collision: 'With collides enabled, riders are blocked by the rectangular footprint at the specified size, yaw and height.',
    parameters: Object.freeze({
      x: { type: 'number', unit: 'm', required: true },
      z: { type: 'number', unit: 'm', required: true },
      width: { type: 'number', unit: 'm', required: true, min: 0.4, max: 8 },
      depth: { type: 'number', unit: 'm', required: true, min: 0.4, max: 6 },
      height: { type: 'number', unit: 'm', required: true, min: 0.25, max: 3 },
      yaw: { type: 'number', unit: 'rad', default: 0, min: -fullTurn, max: fullTurn },
      collides: { type: 'boolean', default: false },
    }),
  }),
  'park-bench': Object.freeze({
    since: 2,
    name: 'Park bench',
    emitter: 'emitParkBench',
    source: 'src/world/assets/street-furniture.js',
    description: 'A wooden bench with three backrest slats. At zero yaw the seat faces +Z.',
    collision: 'Decorative placement without a collision footprint.',
    parameters: propPlacement,
  }),
  'street-lamp': Object.freeze({
    since: 2,
    name: 'Street lamp',
    emitter: 'emitStreetLamp',
    source: 'src/world/assets/lamps.js',
    description: 'A curved-arm street lamp. At zero yaw the arm points along +X.',
    collision: 'Decorative placement without a collision footprint.',
    parameters: propPlacement,
  }),
});
