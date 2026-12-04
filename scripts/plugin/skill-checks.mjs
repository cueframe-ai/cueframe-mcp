// Checks for one file under skills/, run by validate.mjs over every file there and tested on
// planted fixtures in skill-checks.test.mjs. A separate module because validate.mjs runs every
// repository check when imported and exits the process.
import { basename } from 'node:path';
import YAML from 'yaml';

// Hosts show and rank skills by their description; past this cap the routing text gets cut.
export const DESCRIPTION_CAP = 320;
// The entry file loads whole into the agent's context; details belong in references/.
export const SKILL_BUDGET = 18_500;

// Environment variable names a user can set, documented in the public skills and README.
const PUBLIC_ENV = new Set(['CUEFRAME_API_KEY']);

// Text a skill reader cannot use or reach: other repositories, local machines, tracker ids and
// test-harness controls. Ids are word-anchored so `SDF-1` or `PDF-2` stay clear.
const INTERNAL = [
  /cueframe-private\//g,
  /services\/(?:convex|selfhost)\//g,
  /\/(?:Volumes|Users)\//g,
  /\b(?:CUE|CF|MCF)-\d+\b/g,
  /\brequiredSkill\b/g,
];
const ENV_NAME = /\bCUEFRAME_[A-Z0-9_]+\b/g;

export function checkSkillFile(relPath, text) {
  if (text.includes('\0')) return [];
  const errors = [];
  if (basename(relPath) === 'SKILL.md') {
    const bytes = Buffer.byteLength(text);
    if (bytes > SKILL_BUDGET) errors.push(`${relPath}: ${bytes} bytes; SKILL.md must stay at or under ${SKILL_BUDGET}, move detail to references/`);
    const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
    const description = fm ? YAML.parse(fm[1])?.description : undefined;
    if (typeof description === 'string') {
      const size = Buffer.byteLength(description);
      if (size > DESCRIPTION_CAP) errors.push(`${relPath}: description is ${size} bytes; the cap is ${DESCRIPTION_CAP}`);
    }
  }
  for (const pattern of INTERNAL) {
    for (const [hit] of text.matchAll(pattern)) errors.push(`${relPath}: internal reference "${hit}"`);
  }
  for (const [name] of text.matchAll(ENV_NAME)) {
    if (!PUBLIC_ENV.has(name)) errors.push(`${relPath}: undocumented environment variable "${name}"`);
  }
  return errors;
}
