import sharedRules from '../../src/data/shared-rules.cjs';

const { schemaVersion, rig, proportionDefaults, vehicles } = sharedRules.SKIN_CONSTANTS;

export function lanRiderSkin(id, label = id) {
  const palette = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`detail${i}`, '#66bb88']));
  const parts = [
    { id: 'body', primitive: 'ellipsoid', material: 'detail0', center: [-0.1, 1.06, 0], size: [0.24, 0.34, 0.24] },
    { id: 'head', primitive: 'ellipsoid', material: 'detail1', center: [0.02, 1.62, 0], size: [0.2, 0.2, 0.2] },
    ...Array.from({ length: 70 }, (_, i) => {
      const x = 0.12428639192734567 + i / 10_000;
      const z = -0.17132456827913562 + i / 200;
      const part = { id: `trim_detail_${i}`, material: `detail${i % 16}`, anchor: 'head', yaw: x, roll: z };
      return i < 57
        ? { ...part, primitive: 'tube', from: [x, 1.5712345678912345, z], to: [x + 0.03, 1.6329876543987654, z + 0.01],
          radius: 0.006132543576543219, radius2: 0.005765433219876543 }
        : { ...part, primitive: i < 62 ? 'bevel-box' : i < 65 ? 'ellipsoid' : 'box', center: [x, 1.58, z], size: [0.015, 0.015, 0.015] };
    }),
  ];
  return {
    schemaVersion, id, label, class: 'model', rig, palette, proportions: proportionDefaults,
    headMode: 'integrated', limbMode: 'hidden', animationProfile: 'seated-soft', accessories: [],
    allowedVehicles: vehicles, bounds: { width: 1.04, height: 1.8, depth: 0.96 },
    triangleBudget: sharedRules.SKIN_CONSTANTS.maxTriangleBudget, model: { version: 1, parts }, unlock: null,
  };
}
