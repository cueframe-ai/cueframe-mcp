// A job outside a GitHub environment runs for any pushed branch, so it may read only the repository-level secrets
// below. The release App key (which can push tags and write main's release branch) and the MCP registry publishing
// key live in the `release` environment, whose deployment policy admits only main and staging. The npm publish jobs
// read no secret, but npm's trusted publisher names `release`, so they mint their OIDC publish token there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';

const DIR = new URL('../.github/workflows/', import.meta.url);
const workflows = Object.fromEntries(
  readdirSync(DIR)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => [name, parse(readFileSync(new URL(name, DIR), 'utf8'))]),
);

const REPOSITORY_SECRETS = new Set(['GITHUB_TOKEN']);
const RELEASE_SECRET = /^(RELEASE_APP_|MCP_PUBLISHER_)/;

const secretsIn = (value) => [...JSON.stringify(value ?? {}).matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]);
const environmentOf = (job) => (typeof job.environment === 'string' ? job.environment : job.environment?.name);

// Evaluates a workflow expression for one event. A workflow_run payload field reads as undefined and compares
// unequal; a `needs` output is unknown and assumed to let the job run.
const evaluate = (expression, eventName) => {
  let js = String(expression).replace(/^\$\{\{\s*|\s*\}\}$/g, '');
  js = js.replace(/github\.event\.workflow_run\.\w+/g, 'undefined').replace(/needs\.[\w.-]+/g, '"unknown"');
  js = js.replaceAll('github.event_name', JSON.stringify(eventName)).replace(/github\.(ref|sha)\b/g, '"refs/pull/1/merge"');
  js = js.replaceAll('always()', 'true').replaceAll("'", '"');
  assert.match(js, /^[\w" =!&|()./-]*$/, js);
  return Function(`"use strict"; return (${js})`)();
};
// The environment a job enters on an event; an empty name, which an expression may produce, is none.
const environmentOn = (job, eventName) => {
  const name = environmentOf(job);
  if (name === undefined) return undefined;
  return (/^\$\{\{/.test(name) ? evaluate(name, eventName) : name) || undefined;
};
// Whether a job can run on an event: its own `if` (default success()) and every job it needs.
const runsOn = (jobsById, id, eventName) => {
  const job = jobsById[id];
  const own = job.if === undefined || Boolean(evaluate(job.if, eventName));
  if (!own || String(job.if ?? '').includes('always()')) return own;
  return [job.needs ?? []].flat().every((need) => runsOn(jobsById, need, eventName));
};

const jobs = Object.entries(workflows).flatMap(([name, workflow]) =>
  Object.entries(workflow.jobs ?? {}).map(([id, job]) => ({ key: `${name}/${id}`, workflow, job })));

test('the scan sees the release jobs that read secrets', () => {
  const readers = jobs.filter(({ workflow, job }) => [...secretsIn(workflow.env), ...secretsIn(job)].length > 0).map(({ key }) => key);
  for (const key of ['publish-npm.yml/version-pr', 'publish-npm.yml/tag', 'publish-npm.yml/registry']) assert.ok(readers.includes(key), key);
});

test('a job outside an environment reads only repository-level secrets', () => {
  for (const { key, workflow, job } of jobs) {
    if (environmentOf(job) === 'release') continue;
    const extra = [...secretsIn(workflow.env), ...secretsIn(job)].filter((name) => !REPOSITORY_SECRETS.has(name));
    assert.deepEqual([...new Set(extra)], [], `${key} reads environment secrets without entering an environment`);
  }
});

test('jobs enter only the release environment', () => {
  for (const { key, job } of jobs) {
    for (const event of ['workflow_run', 'push', 'pull_request']) {
      const name = environmentOn(job, event);
      if (name !== undefined) assert.equal(name, 'release', `${key} on ${event}`);
    }
  }
});

test('no pull request run enters the release environment', () => {
  for (const [file, workflow] of Object.entries(workflows)) {
    for (const [id, job] of Object.entries(workflow.jobs ?? {})) {
      if (environmentOn(job, 'pull_request') === undefined) continue;
      assert.equal(runsOn(workflow.jobs, id, 'pull_request'), false, `${file}/${id} enters release on a pull request`);
    }
  }
});

test('only release jobs of publish-npm.yml hold the release App and registry publishing keys', () => {
  for (const { key, workflow, job } of jobs) {
    if (![...secretsIn(workflow.env), ...secretsIn(job)].some((name) => RELEASE_SECRET.test(name))) continue;
    assert.match(key, /^publish-npm\.yml\//, key);
    assert.equal(environmentOf(job), 'release', key);
  }
});

test('every job that can mint an OIDC token publishes from release, the environment its npm trusted publisher names', () => {
  const minters = jobs.filter(({ job }) => job.permissions?.['id-token'] === 'write').map(({ key }) => key);
  assert.deepEqual(minters.sort(), ['publish-npm.yml/publish', 'publish-npm.yml/staging-snapshot']);
  const { publish, 'staging-snapshot': staging } = workflows['publish-npm.yml'].jobs;
  assert.equal(environmentOn(publish, 'workflow_run'), 'release', 'publish on main');
  assert.equal(environmentOn(staging, 'push'), 'release', 'staging-snapshot on a staging push');
  assert.equal(environmentOn(staging, 'pull_request'), undefined, 'the staging-snapshot rehearsal');
  for (const job of [publish, staging]) assert.deepEqual(secretsIn(job), []);
});
