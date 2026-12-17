import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { buildIdentity, buildManifestName, describeBuildFile, mobileBuildFile, readSourceCommit, releaseMapDirectory, releaseMapPacks, stampBuildIdentity } from './build-manifest.mjs';
import { makeMapAuthorKit, makeMapEditorPage } from './build-map-author-kit.mjs';
import { writePagesBuild } from './build-pages.mjs';
import { createDeterministicZip } from './deterministic-zip.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const srcDir = join(root, 'src');
const onlineDir = join(root, 'server');
const build = buildIdentity(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')));
export const VERSION = build.version;

const args = new Set(process.argv.slice(2));
const release = args.has('--release');
const bundleNode = args.has('--bundle-node');
const pages = args.has('--pages');
const minify = release || pages || args.has('--minify');
const outArg = process.argv.find((a) => a.startsWith('--out='));
const outBase = resolve(root, outArg ? outArg.slice('--out='.length) : 'dist-v2');
const desktopDir = join(outBase, 'desktop');
const mobileName = mobileBuildFile(build, release);

const manifestFile = join(outBase, buildManifestName);

function portableNodeInputs() {
  const nodeExe = process.env.FORZERO_NODE_EXE || (process.platform === 'win32' && process.arch === 'x64' ? process.execPath : '');
  if (!nodeExe || !existsSync(nodeExe)) {
    throw new Error('Cannot bundle Windows x64 Node.js runtime: run on win32 x64 or set FORZERO_NODE_EXE');
  }
  const licensePath = process.env.FORZERO_NODE_LICENSE || join(dirname(nodeExe), 'LICENSE');
  if (!existsSync(licensePath)) {
    throw new Error(`Missing Node.js LICENSE: ${licensePath}. Use the LICENSE from the same official Windows x64 archive as node.exe.`);
  }
  const license = readFileSync(licensePath);
  const text = license.toString('utf8');
  if (text.length < 100_000 || !text.startsWith('Node.js is licensed for use as follows:') ||
      !text.includes('The externally maintained libraries used by Node.js are:')) {
    throw new Error(`Expected the complete Node.js LICENSE, including third-party notices: ${licensePath}`);
  }
  return { nodeExe, license };
}

const portableNode = release && bundleNode ? portableNodeInputs() : null;
const t0 = performance.now();
if (esbuild.version !== '0.28.2') throw new Error(`Expected esbuild 0.28.2, found ${esbuild.version}`);

// Keep route metadata directly available. Large survey columns are inline
// strings in the offline bundle, decoded once on their first synchronous read.
const lazySurveys = {
  name:'survey-columns',
  setup(bundler) {
    bundler.onLoad({filter:/(bloomsbury|yuehai)-survey\.json$/},({path})=>{
      const data=JSON.parse(readFileSync(path,'utf8'));
      const delayed=['walk','pavement','grass','parks','trees'];
      if(path.endsWith('bloomsbury-survey.json'))delayed.push('blocks');
      const fields=Object.entries(data).map(([key,value])=>{
        const encoded=JSON.stringify(value);
        return delayed.includes(key)
          ? `get ${key}(){return cache.${key} ??= JSON.parse(${JSON.stringify(encoded)});}`
          : JSON.stringify(key)+':'+encoded;
      });
      return {loader:'js',contents:'const cache={}; export default {'+fields.join(',')+'};'};
    });
  },
};

// 1. Bundle client ESM entry via esbuild
const jsResult = await esbuild.build({
  plugins:!release && !pages && args.has('--lazy-surveys') ? [lazySurveys] : [],
  stdin: { contents: "import { startRuntime } from './src/runtime.js'; startRuntime(forzeroRuntime);", resolveDir: root },
  define: { 'import.meta.forzeroSix': 'true', 'import.meta.forzeroStudio':'false',
    'import.meta.forzeroPassProbe': String(!release && !pages && args.has('--profile-passes')),
    'import.meta.mapEditorPage': JSON.stringify(await makeMapEditorPage({ compact:true })) },
  banner: { js: '(function forzeroRuntime() {' },
  footer: { js: '})();' },
  bundle: true,
  format: 'iife',
  target: 'es2022',
  write: false,
  minify,
  metafile: true,
});
const gameJs = jsResult.outputFiles[0].text;

// 2. Bundle CSS via esbuild
const cssResult = await esbuild.build({
  entryPoints: [join(srcDir, 'styles/main.css')],
  bundle: true,
  write: false,
  minify,
});
const styleCss = cssResult.outputFiles[0].text;

// 3. Assemble HTML (desktop split & mobile standalone)
const readText = file => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const htmlTpl = stampBuildIdentity(readText(join(srcDir, 'index.html')), build, { labels: 2, file: 'src/index.html' });
const desktopHtml = htmlTpl
  .replace('<head>', '<head>\n<meta name="forzero-platform" content="desktop-6">')
  .replace('<!-- @style -->', () => '<link rel="stylesheet" href="style.css">')
  .replace('<!-- @script -->', () => '<script src="game.js"></script>');

const mobileHtml = htmlTpl
  .replace('<head>', '<head>\n<meta name="forzero-platform" content="mobile-6">')
  .replace('<!-- @style -->', () => `<style>\n${styleCss.trimEnd()}\n</style>`)
  .replace('<!-- @script -->', () => `<script>\n${gameJs.trimEnd()}\n</script>`);

// 4. Collect outputs before checking whether this fork release already exists.
const desktopFiles = new Map([['index.html', desktopHtml], ['style.css', styleCss], ['game.js', gameJs]]);
const serverCopies = [
  ['server.mjs', 'server.mjs', '\n'],
  ['room-rules.cjs', 'room-rules.cjs', '\n'],
  ['district-chase.cjs', 'district-chase.cjs', '\n'],
  ['route-rules.cjs', 'route-rules.cjs', '\n'],
  ['README.md', 'README.md', '\n'],
  ['start-game.bat', '启动游戏.bat', '\r\n'],
];
for (const [srcName, dstName, eol] of serverCopies) {
  const source = readText(join(onlineDir, srcName));
  const text = srcName === 'README.md' ? stampBuildIdentity(source, build, { labels: 2, ids: 1, file: 'server/README.md' }) : source;
  desktopFiles.set(dstName, eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text);
}
for (const name of ['tuning-190.cjs', 'shared-rules.cjs', 'maps.cjs', 'district-rules.cjs', 'district-scenes.cjs', 'skin-v2.cjs', 'skin-bases.cjs', 'skin-surfaces.cjs']) {
  desktopFiles.set(name, readText(join(srcDir, 'data', name)));
}
const hostedMaps = await esbuild.build({
  absWorkingDir:root, entryPoints: [join(onlineDir, 'map-packages.mjs')], bundle: true, platform: 'node', format: 'esm', write: false, target: 'node22',
});
desktopFiles.set('map-packages.mjs', hostedMaps.outputFiles[0].text);
desktopFiles.set('sound/README.txt', readText(join(onlineDir, 'sound-readme.txt')).replace(/\n/g, '\r\n'));

const releaseFiles = new Map();
if (release) {
  desktopFiles.set('LICENSE', readText(join(root, 'LICENSE')));
  const entries = [...desktopFiles].map(([name, data]) => ({ name, data }));
  if (portableNode) {
    releaseFiles.set(`forzero-budget-windows-x64-${build.id}.zip`, createDeterministicZip([
      ...entries,
      { name: 'runtime/node.exe', source: portableNode.nodeExe },
      { name: 'runtime/NODE-LICENSE.txt', data: portableNode.license },
    ]));
  }
  releaseFiles.set(`forzero-budget-${build.id}.zip`, createDeterministicZip(entries));
  releaseFiles.set(mobileName, Buffer.from(mobileHtml));
  const kit = await makeMapAuthorKit(build.id);
  releaseFiles.set(kit.filename, kit.archive);
  for (const file of releaseMapPacks) releaseFiles.set(file, readFileSync(join(root, releaseMapDirectory, file)));
}

mkdirSync(outBase, { recursive: true });
for (const [file, data] of releaseFiles) writeFileSync(join(outBase, file), data);

const sourceCommit = readSourceCommit(process.env.FORZERO_SOURCE_COMMIT);
const manifestVersion = { version: VERSION, buildId: build.id, ...(sourceCommit ? { sourceCommit } : {}) };
writeFileSync(manifestFile, JSON.stringify({ ...manifestVersion, kind: 'incomplete' }));
mkdirSync(join(desktopDir, 'sound'), { recursive: true });
for (const [name, data] of desktopFiles) writeFileSync(join(desktopDir, name), data);
if (!release) writeFileSync(join(outBase, mobileName), mobileHtml);
if (pages) writePagesBuild(outBase, srcDir, { html:desktopHtml, css:styleCss, script:gameJs });

const mobile = describeBuildFile(outBase, mobileName);
const artifacts = [...releaseFiles.keys()].map(name => describeBuildFile(outBase, name));
const manifest = { ...manifestVersion, kind: release ? 'release' : 'development', mobile, artifacts };
writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
for (const {file, bytes} of artifacts) console.log(`  ${file}: ${bytes} bytes`);

const elapsedMs = Math.round(performance.now() - t0);
const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 12);

console.log(`Built ${build.label} (${minify ? 'minified' : 'standard'}) in ${elapsedMs} ms -> ${outBase}`);
console.log(`  desktop/index.html: ${Buffer.byteLength(desktopHtml)} bytes (${sha(desktopHtml)})`);
console.log(`  desktop/style.css:  ${Buffer.byteLength(styleCss)} bytes (${sha(styleCss)})`);
console.log(`  desktop/game.js:    ${Buffer.byteLength(gameJs)} bytes (${sha(gameJs)})`);
console.log(`  mobile.html:        ${Buffer.byteLength(mobileHtml)} bytes (${sha(mobileHtml)})`);
const topInputs = Object.entries(jsResult.metafile?.inputs ?? {})
  .sort((a, b) => b[1].bytes - a[1].bytes)
  .slice(0, 6);
if (topInputs.length) {
  console.log('  top source inputs:  ' + topInputs.map(([file, info]) => `${file.replace(/^src[\\/]/, '')} (${(info.bytes / 1024).toFixed(1)} KB)`).join(', '));
}
