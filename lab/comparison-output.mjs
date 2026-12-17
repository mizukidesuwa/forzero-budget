// @ts-check
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {hkSections, hkShots} from './hong-kong.js';

const ridge = ['--map=tai-tam-tuk', '--course=' + hkSections.ridge.course, '--start=' + hkSections.ridge.start, '--bend'];
export const routeShots = [
  {name:'day', label:'柏架山 · 晴天', args:[...ridge, '--weather=day']},
  {name:'lake', label:'栖霭湖 · 黄昏', args:['--map=shunde2', '--weather=sunset']},
  {name:'whut', label:'武理 · 夜间', args:['--map=whut', '--weather=night']},
  {name:'reservoir', label:'香港水库 · 晴天', args:['--map=tai-tam-tuk', '--weather=day']},
  {name:'motion', label:'柏架山 · 雨中动态', args:[...ridge, '--weather=rain', '--motion']},
];

export const comparisonShots = [
  ...hkShots,
  {name:'hk-coast-rain',point:hkSections.coast,weather:'rain',motion:false,label:'海滨 · 雨天'},
  {name:'hk-bridge-rain',point:hkSections.bridge,weather:'rain',motion:false,label:'天桥 · 雨天'},
  {name:'hk-sunset',point:hkSections.coast,weather:'sunset',motion:false,label:'海滨 · 黄昏'},
  {name:'hk-night',point:hkSections.dam,weather:'night',motion:false,label:'大坝 · 夜骑'},
  {name:'hk-motion-wet',point:hkSections.ridge,weather:'rain',motion:true,label:'鹰嘴弯 · 雨中动态'},
];

/** Keep each candidate's screenshots together without replacing a prior run.
 * @param {string} root
 */
export function comparisonDirectory(root, hk = true) {
  const identity=JSON.parse(readFileSync(join(root,'native','identity.json'),'utf8'));
  const sha=identity.files['game.js'].sha256;
  if (typeof sha!=='string' || !/^[0-9a-f]{64}$/.test(sha)) throw Error('Invalid client identity');
  const dir=join(root,'comparisons',sha.slice(0,16));
  return hk ? dir : join(dir,'routes');
}
