// @ts-check
/** @typedef {import('../world/maps/yuehai-shuttle.js').Shuttle} Service */
/** @typedef {Service['stops'][number]} Stop */
/** @typedef {NonNullable<ReturnType<Service['board']>>} Trip */
/** @typedef {Parameters<typeof import('./whut-session.js').createWhutSession>[0]} SchoolPorts */
/** @typedef {Pick<SchoolPorts,'getMapId'|'getProfileId'|'getRider'|'isPaused'|'getGameplayActive'|'getPhase'|
 * 'isOnline'|'isAvailable'|'isDialogOpen'|'en'|'panel'|'setPaused'|'locateRider'|'clearInput'|'focusStage'|
 * 'resetView'|'requestAttempt'|'finishAttempt'|'cancelAttempt'> & {
 *   getService:()=>Service|undefined,
 *   getRevision:()=>string,
 *   controls:(visible:boolean, primary:string, cancel:boolean, paused:boolean)=>void,
 * }} Ports */

/** Map-owned service. No story clock, diary or saved progress.
 * @param {Ports} ports */
export function createRoadsideShuttle(ports) {
  const {en,getMapId,getRevision,getService,getProfileId,getGameplayActive,getRider,isPaused}=ports;
  /** @type {{trip:Trip,service:Service,attemptId:string,profileId:string,revision:string,
   *   end:Stop,time:number,waiting:boolean,drop:Trip['waiting']}|undefined} */
  let ride;
  /** @type {import('../world/road-guidance.js').GuidanceStatus|undefined} */
  let status;
  /** @param {Stop} stop */
  const name=stop=>en()?stop.enName:stop.name;
  const available=()=>ports.isAvailable()&&!ports.isOnline()&&ports.getPhase()==='free';
  const ready=()=>available()&&!isPaused()&&!ride&&!getGameplayActive()&&!ports.isDialogOpen();
  /** @param {Stop} stop */
  function choose(stop) {
    const service=getService();
    if(!ready()||!service||service.nearby(getRider().position)!==stop) return;
    const options=service.stops.filter(s=>s!==stop).flatMap(end=>{
      const route=service.route(stop.id,end.id);
      if(!route) return [];
      const count=route.legs.filter(l=>l.to<service.stops.length).length;
      const detail=count+(en()?(count===1?' stop':' stops'):' 站')+' · '+Math.round(route.span)+' m';
      return [[name(end),()=>ports.requestAttempt('campus-shuttle',{start:stop.id,end:end.id}),false,detail]];
    });
    ports.panel((en()?'Liyuan Shuttle · ':'荔园小巴 · ')+name(stop),
      en()?'Choose a stop. Wait at the curb and board when the shuttle arrives.':'选择目的站后在路边候车。小巴停稳后点「上车」，沿途各站均可下车。',
      [...options,[en()?'Keep riding':'继续骑行',ports.focusStage]],false,true);
  }

  function prompt() {
    if(!ready()) return null;
    const station=getService()?.nearby(getRider().position);
    if(!station) return null;
    return {label:name(station)+(en()?' · Wait [E]':'　候车 [E]'),run:()=>choose(station)};
  }

  /** @param {Trip['waiting']} pose */
  function move({p,heading}) { ports.locateRider([...p],heading); }
  function cancel() { if(ride) ports.cancelAttempt(ride.attemptId,'shuttle-exit'); }

  /** @param {unknown} request @returns {import('../race/gameplay-session.js').PreparedGameplay|null} */
  function prepare(request) {
    if(!request||typeof request!=='object'||!('start' in request)||!('end' in request)||!ready()) return null;
    const service=getService(),start=service?.nearby(getRider().position);
    const end=service?.stops.find(s=>s.id===request.end);
    if(!service||!start||start.id!==request.start||!end) return null;
    const trip=service.board(start.id,end.id);
    if(!trip) return null;
    const profileId=getProfileId(),mapId=getMapId(),revision=getRevision();
    return {
      profileId,snapshot:{mapId,mapRevision:revision,start:start.id,end:end.id},
      start({attemptId}) {
        ride={trip,service,attemptId,profileId,revision,end,time:0,waiting:true,drop:trip.waiting};
        ports.clearInput();
        // Look back towards the arriving shuttle from the correct curb.
        move({...trip.waiting,heading:trip.waiting.heading+Math.PI+.35});
        ports.resetView();
        tick(0);
      },
      setPaused(paused) { ports.setPaused(paused); tick(0); },
      release(result) {
        if(ride?.attemptId!==result.attemptId) return;
        const destination=result.status==='completed'?ride.drop:trip.waiting;
        ride=undefined;
        status=undefined;
        ports.setPaused(false);
        ports.controls(false,'',false,false);
        ports.clearInput();
        if(getMapId()===mapId && getRevision()===revision) {
          move(destination);
          ports.resetView();
        }
      },
    };
  }
  /** @param {boolean} skip */
  function finish(skip) {
    if(!ride) return;
    const {trip,time,attemptId}=ride;
    const target=trip.sample(skip?trip.duration:time);
    ride.drop=target.platform;
    ports.finishAttempt(attemptId,'completed',{stop:target.stop.id,skipped:skip});
  }
  function action() {
    if(!ride||isPaused()) return;
    if(ride.waiting) {
      if(ride.time<ride.trip.wait) return;
      ride.waiting=false;
      ride.time=0;
      tick(0);
      ports.resetView();
    } else finish(!ride.trip.sample(ride.time).parked);
  }

  /** @param {number} dt */
  function tick(dt) {
    if(!ride) return;
    const {attemptId,trip,service,profileId,revision,end}=ride;
    if(!available()||getProfileId()!==profileId||getRevision()!==revision||getService()!==service||
      getGameplayActive()?.attemptId!==attemptId) return cancel();
    const paused=isPaused();
    if(!paused&&!ports.isDialogOpen()) ride.time+=dt;
    const title=(en()?'Liyuan → ':'荔园小巴 → ')+name(end);
    if(ride.waiting) {
      const left=Math.ceil(trip.wait-ride.time);
      const hint=left>0?(en()?'Arriving in '+left+'s':left+' 秒后进站'):(en()?'Ready to board':'已停稳，请上车');
      status={id:attemptId,title,hint};
      ports.controls(true,left>0?'':en()?'Board':'上车',true,paused);
      return;
    }
    if(ride.time>=trip.duration) return finish(false);
    const current=trip.sample(ride.time);
    move(current);
    const hint=current.parked?(en()?'At ':'到站　')+name(current.stop):
      (en()?'Next · ':'下一站　')+name(current.stop)+'　'+Math.ceil(current.remaining)+(en()?' m left':' 米到目的站');
    status={id:attemptId,title,hint};
    ports.controls(true,current.parked?(en()?'Alight':'下车'):(en()?'Skip trip':'跳过行程'),false,paused);
  }
  return {tick,prompt,prepare,cancel,action,
    get active(){return Boolean(ride);},
    get status(){return status;},
    get approaching(){return ride?.waiting?ride.trip.approach(ride.time):null;},
  };
}
