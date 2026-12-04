// The skill-file checks that `pnpm check:plugin` runs over everything under skills/, tested on planted
// fixtures: each planted problem is reported exactly once, and public text that looks similar is not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSkillFile, DESCRIPTION_CAP, SKILL_BUDGET } from './skill-checks.mjs';

const skill = (description, body = '# Title\n') => `---\nname: demo\ndescription: >-\n  ${description}\n---\n\n${body}`;
const padTo = (bytes, head) => head + 'x'.repeat(bytes - Buffer.byteLength(head));

test('the limits are the published ones', () => {
  assert.equal(DESCRIPTION_CAP, 320);
  assert.equal(SKILL_BUDGET, 18_500);
});

test('a description over 320 bytes is reported, and one of exactly 320 is not', () => {
  assert.equal(checkSkillFile('skills/demo/SKILL.md', skill('d'.repeat(321))).length, 1);
  assert.deepEqual(checkSkillFile('skills/demo/SKILL.md', skill('d'.repeat(320))), []);
  // Bytes, not characters: 107 three-byte characters are 321 bytes.
  assert.equal(checkSkillFile('skills/demo/SKILL.md', skill('→'.repeat(107))).length, 1);
});

test('a SKILL.md over 18,500 bytes is reported, and one of exactly 18,500 is not', () => {
  assert.equal(checkSkillFile('skills/demo/SKILL.md', padTo(18_501, skill('short'))).length, 1);
  assert.deepEqual(checkSkillFile('skills/demo/SKILL.md', padTo(18_500, skill('short'))), []);
  // The budget is for the entry file; a long reference file is not held to it.
  assert.deepEqual(checkSkillFile('skills/demo/references/long.md', padTo(18_501, '# Long\n')), []);
});

test('each internal path or id planted in a reference file is reported exactly once', () => {
  for (const planted of ['cueframe-private/', 'services/convex/', 'services/selfhost/', '/Volumes/', '/Users/', 'CUE-12', 'CF-1218', 'MCF-1128', 'requiredSkill', 'CUEFRAME_EXAMPLE_AUTHORING_RUN']) {
    const found = checkSkillFile('skills/demo/references/notes.md', `# Notes\n\nSee ${planted} for details.\n`);
    assert.equal(found.length, 1, `${planted}: ${JSON.stringify(found)}`);
    assert.match(found[0], /skills\/demo\/references\/notes\.md/);
  }
});

test('public names that resemble internal ones are not reported', () => {
  const text = '# Notes\n\nSet `CUEFRAME_API_KEY`. An SDF-1 field and a PDF-2 export are fine, as is ABCF-12 or a CF-12a label.\n';
  assert.deepEqual(checkSkillFile('skills/demo/references/notes.md', text), []);
  assert.deepEqual(checkSkillFile('skills/demo/SKILL.md', skill('Use when copying a video.', text)), []);
});

test('the checks read every text file under skills/, not only SKILL.md', () => {
  assert.equal(checkSkillFile('skills/demo/scripts/run.sh', 'cd /Users/someone/project\n').length, 1);
  assert.equal(checkSkillFile('skills/demo/references/study.json', '{"note":"MCF-1128"}').length, 1);
});
