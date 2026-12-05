import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { differingFiles, isPrerelease, PUBLISHED_PACKAGES } from './check-published-versions.mjs';

const tree = (entries) => new Map(Object.entries(entries).map(([name, text]) => [name, Buffer.from(text)]));

test('identical package trees have no differences', () => {
  assert.deepEqual(differingFiles(tree({ 'package.json': '{}', 'dist/a.js': 'a' }), tree({ 'package.json': '{}', 'dist/a.js': 'a' })), []);
});

test('a changed, added or removed file is a difference', () => {
  const published = tree({ 'package.json': '{}', 'dist/a.js': 'a', 'dist/gone.js': 'g' });
  const local = tree({ 'package.json': '{}', 'dist/a.js': 'A', 'dist/new.js': 'n' });
  assert.deepEqual(differingFiles(local, published), ['dist/a.js', 'dist/gone.js', 'dist/new.js']);
});

// pnpm 10 packs the CLI's two workspace devDependencies in whichever order their ranges resolve, so the
// same tree packs `package.json` with `@cueframe/sdk` and `@cueframe/skills` either way round.
test('package.json is compared by content: key order alone is no difference, a value change is', () => {
  const a = '{\n  "name": "cueframe",\n  "devDependencies": {\n    "@cueframe/sdk": "^0.17.1",\n    "@cueframe/skills": "0.4.6"\n  }\n}\n';
  const b = '{\n  "name": "cueframe",\n  "devDependencies": {\n    "@cueframe/skills": "0.4.6",\n    "@cueframe/sdk": "^0.17.1"\n  }\n}\n';
  assert.deepEqual(differingFiles(tree({ 'package.json': a }), tree({ 'package.json': b })), []);
  assert.deepEqual(differingFiles(tree({ 'package.json': a }), tree({ 'package.json': b.replace('0.4.6', '0.4.7') })), ['package.json']);
  assert.deepEqual(differingFiles(tree({ 'package.json': '["a","b"]' }), tree({ 'package.json': '["b","a"]' })), ['package.json'], 'array order still counts');
});

// tsup emits the same sources' declarations with union members and inferred `z.enum` object members in a
// different order run to run (@cueframe/sdk@0.21.2 dist/zod.d.ts); that order carries no meaning.
test('a declaration file is compared by content: union and property order alone is no difference', () => {
  const published = '/** Easing. */\nexport declare const Ease: z.ZodEnum<{\n    linear: "linear";\n    ease: "ease";\n    "ease-in": "ease-in";\n}>;\nexport type Kind = "video" | "audio" | null;\n';
  const local = '/** Easing. */\nexport declare const Ease: z.ZodEnum<{\n    ease: "ease";\n    "ease-in": "ease-in";\n    linear: "linear";\n}>;\nexport type Kind = null | "audio" | "video";\n';
  assert.deepEqual(differingFiles(tree({ 'dist/zod.d.ts': local }), tree({ 'dist/zod.d.ts': published })), []);
});

test('a declaration file still differs on any change of name, type, comment or meaningful order', () => {
  const differs = (local, published) => differingFiles(tree({ 'dist/a.d.ts': local }), tree({ 'dist/a.d.ts': published })).length === 1;
  const changes = [
    ['type K = { a: "a"; b: "b" };', 'type K = { a: "a"; c: "c" };'], // renamed member
    ['type K = { a: "a"; b: "b" };', 'type K = { a: "a"; b: "B" };'], // changed member type
    ['type K = { a: "a"; b: "b" };', 'type K = { a: "a"; b?: "b" };'], // optionality
    ['type K = { a: "a"; b: "b" };', 'type K = { a: "a"; b: "b"; c: "c" };'], // added member
    ['type K = "a" | "b";', 'type K = "a" | "b" | "c";'], // added union member
    ['/** One. */\ntype K = "a";', '/** Two. */\ntype K = "a";'], // changed doc comment
    ['type T = [string, number];', 'type T = [number, string];'], // tuple order
    ['declare function f(a: string, b: number): void;', 'declare function f(a: number, b: string): void;'], // parameter order
    ['type O = { f(a: string): 1; f(a: number): 2 };', 'type O = { f(a: number): 2; f(a: string): 1 };'], // overload order
    ['type I = A & B;', 'type I = B & A;'], // intersection order
    ['type M = Map<string, number>;', 'type M = Map<number, string>;'], // type argument order
    ['declare enum E { A, B }', 'declare enum E { B, A }'], // enum member order changes values
    ['type K = "a" | ;', 'type K = | "a";'], // does not parse: compared byte for byte
  ];
  for (const [local, published] of changes) assert.equal(differs(local, published), true, `${local} vs ${published}`);
});

test('an empty file added locally still counts', () => {
  assert.deepEqual(differingFiles(tree({ 'empty.txt': '' }), tree({})), ['empty.txt']);
});

test('a version with a prerelease suffix is a prerelease', () => {
  assert.equal(isPrerelease('0.17.1-ea20261031.1'), true);
  assert.equal(isPrerelease('1.0.0-rc.1'), true);
  assert.equal(isPrerelease('0.17.1'), false);
  assert.equal(isPrerelease('0.17.1+build.5'), false);
});

// Publish normal versions only, never `-ea` prereleases.
test('every published package declares a normal version', () => {
  for (const dir of PUBLISHED_PACKAGES) {
    const { name, version } = JSON.parse(readFileSync(new URL(`../${dir}/package.json`, import.meta.url), 'utf8'));
    assert.equal(isPrerelease(version), false, `${name}@${version} is a prerelease; set a normal version`);
  }
});
