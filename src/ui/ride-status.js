// @ts-check
import {setText} from './language.js';

/** @typedef {{id:string,title:string,hint?:string,angle?:number,place?:string}} RideStatus */
/** @param {(place:string)=>void} showPlace */
export function createRideStatus(showPlace){
  const banner=document.querySelector('#rideBanner');
  const row=document.querySelector('#rideStatus');
  const arrow=document.querySelector('#rideArrow');
  const target=document.querySelector('#rideTarget'),hint=document.querySelector('#rideHint');
  const location=document.querySelector('#rideLocation'),dismiss=document.querySelector('#rideDismiss');
  if(!(banner instanceof HTMLElement&&row instanceof HTMLElement&&arrow instanceof HTMLElement&&
    location instanceof HTMLButtonElement&&dismiss instanceof HTMLButtonElement&&target&&hint))throw Error('Ride status unavailable');
  let dismissed='',current='';
  /** @type {string|undefined} */
  let place;
  dismiss.onclick=()=>{dismissed=current;row.hidden=true;};
  location.onclick=()=>{if(place)showPlace(place);};
  /** @param {RideStatus|undefined} status @param {boolean} controls @param {boolean} visible */
  return (status,controls,visible)=>{
    current=status?.id??'';
    if(!current)dismissed='';
    const hidden=!status||dismissed===current;
    if(row.hidden!==hidden)row.hidden=hidden;
    const hideBanner=!visible||hidden&&!controls;
    if(banner.hidden!==hideBanner)banner.hidden=hideBanner;
    if(hidden||!status||!visible)return;
    place=status.place;
    if(location.disabled!==!place)location.disabled=!place;
    setText(target,status.title);
    setText(hint,status.hint??'');
    if(arrow.hidden!==(status.angle===undefined))arrow.hidden=status.angle===undefined;
    if(status.angle!==undefined)arrow.style.transform='rotate('+status.angle+'rad)';
  };
}
