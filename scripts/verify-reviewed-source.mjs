import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readSourceCommit } from './build-manifest.mjs';

const repository = process.env.GITHUB_REPOSITORY;
const token = process.env.GH_TOKEN;
const tag = process.env.FORZERO_RELEASE_TAG;
assert.match(repository ?? '', /^[\w.-]+\/[\w.-]+$/);
assert.ok(token, 'GitHub Actions authentication is required');
if (tag) assert.match(tag, /^v\d+\.\d+\.\d+$/);

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const ref = tag ? `refs/tags/${tag}` : 'HEAD';
const source = readSourceCommit(git('rev-parse', `${ref}^{commit}`));
git('merge-base', '--is-ancestor', source, 'refs/remotes/origin/main');

async function get(endpoint) {
  const response = await fetch(`https://api.github.com/repos/${repository}/${endpoint}`, {
    redirect: 'error',
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    signal: AbortSignal.timeout(20_000),
  });
  assert.ok(response.ok, `Could not read GitHub verification records (${response.status}): ${endpoint}`);
  return response.json();
}

const pulls = await get(`commits/${source}/pulls?per_page=100`);
const pull = pulls.find(pr => pr.merged_at && pr.merge_commit_sha === source &&
  pr.base.ref === 'main' && pr.base.repo.full_name.toLowerCase() === repository.toLowerCase());
assert.ok(pull && Number.isSafeInteger(pull.number), 'Expected the merge commit of a reviewed PR into main');
const reviewed = readSourceCommit(pull.head.sha);
assert.ok(reviewed, 'The merged PR must identify its reviewed head');
git('fetch', '--no-tags', 'origin', `refs/pull/${pull.number}/head`);
assert.equal(git('rev-parse', 'FETCH_HEAD'), reviewed, 'The merged PR head changed');
assert.equal(git('rev-parse', `${source}^{tree}`), git('rev-parse', `${reviewed}^{tree}`),
  'The merged source differs from the reviewed tree');

const query = new URLSearchParams({ event: 'pull_request', head_sha: reviewed, per_page: '100' });
const { workflow_runs: runs } = await get(`actions/workflows/ci.yml/runs?${query}`);
for (const run of runs) {
  if (run.head_sha !== reviewed || run.event !== 'pull_request' || run.status !== 'completed' || run.conclusion !== 'success') continue;
  const { jobs } = await get(`actions/runs/${run.id}/jobs?per_page=100`);
  if (jobs.some(job => job.name === 'Required checks' && job.conclusion === 'success')) {
    console.log(`Reused Required checks from PR #${pull.number} for ${source}.`);
    process.exit(0);
  }
}
throw Error(`No successful Required checks for the reviewed head of PR #${pull.number}`);
