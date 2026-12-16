// @ts-check
// Start distances in metres. Shared by the ride launcher and the A/B camera.
export const hkSections = Object.freeze({
  ridge: {course:'parker-lmd-downhill',start:290,label:'柏架山 · 鹰嘴弯'},
  coast: {course:'corniche-road-gp',start:512,label:'大潭 · 海滨公路'},
  dam: {course:'tai-tam-endurance',start:0,label:'大潭 · 花岗岩坝'},
  bridge: {course:'pumping-station-flyover',start:36,label:'抽水站 · 天桥'},
});
export const hkShots = [
  ...Object.entries(hkSections).map(([id,point])=>({name:'hk-'+id,point,weather:'day',motion:false,label:point.label})),
  {name:'hk-rain',point:hkSections.ridge,weather:'rain',motion:false,label:'鹰嘴弯 · 雨天'},
  {name:'hk-wet',point:hkSections.dam,weather:'rain',motion:false,label:'花岗岩坝 · 雨天'},
  {name:'hk-motion',point:hkSections.ridge,weather:'day',motion:true,label:'鹰嘴弯 · 动态'},
];
