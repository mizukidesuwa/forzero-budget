// @ts-check
import { bindGameplayProfile, getGameplayProfileId } from '../core/gameplay-profiles.js';
import { getActiveCampus, worldState } from '../core/state.js';
import { courierRulesRevision } from '../data/courier-sites.js';
import { mapContent } from '../runtime/content-catalog.js';
import { CampusCourier, courierLandmarks } from '../race/courier.js';
import { createCourierRecording } from '../replay/courier-replay.js';
import { riderName } from '../ride/vehicles.js';
import { courierDirections } from '../world/courier-directions.js';
import { networkForCampus } from '../world/seed-courses.js';
import { courierSummary } from './presentation-text.js';
import { turnPrompt } from './ride-status.js';
import { getLanguage, translate } from './language.js';

/** @typedef {import('../race/time-trial.js').TimeTrial} TimeTrial */
/** @typedef {import('../replay/replay-record.js').ReplayRecord} ReplayRecord */

/** @param {TimeTrial} race @param {()=>string} [getName] */
export function registerCourierActivity(race,getName=()=>riderName()) {
  /** @type {Map<string,ReplayRecord>} */
  const replayByProfile=new Map();
  race.gameplay.register('courier',request=>{
    const {mapId=getActiveCampus(),mapRevision,landmarkId,profileId=getGameplayProfileId()}=
      /** @type {{mapId?:string,mapRevision?:string,landmarkId?:string,profileId?:string}} */ (request??{});
    const content=mapContent(mapId,mapRevision);
    if (worldState.onlineRoom) return {reason:'online-room-active'};
    if (race.phase!=='free') return {reason:'activity-active'};
    if (mapId!==getActiveCampus()) return {reason:'wrong-map'};
    if (!content?.selected) return {reason:'map-revision-unavailable'};
    const installedRevision=content.mapRevision;
    const target=landmarkId?content.landmark(landmarkId):null;
    if (landmarkId?!target:!courierLandmarks(mapId).length) return {reason:'landmark-unavailable'};
    const profile=bindGameplayProfile(profileId);
    const storyOnly=Boolean(/** @type {{storyOnly?:boolean}} */(request)?.storyOnly);
    const replay=target?createCourierRecording():null;
    const name=riderName(getName());
    return {
      profileId,
      snapshot:{mapId,mapRevision:installedRevision,landmarkId:landmarkId??null,rulesRevision:courierRulesRevision},
      start:({attemptId})=>{
        if (!CampusCourier.start(mapId,race.rider.position,race.rider,{
          target,profile,storyOnly,
          record:replay?.sample,
          report:(status,facts)=>{race.gameplay.finish(attemptId,status,facts);},
        })) throw new Error('闪送暂时无法开始');
      },
      settle:result=>{
        const recording=replay?.finish(result,name);
        if (recording&&!storyOnly) replayByProfile.set(profileId,recording);
      },
      release:()=>CampusCourier.stop(false),
    };
  });
  return { lastReplay:()=>replayByProfile.get(getGameplayProfileId())??null };
}

/** @param {{race:TimeTrial,activity:ReturnType<typeof registerCourierActivity>,
 * update:()=>void,focusStage:()=>void,openReplay:(record:ReplayRecord)=>void}} options */
export function createCourierControls({race,activity,update,focusStage,openReplay}) {
  const panel=document.getElementById('courierLaunch');
  const destinations=/** @type {HTMLSelectElement} */ (document.getElementById('courierDestination'));
  const launch=/** @type {HTMLButtonElement} */ (document.getElementById('courierLaunchTarget'));
  const review=document.getElementById('courierReview');
  let previousContext='', orderKey='';
  /** @type {ReturnType<typeof courierDirections> | undefined} */
  let planner;
  /** @type {ReturnType<ReturnType<typeof courierDirections>['update']> | undefined} */
  let guide;
  function navigate() {
    const target=CampusCourier.target, mapId=getActiveCampus();
    if (!target || !CampusCourier.active || CampusCourier.storyOnly || CampusCourier.campus!==mapId ||
        worldState.onlineRoom || race.phase!=='free') {
      orderKey=''; guide=planner=undefined;
      return;
    }
    const revision=mapContent(mapId)?.mapRevision;
    const key=[mapId,revision,race.gameplay.active?.attemptId,target.id].join(':');
    if (key!==orderKey) {
      orderKey=key;
      planner=courierDirections(networkForCampus(mapId,revision),[...target.p],race.worldQuery.trafficElevation);
    }
    guide=planner?.update(race.rider.position,race.rider.speed);
  }
  function status() {
    if (CampusCourier.storyOnly || worldState.onlineRoom || race.phase!=='free' ||
        CampusCourier.campus!==getActiveCampus()) return;
    const en=getLanguage()==='en';
    const flash=performance.now()<CampusCourier.summaryUntil?courierSummary(CampusCourier.summaryText):'';
    if (!CampusCourier.active) return flash?{id:'courier:summary',title:flash}:undefined;
    if (!guide || !CampusCourier.target || !orderKey) return;
    const meters=Math.ceil(guide.distance), seconds=Math.ceil(CampusCourier.remaining);
    const instruction=guide.cue?turnPrompt(guide.cue,en):guide.line?'':(en?'Follow the arrow':'跟着箭头走');
    const title=guide.cue?instruction:flash||instruction;
    const distance=en?meters+' m to go':'距终点 '+meters+' 米';
    const remaining=en?seconds+' s left':'还剩 '+seconds+' 秒';
    return {id:'courier:'+orderKey,angle:guide.heading-race.rider.heading,
      title:title||distance,hint:title?distance+(en?', ':'，')+remaining:remaining};
  }

  function render() {
    if (!panel || !review) return;
    const mapId=getActiveCampus(), revision=mapContent(mapId)?.mapRevision;
    panel.hidden=race.phase!=='free' || Boolean(worldState.onlineRoom) || !revision;
    if (panel.hidden) return;
    const context=mapId+'@'+revision+'@'+document.documentElement.lang;
    if (context!==previousContext) {
      const selected=destinations.value;
      destinations.replaceChildren(...courierLandmarks(mapId).map(site=>new Option(translate(site.name),site.id)));
      if ([...destinations.options].some(option=>option.value===selected)) destinations.value=selected;
      previousContext=context;
    }
    launch.disabled=CampusCourier.active || !destinations.value;
    review.hidden=!activity.lastReplay();
  }

  launch.addEventListener('click',()=>{
    race.gameplay.request('courier',{landmarkId:destinations.value});
    update();
    focusStage();
  });
  review?.addEventListener('click',()=>{
    const record=activity.lastReplay();
    if (record) openReplay(record);
  });
  return {render,navigate,status,get line(){return guide?.line;}};
}
