import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Changesets 3 prints this summary on stdout, one `name@version` per line, listing only packages whose
// publish subprocess returned success. It is a @clack/prompts spinner stop: `◇` with Unicode output.
// No summary (including interruption), an unfamiliar format, or a skipped package is unknown.
export function publishedFromSummary(output, planned, exitCode) {
  // A failed batch still lists the packages that succeeded before the failure stopped it;
  // it cannot confirm any package here.
  if (exitCode !== 0) return [];
  // picocolors treats FORCE_COLOR='0' as truthy under CI, and the spinner hides and shows the cursor.
  // Once a publish outlasts its first 80 ms tick, the spinner redraws by starting the line with an optional
  // cursor-up, then column 1 and erase-down (sisteransi `cursor.up(n)`, `cursor.to(0)`, `erase.down()`).
  // Accept only SGR color escapes, cursor show/hide and that line-start redraw; any other control sequence
  // leaves the summary unmatched.
  const lines = output.replace(/\x1b\[(?:[0-9;]*m|\?25[hl])/g, '').split(/\r?\n/)
    .map((line) => line.replace(/^(?:\x1b\[\d+A)?\x1b\[1G\x1b\[J/, ''));
  const marker = '◇  Successfully published:';
  if (lines.filter(line => line === marker).length !== 1) return [];
  const start = lines.indexOf(marker) + 1;
  const found = [];
  for (const line of lines.slice(start)) {
    if (!/^(?:@[^@\s/]+\/)?[^@\s/]+@\S+$/.test(line)) break;
    if (!planned.includes(line) || found.includes(line)) return [];
    found.push(line);
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const planned = (process.env.UNPUBLISHED || '').split(/\s+/).filter(Boolean);
  const child = spawn('pnpm', ['changeset', 'publish', '--no-git-tag'], { env: { ...process.env, NO_COLOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let overflow = false;
  child.stdout.on('data', chunk => { process.stdout.write(chunk); if (stdout.length + chunk.length > 1_000_000) overflow = true; else stdout += chunk.toString(); });
  child.stderr.on('data', chunk => process.stderr.write(chunk));
  child.on('error', error => { console.error(error.message); process.exitCode = 1; });
  child.on('close', (code, signal) => {
    const confirmed = overflow || signal ? [] : publishedFromSummary(stdout, planned, code);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `confirmed=${JSON.stringify(confirmed)}\n`);
    process.exitCode = code === 0 && !signal ? 0 : 1;
  });
}
