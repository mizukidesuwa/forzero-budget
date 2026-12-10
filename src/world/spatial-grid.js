// @ts-check
// Small deterministic uniform grid for broad-phase world queries.
// Callers keep their exact distance or footprint test after querying.

export const ROAD_CELL = 12;

/**
 * Pack 2D world coordinates into an integer road-grid cell key.
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
export const streetCell = (x, z) => Math.floor(x / ROAD_CELL) * 4096 + Math.floor(z / ROAD_CELL);

/**
 * @param {number} x
 * @param {number} z
 * @param {number} [cellSize]
 * @returns {string}
 */
export function spatialCellKey(x, z, cellSize = 32) {
  const ix = Math.floor(x / cellSize), iz = Math.floor(z / cellSize);
  return `${ix},${iz}`;
}

/**
 * @template T
 * @param {number} [cellSize]
 */
export function createSpatialGrid(cellSize = 32) {
  /** @type {Map<string, T[]>} */
  const cells = new Map();
  /**
   * @param {T} item
   * @param {number} x
   * @param {number} z
   * @param {number} [radius]
   * @returns {T}
   */
  const add = (item, x, z, radius = 0) => {
    const minX = Math.floor((x - radius) / cellSize), maxX = Math.floor((x + radius) / cellSize);
    const minZ = Math.floor((z - radius) / cellSize), maxZ = Math.floor((z + radius) / cellSize);
    for (let ix = minX; ix <= maxX; ix++) for (let iz = minZ; iz <= maxZ; iz++) {
      const key = `${ix},${iz}`;
      let bucket = cells.get(key);
      if (!bucket) cells.set(key, bucket = []);
      bucket.push(item);
    }
    return item;
  };
  /**
   * @param {number} x
   * @param {number} z
   * @param {number} [radius]
   * @returns {T[]}
   */
  const query = (x, z, radius = 0) => {
    const minX = Math.floor((x - radius) / cellSize), maxX = Math.floor((x + radius) / cellSize);
    const minZ = Math.floor((z - radius) / cellSize), maxZ = Math.floor((z + radius) / cellSize);
    /** @type {Set<T>} */
    const found = new Set();
    for (let ix = minX; ix <= maxX; ix++) for (let iz = minZ; iz <= maxZ; iz++) {
      for (const item of cells.get(`${ix},${iz}`) ?? []) found.add(item);
    }
    return [...found];
  };
  return Object.freeze({ cellSize, add, query, size: () => cells.size });
}
