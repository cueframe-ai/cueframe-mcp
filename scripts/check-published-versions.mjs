#!/usr/bin/env node
// The publish loop skips a package whose version is already on npm. So a package whose content
// changed without a version bump never ships, and nothing says so. This check packs each publishable
// package exactly as `pnpm publish` would, fetches the published tarball of the same version (when one
// exists) and compares the two file by file. Tar metadata is ignored and only paths and bytes count, except
// that package.json and declaration files are compared by content (see sameFile).
// A difference fails the check: bump the package. Run it after `pnpm build`, since the tarballs ship dist/.
// It needs network access to registry.npmjs.org and uses no npm credentials.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PUBLISHED_PACKAGES = ['packages/api-contract', 'packages/sdk', 'packages/skills', 'packages/cli'];

/** True when a semver string carries a prerelease part (`1.2.3-ea…`); build metadata (`+…`) is not one. */
export function isPrerelease(version) {
  return /^\d+\.\d+\.\d+-/.test(version.split('+')[0]);
}

function files(dir) {
  const out = new Map();
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      const path = join(d, entry);
      if (statSync(path).isDirectory()) walk(path);
      else out.set(relative(dir, path), readFileSync(path));
    }
  };
  walk(dir);
  return out;
}

// Object keys sorted, arrays kept in order: pnpm 10 writes the packed manifest's workspace dependencies in
// the order their ranges resolve, which varies run to run, so package.json is compared by content.
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]))
      : value;

const DTS = /\.d\.[cm]?ts$/;

// tsup bundles declarations with rollup-plugin-dts, which emits each module from one shared TypeScript
// program in the order rollup happens to transform them. TypeScript prints a union, and an inferred object
// type such as `z.enum([...])`'s `{ a: "a"; b: "b" }`, in the order it first created their literal types,
// so the same sources build `dist/zod.d.ts` with those members in a different order run to run. Only these
// two order-free constructs are sorted: a union's members, and a type literal made only of differently named
// property signatures. Tuples, parameters, overloads, intersections, type arguments and every name, type
// and comment still count. A file that does not parse cleanly is compared byte for byte.
export function canonicalDeclarations(text) {
  const source = ts.createSourceFile('x.d.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (source.parseDiagnostics?.length) return null;
  const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
  const print = (node) => printer.printNode(ts.EmitHint.Unspecified, node, source);
  const byText = (a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : 0);
  const sorted = (nodes, key) => nodes.map((node) => ({ node, text: key(node) })).sort(byText).map(({ node }) => node);
  const propertyName = (member) =>
    ts.isPropertySignature(member) && (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name) || ts.isNumericLiteral(member.name))
      ? member.name.text
      : null;
  const visit = (context) => (root) => {
    const visitor = (node) => {
      node = ts.visitEachChild(node, visitor, context);
      if (ts.isUnionTypeNode(node)) return context.factory.updateUnionTypeNode(node, context.factory.createNodeArray(sorted(node.types, print)));
      if (ts.isTypeLiteralNode(node)) {
        const names = node.members.map(propertyName);
        if (names.every((name) => name !== null) && new Set(names).size === names.length) {
          return context.factory.updateTypeLiteralNode(node, context.factory.createNodeArray(sorted(node.members, propertyName)));
        }
      }
      return node;
    };
    return ts.visitNode(root, visitor);
  };
  const result = ts.transform(source, [visit]);
  try {
    return printer.printFile(result.transformed[0]);
  } finally {
    result.dispose();
  }
}

function sameFile(name, a, b) {
  if (a.equals(b)) return true;
  if (DTS.test(name)) {
    const left = canonicalDeclarations(a.toString('utf8'));
    return left !== null && left === canonicalDeclarations(b.toString('utf8'));
  }
  if (name !== 'package.json') return false;
  try {
    return JSON.stringify(canonical(JSON.parse(a.toString('utf8')))) === JSON.stringify(canonical(JSON.parse(b.toString('utf8'))));
  } catch {
    return false;
  }
}

/** Paths that differ between two extracted package trees (added, removed or changed). */
export function differingFiles(local, published) {
  const names = new Set([...local.keys(), ...published.keys()]);
  return [...names].filter((name) => !local.has(name) || !published.has(name) || !sameFile(name, local.get(name), published.get(name))).sort();
}

async function publishedTarball(name, version) {
  const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`, { signal: AbortSignal.timeout(30_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${name}@${version}: registry HTTP ${response.status}`);
  const url = new URL((await response.json()).dist.tarball);
  if (url.origin !== 'https://registry.npmjs.org') throw new Error(`${name}@${version}: unexpected tarball origin ${url.origin}`);
  const tarball = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!tarball.ok) throw new Error(`${name}@${version}: tarball HTTP ${tarball.status}`);
  return Buffer.from(await tarball.arrayBuffer());
}

function extract(tgz, into) {
  mkdirSync(into, { recursive: true });
  execFileSync('tar', ['-xzf', tgz, '-C', into]);
  return files(join(into, 'package'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const scratch = mkdtempSync(join(tmpdir(), 'cf-published-'));
  let failed = false;
  // Changesets: a package a pending changeset releases moves to a new version on merge, so its content
  // is compared only once `changeset version` has run (the publish workflow runs this check after it).
  const { plannedVersions } = await import('./release-plan.mjs');
  const planned = await plannedVersions(ROOT);
  try {
    for (const dir of PUBLISHED_PACKAGES) {
      const { name, version } = JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8'));
      if (planned.has(name)) { console.log(`next ${name}@${version}: a pending changeset releases ${planned.get(name)} on merge`); continue; }
      const published = await publishedTarball(name, version);
      if (!published) { console.log(`new  ${name}@${version}: not on npm yet; the publish loop will ship it`); continue; }
      const work = join(scratch, name.replace(/[@/]/g, '_'));
      mkdirSync(work, { recursive: true });
      execFileSync('pnpm', ['pack', '--pack-destination', work], { cwd: join(ROOT, dir), stdio: ['ignore', 'pipe', 'inherit'] });
      const localTgz = readdirSync(work).find((file) => file.endsWith('.tgz'));
      writeFileSync(join(work, 'published.tgz'), published);
      const changed = differingFiles(extract(join(work, localTgz), join(work, 'local')), extract(join(work, 'published.tgz'), join(work, 'published')));
      if (changed.length) {
        failed = true;
        console.error(`FAIL ${name}@${version} is already on npm with different content (${changed.slice(0, 8).join(', ')}${changed.length > 8 ? ', …' : ''}); add a changeset for ${name} (\`pnpm changeset\`)`);
      } else {
        console.log(`ok   ${name}@${version}: matches the published tarball`);
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  process.exitCode = failed ? 1 : 0;
}
