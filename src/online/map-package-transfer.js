// @ts-check
import { matchesMap } from '../core/content-identity.js';
import { mapAuthoringLimits } from '../data/map-authoring.js';
import { parseMapPackage } from '../world/map-package-format.js';
import { installedMapPackageContent } from '../world/map-packages.js';
import { mapContentHash } from './map-content-hash.js';

/** @typedef {{ campus: string, mapRevision: string, mapHash?: string }} PackageRoute */
/** @typedef {{ mapHash: string, content: string }} RemotePackage */

/** @param {Response} response @returns {Promise<unknown>} */
export async function readMapTransferBody(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('地图包传输失败。');
  const decoder = new TextDecoder('utf-8', { fatal:true });
  let bytes = 0, text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      bytes += value.length;
      if (bytes > mapAuthoringLimits.bytes * 2 + 1024) throw new Error('地图包传输超出体积上限。');
      text += decoder.decode(value, { stream:true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** @param {PackageRoute | null} route */
export async function hostedMapFields(route) {
  const text = route && installedMapPackageContent(route.campus, route.mapRevision);
  return text === null
    ? { route }
    : { route: { ...route, mapHash:await mapContentHash(text) }, mapPackage:JSON.parse(text) };
}

/** @param {PackageRoute} route @param {RemotePackage} remote */
export async function verifyTransferredMap(route, remote) {
  const conflict = () => new Error('地图包内容哈希不一致，请安装房主使用的同一份地图包。');
  const pack = parseMapPackage(remote?.content);
  const local = installedMapPackageContent(route.campus, route.mapRevision);
  if (!matchesMap({mapId:route.campus,mapRevision:route.mapRevision}, pack) || JSON.stringify(pack) !== remote.content ||
      remote.mapHash !== route.mapHash || (local !== null && local !== remote.content) ||
      await mapContentHash(remote.content) !== route.mapHash) throw conflict();
  return pack;
}
