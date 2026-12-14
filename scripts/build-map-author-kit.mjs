import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path, { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';
import { mapAssetCatalogVersion, mapAssetDefinitions, mapAuthoringLimits, mapPackageFormat, mapPackageVersion } from '../src/data/map-authoring.js';
import { buildIdentity, releaseMapDirectory, releaseMapPacks } from './build-manifest.mjs';
import { createDeterministicZip } from './deterministic-zip.mjs';

const root = resolve(import.meta.dirname, '..');

function collectRelativeModules(entries) {
  const visited = new Set();
  const stack = [...entries];
  while (stack.length) {
    const rel = stack.pop().split(path.sep).join('/');
    if (visited.has(rel)) continue;
    visited.add(rel);
    const code = readFileSync(join(root, rel), 'utf8');
    const dir = path.posix.dirname(rel);
    for (const match of code.matchAll(/(?:import|export)\s+(?:[^'"]*?\sfrom\s+)?['"](\.[^'"]+)['"]|import\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      const target = match[1] ?? match[2];
      const next = path.posix.normalize(path.posix.join(dir, target));
      if (!next.startsWith('src/')) {
        throw new Error(`Unexpected module dependency outside src/: ${rel} -> ${next}`);
      }
      stack.push(next);
    }
  }
  return [...visited].sort();
}

// The game and the downloadable author kit use the same offline page and catalogue.
export async function makeMapEditorPage({ compact = false } = {}) {
  const template = await readFile(join(root,'src/ui/map-author-editor.html'),'utf8');
  const editor = await esbuild.build({ absWorkingDir:root, entryPoints:[join(root,'src/ui/map-author-editor.js')],
    bundle:true, format:'iife', target:'es2022', write:false, minify:compact, legalComments:'none' });
  const catalog = { version: mapAssetCatalogVersion, assets: mapAssetDefinitions };
  return template.replace('<!-- @catalog -->', () => JSON.stringify(catalog, null, compact ? 0 : 2).replaceAll('<','\\u003c'))
    .replace('<!-- @editor -->', () => '<script>\n'+editor.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script>');
}

export async function makeMapAuthorKit(version) {
  const assetCatalog = { version: mapAssetCatalogVersion, assets: mapAssetDefinitions };
  const examplePerformanceBudget = JSON.parse(await readFile(join(root, 'scripts/fixtures/map-author-budget.json'), 'utf8'));
  const kit = {
    gameVersion: version, mapFormat: mapPackageFormat, mapFormatVersion: mapPackageVersion,
    assetCatalogVersion: mapAssetCatalogVersion, limits: mapAuthoringLimits, examplePerformanceBudget,
  };
  const encode = data => JSON.stringify(data, null, 2) + '\n';
  const catalogMarkdown = ['# FORZERO Public Map Assets', '', 'Game ' + version + ' · Asset catalog ' + mapAssetCatalogVersion, ''];
  for (const [id, asset] of Object.entries(mapAssetDefinitions)) {
    catalogMarkdown.push('## ' + id, '', asset.description, '', asset.collision, '',
      'Available from asset catalogue version ' + asset.since + '.', '',
      '| Parameter | Type | Unit | Default | Allowed values |', '| --- | --- | --- | --- | --- |');
    for (const [parameter, definition] of Object.entries(asset.parameters)) {
      const choices = definition.values?.join(', ') ?? (definition.min !== undefined ? definition.min + ' to ' + definition.max : '—');
      catalogMarkdown.push('| `' + parameter + '` | ' + definition.type + ' | ' + (definition.unit ?? '—') + ' | ' +
        (definition.required ? 'Required' : String(definition.default)) + ' | ' + choices + ' |');
    }
    catalogMarkdown.push('', 'Emitter source in `' + asset.source + '`.', '');
  }
  const html = await makeMapEditorPage();
  const guide=(await readFile(join(root,'src/world/maps/UGC.md'),'utf8'))
    .replaceAll('../../../scripts/fixtures/phone-story.json','phone-story.json')
    .replaceAll('../../ui/phone/','src/ui/phone/');
  const data = [
    ['README.md',guide],
    ['map-editor.html', html],
    ['MAP-KIT.json', encode(kit)],
    ['ASSETS.md', catalogMarkdown.join('\n')],
    ['ASSETS.json', encode(assetCatalog)],
    ['package.json', encode({ private: true, type: 'module' })],
  ];
  const sources = [
    ['phone-story.json','scripts/fixtures/phone-story.json'],
    ['src/ui/phone/shell.js','src/ui/phone/shell.js'],
    ['src/ui/phone/ride-apps.js','src/ui/phone/ride-apps.js'],
    ...releaseMapPacks.map(file => [file, join(releaseMapDirectory, file)]),
    ['LICENSE', 'LICENSE'],
    ...collectRelativeModules(Object.values(mapAssetDefinitions).map(asset => asset.source)).map(file => [file, file]),
  ];
  for (const [name, file] of sources) data.push([name, await readFile(join(root, file))]);
  const checked = data.map(([name, contents]) => ({ name, data: Buffer.from(contents) }));
  return { filename: `forzero-map-author-kit-${version}.zip`, archive: createDeterministicZip(checked) };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const build = buildIdentity(pkg);
  const outOption = process.argv.find(arg => arg.startsWith('--out='));
  const outputDir = resolve(root, outOption ? outOption.slice('--out='.length) : 'dist-v2');
  const { filename, archive } = await makeMapAuthorKit(build.id);
  await mkdir(outputDir, { recursive: true });
  await writeFile(join(outputDir, filename), archive);
  console.log(filename + '  ' + createHash('sha256').update(archive).digest('hex'));
}
