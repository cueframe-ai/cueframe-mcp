import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Retain only explicit consumer inputs, never its node_modules or environment.
export function retainCliCandidate({ directory, destination, tarballs, provenance }) {
  if (tarballs.length !== 4 || new Set(tarballs).size !== 4 ||
      tarballs.some((name) => !/^[a-z0-9][a-z0-9.-]*\.tgz$/.test(name))) {
    throw new Error("Expected four distinct package tarball basenames");
  }
  for (const field of ["sourceSha", "checkoutSha"]) {
    if (!/^[a-f0-9]{40}$/.test(provenance[field] ?? "")) throw new Error(`Invalid ${field}`);
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(provenance.repository ?? "") ||
      !/^\d+$/.test(provenance.runId ?? "") || !/^\d+$/.test(provenance.runAttempt ?? "")) {
    throw new Error("Missing CI repository/run provenance");
  }
  const files = [...tarballs, "package.json", "package-lock.json"].sort();
  const contents = new Map(files.map((name) => [name, readFileSync(join(directory, name))]));
  const lock = JSON.parse(contents.get("package-lock.json"));
  // The consumer must relocate with the artifact; npm must not need the runner's temp paths.
  for (const entry of Object.values(lock.packages ?? {})) {
    if (entry.resolved?.startsWith("file:") && !tarballs.includes(entry.resolved.slice(5))) {
      throw new Error(`Non-portable consumer resolution: ${entry.resolved}`);
    }
  }
  const receipt = {
    schemaVersion: 1,
    ...provenance,
    runUrl: `https://github.com/${provenance.repository}/actions/runs/${provenance.runId}/attempts/${provenance.runAttempt}`,
    nodeVersion: process.version,
    tarballs: [...tarballs].sort(),
    install: "npm ci --ignore-scripts --no-audit --no-fund",
  };
  contents.set("provenance.json", Buffer.from(`${JSON.stringify(receipt, null, 2)}\n`));
  // Refuse to mix a previous attempt's files into this candidate.
  mkdirSync(destination);
  for (const [name, bytes] of contents) writeFileSync(join(destination, name), bytes);
  writeFileSync(join(destination, "SHA256SUMS"), [...contents].sort(([a], [b]) => a.localeCompare(b))
    .map(([name, bytes]) => `${createHash("sha256").update(bytes).digest("hex")}  ${name}\n`).join(""));
}
