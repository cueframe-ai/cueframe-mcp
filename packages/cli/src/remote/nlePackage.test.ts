import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { pathToFileURL } from 'url';
import { deflateRawSync } from 'zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { relinkProjectFile, unzipToDir } from './nlePackage';

function zip(entries: Array<{ name: string; data: string; deflate: boolean }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const raw = Buffer.from(entry.data);
    const body = entry.deflate ? deflateRawSync(raw) : raw;
    const name = Buffer.from(entry.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(entry.deflate ? 8 : 0, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(entry.deflate ? 8 : 0, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

describe('NLE package unpacking', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('unpacks stored and deflated entries and makes FCPXML links absolute', () => {
    const parent = mkdtempSync(join(tmpdir(), 'nle-'));
    dirs.push(parent);
    const dir = join(parent, 'my export');
    unzipToDir(
      zip([
        { name: 'project.fcpxml', data: '<asset src="media/a.mp4"/><asset src="media/b.mp4"/>', deflate: true },
        { name: 'README.txt', data: 'relink', deflate: true },
        { name: 'media/a.mp4', data: 'AAAA', deflate: false },
      ]),
      dir,
    );
    expect(readFileSync(join(dir, 'media/a.mp4'), 'utf8')).toBe('AAAA');
    expect(relinkProjectFile(dir)).toBe(join(dir, 'project.fcpxml'));
    const base = pathToFileURL(join(dir, 'media')).href;
    expect(base).toContain('my%20export');
    expect(readFileSync(join(dir, 'project.fcpxml'), 'utf8')).toBe(
      `<asset src="${base}/a.mp4"/><asset src="${base}/b.mp4"/>`,
    );
  });

  it('makes Premiere pathurl links absolute', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nle-'));
    dirs.push(dir);
    unzipToDir(zip([{ name: 'project.xml', data: '<pathurl>media/a.mp4</pathurl>', deflate: true }]), dir);
    relinkProjectFile(dir);
    expect(readFileSync(join(dir, 'project.xml'), 'utf8')).toBe(
      `<pathurl>${pathToFileURL(join(dir, 'media')).href}/a.mp4</pathurl>`,
    );
  });

  it('refuses entries that escape the folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nle-'));
    dirs.push(dir);
    expect(() => unzipToDir(zip([{ name: '../evil.txt', data: 'x', deflate: false }]), dir)).toThrow(/outside/);
  });
});
