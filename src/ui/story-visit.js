// @ts-check
import {getActiveCampus,worldState} from '../core/state.js';
import {getGameplayProfileId} from '../core/gameplay-profiles.js';
import {storyPackageRules} from '../data/career-actions.js';
import {mapContent} from '../runtime/content-catalog.js';

/** @typedef {import('../race/story-package.js').StoryParameters} Location */
/** @param {Location} place */
export function resolvePlace({mapId,mapRevision,landmarkId}){
  if(!landmarkId||getActiveCampus()!==mapId)return null;
  const content=mapContent(mapId,mapRevision);
  return content?.selected?content.landmark(landmarkId):null;
}

/** @param {import('../race/time-trial.js').TimeTrial} race */
export function registerVisit(race){
  const rules=storyPackageRules.visit;
  /** @type {{id:string,place:Location,elapsed:number,saved:number,hold:number,target:readonly number[]}|null} */
  let job=null;
  race.gameplay.register('visit',request=>{
    const place=/** @type {Location&{profileId:string}} */(request);
    if(!place||worldState.onlineRoom||race.gameplay.active||race.phase!=='free'||place.profileId!==getGameplayProfileId())return null;
    const goal=resolvePlace(place);
    if(!goal)return {reason:'landmark-unavailable'};
    return {
      profileId:place.profileId,snapshot:{mapId:place.mapId,mapRevision:place.mapRevision,landmarkId:goal.id},
      start:attempt=>{job={id:attempt.attemptId,place,elapsed:0,saved:0,hold:0,target:goal.p};},
      setPaused:paused=>{race.paused=paused;},
      release:result=>{if(job?.id===result.attemptId){job=null;race.paused=false;}},
    };
  });
  /** @param {ReturnType<typeof import('../race/career-runner.js').createCareerRunner>} runner */
  function save(runner){
    if(!job)return false;
    const {position,heading}=race.rider;
    const saved=runner.checkpoint(job.id,{visit:{position:[...position],heading,elapsed:job.elapsed,node:runner.readView().nodeId}});
    job.saved=job.elapsed;
    return saved;
  }
  return {
    get target(){return job?.target;},
    save,
    /** @param {ReturnType<typeof import('../race/career-runner.js').createCareerRunner>} runner */
    restore(runner){
      const view=runner.readView();
      const v=/** @type {{position:number[],heading:number,elapsed:number,node:string}|undefined} */(view.variables.visit);
      if(!job||job.id!==view.task?.attemptId||!v||v.node!==view.nodeId||!Array.isArray(v.position)||v.position.length!==3||
        !v.position.every(Number.isFinite)||!Number.isFinite(v.heading)||!Number.isFinite(v.elapsed)||v.elapsed<0||
        !race.worldQuery.safeToRide(v.position[0],v.position[2],true))return;
      job.saved=job.elapsed=v.elapsed;
      Object.assign(race.rider,{position:[...v.position],heading:v.heading,speed:0,terrainContact:undefined});
      race.previousRiderPose=null;
    },
    /** @param {number} dt @param {ReturnType<typeof import('../race/career-runner.js').createCareerRunner>} runner */
    tick(dt,runner){
      if(!job||race.gameplay.active?.attemptId!==job.id)return;
      const goal=resolvePlace(job.place);
      if(!goal||worldState.onlineRoom||race.phase!=='free'||race.gameplay.active.profileId!==getGameplayProfileId()){
        race.gameplay.cancel(job.id,'unavailable');return;
      }
      if(!dt||race.paused)return;
      job.elapsed+=dt;
      const [x,y,z]=race.rider.position;
      const [a,b,c]=goal.p;
      job.hold=Math.hypot(x-a,y-b,z-c)<=rules.radius&&Math.abs(race.rider.speed)<=rules.stop?job.hold+dt:0;
      if(job.hold>=rules.hold){
        race.gameplay.finish(job.id,'completed',{landmarkId:goal.id,timeMs:Math.round(job.elapsed*1000),visit:null});
      }else if(job.elapsed-job.saved>=rules.saveEvery)return save(runner);
    },
  };
}
