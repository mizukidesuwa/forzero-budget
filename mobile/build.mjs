// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { android, apk, appId, checkWeb, digest, json, nativeWeb, prepareWeb, reports, root } from './offline.mjs';

const args = process.argv.slice(2);
const home = join(root, '.tools');
const wrapper = '7d3a4ac4de1c32b59bc6a4eb8ecb8e612ccd0cf1ae1e99f66902da64df296172';
const distribution = 'bd71102213493060956ec229d946beee57158dbd89d0e62b91bca0fa2c5f3531';
/** @type {NodeJS.ProcessEnv} */
const env = {
  ...process.env, CI:'true', USERPROFILE:home, HOME:home, GRADLE_USER_HOME:join(root,'.gradle'),
  ANDROID_USER_HOME:join(root,'.android'),
};
delete env.ANDROID_SDK_HOME;

/** @param {string} cmd @param {string[]} argv @param {string} cwd @param {string} label */
function run(cmd, argv, cwd, label) {
  const log = join(reports, label + '.log');
  const result = spawnSync(cmd, argv, { cwd, env, windowsHide:true, maxBuffer:32*1024*1024 });
  writeFileSync(log, Buffer.concat([result.stdout ?? Buffer.alloc(0), result.stderr ?? Buffer.alloc(0)]));
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    throw new Error(label + ' failed. See ' + log);
  }
}

/** @param {string} path @param {string} before @param {string} after */
function patch(path, before, after) {
  const file = join(android, path);
  const content = readFileSync(file, 'utf8');
  if (content.includes(after)) return;
  assert.equal(content.split(before).length, 2, 'Unexpected Android template ' + path);
  writeFileSync(file, content.replace(before, () => after));
}

function syncAndroid() {
  mkdirSync(home, { recursive:true });
  const cli = join(root, 'node_modules/@capacitor/cli/bin/capacitor');
  if (!existsSync(android)) run(process.execPath, [cli,'add','android'], root, 'cap-add');
  assert.ok(lstatSync(android).isDirectory());
  const main = join(android, 'app/src/main');
  const java = join(main, 'java', ...appId.split('.'));
  assert.match(readFileSync(join(android, 'app/build.gradle'), 'utf8'), /applicationId "io\.forzero\.six\.dev"/);
  assert.equal(digest(join(android, 'gradle/wrapper/gradle-wrapper.jar')), wrapper);
  patch('gradle/wrapper/gradle-wrapper.properties', 'gradle-8.14.3-all.zip',
    'gradle-8.14.3-bin.zip\ndistributionSha256Sum=' + distribution);
  patch('app/build.gradle', 'versionName "1.0"', 'versionName "6.0.0-dev.1"');
  patch('app/build.gradle', 'android {', 'android {\n    buildToolsVersion "36.0.0"');
  patch('build.gradle', 'allprojects {', 'subprojects { project ->\n' +
    '    project.pluginManager.withPlugin("com.android.library") {\n' +
    '        project.android.buildToolsVersion = "36.0.0"\n    }\n}\n\nallprojects {');
  patch('app/src/main/AndroidManifest.xml', 'android:allowBackup="true"', 'android:allowBackup="false"');
  for (const key of ['icon','roundIcon']) patch('app/src/main/AndroidManifest.xml',
    'android:' + key + '="@mipmap/ic_launcher' + (key === 'icon' ? '' : '_round') + '"',
    'android:' + key + '="@drawable/forzero"');
  patch('app/src/main/res/values/styles.xml', '<item name="android:background">@drawable/splash</item>',
    '<item name="windowSplashScreenBackground">#0b0d0f</item>\n        <item name="windowSplashScreenAnimatedIcon">@drawable/forzero</item>');
  const drawables = join(main, 'res/drawable-nodpi');
  mkdirSync(drawables, { recursive:true });
  copyFileSync(join(root,'../src/pages/icon-512.png'), join(drawables,'forzero.png'));
  for (const file of ['MainActivity.java','ForzeroSave.java']) copyFileSync(join(root,'native',file), join(java,file));
  run(process.execPath, [cli,'sync','android'], root, 'cap-sync');
  checkWeb(nativeWeb);
  const assets = join(main, 'assets');
  assert.deepEqual(json(join(assets,'capacitor.config.json')), json(join(root,'capacitor.config.json')));
  /** @type {Array<{pkg:string}>} */
  const plugins = json(join(assets,'capacitor.plugins.json'));
  assert.deepEqual(plugins.map(p => p.pkg), ['@capacitor/app']);
}

function assemble() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT ||
    (existsSync(join(home,'sdk/platforms/android-36/android.jar')) && join(home,'sdk')) ||
    (process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Android/Sdk') : join(home, 'sdk'));
  const missing = ['platforms/android-36/android.jar', 'build-tools/36.0.0/source.properties',
    'licenses/android-sdk-license'].filter(file => !existsSync(join(sdk,file)));
  if (missing.length) {
    process.exitCode = 3;
    throw new Error('Missing Android SDK components or license. ' + missing.join(', '));
  }
  env.ANDROID_HOME = sdk;
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin/java') : 'java';
  run(java, ['-Duser.home=' + home, '-classpath', 'gradle/wrapper/gradle-wrapper.jar',
    'org.gradle.wrapper.GradleWrapperMain','--no-daemon', '-Pandroid.builder.sdkDownload=false', ':app:assembleDebug'],
    android, 'gradle-debug');
  assert.ok(lstatSync(apk).size > 0);
  return { apk, sha256:digest(apk) };
}

mkdirSync(reports, {recursive:true});
const output = join(reports,'build.json');
/** @type {Record<string,unknown>} */
const result = { web:'pending', android:'not-requested', debug:'not-requested', report:output };
let phase = 'web';
try {
  assert.ok(args.length === 0 || args.length === 1 && ['--sync','--apk'].includes(args[0]), 'Expected --sync or --apk');
  const manifest = await prepareWeb();
  result.web = 'passed';
  result.bytes = manifest.bytes;
  result.manifest = digest(join(reports,'assets.json'));
  if (args.length) {
    phase = 'android';
    syncAndroid();
    result.android = 'synced';
  }
  if (args.includes('--apk')) {
    phase = 'debug';
    Object.assign(result, assemble(), { debug:'built' });
  }
} catch (error) {
  process.exitCode ??= 1;
  result[phase] = process.exitCode === 3 ? 'environment-missing' : 'failed';
  result.error = String(error).slice(0,300);
  writeFileSync(join(reports,'build-error.log'), error instanceof Error ? error.stack ?? error.message : String(error));
}
writeFileSync(output, JSON.stringify(result,null,2) + '\n');
if (args.includes('--apk')) writeFileSync(join(reports,'apk.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
