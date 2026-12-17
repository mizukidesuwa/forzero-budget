// @ts-check
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Hygiene and PR selection run before npm ci. Never resolve installed packages here.
/** @typedef {{dependencies?:Record<string,string>,optionalDependencies?:Record<string,string>,peerDependencies?:Record<string,string>}} Manifest */
/** @param {Manifest} manifest
 * @param {{packages:Record<string,Manifest & {version?:string,license?:string,integrity?:string,resolved?:string}>}} lock */
export function auditedPackages(manifest,lock) {
  const allowed=new Set();
  for (const field of /** @type {const} */ (['dependencies','optionalDependencies','peerDependencies'])) {
    assert.deepEqual(manifest[field]??{},lock.packages[''][field]??{},'Runtime lock mismatch '+field);
    for(const [name,version] of Object.entries(manifest[field]??{})) {
      const entry=lock.packages['node_modules/'+name];
      assert.ok(entry && entry.version===version && /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version),'Pin '+name);
      assert.ok(entry.license && entry.license!=='UNLICENSED' && entry.resolved?.startsWith('https://registry.npmjs.org/') &&
        /^sha512-[a-zA-Z0-9+/]+=*$/.test(entry.integrity??''),'Incomplete package provenance for '+name);
      if(field==='dependencies') allowed.add(name);
    }
  }
  return allowed;
}
const load=/** @param {string} name */name=>JSON.parse(readFileSync(new URL('../../'+name,import.meta.url),'utf8'));
const runtime=auditedPackages(load('package.json'),load('package-lock.json'));

/** Browser assembly may bundle declared packages. Server files ship unbundled.
 * @param {string} file @param {string} spec @param {Set<string>} [packages] */
export function bundledImport(file,spec,packages=runtime) {
  if(!/^src\/(?:render|ui|world|entry\.js|runtime\.js)(?:\/|$)/.test(file)) return false;
  if(!/^(?:@[\w.-]+\/)?[\w-][\w.-]*(?:\/[\w.-]+)*$/.test(spec)) return false;
  const parts=spec.split('/');
  if(parts.some(p=>p==='.'||p==='..'||p==='node_modules')) return false;
  return packages.has(parts.slice(0,spec.startsWith('@')?2:1).join('/'));
}
