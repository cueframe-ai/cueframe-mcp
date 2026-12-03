// A fresh admission check, not a transaction: the branch (main, or staging for a snapshot) can move after the
// response, including during publish hooks.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const RELEASE_BRANCHES = ['main', 'staging'];

export function checkReleaseHead({ sha, repository, lookup, branch = 'main' }) {
  if (!RELEASE_BRANCHES.includes(branch)) throw new Error(`Invalid release branch ${branch}`);
  if (!/^[a-f0-9]{40}$/.test(sha ?? '') || !/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) {
    throw new Error('Missing or invalid release SHA or repository');
  }
  const ref = JSON.parse(lookup(repository, branch));
  if (ref.ref !== `refs/heads/${branch}` || ref.object?.type !== 'commit' || ref.object.sha !== sha) {
    throw new Error(`Release SHA is not the current ${branch} head`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    checkReleaseHead({
      sha: process.env.RELEASE_SHA,
      repository: process.env.GITHUB_REPOSITORY,
      branch: process.env.RELEASE_BRANCH || 'main',
      lookup: (repository, branch) => execFileSync('gh', ['api', `repos/${repository}/git/ref/heads/${branch}`], { encoding: 'utf8' }),
    });
  } catch (error) {
    console.error(`::error::Release head check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
