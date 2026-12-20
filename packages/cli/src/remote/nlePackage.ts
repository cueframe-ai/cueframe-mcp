import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, join, resolve, sep } from 'path';
import { pathToFileURL } from 'url';
import { inflateRawSync } from 'zlib';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const ZIP64_MARKER = 0xffffffff;

function findEndOfCentralDirectory(buf: Buffer): number {
  const floor = Math.max(0, buf.length - 0xffff - 22);
  for (let i = buf.length - 22; i >= floor; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIGNATURE) return i;
  }
  throw new Error('The download is not a zip archive.');
}

export function unzipToDir(buf: Buffer, outDir: string): string[] {
  const root = resolve(outDir);
  const eocd = findEndOfCentralDirectory(buf);
  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  if (offset === ZIP64_MARKER) throw new Error('The archive is too large to unpack here; unzip it with your system tool.');
  const written: string[] = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(offset) !== CENTRAL_SIGNATURE) throw new Error('The zip archive is damaged.');
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const nameLength = buf.readUInt16LE(offset + 28);
    const extraLength = buf.readUInt16LE(offset + 30);
    const commentLength = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;
    if (compressedSize === ZIP64_MARKER || localOffset === ZIP64_MARKER) {
      throw new Error('The archive is too large to unpack here; unzip it with your system tool.');
    }
    const target = resolve(root, name);
    if (target !== root && !target.startsWith(root + sep)) throw new Error(`The archive entry ${name} points outside the folder.`);
    if (name.endsWith('/')) {
      mkdirSync(target, { recursive: true });
      continue;
    }
    if (buf.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) throw new Error('The zip archive is damaged.');
    const dataStart = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    const raw = buf.subarray(dataStart, dataStart + compressedSize);
    let data: Buffer;
    if (method === 0) data = raw;
    else if (method === 8) data = inflateRawSync(raw);
    else throw new Error(`The archive entry ${name} uses an unsupported compression method.`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
    written.push(target);
  }
  return written;
}

function xmlAttr(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

export function relinkProjectFile(dir: string): string | null {
  for (const file of ['project.fcpxml', 'project.xml']) {
    const path = join(dir, file);
    if (!existsSync(path)) continue;
    const mediaUrl = xmlAttr(pathToFileURL(join(resolve(dir), 'media')).href + '/');
    const text = readFileSync(path, 'utf8')
      .replace(/src="media\//g, `src="${mediaUrl}`)
      .replace(/<pathurl>media\//g, `<pathurl>${mediaUrl}`);
    writeFileSync(path, text);
    return path;
  }
  return null;
}
