// @ts-check
import { getStorage } from '../core/state.js';
import { ROAD_Y } from '../core/math.js';
import { getGameplayProfileId } from '../core/gameplay-profiles.js';
import { getCampusProvider } from '../world/registry.js';
import { getLanguage, translate } from './language.js';

/** @typedef {{id:string, name:string, enName:string, x:number, z:number, heading:number}} Stop
 * @typedef {{station:string,arrival:readonly number[],heading:number}} Arrival */

/** @param {string} campus @returns {readonly Stop[]} */
function options(campus) {
  return getCampusProvider(campus)?.travelStops ?? [];
}
/** @param {string} campus */
function key(campus) {
  return 'travel-stop:'+getGameplayProfileId()+':'+campus;
}
// The HUD asks on each frame. Read storage once per map and profile.
/** @type {Map<string,string>} */
const preferred=new Map();
/** @param {string} campus */
function preference(campus) {
  const name=key(campus),cached=preferred.get(name);
  if(cached!==undefined)return cached;
  try {
    const value=getStorage()?.getItem(name)??'';
    preferred.set(name,value);
    return value;
  }catch{return '';}
}
/** @param {Stop} stop */
function title(stop){
  return getLanguage()==='en'?stop.enName:stop.name+' '+stop.enName;
}

/** @param {string} campus @param {string} id */
export function rememberStation(campus,id) {
  if(!options(campus).length)return;
  preferred.set(key(campus),id);
  try {getStorage()?.setItem(key(campus),id);} catch { /* Private browsing. */ }
}

/** @param {string} campus @param {Arrival} defaultSite @param {string} [id] */
export function selectedStation(campus,defaultSite,id){
  const stops=options(campus);
  if(!stops.length)return defaultSite;
  id??=preference(campus);
  const stop=stops.find(s=>s.id===id);
  if(!stop)return defaultSite;
  const {x,z,heading}=stop;
  const elevation=getCampusProvider(campus)?.rideElevation?.(x,z)??0;
  return {station:title(stop),arrival:[x,elevation+ROAD_Y,z],heading};
}

/** @param {string} campus @param {Arrival} site @param {number[]} position */
export function stationHere(campus,site,[x,,z]){
  if(Math.hypot(x-site.arrival[0],z-site.arrival[2])<=11)return {id:'',name:translate(site.station)};
  for(const stop of options(campus)){
    if(Math.hypot(x-stop.x,z-stop.z)<=9)return {id:stop.id,name:title(stop)};
  }
  return null;
}

/** Offer alternate entrances without changing the default single-button trip.
 * @param {string} campus @param {Arrival} site @param {HTMLButtonElement} button
 * @param {HTMLElement} caption @returns {{element:HTMLElement, choice?: HTMLSelectElement}} */
export function stationChoice(campus,site,button,caption){
  const stops=options(campus);
  if(!stops.length)return {element:button};
  const element=document.createElement('div');
  element.className='travel-multiple';
  const choice=document.createElement('select');
  choice.dataset.arrival=campus;
  choice.setAttribute('aria-label',getLanguage()==='en'?'Arrival station':'到达站');
  choice.add(new Option(translate(site.station),''));
  for(const stop of stops)choice.add(new Option(title(stop),stop.id));
  choice.value=preference(campus);
  if(choice.selectedIndex<0)choice.value='';
  const refresh=()=>{caption.textContent=choice.selectedOptions[0].textContent;};
  choice.addEventListener('change',refresh);
  refresh();
  element.append(button,choice);
  return {element,choice};
}
