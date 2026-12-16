// @ts-check
import {readFile,stat,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {comparisonDirectory, comparisonShots as hkShots} from './comparison-output.mjs';

/** @param {string} root Six build directory. @param {string[]} args Gallery CLI options. */
export async function buildGallery(root,args) {
  const hk=args.includes('--hk');
  const dir=hk?comparisonDirectory(root):root;
  const scenes=hk?hkShots.map(({name,label})=>[name,label]):[
    ['rain2','雨天 · 杜鹃山'],['day','晴天 · 杜鹃山'],['lake','黄昏 · 栖霭湖'],
    ['whut','夜间 · 武理'],['reservoir','晴天 · 香港'],['motion','动态 · 杜鹃山'],
  ];
  const reference=args.find(arg=>arg.startsWith('--baseline='))?.slice(11);
  const [classic,native]=await Promise.all([reference??join(root,'classic'),join(root,'native')].map(async folder=>
    JSON.parse(await readFile(join(folder,'identity.json'),'utf8'))));
  const sets=await Promise.all(scenes.map(async ([folder,title])=>{
    const r=JSON.parse(await readFile(join(dir,folder,'comparison.json'),'utf8'));
    assert.equal(r.bundleSha256.before,classic.files['game.js'].sha256);
    assert.equal(r.bundleSha256.after,native.files['game.js'].sha256);
    assert.deepEqual(r.imageRuns.before,r.imageRuns.after);
    /** @type {number[]} */
    const ticks=r.capture.frames;
    const frames=await Promise.all(ticks.map(async(k,i)=>{
      const sides=['before','after'].map(key=>'./'+folder+'/'+key+'-'+(i+1)+'.png');
      await Promise.all(sides.map(async side=>{
        const file=await stat(join(dir,side));
        assert.ok(file.isFile()&&file.size>0,'Invalid frame '+side);
      }));
      return {sides,metres:(r.scenario.start+r.scenario.metersPerFrame*k).toFixed(1)};
    }));
    return {title,frames,settings:r.settings,canvas:r.imageRuns.after.canvas.join(' × '),course:r.imageRuns.after.course};
  }));
  const template=await readFile(join(import.meta.dirname,'gallery.html'),'utf8');
  const page=reference?template.replace('经典 WebGL','6.0 · 改动前').replace('6.0 原生光照','6.0 · 改动后'):template;
  /** @param {typeof sets} selection */
  const gallery=selection=>page.replace('/* @sets */',()=>JSON.stringify(selection).replaceAll('<','\\u003c'));
  const local=join(dir,'compare.html');
  await writeFile(local,gallery(sets));
  if(!args.includes('--standalone'))return {name:local,count:sets.length};

  for(const {frames} of sets)for(const frame of frames) {
    frame.sides=await Promise.all(frame.sides.map(async side=>'data:image/png;base64,'+
      await readFile(join(dir,side),'base64')));
  }
  const name=join(dir,'FORZERO-6-gallery.html');
  await writeFile(name,gallery(sets));
  if(hk) {
    const rain=sets.filter((_,i)=>hkShots[i].weather==='rain');
    await writeFile(join(dir,'hk-rain-gallery.html'),gallery(rain));
  }
  return {name,count:sets.length};
}

if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename) {
  const {name,count}=await buildGallery(join(import.meta.dirname,'../dist-v2/six'),process.argv.slice(2));
  console.log(name,count,'scenes');
}
