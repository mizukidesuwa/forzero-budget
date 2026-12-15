// @ts-check
import {setText} from './language.js';

/** @param {{turn:number,now:boolean,distance:number}} cue @param {boolean} english */
export function turnPrompt(cue,english) {
  const turn=english?(cue.turn>0?'Turn right':'Turn left'):(cue.turn>0?'右转':'左转');
  const meters=Math.ceil(cue.distance/5)*5;
  if(cue.now)return english?turn+' now':'现在'+turn;
  return english?turn+' in '+meters+' m':'前方 '+meters+' 米'+turn;
}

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
    const delivery=current.startsWith('courier:');
    if (banner.classList.contains('courier-navigation')!==delivery) banner.classList.toggle('courier-navigation',delivery);
    if (dismiss.hidden!==delivery) dismiss.hidden=delivery;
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
