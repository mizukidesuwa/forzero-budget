// @ts-check
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { mapAuthoringLimits as limits } from '../src/data/map-authoring.js';
import { parseMapPackage } from '../src/world/map-package-format.js';
import { createMapPackageScene } from '../src/world/map-package-scene.js';

export const hostedMapRequestBytes = limits.bytes + 32_768;

/** @param {string} text */
export function prepareHostedMap(text) {
  const pack = parseMapPackage(text);
  const { id, mapRevision, courses } = pack;
  createMapPackageScene(pack);
  const canonical = JSON.stringify(pack);
  if (Buffer.byteLength(canonical) > limits.bytes) throw new Error('map package exceeds the size limit');
  return {
    id, mapRevision, content: canonical,
    mapHash: createHash('sha256').update(canonical).digest('hex'),
    fixedCourses: courses.map(course => course.id),
    online: /** @type {const} */ (['fixed']),
  };
}

/** @param {string | undefined} directory @param {readonly {id:string}[]} builtInMaps
 * @returns {Promise<ReturnType<typeof prepareHostedMap>[]>} */
export async function loadHostedMaps(directory, builtInMaps) {
  if (!directory) return [];
  const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  });
  const files = entries.filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.json'));
  if (files.length > limits.installedRevisions) throw new Error('Too many map revisions in ' + directory);
  const reserved = new Set(builtInMaps.map(map => map.id));
  const identities = new Set();
  const maps = [];
  for (const { name } of files.sort((a, b) => a.name.localeCompare(b.name))) {
    try {
      const path = join(directory, name);
      if ((await stat(path)).size > limits.bytes) throw new Error('map package exceeds the size limit');
      const map = prepareHostedMap(await readFile(path, 'utf8'));
      const key = map.id + '@' + map.mapRevision;
      if (reserved.has(map.id) || identities.has(key)) throw new Error('duplicate or reserved map identity ' + key);
      identities.add(key);
      maps.push(map);
    } catch (error) {
      throw new Error(name + ' · ' + (error instanceof Error ? error.message : String(error)), { cause: error });
    }
  }
  return maps;
}
