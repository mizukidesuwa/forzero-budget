// @ts-check
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {comparisonDirectory, comparisonShots as hkShots, routeShots} from '../lab/comparison-output.mjs';

// Capture separately from timed runs, always with both controls at the same pose.
const root=resolve(import.meta.dirname,'..');
const output='dist-v2/six';
const options=process.argv.slice(2);
const reference=options.find(arg=>arg.startsWith('--baseline='))?.slice(11) || output+'/classic';
const hk=options.includes('--hk');
const requested=options.filter(arg=>arg!=='--hk'&&!arg.startsWith('--baseline='));
const destination=comparisonDirectory(resolve(root,output),hk);
const shots=hk?hkShots.map(({name,point,weather,motion})=>({name,args:[
  '--map=tai-tam-tuk','--course='+point.course,'--start='+point.start,'--weather='+weather,
  motion?'--motion':'--bend',
]})):routeShots;
for(const name of requested)if(!shots.some(shot=>shot.name===name))throw Error('Unknown scene '+name);
for(const {name,args:options} of shots) {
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
