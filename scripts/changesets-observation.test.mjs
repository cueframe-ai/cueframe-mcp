import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { publishedFromSummary } from './observe-changesets.mjs';

// stdout of `changeset publish --no-git-tag` from @changesets/cli 3.1.0 under CI=true with NO_COLOR=1, for two
// packages that were both published (captured with the mock registry and publisher below).
const CLI3_TRANSCRIPT = '🦋 changeset v3.1.0\n\nPackage fixture-alpha was not found in the registry.\n\nPackage fixture-beta was not found in the registry.\n\nThese packages will be published as they were not found in the registry:\nfixture-alpha@1.0.0\nfixture-beta@1.0.0\n0 packages are already published.\n\x1b[?25l◇  Successfully published:\nfixture-alpha@1.0.0\nfixture-beta@1.0.0\n\x1b[?25h';

test('a captured Changesets 3 publish transcript confirms every published package', () => {
  const published = ['fixture-alpha@1.0.0', 'fixture-beta@1.0.0'];
  const confirmed = publishedFromSummary(CLI3_TRANSCRIPT, published, 0);
  assert.equal(confirmed.length, published.length);
  assert.deepEqual(confirmed.sort(), published);
  // The pre-publish plan lists the same names; only the summary after the marker confirms them.
  assert.deepEqual(publishedFromSummary(CLI3_TRANSCRIPT.replace('◇  Successfully published:', ''), published, 0), []);
  assert.deepEqual(publishedFromSummary(CLI3_TRANSCRIPT, published, 1), []);
  assert.deepEqual(publishedFromSummary(CLI3_TRANSCRIPT, ['fixture-alpha@1.0.0'], 0), [], 'an unplanned package is unknown');
  assert.deepEqual(publishedFromSummary(CLI3_TRANSCRIPT.replace('\x1b[?25l', '\x1b[2K'), published, 0), [], 'unfamiliar control sequences stay unmatched');
  assert.deepEqual(publishedFromSummary('◇  Successfully published:\n@scope/pkg@2.0.0\n', ['@scope/pkg@2.0.0'], 0), ['@scope/pkg@2.0.0']);
  assert.deepEqual(publishedFromSummary('◇  Successfully published:\nfixture-alpha@1.0.0\n◇  Successfully published:\nfixture-alpha@1.0.0\n', ['fixture-alpha@1.0.0'], 0), []);
});

// The same, for three packages whose publish took 1 s each (longer than the spinner's 80 ms tick, as every real
// npm publish does): the spinner draws a progress frame, and the summary line starts with its redraw.
const CLI3_SLOW_TRANSCRIPT = '🦋 changeset v3.1.0\n\nPackage fixture-beta was not found in the registry.\n\nPackage fixture-alpha was not found in the registry.\n\nPackage fixture-gamma was not found in the registry.\n\nThese packages will be published as they were not found in the registry:\nfixture-alpha@1.0.0\nfixture-beta@1.0.0\nfixture-gamma@1.0.0\n0 packages are already published.\n\x1b[?25l◒  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ Publishing packages...\n\x1b[1G\x1b[J◇  Successfully published:\nfixture-alpha@1.0.0\nfixture-beta@1.0.0\nfixture-gamma@1.0.0\n\x1b[?25h';

test('a captured slow Changesets 3 publish transcript, with spinner redraws, confirms every published package', () => {
  const published = ['fixture-alpha@1.0.0', 'fixture-beta@1.0.0', 'fixture-gamma@1.0.0'];
  const confirmed = publishedFromSummary(CLI3_SLOW_TRANSCRIPT, published, 0);
  assert.equal(confirmed.length, published.length);
  assert.deepEqual(confirmed.sort(), published);
  // A redraw that moved up first (a multi-line frame) is the same sisteransi sequence.
  assert.deepEqual(publishedFromSummary(CLI3_SLOW_TRANSCRIPT.replace('\x1b[1G\x1b[J', '\x1b[2A\x1b[1G\x1b[J'), published, 0).sort(), published);
  // Only that exact line-start redraw is accepted.
  for (const redraw of ['\x1b[J', '\x1b[1G', '\x1b[J\x1b[1G', '\x1b[2K\x1b[1G\x1b[J', '\x1b[1G\x1b[J\x1b[1G\x1b[J']) {
    assert.deepEqual(publishedFromSummary(CLI3_SLOW_TRANSCRIPT.replace('\x1b[1G\x1b[J', redraw), published, 0), [], JSON.stringify(redraw));
  }
  assert.deepEqual(publishedFromSummary(CLI3_SLOW_TRANSCRIPT.replace('◇  Successfully published:', '◇  Successfully \x1b[1G\x1b[Jpublished:'), published, 0), [], 'mid-line redraw');
});

test('pinned Changesets reports individual outcomes only after the batch completes', () => {
  const root = mkdtempSync(join(tmpdir(), 'changesets-mock-'));
  const write = (path, text, mode) => { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), text, { mode }); };
  const cli = fileURLToPath(new URL('../node_modules/@changesets/cli/bin.js', import.meta.url));
  try {
    write('package.json', JSON.stringify({ name: 'fixture', private: true, packageManager: 'pnpm@10.32.1' }));
    write('pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n");
    write('pnpm-lock.yaml', "lockfileVersion: '9.0'\n");
    write('.changeset/config.json', JSON.stringify({ changelog: false, commit: false, fixed: [], linked: [], access: 'public', baseBranch: 'main', updateInternalDependencies: 'patch', ignore: [], privatePackages: { tag: false, version: false } }));
    for (const name of ['alpha', 'beta']) write(`packages/${name}/package.json`, JSON.stringify({ name: `fixture-${name}`, version: '1.0.0' }));
    // Changesets 3 asks the workspace's package manager (`pnpm info`) whether each version is published;
    // empty output reads as not found.
    write('bin/pnpm', '#!/bin/sh\nif [ "$1" = "--version" ]; then echo 10.32.1; exit 0; fi\nif [ "$1" = "changeset" ]; then shift; exec "$NODE_BINARY" "$CHANGESET_CLI" "$@"; fi\nif [ "$1" = "info" ]; then case "$MOCK_MODE:$2" in skipped:fixture-alpha*) printf "{\\"name\\":\\"fixture-alpha\\",\\"versions\\":[\\"1.0.0\\"]}";; esac; exit 0; fi\nif [ "$MOCK_MODE" = slow ]; then case "$PWD" in */alpha) sleep 0.4;; */beta) sleep 1;; esac; fi\ncase "$PWD" in */beta) if [ "$MOCK_MODE" = partial ]; then echo "{\\"error\\":{\\"code\\":\\"EFAIL\\",\\"summary\\":\\"mock failure\\"}}" >&2; exit 1; fi; if [ "$MOCK_MODE" = interrupted ]; then sleep 10; fi;; esac\nexit 0\n', 0o755);
    const run = (mode, color = false) => {
      const env = { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`, MOCK_MODE: mode, CI: 'true', GITHUB_ACTIONS: 'true', FORCE_COLOR: color ? '1' : '0' };
      if (color) delete env.NO_COLOR; else env.NO_COLOR = '1';
      return spawnSync(process.execPath, [cli, 'publish', '--no-git-tag'], { cwd: root, encoding: 'utf8', timeout: mode === 'interrupted' ? 1000 : 10000, env });
    };
    const full = run('complete');
    assert.equal(full.status, 0, full.stderr + full.stdout);
    // Registry lookups run concurrently, so only the order of the "not found" lines may differ.
    const sorted = (text) => text.split('\n').sort().join('\n');
    assert.equal(sorted(full.stdout), sorted(CLI3_TRANSCRIPT), 'the pinned cli still prints the captured transcript');
    assert.ok(full.stdout.endsWith(CLI3_TRANSCRIPT.slice(CLI3_TRANSCRIPT.indexOf('These packages'))), 'summary follows the plan, in order');
    assert.deepEqual(publishedFromSummary(full.stdout, ['fixture-alpha@1.0.0', 'fixture-beta@1.0.0'], full.status).sort(), ['fixture-alpha@1.0.0', 'fixture-beta@1.0.0']);
    const colored = run('complete', true);
    assert.equal(colored.status, 0);
    assert.match(colored.stdout, /\x1b\[3\d?m/);
    assert.deepEqual(publishedFromSummary(colored.stdout, ['fixture-alpha@1.0.0', 'fixture-beta@1.0.0'], colored.status).sort(), ['fixture-alpha@1.0.0', 'fixture-beta@1.0.0']);
    const partial = run('partial');
    assert.notEqual(partial.status, 0);
    assert.match(partial.stdout + partial.stderr, /Successfully published:\nfixture-alpha@1\.0\.0\n/);
    assert.match(partial.stdout + partial.stderr, /Some packages failed to publish:\nfixture-beta@1\.0\.0/);
    assert.deepEqual(publishedFromSummary(partial.stdout, ['fixture-alpha@1.0.0', 'fixture-beta@1.0.0'], partial.status), []);
    const interrupted = run('interrupted');
    assert.equal(interrupted.error?.code, 'ETIMEDOUT');
    assert.doesNotMatch(interrupted.stdout + interrupted.stderr, /Successfully published:/);
    assert.deepEqual(publishedFromSummary(interrupted.stdout, ['fixture-alpha@1.0.0', 'fixture-beta@1.0.0'], interrupted.status), []);
    assert.deepEqual(publishedFromSummary('◇  Successfully published:\nforged@1.0.0\n', ['fixture-alpha@1.0.0'], 0), []);
    const skipped = run('skipped');
    assert.equal(skipped.status, 0);
    assert.match(skipped.stdout, /1 packages are already published\./);
    assert.deepEqual(publishedFromSummary(skipped.stdout, ['fixture-alpha@1.0.0', 'fixture-beta@1.0.0'], skipped.status), ['fixture-beta@1.0.0']);
    const observer = fileURLToPath(new URL('./observe-changesets.mjs', import.meta.url));
    for (const mode of ['complete', 'slow', 'partial']) {
      const output = join(root, `${mode}.out`);
      const env = { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`, NODE_BINARY: process.execPath, CHANGESET_CLI: cli, MOCK_MODE: mode, CI: 'true', GITHUB_ACTIONS: 'true', FORCE_COLOR: '0', UNPUBLISHED: 'fixture-alpha@1.0.0 fixture-beta@1.0.0', GITHUB_OUTPUT: output };
      delete env.NO_COLOR;
      const result = spawnSync(process.execPath, [observer], { cwd: root, encoding: 'utf8', timeout: 10000, env });
      assert.equal(result.status === 0, mode !== 'partial', result.stderr);
      if (mode === 'slow') assert.match(result.stdout, /\n\x1b\[1G\x1b\[J◇  Successfully published:\n/, 'a publish that outlasts the spinner tick redraws the summary line');
      const confirmed = JSON.parse(readFileSync(output, 'utf8').trim().slice('confirmed='.length));
      assert.deepEqual(confirmed.sort(), mode === 'partial' ? [] : ['fixture-alpha@1.0.0', 'fixture-beta@1.0.0']);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
