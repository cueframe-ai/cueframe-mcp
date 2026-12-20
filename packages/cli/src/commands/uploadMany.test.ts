import { mkdir, mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, media } from '@cueframe/sdk';
import * as sdkClient from '../remote/sdkClient.js';
import * as exits from '../remote/exitCodes.js';
import * as output from '../remote/output.js';
import { uploadCommand, uploadPathsCommand } from './upload.js';

describe('upload of several files and folders', () => {
  let directory: string | undefined;
  afterEach(async () => {
    vi.restoreAllMocks();
    if (directory) await rm(directory, { recursive: true, force: true });
    directory = undefined;
  });

  /** Small sparse files; a path ending in "/" is a folder. Returns the temp root. */
  async function tree(paths: string[]) {
    const root = await mkdtemp(join(tmpdir(), 'cueframe-upload-many-'));
    directory = root;
    for (const path of paths) {
      if (path.endsWith('/')) {
        await mkdir(join(root, path), { recursive: true });
        continue;
      }
      await mkdir(dirname(join(root, path)), { recursive: true });
      const file = await open(join(root, path), 'w');
      await file.truncate(1024);
      await file.close();
    }
    return root;
  }

  /** A hermetic API. Polls run on the next turn instead of every 4 s; each item needs three polls. */
  function stubApi(options: { failReserve?: string; holdUntilReserved?: [string, string] } = {}) {
    const log: string[] = [];
    const events: Array<{ event: string; payload: Record<string, unknown> }> = [];
    vi.spyOn(sdkClient, 'initSdk').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(process.stderr, 'write').mockImplementation((() => true) as never);
    vi.spyOn(output, 'emitEvent').mockImplementation((_opts, event, payload = {}) => {
      events.push({ event, payload });
    });
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => setImmediate(fn)) as never);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 200 }));
    const exit = vi.spyOn(exits, 'exitWith').mockImplementation((code) => {
      throw new Error(`exit:${code}`);
    });
    vi.spyOn(media, 'createMediaUpload').mockImplementation(async ({ filename }) => {
      log.push(`reserve ${filename}`);
      if (filename === options.failReserve) {
        throw new ApiError(400, { code: 'bad_request', message: 'reservation refused' });
      }
      return { id: `media-${filename}`, uploadUrl: 'http://127.0.0.1:9/upload', expiresAt: '2099-01-01T00:00:00Z' };
    });
    vi.spyOn(media, 'finalizeMedia').mockResolvedValue({} as never);
    const polls = new Map<string, number>();
    vi.spyOn(media, 'getMedia').mockImplementation(async (id: string) => {
      const count = (polls.get(id) ?? 0) + 1;
      polls.set(id, count);
      // Hold one item in processing until another file is reserved. The bound makes
      // an implementation that waits for processing fail the test instead of hanging.
      const [heldId, awaitedFile] = options.holdUntilReserved ?? [];
      const held = id === heldId && !log.includes(`reserve ${awaitedFile}`) && count < 1000;
      const phase = count >= 3 && !held ? 'complete' : 'transcribing';
      if (phase === 'complete') log.push(`ready ${id}`);
      return { processingStatus: { phase } } as never;
    });
    return { log, events, exit };
  }

  const opts = { target: 'local', analyze: false, json: true };

  it('uploads the supported files directly in a folder, in name order, and lists the skipped ones', async () => {
    const root = await tree([
      'clips/clip10.mp4',
      'clips/clip2.mov',
      'clips/notes.txt',
      'clips/clip1.mp3',
      'clips/nested/',
      'clips/nested/inner.mp4',
    ]);
    const { log, events, exit } = stubApi();
    await uploadPathsCommand([join(root, 'clips')], opts);

    expect(exit).not.toHaveBeenCalled();
    expect(log.filter((line) => line.startsWith('reserve'))).toEqual([
      'reserve clip1.mp3',
      'reserve clip2.mov',
      'reserve clip10.mp4',
    ]);
    const skipped = events
      .filter((entry) => entry.event === 'upload_skipped')
      .map((entry) => [basename(String(entry.payload.file)), entry.payload.reason]);
    expect(skipped).toEqual([
      ['nested', 'folder; only files directly inside a folder are uploaded'],
      ['notes.txt', 'unsupported file extension ".txt"'],
    ]);
    const summary = events.find((entry) => entry.event === 'upload_batch_complete')!.payload;
    expect(summary).toMatchObject({ ready: 3, failed: 0 });
    expect((summary.files as Array<Record<string, unknown>>).map((row) => [basename(String(row.file)), row.status, row.mediaItemId])).toEqual([
      ['clip1.mp3', 'ready', 'media-clip1.mp3'],
      ['clip2.mov', 'ready', 'media-clip2.mov'],
      ['clip10.mp4', 'ready', 'media-clip10.mp4'],
    ]);
    // In a batch every per-file event names its file.
    const perFile = events.filter((entry) => entry.event === 'process_progress' || entry.event === 'upload_ready');
    expect(perFile.length).toBeGreaterThan(0);
    for (const entry of perFile) expect(entry.payload.file).toEqual(expect.any(String));
  });

  it('starts the next upload while earlier clips are still processing', async () => {
    const root = await tree(['a.mp4', 'b.mp4', 'c.mp4']);
    const { log } = stubApi({ holdUntilReserved: ['media-a.mp4', 'c.mp4'] });
    await uploadPathsCommand(['a.mp4', 'b.mp4', 'c.mp4'].map((name) => join(root, name)), opts);
    expect(log.indexOf('reserve c.mp4')).toBeGreaterThan(-1);
    expect(log.indexOf('reserve c.mp4')).toBeLessThan(log.indexOf('ready media-a.mp4'));
    expect(log.filter((line) => line.startsWith('ready'))).toHaveLength(3);
  });

  it('keeps going after one file fails, lists every result and exits non-zero', async () => {
    const root = await tree(['a.mp4', 'b.mp4', 'c.wav', 'readme.txt']);
    const { events, exit } = stubApi({ failReserve: 'b.mp4' });
    const paths = ['a.mp4', 'b.mp4', 'readme.txt', 'c.wav'].map((name) => join(root, name));
    await expect(uploadPathsCommand(paths, opts)).rejects.toThrow('exit:3');
    expect(exit).toHaveBeenCalledOnce();

    const summary = events.find((entry) => entry.event === 'upload_batch_complete')!.payload;
    expect(summary).toMatchObject({ ready: 2, failed: 2 });
    expect((summary.files as Array<Record<string, unknown>>).map((row) => [basename(String(row.file)), row.status, row.phase])).toEqual([
      ['a.mp4', 'ready', undefined],
      ['b.mp4', 'failed', 'upload_prepare'],
      ['readme.txt', 'failed', 'preflight'],
      ['c.wav', 'ready', undefined],
    ]);
    expect(
      events.filter((entry) => entry.event === 'upload_failed').map((entry) => basename(String(entry.payload.file))),
    ).toEqual(['b.mp4', 'readme.txt']);
  });

  it('keeps the single-file flow and its JSON events unchanged', async () => {
    const root = await tree(['solo.mp4']);
    const { events, exit } = stubApi();
    await uploadPathsCommand([join(root, 'solo.mp4')], opts);
    expect(exit).not.toHaveBeenCalled();
    expect(events.map((entry) => entry.event)).toEqual([
      'upload_prepare',
      'upload_ready',
      'upload_complete',
      'process_progress',
      'process_progress',
      'process_progress',
      'process_complete',
    ]);
    expect(events.map((entry) => Object.keys(entry.payload))).toEqual([
      ['file', 'sizeBytes', 'contentType', 'target'],
      ['mediaItemId'],
      ['mediaItemId', 'bytesUploaded', 'durationMs'],
      ['phase', 'percent', 'elapsedSec'],
      ['phase', 'percent', 'elapsedSec'],
      ['phase', 'percent', 'elapsedSec'],
      ['mediaItemId', 'durationMs', 'item'],
    ]);
    expect(events[0]!.payload).toMatchObject({ file: 'solo.mp4', sizeBytes: 1024, contentType: 'video/mp4', target: 'local' });

    // `template run` calls uploadCommand directly and reads its return value.
    await expect(uploadCommand(join(root, 'solo.mp4'), opts)).resolves.toEqual({
      mediaItemId: 'media-solo.mp4',
      item: { processingStatus: { phase: 'complete' } },
    });
  });

  it('still refuses a single unsupported file before reserving media', async () => {
    const root = await tree(['notes.txt']);
    const { exit } = stubApi();
    await expect(uploadPathsCommand([join(root, 'notes.txt')], opts)).rejects.toThrow('exit:2');
    expect(exit).toHaveBeenCalledWith(2);
    expect(media.createMediaUpload).not.toHaveBeenCalled();
  });
});
