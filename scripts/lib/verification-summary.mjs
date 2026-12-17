// @ts-check
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checks, localPerformanceChecks } from '../verification-catalog.mjs';
import { buildStamp, inputIdentity, previousResults, sha } from './verification-inputs.mjs';

/**
 * @typedef {{id:string, args:string[], npm?:boolean, env?:Record<string,string>}} Step
 * @typedef {{plan:Step[], files:string[], base?:string, separate?:string[], scope?:{modules:string[], unknown:string[], localPerformance:string[], full:boolean}|null}} Suite
 * @typedef {{id:string,status:string,durationMs?:number,exitCode?:number|null,bytes?:number,sha256?:string,log?:string,reason?:string,reproduce?:string}} Result
 */

/** @param {Step} check */
function reproduction(check) {
  if (check.npm) return 'npm ' + check.args.join(' ');
  const id = check.id === 'four-player' && check.args === checks['multiplayer-host'].args ? 'multiplayer-host' : check.id;
  if (!Object.hasOwn(checks, id) || check.args.includes('--hardware')) return 'node ' + check.args.join(' ');
  const part = check.args.find(arg => arg.startsWith('--part='));
  return 'node scripts/verify-all.mjs --skip-build --check=' + id + (part ? ' ' + part : '');
}

/** @param {string} output @param {number|null} code @param {Error|undefined} error */
function outcome(output, code, error) {
  const marker = /^\[(SKIP|UNAVAILABLE|INCOMPARABLE)\]\s*(.*)$/im.exec(output);
  if (marker) return { status: marker[1].toUpperCase() === 'SKIP' ? 'skipped' : marker[1].toLowerCase(), reason:marker[2] || marker[1] };
  if (code === 0 && output.trim()) return {status:'passed'};
  const reason = error?.message ?? output.match(/^(?:\w*Error\b.*|npm error\b.*|.*\berror TS\d+:.*|.*\s+error\s{2,}.*|\[FAIL\].*)$/im)?.[0] ??
    output.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? (code === 0 ? 'Missing check output' : 'No child diagnostics');
  const status = /ENOENT|ERR_MODULE_NOT_FOUND|cannot find (?:module|package)|No test browser could start|hardware WebGL (?:renderer is )?required|is not recognized as an internal/i.test(reason) ? 'unavailable' :
    /insufficient valid|incomparable|not comparable|mismatched renderer|incomplete ride|need equal groups/i.test(reason) ? 'incomparable' : 'failed';
  return {status, reason:reason.slice(0, 420)};
}

/** The same child and arguments are used for both output modes. File descriptors avoid pipe limits.
 * @param {string} root @param {Step} check @param {string|undefined} directory @returns {Result} */
function execute(root, check, directory) {
  const start = Date.now();
  const log = directory && join(directory, check.id + '.log');
  const fd = log ? openSync(log, 'wx') : undefined;
  const npmCli = check.npm && process.env.npm_execpath;
  const directNpm = check.npm && !npmCli;
  let result;
  try {
    result = spawnSync(directNpm ? 'npm' : process.execPath, npmCli ? [npmCli, ...check.args] : check.args, {
      cwd: root, stdio: fd === undefined ? 'inherit' : ['inherit', fd, fd],
      shell: Boolean(directNpm && process.platform === 'win32'),
      ...(check.env ? { env: { ...process.env, ...check.env } } : {}),
    });
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  const row = {id:check.id, durationMs:Date.now() - start, exitCode:result.status};
  const reproduce = reproduction(check);
  if (!log) return { ...row, status:result.status === 0 ? 'passed' : 'failed', reproduce };
  try {
    const raw = readFileSync(log);
    const state = outcome(raw.toString(), result.status, result.error);
    return { ...row, log, bytes:raw.length, sha256:sha(raw), ...state, ...(state.status === 'passed' ? {} : {reproduce}) };
  } catch (error) {
    return { ...row, log, status:'failed', reason:String(error), reproduce };
  }
}

/** @param {string} root @param {string[]} args @param {()=>Suite} prepare @returns {number} */
export function runVerification(root, args, prepare) {
  const start = Date.now();
  const brief = args.includes('--json') || args.includes('--summary');
  const dry = args.includes('--dry-run');
  const parent = join(root, 'dist-v2', process.env.FORZERO_VERIFY_FIXTURES === '1' ? 'verification-tests' : 'verification');
  const previous = args.find(arg => arg.startsWith('--reuse='))?.slice('--reuse='.length);
  const command = 'node scripts/verify-all.mjs ' + args.map(arg =>
    /^[\w=./\\:-]+$/.test(arg) ? arg : "'" + arg.replaceAll("'", "''") + "'").join(' ');
  /** @type {Result[]} */
  const results = [];
  /** @type {Suite} */
  let suite = {plan:[], files:[]};
  let directory, identity, buildBefore;
  /** @type {Result|undefined} */
  let failure;
  try {
    if (brief) {
      mkdirSync(parent, {recursive:true});
      directory = mkdtempSync(join(parent, start + '-'));
    }
    suite = prepare();
    if (dry && !brief) {
      console.log(JSON.stringify(suite.plan, null, 2));
      return 0;
    }
    if (brief) {
      identity = inputIdentity(root);
      buildBefore = buildStamp(root);
    }
    const reuse = identity && previous ? previousResults(parent, previous, identity) : new Map();
    if (!dry) for (const check of suite.plan) {
      if (!brief) console.log('[RUN ' + (results.length + 1) + '/' + suite.plan.length + '] ' + check.id);
      /** @type {Result} */
      const row = reuse.has(check.id) ? {id:check.id, status:'reused', log:reuse.get(check.id)} : execute(root, check, directory);
      results.push(row);
      if (!brief) {
        const elapsed = ((row.durationMs ?? 0) / 1000).toFixed(2);
        if (row.status !== 'passed') {
          console.error('[FAIL] ' + check.id + ' (' + elapsed + 's, exit ' + (row.exitCode ?? 'null') + ')');
          console.error('Reproduce: ' + row.reproduce);
          return row.exitCode ?? 1;
        }
        console.log('[PASS] ' + check.id + ' (' + elapsed + 's)');
      }
      if (row.status !== 'passed' && row.status !== 'reused') {
        failure = row;
        break;
      }
    }
    if (!brief) {
      console.log('Verification passed: ' + suite.plan.length + ' checks in ' + ((Date.now() - start) / 1000).toFixed(2) + 's.');
      return 0;
    }
  } catch (error) {
    if (!brief) throw error;
    const state = outcome(String(error), 1, error instanceof Error ? error : undefined);
    failure = {id: directory ? 'plan' : 'report', ...state, reproduce:command};
    if (directory) {
      try {
        writeFileSync(join(directory, 'error.log'), error instanceof Error ? error.stack ?? error.message : String(error));
      } catch (writeError) {
        failure.reason += ' / ' + String(writeError);
      }
    }
  }

  const hardware = [...new Set([...(suite.separate ?? []),
    ...suite.plan.filter(check => localPerformanceChecks.has(check.id) && !check.args.includes('--hardware')).map(check => check.id)])];
  const status = failure?.status ?? (dry ? 'planned' : 'passed');
  const exitCode = failure ? failure.exitCode || 1 : 0;
  const counts = { passed:0, reused:0, failed:0, unavailable:0, incomparable:0, skipped:0 };
  if (!dry) for (const check of suite.plan.slice(results.length)) results.push({id:check.id, status:'skipped'});
  const observed = failure && !results.includes(failure) ? [...results, failure] : results;
  for (const key of Object.keys(counts)) Object.assign(counts, { [key]:observed.filter(row => row.status === key).length });
  const summary = {
    status, exitCode, counts, hardware, failure, durationMs:Date.now() - start,
    rawBytes:results.reduce((sum,row) => sum + (row.bytes ?? 0), 0),
    ...(suite.scope?.full ? {full:true, unknown:suite.scope.unknown.slice(0,5)} : {}),
    ...(dry ? {plan:suite.plan.map(row => row.id), modules:suite.scope?.modules} : {}),
  };
  try {
    if (!directory) throw Error(failure?.reason);
    const stable = !dry && !!identity?.tree && isDeepStrictEqual(identity, inputIdentity(root));
    if (counts.reused && !stable) throw Error('Inputs changed during verification. Rerun without --reuse.');
    const report = join(directory, 'report.json');
    const detail = { ...summary, schema:1, start, identity, stable, args, buildBefore, buildAfter:buildStamp(root), suite, results };
    const encoded = JSON.stringify(detail, null, 2);
    writeFileSync(report, encoded, {flag:'wx'});
    if (readFileSync(report, 'utf8') !== encoded) {
      throw Error('Incomplete verification report');
    }
    console.log(JSON.stringify({ ...summary, report }));
    return exitCode;
  } catch (error) {
    console.log(JSON.stringify({status:'failed', exitCode:exitCode || 1, failure:failure ??
      {id:'report', reason:String(error), reproduce:command}, reportError:String(error), directory}));
    return exitCode || 1;
  }
}
