import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { retainCliCandidate } from "./retain-cli-candidate.mjs";

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "candidate-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const tarballs = ["cueframe-1.0.0.tgz", "cueframe-sdk-1.0.0.tgz", "cueframe-skills-1.0.0.tgz", "cueframe-api-contract-1.0.0.tgz"];
  for (const name of tarballs) writeFileSync(join(directory, name), `test bytes for ${name}`);
  writeFileSync(join(directory, "package.json"), JSON.stringify({ dependencies: { cueframe: `file:${tarballs[0]}` } }));
  writeFileSync(join(directory, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: {
    "node_modules/cueframe": { resolved: `file:${tarballs[0]}` },
    "node_modules/external": { resolved: "https://registry.npmjs.org/external/-/external-1.0.0.tgz" },
  } }));
  return { directory, destination: join(directory, "retained"), tarballs, provenance: {
    repository: "example/toolkit", sourceSha: "a".repeat(40), checkoutSha: "b".repeat(40), runId: "123", runAttempt: "2",
  } };
}

test("retains exact smoke inputs and checksums every payload; excludes unrelated files", (t) => {
  const options = fixture(t);
  writeFileSync(join(options.directory, ".env"), "excluded fixture");
  retainCliCandidate(options);
  const files = readdirSync(options.destination).sort();
  assert.deepEqual(files, [...options.tarballs, "package.json", "package-lock.json", "provenance.json", "SHA256SUMS"].sort());
  const sums = readFileSync(join(options.destination, "SHA256SUMS"), "utf8").trim().split("\n");
  assert.equal(sums.length, files.length - 1);
  for (const line of sums) {
    const [digest, name] = line.split("  ");
    const bytes = readFileSync(join(options.destination, name));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), digest);
    if (name !== "provenance.json") assert.deepEqual(bytes, readFileSync(join(options.directory, name)));
  }
  const receipt = JSON.parse(readFileSync(join(options.destination, "provenance.json")));
  assert.equal(receipt.sourceSha, options.provenance.sourceSha);
  assert.equal(receipt.checkoutSha, options.provenance.checkoutSha);
  assert.equal(receipt.runUrl, "https://github.com/example/toolkit/actions/runs/123/attempts/2");
  assert.equal(receipt.install, "npm ci --ignore-scripts --no-audit --no-fund");
  assert.throws(() => retainCliCandidate(options), /EEXIST/);
});

test("missing tarballs or provenance cannot emit a candidate", (t) => {
  const options = fixture(t);
  assert.throws(() => retainCliCandidate({ ...options, provenance: {} }), /Invalid sourceSha/);
  assert.throws(() => retainCliCandidate({ ...options, tarballs: [...options.tarballs.slice(1), "../outside.tgz"] }), /basenames/);
  assert.throws(() => retainCliCandidate({ ...options, provenance: { ...options.provenance, runId: undefined } }), /provenance/);
  rmSync(join(options.directory, options.tarballs[0]));
  assert.throws(() => retainCliCandidate(options), /ENOENT/);
  assert.equal(existsSync(options.destination), false);
});

test("runner-local file resolutions cannot escape into a relocated consumer", (t) => {
  const options = fixture(t);
  writeFileSync(join(options.directory, "package-lock.json"), JSON.stringify({ packages: {
    "node_modules/cueframe": { resolved: "file:/runner/temp/cueframe-1.0.0.tgz" },
  } }));
  assert.throws(() => retainCliCandidate(options), /Non-portable/);
  assert.equal(existsSync(options.destination), false);
});

test("a retained synthetic consumer relocates and installs offline with lifecycle scripts disabled", (t) => {
  const options = fixture(t);
  const packageDir = join(options.directory, "package");
  mkdirSync(packageDir);
  const dependencies = {};
  for (const [index, name] of options.tarballs.entries()) {
    const packageName = `candidate-fixture-${index}`;
    dependencies[packageName] = `file:${name}`;
    writeFileSync(join(packageDir, "package.json"), JSON.stringify({
      name: packageName, version: "1.0.0", scripts: { install: "exit 99" },
    }));
    execFileSync("tar", ["-czf", join(options.directory, name), "-C", options.directory, "package"]);
  }
  writeFileSync(join(options.directory, "package.json"), JSON.stringify({ name: "consumer", version: "1.0.0", dependencies }));
  rmSync(join(options.directory, "package-lock.json"));
  const args = ["--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", join(options.directory, "cache")];
  execFileSync("npm", ["install", ...args], { cwd: options.directory, stdio: "pipe" });
  retainCliCandidate(options);
  // Removing the original tarballs proves npm ci uses the relocated artifact inputs.
  for (const name of options.tarballs) rmSync(join(options.directory, name));
  execFileSync("npm", ["ci", ...args], { cwd: options.destination, stdio: "pipe" });
  for (const name of Object.keys(dependencies)) {
    assert.equal(JSON.parse(readFileSync(join(options.destination, "node_modules", name, "package.json"))).name, name);
  }
});

test("upload is success-only, bounded and after all validation, with read-only permissions", () => {
  const workflow = parse(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8"));
  assert.deepEqual(workflow.permissions, { contents: "read" });
  assert.equal(workflow.jobs.node.needs, "hygiene");
  const steps = workflow.jobs.node.steps;
  const upload = steps.at(-1);
  assert.match(upload.uses, /^actions\/upload-artifact@[a-f0-9]{40}$/);
  assert.equal(upload.if, undefined);
  assert.equal(upload.with["retention-days"], 7);
  assert.equal(upload.with["if-no-files-found"], "error");
  assert.equal(upload.with.path, "${{ runner.temp }}/cli-candidate/");
  assert.equal(steps.at(-2).run, "pnpm check:published-versions");
  assert.ok(steps.some((step) => step.run === "pnpm test"));
  const smoke = readFileSync(new URL("./pack-install-smoke.mjs", import.meta.url), "utf8");
  assert.ok(smoke.indexOf("if (failures.length) throw") < smoke.indexOf("retainCliCandidate({"));
});
