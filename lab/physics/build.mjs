import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

const root=import.meta.dirname, dir=join(root,'dist');
const hashes = {
  'dist/jolt-physics.wasm.js':'dbf26c49be76946b9f881961862512d2dafed687a36a8314e140c7c09c18ef6d',
  'dist/jolt-physics.wasm.wasm':'13de99d6b111f8a9ed934d39bfa9093ea767e05a2cc1b30ff1025d5f175b5080',
  'LICENSE':'9907e3cd4976e88e7b4d8aee1a035ffa7d3ebe84993d00b6b273f716c74b794c',
};
const digest = b=>createHash('sha256').update(b).digest('hex');
const depot=join(root,'node_modules/jolt-physics');
const json=async file=>JSON.parse(await readFile(file,'utf8'));
const [manifest,lock,pkg]=await Promise.all([json(join(root,'package.json')),json(join(root,'package-lock.json')),json(join(depot,'package.json'))]);
const allow={'jolt-physics':'1.1.2'};
assert.deepEqual(manifest.dependencies,allow);
assert.deepEqual(Object.keys(lock.packages).sort(),['','node_modules/jolt-physics']);
assert.deepEqual(lock.packages[''].dependencies,allow);
assert.equal(pkg.license,'MIT');
assert.equal(pkg.version,allow['jolt-physics']);
assert.deepEqual(pkg.dependencies??{},{});
const pinned=lock.packages['node_modules/jolt-physics'];
assert.equal(pinned.license,'MIT');
assert.equal(pinned.version,pkg.version);
assert.equal(pinned.resolved,'https://registry.npmjs.org/jolt-physics/-/jolt-physics-1.1.2.tgz');
assert.equal(pinned.integrity,'sha512-rkwIYyagu1O7Kl4LbeUcfoYDKAHXcBl6KuJEXjGLcPWTrWO81sCB5IOMnMkiIjpgr+HnVqcAySAKnYlVW5mKXg==');
await mkdir(dir,{recursive:true});
const files = ['index.html','style.css'];
await Promise.all([...files.map(file=>copyFile(join(root,file),join(dir,file))),
  ...Object.entries(hashes).map(async ([name,expected])=>{
    const bytes = await readFile(join(depot,name));
    assert.equal(digest(bytes),expected,name+' failed integrity');
    const short = name==='LICENSE'?'JOLT-LICENSE.txt':name.slice(5);
    if(name==='LICENSE') assert.equal((await readFile(join(root,short),'utf8')).replaceAll('\r',''),bytes.toString().replaceAll('\r',''));
    files.push(short);
    await writeFile(join(dir,short),bytes);
  }),
]);
const result=await build({
  entryPoints:[join(root,'app.js')],outfile:join(dir,'app.js'),bundle:true,platform:'browser',format:'esm',
  minify:true,metafile:true,target:'es2022',external:['jolt-physics/wasm'],
});
for (const file of Object.keys(result.metafile.inputs)) {
  const name=resolve(file);
  assert.ok(!name.includes('node_modules') && !name.includes('server'+(process.platform==='win32'?'\\':'/')),file);
}
files.push('app.js');
const entries=await Promise.all(files.sort().map(async name=>{
  const bytes=await readFile(join(dir,name));
  return {name,bytes:bytes.length,sha256:digest(bytes)};
}));
await writeFile(join(dir,'manifest.json'),JSON.stringify({dependencies:allow,files:entries},null,2));
console.log('Built physics lab',entries.length,'files,',entries.reduce((sum,row)=>sum+row.bytes,0),'bytes including native preview');
