// @ts-check

export const mapPackageFormat = 'forzero-map';
export const mapPackageVersion = 1;
export const legacyMapAssetCatalogVersion = 1;
export const mapAssetCatalogVersion = 2;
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

export const mapTerrainAppearance = Object.freeze({ ground: '#8d9b75', paved: '#4d585d', gravel: '#827766' });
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
export const mapAssetDefinitions = Object.freeze({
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
