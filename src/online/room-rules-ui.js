import { clockText, parseClock, presetSky, skySetting, weatherType } from '../data/weather.js';
import { trafficRules } from '../data/traffic.js';
import { liveTraffic } from '../world/traffic.js';
import { clamp } from '../core/math.js';
import tuning190 from '../ride/tuning-rules.js';
import { message, translate } from '../ui/language.js';

export const onlineRoomRuleIds = [
  'onlineRuleFields','onlineSetupRules','onlineLobbyRules','onlineEnvironment','onlinePersonalRideMode',
  'onlineVehicleRule','onlineRideModeRule','onlineWeather','onlineTime','onlinePeriod','onlineTimeFlow','onlineTuningTime','onlineCollision','onlineTraffic','onlineWindMode','onlineWindDir','onlineWindSpeed',
  'onlineBudget','onlineBudgetRange','onlineBudgetMin','onlineBudgetMax','onlineBudgetApply','onlineAllowIllegal',
];

const budgetError='预算金额或随机范围无效。';

export function createOnlineRoomRulesForm(ui, change) {
  const {onlineRuleFields:fields,onlineBudget:budget,onlineBudgetRange:range,onlineBudgetApply:apply,
    onlineBudgetMin:min,onlineBudgetMax:max,onlineAllowIllegal:illegal,onlineEnvironment:environment,
    onlineVehicleRule:vehicle,onlineRideModeRule:handling,onlineCollision:collision,onlineTuningTime:tuning,onlineWeather:weather,
    onlineTraffic:traffic,onlineWindMode:windMode,onlineWindSpeed:windSpeed,onlineWindDir:windDir}=ui;
  const {onlineTime:time,onlineTimeFlow:flow,onlinePeriod:period}=ui;

  function readSky() {
    const sky=skySetting({minute:parseClock(time.value),period:flow.checked?period.value:'fixed'});
    if(!sky)throw new Error(translate('时间设置无效。'));
    return {sky,weather:weather.value};
  }

  function showSky(source) {
    const sky=source.sky ?? presetSky(source.weather);
    weather.value=weatherType(source.weather);
    time.value=clockText(sky.minute);
    flow.checked=sky.period!=='fixed';
    if(flow.checked)period.value=sky.period;
  }

  collision.checked=trafficRules.collision.enabledByDefault;
  const controls=[...fields.querySelectorAll('select,input,button')];
  const alternateFixed=document.createElement('option');
  const settings=[
    [vehicle,'vehicleRule',()=>vehicle.value],
    [handling,'rideModeRule',()=>handling.value],
    [traffic,'traffic',()=>liveTraffic(traffic.value)],
    [windMode,'windMode',()=>windMode.value],
    [windSpeed,'windSpeed',()=>Math.round(clamp(Number(windSpeed.value)||0,0,15)*10)/10],
    [windDir,'windDir',()=>Number(windDir.value)],
    [tuning,'tuningSeconds',normalizeTuning],
    [collision,'collision',()=>collision.checked],
    [illegal,'allowIllegalParts',()=>illegal.checked],
  ];
  let setup=null, lastBudget='', lastSky='', canEdit=false;
  min.max=max.max=String(tuning190.maxRoomBudget);

  function readBudget() {
    const value=budget.value;
    if (value==='open') return {mode:'open'};
    if (value==='custom') return tuning190.roomBudgetRule({mode:'random',min:min.valueAsNumber,max:max.valueAsNumber});
    const amounts=value.split('-').map(Number);
    return amounts.length===2 ? {mode:'random',min:amounts[0],max:amounts[1]} : {mode:'fixed',limit:amounts[0]};
  }

  function showRange() {
    range.hidden=budget.value!=='custom';
    apply.hidden=!canEdit;
  }

  function reportRange() {
    ui.onlineRaceRules.open=true;
    if (!min.reportValidity() || !max.reportValidity()) return;
    max.setCustomValidity(translate(budgetError));
    max.reportValidity();
    max.setCustomValidity('');
  }

  function normalizeTuning() {
    const seconds=Math.round(clamp(Number(tuning.value)||0,0,180));
    tuning.value=String(seconds || (readBudget()?.mode==='random'?tuning190.defaultRandomTuningSeconds:0));
    return Number(tuning.value);
  }

  function read() {
    const budgetRule=readBudget();
    if (!budgetRule) {
      reportRange();
      throw new Error(budgetError);
    }
    return {...readSky(),...Object.fromEntries(settings.map(([,key,value])=>[key,value()])),budgetRule};
  }

  function show(state, {busy,hostEdits,district,allRound}) {
    if (state && !setup) {
      setup={inputs:controls.map(node=>[node.value,node.checked]),environmentOpen:environment.open,rulesOpen:ui.onlineRaceRules.open};
      ui.onlineLobbyRules.append(fields);
      ui.onlineRaceRules.open=false;
      environment.open=false;
    } else if (!state && setup) {
      ui.onlineSetupRules.append(fields);
      alternateFixed.remove();
      controls.forEach((node,index)=>{ [node.value,node.checked]=setup.inputs[index]; });
      environment.open=setup.environmentOpen;
      ui.onlineRaceRules.open=setup.rulesOpen;
      setup=null;
      lastBudget='';
      lastSky='';
    }
    fields.hidden=Boolean(state) && !hostEdits;
    fields.classList.toggle('district-rules',district);
    canEdit=Boolean(state&&hostEdits);
    if (canEdit) {
      vehicle.value=state.vehicleRule;
      handling.value=state.rideModeRule;
      const skyKey=JSON.stringify([state.sky,state.weather]);
      if(lastSky!==skyKey){showSky(state);lastSky=skyKey;}
      traffic.value=state.traffic??'sparse';
      windMode.value=state.windMode??'gust';
      windSpeed.value=String(state.windSpeed??0);
      windDir.value=String(state.windDir??0);
      tuning.value=String(state.tuningSeconds??0);
      collision.checked=Boolean(state.collision);
      illegal.checked=tuning190.roomAllowsIllegal(state);
      const rule=tuning190.roomBudgetSelection(state);
      const key=JSON.stringify(rule);
      if (key!==lastBudget) {
        alternateFixed.remove();
        if (rule.mode==='fixed' && ![300,400,700].includes(rule.limit)) {
          alternateFixed.value=String(rule.limit);
          budget.add(alternateFixed,budget.options[4]);
        }
        if (rule.mode==='random') {
          const presetKey=rule.min+'-'+rule.max;
          budget.value=presetKey==='0-300'||presetKey==='300-700'?presetKey:'custom';
          min.value=String(rule.min);
          max.value=String(rule.max);
        } else {
          budget.value=rule.mode==='open'?'open':String(rule.limit);
        }
        lastBudget=key;
      }
      if (alternateFixed.parentElement) alternateFixed.textContent=message`固定 ¥${alternateFixed.value}`;
    } else if (!state && allRound) vehicle.value='bike';
    for (const control of controls) control.disabled=busy;
    vehicle.disabled=busy||allRound;
    period.disabled=busy||!flow.checked;
    showRange();
  }

  function commitBudget() {
    const budgetRule=readBudget();
    if (budgetRule) void change({budgetRule});
    else reportRange();
  }

  budget.addEventListener('change',()=>{
    showRange();
    normalizeTuning();
    if (canEdit&&range.hidden) commitBudget();
  });
  apply.addEventListener('click',()=>{ if (canEdit) commitBudget(); });
  for (const [control,key,value] of settings) {
    control.addEventListener('change',()=>{
      const next=value();
      if (canEdit) void change({[key]:next});
    });
  }
  for(const control of [time,flow,period,weather])control.addEventListener('change',()=>{
    period.disabled=!flow.checked;
    if(canEdit && time.reportValidity()){
      lastSky='';
      void change(readSky());
    }
  });
  return {read,show,readSky,showSky};
}
