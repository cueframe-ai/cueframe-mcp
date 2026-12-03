// A job outside a GitHub environment runs for any pushed branch, so it may read only the repository-level secrets
// below. The release App key (which can push tags and write main's release branch) and the MCP registry publishing
// key live in the `release` environment, whose deployment policy admits only main.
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

const jobs = Object.entries(workflows).flatMap(([name, workflow]) =>
  Object.entries(workflow.jobs ?? {}).map(([id, job]) => ({ key: `${name}/${id}`, workflow, job })));

test('the scan sees the release jobs that read secrets', () => {
  const readers = jobs.filter(({ workflow, job }) => [...secretsIn(workflow.env), ...secretsIn(job)].length > 0).map(({ key }) => key);
  for (const key of ['publish-npm.yml/version-pr', 'publish-npm.yml/tag', 'publish-npm.yml/registry']) assert.ok(readers.includes(key), key);
});

test('a job outside an environment reads only repository-level secrets', () => {
  for (const { key, workflow, job } of jobs) {
    if (job.environment !== undefined) continue;
    const extra = [...secretsIn(workflow.env), ...secretsIn(job)].filter((name) => !REPOSITORY_SECRETS.has(name));
    assert.deepEqual([...new Set(extra)], [], `${key} reads environment secrets without entering an environment`);
  }
});

test('jobs enter only the release environment', () => {
  for (const { key, job } of jobs) {
    if (job.environment === undefined) continue;
    assert.equal(environmentOf(job), 'release', key);
  }
});

test('only release jobs of publish-npm.yml hold the release App and registry publishing keys', () => {
  for (const { key, workflow, job } of jobs) {
    if (![...secretsIn(workflow.env), ...secretsIn(job)].some((name) => RELEASE_SECRET.test(name))) continue;
    assert.match(key, /^publish-npm\.yml\//, key);
    assert.equal(environmentOf(job), 'release', key);
  }
});

test('the npm publish jobs read no secret and stay outside an environment, as their npm trusted publisher names none', () => {
  for (const name of ['publish', 'staging-snapshot']) {
    const job = workflows['publish-npm.yml'].jobs[name];
    assert.equal(job.environment, undefined, name);
    assert.deepEqual(secretsIn(job), [], name);
  }
});
