// @ts-check
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { describeBuildFile, readBuildManifest } from '../scripts/build-manifest.mjs';

export const root = import.meta.dirname;
export const web = join(root, 'www');
export const reports = join(root, 'reports');
export const android = join(root, 'android');
export const appId = 'io.forzero.six.dev';
export const apk = join(android, 'app/build/outputs/apk/debug/app-debug.apk');
export const nativeWeb = join(android, 'app/src/main/assets/public');
const source = resolve(root, '..');
const bundle = join(source, 'dist-v2');
const runtime = new Map([
  ['@capacitor/android', ['8.7.1', 'MIT', 'LICENSE']],
  ['@capacitor/app', ['8.1.2', 'MIT', 'LICENSE']],
  ['@capacitor/core', ['8.7.1', 'MIT', 'LICENSE']],
  ['tslib', ['2.9.1', '0BSD', 'LICENSE.txt']],
]);
const files = ['index.html', 'game.js', 'style.css', 'shell.js', 'NOTICE.txt', 'LICENSE'];
const permissions = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self' https: blob:; object-src 'none'; base-uri 'none'; frame-src 'self' blob:";

/** @param {string} file */
export function digest(file) { return createHash('sha256').update(readFileSync(file)).digest('hex'); }

/** @param {string} file */
export function json(file) { return JSON.parse(readFileSync(file, 'utf8')); }

/** @param {string} directory @param {string[]} allowed */
function restrict(directory, allowed) {
  assert.ok(lstatSync(directory).isDirectory(), 'Expected a local directory at ' + directory);
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    assert.ok(allowed.includes(entry.name) && entry.isFile(), 'Unexpected web resource ' + entry.name);
  }
}

/** @param {Record<string,{dev?:boolean,version:string,license:string,resolved:string,integrity:string}>} packages */
export function auditPackages(packages) {
  const notices = [];
  const installed = [];
  for (const [dir, item] of Object.entries(packages)) {
    if (!dir) continue;
    assert.ok(/^https:\/\/registry\.npmjs\.org\//.test(item.resolved) && /^sha512-/.test(item.integrity), dir);
    assert.ok(['MIT','ISC','BlueOak-1.0.0','0BSD','Unlicense','Apache-2.0'].includes(item.license), dir);
    if (item.dev) continue;
    const name = dir.slice('node_modules/'.length);
    const pin = runtime.get(name);
    assert.ok(dir.startsWith('node_modules/') && pin, 'Unreviewed runtime dependency ' + dir);
    const [version, license, filename] = pin;
    const actual = json(join(root, dir, 'package.json'));
    assert.deepEqual([item.version, item.license, actual.name, actual.version, actual.license],
      [version, license, name, version, license]);
    const notice = readFileSync(join(root, dir, filename), 'utf8');
    assert.match(notice, /Copyright/i);
    notices.push(name + ' ' + version + ' (' + license + ')\n' + notice);
    installed.push({ name, version, license, integrity:item.integrity });
  }
  assert.equal(installed.length, runtime.size);
  assert.equal(packages['node_modules/@capacitor/cli'].version, '8.7.1');
  return { installed, text:notices.join('\n\n') };
}

/** @param {string} html */
export function assertLocalPage(html) {
  assert.ok(html.includes('name="forzero-platform" content="mobile-6"'));
  assert.ok(html.includes(permissions));
  const resources = [...html.matchAll(/<(?:link|script|img|audio|video|iframe|source)\b[^>]*?\s(?:src|href)="([^"]*)"/gi)]
    .map(m => m[1]).filter(url => !url.startsWith('data:'));
  assert.deepEqual(resources, ['style.css', 'shell.js', 'game.js']);
  assert.equal(html.includes('forzero-installation'), false);
  assert.ok(html.includes('viewport-fit=cover'));
}

/** @param {string} directory */
export function checkWeb(directory = web) {
  const native = directory === nativeWeb;
  restrict(directory, native ? [...files, 'cordova.js', 'cordova_plugins.js'] : files);
  if (native) for (const file of ['cordova.js', 'cordova_plugins.js']) {
    assert.equal(readFileSync(join(directory, file)).length, 0, 'Unexpected Cordova plugin');
  }
  const manifest = json(join(reports, 'assets.json'));
  assert.deepEqual(files.map(file => describeBuildFile(directory, file)), manifest.assets);
  assertLocalPage(readFileSync(join(directory, 'index.html'), 'utf8'));
  assert.equal(manifest.lock, digest(join(root, 'package-lock.json')));
  for (const file of ['game.js', 'style.css']) {
    assert.equal(digest(join(directory, file)), digest(join(bundle, 'desktop', file)), 'Rebuild mobile ' + file);
  }
  return manifest;
}

export async function prepareWeb() {
  const pkg = json(join(source, 'package.json'));
  const input = readBuildManifest(bundle, pkg);
  assert.equal(input.kind, 'development');
  const lock = join(root, 'package-lock.json');
  const {installed, text} = auditPackages(json(lock).packages);
  const config = json(join(root, 'capacitor.config.json'));
  assert.equal(config.appId, appId);
  assert.equal(config.webDir, 'www');
  assert.deepEqual(config.server, { hostname:'localhost', androidScheme:'https', cleartext:false });
  assert.equal(config.android.allowMixedContent, false);
  mkdirSync(web, {recursive:true});
  restrict(web, files);
  mkdirSync(reports, {recursive:true});
  const shell = await build({
    entryPoints:[join(root, 'shell.js')], bundle:true, write:false, minify:true, target:'es2022', metafile:true,
  });
  for (const file of Object.keys(shell.metafile.inputs)) {
    const rel = resolve(file).replaceAll('\\', '/');
    assert.ok(rel === join(root, 'shell.js').replaceAll('\\', '/') ||
      [...runtime.keys()].some(name => rel.startsWith(join(root, 'node_modules', name).replaceAll('\\', '/') + '/')),
      'Unexpected shell module ' + file);
  }
  assert.equal(shell.outputFiles.length, 1);
  const desktop = join(bundle, 'desktop');
  const html = readFileSync(join(desktop, 'index.html'), 'utf8')
    .replace('<meta name="forzero-platform" content="desktop-6">', '')
    .replace('<small lang="en">'+input.version+'</small>', '<small lang="en">6.0 Dev</small>')
    .replace('<meta charset="utf-8">', '$&\n<meta name="forzero-platform" content="mobile-6">\n' +
      '<meta http-equiv="Content-Security-Policy" content="' + permissions + '">')
    .replace('<script src="game.js">', '<script src="shell.js"></script>\n$&');
  assertLocalPage(html);
  for (const name of ['game.js', 'style.css']) copyFileSync(join(desktop, name), join(web, name));
  copyFileSync(join(source, 'LICENSE'), join(web, 'LICENSE'));
  writeFileSync(join(web, 'index.html'), html);
  writeFileSync(join(web, 'shell.js'), shell.outputFiles[0].contents);
  writeFileSync(join(web, 'NOTICE.txt'), text);
  const assets = files.map(file => describeBuildFile(web, file));
  const bytes = assets.reduce((sum, f) => sum + f.bytes, 0);
  const manifest = { appId, base:input.buildId, lock:digest(lock), installed, bytes, assets };
  writeFileSync(join(reports, 'assets.json'), JSON.stringify(manifest, null, 2) + '\n');
  return checkWeb();
}
