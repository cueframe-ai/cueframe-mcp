# CI CLI candidates

Successful CI retains `cli-candidate-<run-id>-<attempt>` for seven days. The
artifact contains the four tarballs exercised together by package-consumer
smoke, its `package.json` and `package-lock.json`, `provenance.json`, and
`SHA256SUMS`. No node_modules, credentials or runner environment are retained.
The upload follows all node checks and depends on hygiene succeeding.

Use Node >=24 and npm. Download into a new empty directory:

```sh
gh run download <run-id> --repo cueframe-ai/cueframe-mcp \
  --name cli-candidate-<run-id>-<attempt> --dir candidate
cd candidate
sha256sum --check SHA256SUMS
cat provenance.json
npm ci --ignore-scripts --no-audit --no-fund
./node_modules/.bin/cueframe describe --json
```

`describe --json` lists commands locally and does not log in or contact the
CueFrame API. No compilation, npm publication or credentials are required.
Do not use `npx` without `--no-install`, which could select a registry CLI.

This is an installable consumer, not a standalone/offline bundle. The CLI
bundles the SDK and skills but leaves dependencies such as better-auth,
commander and add-mcp external. `npm ci` downloads the external runtime
dependencies in the retained consumer lockfile from the public npm registry
(normally registry.npmjs.org over HTTPS); its integrity entries bind those
downloads. All four local package versions come from retained tarballs.
Install scripts are disabled in both smoke and the invocation above. A populated
npm cache may reduce network use; report actual network/cache use when verifying.

For a verification receipt, record the repository, PR number, source SHA,
checkout SHA, run ID/attempt, artifact ID/name/URL, archive SHA-256 and CLI
tarball SHA-256. `sourceSha` identifies the PR head; `checkoutSha` identifies
the code built (normally GitHub's synthetic PR merge commit). Verify both
against the run and reviewed source; do not label a different-source candidate
as the reviewed head. `provenance.json` also identifies the run URL and Node
version. The manifest hashes every payload file except itself; it is a
consistency check, not an independent signature.

`gh run download` extracts the artifact. To measure the original ZIP as well,
first read the run's artifact list and download the selected ID through gh:

```sh
cd ..
gh api repos/cueframe-ai/cueframe-mcp/actions/runs/<run-id>/artifacts
gh api repos/cueframe-ai/cueframe-mcp/actions/artifacts/<artifact-id>/zip > candidate.zip
sha256sum candidate.zip
sha256sum candidate/cueframe-<version>.tgz
```

The ZIP endpoint follows GitHub's artifact redirect; keep it outside the consumer
directory. Compare the selected artifact's API digest when supplied. Record the
checksum verification and actual command output separately from source review.
Expired or older runs without uploads cannot supply a candidate retroactively.
