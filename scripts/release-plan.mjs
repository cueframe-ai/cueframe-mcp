// The versions the pending changesets (`.changeset/*.md`) will give each package when the merge to main
// runs `changeset version`. Checks that tie a derived value to a package version (the contract manifest's
// contractVersion, the skills' `cueframe@<major.minor>` pin, "is this content already published?") compare
// against the planned version, because with Changesets a pull request never edits `version` itself.
import { fileURLToPath } from 'node:url';
import { getReleasePlan } from '@changesets/get-release-plan';

/** Map of package name → planned new version, for every package a pending changeset releases. */
export async function plannedVersions(root) {
  const plan = await getReleasePlan(root);
  return new Map(plan.releases.filter((r) => r.type !== 'none').map((r) => [r.name, r.newVersion]));
}

/** Number of pending changesets, the count `changeset version` refuses to run with (Changesets 3 exits 1 at 0). */
export async function pendingChangesets(root) {
  return (await getReleasePlan(root)).changesets.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).join(' ') !== '--pending') throw new Error('usage: node scripts/release-plan.mjs --pending');
  console.log(await pendingChangesets(process.cwd()));
}
