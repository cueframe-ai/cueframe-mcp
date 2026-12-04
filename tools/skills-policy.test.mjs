// Static instruction regressions and evaluation-case integrity; not model behavior evaluations.
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const skills = readdirSync(new URL('skills/', root), { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name);
const router = read('hooks/session-inject.md');

test('all skill entry points resolve the canonical project policy', () => {
  assert.equal(skills.length, 19);
  const policy = new URL('skills/composing-video/references/project-policy.md', root);
  const text = readFileSync(policy, 'utf8');
  for (const phrase of ['User intent and acceptance criteria override', 'current source revisions remain mandatory', 'preserve the chosen local/hosted lane', 'Do not silently install, authenticate, switch projects or upload local content', 'check `get_account`, entitlements, balance and quotes', 'preserve unrelated timing, media, audio and shared brand-kit state', 'No new planning interview, approval pause, paid judge or final export by default', 'scores never override acceptance failures']) assert.ok(text.includes(phrase), `policy: missing ${phrase}`);
  for (const skill of skills) {
    const entry = new URL(`skills/${skill}/SKILL.md`, root);
    const body = readFileSync(entry, 'utf8');
    const link = [...body.matchAll(/\[[^\]]+\]\(([^)]+project-policy\.md)\)/g)].find(([, href]) => new URL(href, entry).href === policy.href);
    assert.ok(link, `${skill}: missing canonical project-policy link`);
    assert.doesNotMatch(body, /7\.5|narration first, always|standards win|checklist wins|preserve the MEANING of K1|Even a 30s piece must|if there.s no product on it, it.s slop|product\/human is the opening shot, not a title card/);
  }
});

test('Claude and Cursor route the same narrow workflows without hypothetical skills', () => {
  assert.equal(read('rules/cueframe.mdc').replace(/^---\n[\s\S]*?\n---\n/, '').trim(), router.trim());
  const twoD = router.split('\n').find((line) => line.includes('custom 2D'));
  assert.match(twoD, /cueframe-component-authoring/);
  assert.doesNotMatch(twoD, /cueframe-scene-shot/);
  assert.match(router.split('\n').find((line) => line.includes('device, camera or 3D')), /cueframe-scene-shot/);
  assert.match(router, /existing-project.*cueframe-compose-loop/);
  assert.doesNotMatch(router, /cueframe-refresh-sections|cueframe-type-motion/);
});

test('direct authoring and selected hosted Director remain separate execution lanes', () => {
  const text = read('skills/cueframe-storyboard/SKILL.md');
  assert.match(text, /\*\*Direct authoring:\*\*/);
  assert.match(text, /\*\*Hosted Director, when available and selected:\*\*/);
  assert.match(text, /Relay its compose\/render quote before/);
  assert.match(text, /A local project does not require hosted registration/);
});

test('styling preserves layout and isolated corrections cannot mutate a shared kit', () => {
  const text = read('skills/rebrand-a-video/SKILL.md');
  assert.match(text, /Do not upsert a shared kit for one local correction/);
  assert.match(text, /Styling preserves layout; a full redesign requires explicit scope/);
  assert.match(text, /rebuild only for an explicitly requested redesign/);
});

test('review owns the fixed caption judge limitation and craft points to review', () => {
  const review = read('skills/cueframe-compose-loop/SKILL.md');
  assert.match(review, /caption criterion/);
  assert.match(review, /do not add captions solely/i);
  assert.match(review, /do not change judge behavior/);
  const reviewUrl = new URL('skills/cueframe-compose-loop/SKILL.md', root);
  for (const skill of ['composing-video', 'video-craft-standards']) {
    const entry = new URL(`skills/${skill}/SKILL.md`, root);
    const links = [...readFileSync(entry, 'utf8').matchAll(/\[[^\]]+\]\(([^)]+)\)/g)];
    assert.ok(links.some(([, href]) => new URL(href, entry).href === reviewUrl.href), `${skill}: missing review owner link`);
  }
});

test('evaluation fixtures cover creative intent, scope and capability routes with real skills', () => {
  const cases = JSON.parse(read('tools/fixtures/skill-routing-cases.json'));
  assert.deepEqual(cases.map((x) => x.id), ['narrated-explainer', 'silent-brand-study', 'recorded-interview', 'one-title-change', 'local-only', 'hosted-director', 'two-dimensional', 'three-dimensional', 'missing-capability', 'copy-a-video', 'brand-kit-from-reference']);
  for (const scenario of cases) {
    assert.ok(scenario.request && scenario.expect.length && scenario.reject.length);
    for (const skill of scenario.skills) assert.ok(existsSync(new URL(`skills/${skill}/SKILL.md`, root)), `${scenario.id}: unknown skill ${skill}`);
  }
});

test('a video to copy routes to the reference skill, and a brand kit request does not', () => {
  const description = (skill) => /^---\n[\s\S]*?\ndescription:([\s\S]*?)\n---\n/.exec(read(`skills/${skill}/SKILL.md`))[1];
  const brandKit = description('extracting-brand-kits');
  assert.doesNotMatch(brandKit, /like this reference|use this video as inspiration/i);
  assert.match(brandKit, /cueframe-reference-video/);
  assert.match(description('cueframe-reference-video'), /\bcopy/i);
  assert.match(router.split('\n').find((line) => line.startsWith('- ')), /^- a video to copy or remake\b.*`cueframe-reference-video`/);
});

test('skills name only composition ops the shipped contract defines', () => {
  const ops = new Set(JSON.parse(read('api/openapi.json')).components.schemas.CompositionOp.oneOf.map((op) => op.properties.type.const));
  // An op as skills write it: a backticked camelCase verb op, or a dotted op (`clip.update`, `captions.fromComposition`).
  const opName = /`((?:apply|set|add|remove|update|load|materialize|move|duplicate|cut|ripple|reorder)[A-Z][A-Za-z0-9]*|(?:clip|scene|captions|component)\.(?:add|remove|update|set[A-Z][A-Za-z0-9]*|from[A-Z][A-Za-z0-9]*|repin-v\d+))`/g;
  const unknown = [];
  for (const skill of skills) {
    for (const [, name] of read(`skills/${skill}/SKILL.md`).matchAll(opName)) if (!ops.has(name)) unknown.push(`${skill}: ${name}`);
  }
  assert.deepEqual(unknown, []);
});

test('skills teach no retired version-3 component authoring', () => {
  // Inline TSX/JSX sources, the `custom` primitive and Remotion imports are refused at admission.
  const retired = /jsxSource|tsxSource|"primitiveId":\s*"custom"|primitiveId:\s*['"]custom['"]|from\s+['"](?:remotion|@remotion\/[^'"]+)['"]|\bRemotion\b/;
  const found = skills.filter((skill) => retired.test(read(`skills/${skill}/SKILL.md`)));
  assert.deepEqual(found, []);
});

test('skill code blocks hold no version-3 component code', () => {
  // A fenced block is code an agent copies: TSX modules, React components and @cueframe/animate imports are refused.
  const retired = /@cueframe\/animate|\.tsx\b|import React\b|export default function\b/;
  const found = [];
  for (const skill of skills) {
    for (const [block] of read(`skills/${skill}/SKILL.md`).matchAll(/```[\s\S]*?```/g)) if (retired.test(block)) found.push(`${skill}: ${block.split('\n')[0]}`);
  }
  assert.deepEqual(found, []);
});

// The catalog's tools, the error registry's codes and the CLI's events are all exported, never listed here.
const catalogTools = new Set(JSON.parse(read('catalog/tool-reference.json')).tools.map((tool) => tool.name));
const { CLI_EVENTS } = await import(new URL('packages/cli/src/remote/events.ts', root).href);
const vocabulary = new Set([...JSON.parse(read('catalog/error-codes.json')).codes, ...CLI_EVENTS]);
// Catalog verbs, plus workflow verbs no served tool starts with, so an invented or retired tool such
// as `begin_editor_workflow` is still read as a tool name and reported.
const toolVerbs = new Set([...[...catalogTools].map((name) => name.split('_')[0]), 'begin', 'end', 'finish', 'load', 'run', 'stop']);
// A backticked or called snake_case name, with any `<connection>__` prefix removed, led by a tool verb.
const namedTools = (text) => [...text.matchAll(/(?:`|\b)(?:[a-z][a-z0-9-]*__)*([a-z][a-z0-9]*(?:_[a-z0-9]+)+)(?=`|\s*\()/g)]
  .map(([, name]) => name).filter((name) => toolVerbs.has(name.split('_')[0]) && !vocabulary.has(name));

test('the stop rule reaches every always-loaded surface and the shared policy', () => {
  for (const file of ['hooks/session-inject.md', 'rules/cueframe.mdc', 'skills/composing-video/references/project-policy.md']) {
    assert.match(read(file), /If passes stop improving, change the diagnosed cause or report the gap\./, file);
  }
});

test('format recipes reach the standards file directly, not through another skill', () => {
  for (const skill of ['make-a-social-reel', 'launch-video', 'brand-reel', 'clip-a-talking-head', 'rebrand-a-video', 'every-format-from-one-edit', 'add-music-bed']) {
    assert.ok(read(`skills/${skill}/SKILL.md`).includes('](../video-craft-standards/references/format-standards.md)'), skill);
  }
});

test('the tool-name check tells tools from events and error codes', () => {
  const text = '`get_account`, `mcp__cueframe__apply_composition`, `cueframe-read__get_composition`, wait_job(…), `render_progress`, `render_unknown_primitive`, `get_bogus_tool`, `verify_composition`, `begin_editor_workflow`';
  assert.deepEqual(namedTools(text).filter((name) => !catalogTools.has(name)), ['get_bogus_tool', 'verify_composition', 'begin_editor_workflow']);
});

test('skills name only tools the catalog serves', () => {
  const docs = [];
  const walk = (dir) => {
    for (const entry of readdirSync(new URL(dir, root), { withFileTypes: true })) {
      if (entry.isDirectory()) walk(`${dir}${entry.name}/`);
      else if (entry.name.endsWith('.md') && `${dir}${entry.name}` !== 'skills/cueframe-connect/references/tools.md') docs.push(`${dir}${entry.name}`);
    }
  };
  walk('skills/');
  const references = docs.flatMap((file) => namedTools(read(file)).map((name) => ({ file, name })));
  assert.ok(new Set(references.map(({ name }) => name)).size >= 40, 'the tool-name pattern found too few references to check');
  const unknown = references.filter(({ name }) => !catalogTools.has(name)).map(({ file, name }) => `${file}: ${name}`);
  assert.deepEqual([...new Set(unknown)], []);
  assert.deepEqual(docs.filter((file) => read(file).includes('cueframe_api_')), [], 'expert-only tool names do not belong in skills');
});


test('packaged parented study keeps bounded named inputs and its exact linked source pin', () => {
  const path = 'skills/cueframe-component-authoring/references/';
  const sourceBytes = read(`${path}parented-device-card.json`);
  const source = JSON.parse(sourceBytes);
  const guide = read(`${path}worked-examples.md`);
  assert.equal(source.kind, 'card');
  assert.ok(guide.includes(createHash('sha256').update(sourceBytes).digest('hex')), 'worked example source pin must match packaged bytes');
  const records = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(guide)[1]);
  for (const record of Object.values(records)) {
    assert.deepEqual(Object.keys(record).sort(), ['accent', 'contactSec', 'holder']);
    assert.ok(Number(record.contactSec) > Number(source.tokens.approachSec));
    assert.ok(Number(record.contactSec) + Number(source.tokens.responseSec) < 4);
    assert.equal(typeof JSON.parse(record.holder), 'string', 'CSS content token must remain a quoted string');
    assert.match(record.accent, /^#[0-9a-f]{6}$/i);
    const effective = {...source.tokens, ...record};
    for (const key of ['settleSec','tiltDeg','approachSec','responseSec']) assert.equal(effective[key], source.tokens[key]);
  }
  assert.equal(Number(records.A.contactSec) * 30, 60);
  assert.equal(Number(records.B.contactSec) * 30, 75);
  assert.equal(records.retimed.contactSec, records.B.contactSec);
  assert.equal(records.retimed.holder, records.A.holder);
  assert.equal(records.retimed.accent, records.A.accent);
  assert.deepEqual(Object.keys(records.retimed).filter(key => records.retimed[key] !== records.A[key]), ['contactSec']);
  const phone = /\.phone\{([^}]+)\}/.exec(source.html)[1];
  assert.doesNotMatch(phone, /contactSec|holder|accent/);
  assert.match(source.html, /\.holder\{[^}]*right:22px[^}]*overflow-wrap:anywhere/);
  assert.doesNotMatch(source.html, /<script|https?:|@font-face|@keyframes|animation:/i);
  const reference = new URL(`${path}parented-motion.md`, root);
  for (const [, href] of read(`${path}parented-motion.md`).matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) assert.ok(existsSync(new URL(href,reference)), `missing packaged link ${href}`);
});
