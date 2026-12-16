// @ts-check
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {comparisonDirectory, comparisonShots as hkShots} from '../lab/comparison-output.mjs';

// Capture separately from timed runs, always with both controls at the same pose.
const root=resolve(import.meta.dirname,'..');
const output='dist-v2/six';
const bend=['--map=tai-tam-tuk','--course=parker-lmd-downhill','--start=290','--bend'];
const tests=new Map([
  ['day',[...bend,'--weather=day']],
  ['lake',['--map=shunde2','--weather=sunset']],
  ['whut',['--map=whut','--weather=night']],
  ['reservoir',['--map=tai-tam-tuk','--weather=day']],
  ['motion',[...bend,'--weather=rain','--motion']],
]);
const options=process.argv.slice(2);
const reference=options.find(arg=>arg.startsWith('--baseline='))?.slice(11) || output+'/classic';
const requested=options.filter(arg=>!arg.startsWith('--baseline='));
const destination=requested.includes('--hk')?comparisonDirectory(resolve(root,output)):output;
if(requested.includes('--hk')) {
  tests.clear();
  requested.splice(requested.indexOf('--hk'),1);
  for(const {name,point,weather,motion} of hkShots) tests.set(name,[
    '--map=tai-tam-tuk','--course='+point.course,'--start='+point.start,'--weather='+weather,
    motion?'--motion':'--bend',
  ]);
}
for(const name of requested)if(!tests.has(name))throw Error('Unknown scene '+name);
for(const [name,options] of tests) {
  if(requested.length&&!requested.includes(name))continue;
  const dest=destination+'/'+name;
  if(existsSync(resolve(root,dest,'comparison.json')))throw Error('Archive previous report before capture '+dest);
  const args=['scripts/compare-ride-rendering.mjs','--baseline='+reference,'--candidate='+output+'/native',
    '--images-only','--out='+dest,'--traffic=off','--quality=standard','--resolution=sharp','--riders=1',...options];
  const child=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit'});
  if(child.status!==0){
    console.error('Reproduce: node '+args.join(' '));
    process.exit(child.status??1);
  }
  console.log('Captured '+name);
}
