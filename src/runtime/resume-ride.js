// @ts-check
import { mapDefinition } from '../data/maps.js';
import { getGameplayProfileId, personalProfileId } from '../core/gameplay-profiles.js';
import { resumePeriod } from '../data/weather.js';

/** @typedef {import('../race/time-trial.js').TimeTrial} Trial */
/** @typedef {import('../core/browser-storage.js').PlayerStorage} StorageArea */
/** @typedef {{map:string,revision:string,position:number[],heading:number,clock:number,sunElapsed?:number}} Stop */
const key='szu-litchi-free-stop-6';

/** A position is valid for just one selected map revision. Never resurrect
 * an attempt or carry a velocity through a stopped browser.
 * @param {StorageArea|null} storage @returns {Stop|null} */
export function readStop(storage) {
  try {
    const data=JSON.parse(storage?.getItem(key) ?? 'null');
    if(!data || typeof data.map!=='string' || typeof data.revision!=='string' ||
        mapDefinition(data.map)?.mapRevision!==data.revision || !Number.isFinite(data.heading) ||
        !Number.isFinite(data.clock) || data.clock<0 || data.clock>=resumePeriod(data.map) ||
        !Array.isArray(data.position) || data.position.length!==3 || !data.position.every(Number.isFinite))return null;
    return data;
  }catch{return null;}
}

/** @param {Trial} trial @param {StorageArea|null} storage */
export function rememberStop(trial, storage) {
  if(trial.phase!=='free'||trial.gameplay.active||trial.online||getGameplayProfileId()!==personalProfileId)return;
  const {rider,worldQuery:query}=trial;
  const [x,y,z]=rider.position;
  if(!query.safeToRide(x,z) || !Number.isFinite(y) || Math.abs(y-query.rideElevation(x,z))>1)return;
  const data={map:query.campus,revision:query.mapRevision,position:[x,y,z],heading:rider.heading,clock:trial.freeClock%resumePeriod(query.campus),
    sunElapsed:(trial.freeClock-trial.sunOrigin)%(96*60)};
  try {storage?.setItem(key, JSON.stringify(data));}catch { /* Read-only browser storage leaves the current ride intact. */ }
}

/** @param {Trial} trial @param {Stop} stop */
export function resumeStop(trial, stop) {
  const q=trial.worldQuery;
  if(trial.phase!=='free' || trial.gameplay.active || trial.online || getGameplayProfileId()!==personalProfileId ||
      q.campus!==stop.map || q.mapRevision!==stop.revision || mapDefinition(stop.map)?.mapRevision!==stop.revision)return false;
  const [x,y,z]=stop.position;
  if(!q.safeToRide(x,z) || q.buildingAt(x,z,.38,y+1) || Math.abs(y-q.rideElevation(x,z))>1)return false;
  Object.assign(trial.rider,{position:[x,y,z],heading:stop.heading,speed:0,terrainContact:undefined,parkedOnResume:true});
  trial.previousRiderPose=null;
  trial.freeClock=stop.clock;
  trial.sunOrigin=typeof stop.sunElapsed==='number' && stop.sunElapsed>=0 && stop.sunElapsed<96*60 ? stop.clock-stop.sunElapsed : 0;
  trial.moved=true;
  return true;
}
