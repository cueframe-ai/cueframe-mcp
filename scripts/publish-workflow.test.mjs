// Static checks on .github/workflows/publish-npm.yml: npm trusted publishing (OIDC), no long-lived token.
// Requirements quoted from npm's "Trusted publishing for npm packages" page (docs.npmjs.com/trusted-publishers):
// npm CLI 11.5.1 or later, Node 22.14.0 or later, cloud-hosted runners only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';

const text = readFileSync(new URL('../.github/workflows/publish-npm.yml', import.meta.url), 'utf8');
const workflow = parse(text);
const publish = workflow.jobs.publish;
const steps = publish.steps;
const observer = readFileSync(new URL('./observe-changesets.mjs', import.meta.url), 'utf8');
const publishStep = steps.find((step) => step.id === 'publish');
const runOf = (step) => step.run ?? '';
const atLeast = (version, minimum) => {
  const a = version.split('.').map(Number);
  const b = minimum.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
};

test('no long-lived npm token is read anywhere in the workflow', () => {
  assert.doesNotMatch(text, /NPM_TOKEN|NODE_AUTH_TOKEN/);
});

test('the publish job can mint an OIDC token and stays on a GitHub-hosted runner', () => {
  assert.deepEqual(publish.permissions, { contents: 'read', 'id-token': 'write' });
  assert.equal(publish['runs-on'], 'ubuntu-latest');
});

test('setup-node writes no registry auth line, so a failed OIDC exchange cannot fall back to a placeholder token', () => {
  const setupNode = steps.find((step) => String(step.uses).startsWith('actions/setup-node@'));
  assert.ok(setupNode, 'setup-node step');
  assert.ok(Number(setupNode.with['node-version']) >= 24, 'Node 24 or later (trusted publishing needs >= 22.14.0)');
  assert.equal(setupNode.with['registry-url'], undefined);
});

test('a pinned npm >= 11.5.1 is installed and asserted before anything is published', () => {
  const publishIndex = steps.indexOf(publishStep);
  const npmIndex = steps.findIndex((step) => /npm install --global npm@/.test(runOf(step)));
  assert.ok(npmIndex >= 0, 'npm upgrade step');
  assert.ok(npmIndex < publishIndex, 'npm is upgraded before the publish step');
  const pinned = runOf(steps[npmIndex]).match(/npm install --global npm@(\d+\.\d+\.\d+)\b/);
  assert.ok(pinned, 'npm is pinned to an exact version');
  assert.ok(atLeast(pinned[1], '11.5.1'), `npm ${pinned[1]} is older than 11.5.1`);
  assert.match(runOf(steps[npmIndex]), /npm --version/);
});

test('changeset publish packs through pnpm (workspace: ranges and publishConfig rewritten) and skips published versions', () => {
  const step = publishStep;
  assert.ok(step, 'changeset publish step');
  assert.doesNotMatch(runOf(step), /(^|[^p])npm publish/, 'publishing a package directory with npm ships the raw manifest');
  // pnpm is the workspace's packageManager, so @changesets/cli publishes each package with `pnpm publish`.
  assert.match(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).packageManager, /^pnpm@/);
  assert.equal(step.env.NPM_CONFIG_PROVENANCE, '${{ github.event.repository.private == false }}');
});

test('the published-versions gate runs; the anonymous-access check is not part of the publish job', () => {
  const runs = steps.map(runOf).join('\n');
  assert.match(runs, /pnpm check:published-versions/);
  // `npm publish` exiting 0 is the success signal; npm may take minutes to serve a new version, so an
  // anonymous check right after a publish races npm. It runs later, outside this workflow.
  assert.doesNotMatch(runs, /check:public-packages|check-public-packages\.mjs(?! --unpublished)/);
});

// A release is the merge of the Changesets "Version packages" pull request. No hand dispatch.
const versionPr = workflow.jobs['version-pr'];
const plan = workflow.jobs['release-plan'];
const tag = workflow.jobs.tag;
const ci = parse(readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8'));
const appToken = (job) => job.steps.find((s) => String(s.uses).startsWith('actions/create-github-app-token@'));

test('only successful push CI on the current main head can start release jobs', () => {
  assert.deepEqual(workflow.on.workflow_run, { workflows: ['CI'], types: ['completed'], branches: ['main'] });
  const gate = "github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push' && github.event.workflow_run.head_sha == github.sha";
  assert.equal(plan.if, gate);
  assert.equal(versionPr.if, gate);
  assert.equal(workflow.jobs.validate, undefined);
  assert.equal(workflow.env.RELEASE_SHA, '${{ github.event.workflow_run.head_sha || github.sha }}');
  for (const name of ['version-pr', 'release-plan', 'publish', 'tag', 'registry']) {
    const checkout = workflow.jobs[name].steps.find((step) => String(step.uses).startsWith('actions/checkout@'));
    assert.equal(checkout.with.ref, '${{ env.RELEASE_SHA }}', name);
  }
  const tagStep = tag.steps.find((step) => /node scripts\/tag-release\.mjs/.test(runOf(step)));
  assert.equal(tagStep.env.RELEASE_SHA, '${{ env.RELEASE_SHA }}');
  assert.match(readFileSync(new URL('./tag-release.mjs', import.meta.url), 'utf8'), /sha: process\.env\.RELEASE_SHA, token:/);
});

test('the release gate rejects failed, cancelled, skipped, non-push and stale CI', () => {
  const gate = plan.if;
  const decide = (conclusion, event, head, current) => {
    const expression = gate
      .replaceAll('github.event.workflow_run.conclusion', JSON.stringify(conclusion))
      .replaceAll('github.event.workflow_run.event', JSON.stringify(event))
      .replaceAll('github.event.workflow_run.head_sha', JSON.stringify(head))
      .replaceAll('github.sha', JSON.stringify(current));
    assert.match(expression, /^[\w'" =!&-]+$/);
    return Function(`"use strict"; return (${expression})`)();
  };
  for (const conclusion of ['failure', 'cancelled', 'skipped']) assert.equal(decide(conclusion, 'push', 'a', 'a'), false);
  assert.equal(decide('success', 'pull_request', 'a', 'a'), false);
  assert.equal(decide('success', 'push', 'a', 'b'), false);
  assert.equal(decide('success', 'push', 'a', 'a'), true);
});

test('publish runs only when main carries a version npm does not have, which only a merged Version packages PR creates', () => {
  assert.equal(publish.needs, 'release-plan');
  assert.equal(publish.if, "needs.release-plan.outputs.unpublished != ''");
  assert.equal(plan.needs, undefined);
  assert.deepEqual(plan.permissions, { contents: 'read' });
  assert.match(plan.steps.map(runOf).join('\n'), /node scripts\/check-public-packages\.mjs --unpublished/);
  const checkout = steps.find((s) => String(s.uses).startsWith('actions/checkout@'));
  assert.equal(checkout.with.ref, '${{ env.RELEASE_SHA }}', 'publish ships the CI head');
});

test('version-pr opens the Version packages PR with pinned changesets/action v2 and an App token, and never publishes', () => {
  assert.equal(versionPr.needs, undefined);
  assert.deepEqual(versionPr.permissions, { contents: 'read' }, 'the write access is the App token, not GITHUB_TOKEN');
  const action = versionPr.steps.find((s) => String(s.uses).startsWith('changesets/action@'));
  // v2 of the action requires @changesets/cli 3; they move together.
  assert.equal(action.uses, 'changesets/action@ae32849d5ba541f9ae29e40e22a623bc13562f51');
  assert.match(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).devDependencies['@changesets/cli'], /^\^3\./);
  assert.equal(action.with['publish-script'], undefined, 'no publish-script input: the action only versions');
  assert.deepEqual(Object.keys(action.with).sort(), ['commit-message', 'create-github-releases', 'github-token', 'pr-title', 'push-git-tags', 'version-script'], 'only v2 input names');
  assert.equal(action.with['version-script'], 'pnpm release:version');
  assert.equal(action.with['push-with-git-cli'], undefined, 'commits go through the GitHub API');
  assert.equal(String(action.with['create-github-releases']), 'false');
  assert.equal(String(action.with['push-git-tags']), 'false');
  assert.equal(action.with['github-token'], '${{ steps.app-token.outputs.token }}');
  assert.doesNotMatch(versionPr.steps.map(runOf).join('\n'), /git push|changeset publish|npm publish|gh workflow run/);
  const script = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts['release:version'];
  assert.equal(script, 'changeset version && node scripts/sync-contract-stamp.mjs && pnpm build:plugin');
});

test('the App token is minted from release environment secrets, narrowed, and the job fails closed without them', () => {
  for (const [name, job, permissions] of [
    ['version-pr', versionPr, { 'permission-contents': 'write', 'permission-pull-requests': 'write' }],
    ['tag', tag, { 'permission-contents': 'write' }],
  ]) {
    const step = appToken(job);
    assert.ok(step, `${name} mints an App token`);
    assert.equal(step.id, 'app-token');
    assert.match(step.uses, /^actions\/create-github-app-token@[0-9a-f]{40}$/, 'pinned to a commit');
    assert.equal(step.with['app-id'], '${{ secrets.RELEASE_APP_ID }}');
    assert.equal(step.with['private-key'], '${{ secrets.RELEASE_APP_PRIVATE_KEY }}');
    for (const [key, value] of Object.entries(permissions)) assert.equal(step.with[key], value, `${name} ${key}`);
    const extra = Object.keys(step.with).filter((k) => k.startsWith('permission-') && !(k in permissions));
    assert.deepEqual(extra, [], `${name} asks for no other permission`);
    const guard = job.steps.findIndex((s) => /RELEASE_APP_ID/.test(runOf(s)) && /exit 1/.test(runOf(s)));
    assert.ok(guard >= 0 && guard < job.steps.indexOf(step), `${name} fails before minting when a secret is missing`);
  }
  for (const job of [versionPr, tag]) {
    const writers = job.steps.filter((step) => step.uses?.startsWith('changesets/action@') || /node scripts\/tag-release\.mjs/.test(runOf(step)));
    for (const step of writers) assert.doesNotMatch(JSON.stringify(step), /github\.token|secrets\.GITHUB_TOKEN/, 'writes never fall back to GITHUB_TOKEN');
  }
});

test('the Version packages PR gets ordinary pull_request CI, because an App token opened it', () => {
  assert.ok('pull_request' in ci.on);
  assert.equal('workflow_dispatch' in ci.on, false, 'no dispatch route is needed');
});

test('tag marks each published package on the released commit with the App token', () => {
  assert.deepEqual(tag.needs, ['release-plan', 'publish'], 'skipped with publish; reads the release plan');
  assert.deepEqual(tag.permissions, { contents: 'read' });
  const step = tag.steps.find((s) => /node scripts\/tag-release\.mjs/.test(runOf(s)));
  assert.ok(step, 'tag step');
  assert.match(runOf(step), /needs\.release-plan\.outputs\.unpublished|UNPUBLISHED/);
  assert.equal(step.env.GH_TOKEN, '${{ steps.app-token.outputs.token }}');
  const checkout = tag.steps.find((s) => String(s.uses).startsWith('actions/checkout@'));
  assert.equal(checkout.with.ref, '${{ env.RELEASE_SHA }}');
  assert.match(observer, /'--no-git-tag'/);
});

test('no skip-ci marker can reach the Version packages commit, title or merge commit', () => {
  const action = versionPr.steps.find((s) => String(s.uses).startsWith('changesets/action@'));
  const marker = /\[(skip ci|ci skip|no ci|skip actions|actions skip)\]/i;
  assert.doesNotMatch(action.with['commit-message'], marker);
  assert.doesNotMatch(action.with['pr-title'], marker);
  assert.doesNotMatch(text.replace(/^\s*#.*$/gm, ''), marker, 'no marker anywhere outside comments');
});

test('write access and the OIDC token never share a job', () => {
  assert.deepEqual(publish.permissions, { contents: 'read', 'id-token': 'write' });
  assert.equal(appToken(publish), undefined, 'publish mints no App token');
  assert.equal(appToken(workflow.jobs['staging-snapshot']), undefined, 'staging-snapshot mints no App token');
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (name === 'publish' || name === 'staging-snapshot' || !job.permissions) continue;
    assert.equal(job.permissions['id-token'], undefined, `${name} cannot mint an OIDC token`);
  }
});

test('publish gates come before changeset publish', () => {
  const index = (needle) => steps.findIndex((s) => runOf(s).includes(needle));
  assert.ok(index('pnpm build') < index('pnpm check:published-versions'));
  assert.ok(index('pnpm check:published-versions') < steps.indexOf(publishStep));
  assert.equal(steps.at(-1), publishStep, 'nothing polls npm after the publish');
});

test('every workflow bounds Node and pnpm bootstrap', () => {
  const dir = new URL('../.github/workflows/', import.meta.url);
  for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
    const wf = parse(readFileSync(new URL(file, dir), 'utf8'));
    for (const [id, job] of Object.entries(wf.jobs)) {
      for (const step of job.steps ?? []) {
        const action = (step.uses ?? '').split('@')[0];
        if (!['actions/setup-node', 'pnpm/action-setup'].includes(action)) continue;
        assert.equal(step['timeout-minutes'], action === 'actions/setup-node' ? 2 : 3, `${file}/${id}`);
      }
    }
  }
});

// Staging snapshots: every push to staging publishes `<next>-staging-<datetime>` under the `staging` dist-tag only.
const staging = workflow.jobs['staging-snapshot'];
const rootPackage = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const changesetConfig = JSON.parse(readFileSync(new URL('../.changeset/config.json', import.meta.url), 'utf8'));
const stepIndex = (job, needle) => job.steps.findIndex((s) => runOf(s).includes(needle));
// Evaluates a workflow `if` or expression for a given event; an absent workflow_run payload reads as undefined.
const evaluate = (expression, context) => {
  let js = expression.replace(/^\$\{\{\s*|\s*\}\}$/g, '');
  for (const [key, value] of Object.entries(context)) js = js.replaceAll(key, value === undefined ? 'undefined' : JSON.stringify(value));
  js = js.replace(/github\.event\.workflow_run\.\w+/g, 'undefined');
  js = js.replace(/format\('release-\{0\}', ([^)]+)\)/g, '("release-" + $1)').replaceAll("'", '"');
  assert.match(js, /^[\w"' =!&|()./+-]+$/, js);
  return Function(`"use strict"; return (${js})`)();
};
const EVENTS = {
  stagingPush: { 'github.event_name': 'push', 'github.ref': 'refs/heads/staging' },
  otherPush: { 'github.event_name': 'push', 'github.ref': 'refs/heads/feature' },
  pullRequest: { 'github.event_name': 'pull_request', 'github.ref': 'refs/pull/1/merge' },
};

test('a staging push snapshots, a snapshot-path pull request rehearses, and main release jobs skip both', () => {
  assert.deepEqual(workflow.on.push, { branches: ['staging'] }, 'every push to staging, and no push to main, starts a run');
  assert.ok(workflow.on.pull_request.paths.includes('.github/workflows/publish-npm.yml'));
  assert.equal(staging.if, "github.event_name == 'pull_request' || (github.event_name == 'push' && github.ref == 'refs/heads/staging')");
  assert.equal(evaluate(staging.if, EVENTS.stagingPush), true);
  assert.equal(evaluate(staging.if, EVENTS.pullRequest), true);
  assert.equal(evaluate(staging.if, EVENTS.otherPush), false);
  assert.equal(evaluate(staging.if, { 'github.event_name': 'workflow_run', 'github.ref': 'refs/heads/main' }), false);
  // main's jobs gate on a green workflow_run; a push or pull_request carries none, so they skip.
  for (const job of [versionPr, plan]) for (const event of ['stagingPush', 'pullRequest']) assert.equal(evaluate(job.if, EVENTS[event]), false);
  assert.match(workflow.jobs['release-evidence'].if, /^always\(\) && github\.event\.workflow_run\.conclusion == 'success'/);
  assert.equal(staging.needs, undefined, 'the snapshot depends on no main release job');
  assert.equal(staging.environment, undefined, 'the npm trusted publisher names no environment');
  assert.deepEqual(staging.permissions, { contents: 'read', 'id-token': 'write' });
  assert.match(staging['runs-on'], /'ubuntu-latest' }}$/, 'trusted publishing needs a GitHub-hosted runner');
});

test('one release queue per branch: a staging run never replaces a pending main release', () => {
  const group = (event, headBranch, ref) => evaluate(workflow.concurrency.group.replace(/^publish-npm-/, ''), {
    'github.event.workflow_run.head_branch': headBranch, 'github.event_name': event, 'github.ref': ref,
  });
  assert.equal(group('workflow_run', 'main', 'refs/heads/main'), 'release-main');
  assert.equal(group('push', undefined, 'refs/heads/staging'), 'refs/heads/staging');
  assert.equal(workflow.concurrency['cancel-in-progress'], "${{ github.event_name == 'pull_request' }}");
});

test('the snapshot versions only this checkout, under the staging tag, and writes no commit, tag or latest dist-tag', () => {
  assert.equal(rootPackage.scripts['release:version:staging'], rootPackage.scripts['release:version'].replace('changeset version', 'changeset version --snapshot staging'));
  assert.deepEqual(changesetConfig.snapshot, { useCalculatedVersion: true, prereleaseTemplate: '{tag}-{datetime}' });
  assert.doesNotMatch(JSON.stringify(staging), /secrets\.|changesets\/action|create-github-app-token|tag-release|git push|git commit|git tag|npm dist-tag|--tag latest|changeset publish|NPM_TOKEN|NODE_AUTH_TOKEN/);
  const checkout = staging.steps.find((s) => String(s.uses).startsWith('actions/checkout@'));
  assert.equal(checkout.with.ref, '${{ env.RELEASE_SHA }}');
  assert.equal(checkout.with['fetch-depth'], 0, 'a shallow clone hangs changeset version in a credential-free deepen loop');
  assert.equal(checkout.with['persist-credentials'], false);
  const version = staging.steps[stepIndex(staging, 'pnpm release:version:staging')];
  assert.equal(version.if, undefined, 'a pull request rehearses the versioning too');
  assert.equal(version['timeout-minutes'], 10, 'a hung versioning step fails fast');
  // Changesets 3 `changeset version` exits 1 with no pending changeset; a failed count still fails the step.
  assert.match(runOf(version), /pending="\$\(node scripts\/release-plan\.mjs --pending\)"\n\s*if \[ "\$\{pending\}" -gt 0 \]; then\n\s*pnpm release:version:staging\n/);
  const guard = staging.steps.find((s) => s.id === 'plan');
  assert.match(runOf(guard), /releasing="\$\(node scripts\/check-public-packages\.mjs --snapshot\)"/);
  const step = staging.steps.find((s) => s.id === 'publish');
  assert.equal(step.if, "github.event_name == 'push' && steps.plan.outputs.releasing != ''");
  for (const s of staging.steps) if (s.if?.includes('github.event_name')) assert.match(s.if, /^github\.event_name == 'push'( |$)/, `${s.name ?? s.id}: guarded by the staging push`);
  assert.equal(staging.steps.at(-1), step);
  assert.ok(staging.steps.indexOf(version) < staging.steps.indexOf(guard));
  // The loop skips a package with no snapshot, so its prepublishOnly never builds it; the CLI copies the built skills.
  const build = staging.steps.find((s) => runOf(s).trim() === 'pnpm build');
  assert.ok(build, 'the workspace builds before the publish loop, as publish does');
  assert.equal(build.if, undefined, 'a pull request rehearses the build too');
  assert.ok(staging.steps.indexOf(version) < staging.steps.indexOf(build), 'build the snapshot versions');
  assert.ok(staging.steps.indexOf(build) < staging.steps.indexOf(step));
  assert.match(runOf(step), /for package_dir in \$\(node scripts\/check-public-packages\.mjs --order\)/);
  assert.match(runOf(step), /\*-staging-\*\) ;; \*\) echo "::error::\$\{spec\} is not a staging snapshot"; exit 1/);
  assert.match(runOf(step), /node scripts\/check-release-head\.mjs\n\s+\(cd "\$\{package_dir\}" && pnpm publish --no-git-checks --tag staging\)/);
  assert.equal(step.env.RELEASE_BRANCH, 'staging');
  assert.equal(step.env.NPM_CONFIG_PROVENANCE, '${{ github.event.repository.private == false }}');
  const head = staging.steps[stepIndex(staging, 'node scripts/check-release-head.mjs')];
  assert.equal(head.if, "github.event_name == 'push'");
  assert.equal(head.env.RELEASE_BRANCH, 'staging');
  assert.ok(staging.steps.indexOf(head) < staging.steps.indexOf(version));
  const npm = stepIndex(staging, 'npm install --global npm@');
  assert.ok(npm >= 0 && npm < staging.steps.indexOf(step), 'npm >= 11.5.1 before the OIDC publish');
});

test('CI refuses a staging snapshot version or pin everywhere but staging', () => {
  const step = ci.jobs.node.steps.find((s) => runOf(s) === 'node scripts/check-cueframe-pins.mjs --no-snapshot');
  assert.ok(step, 'the node job runs the no-snapshot check');
  assert.equal(step.if, "github.base_ref != 'staging' && github.ref != 'refs/heads/staging'");
});
