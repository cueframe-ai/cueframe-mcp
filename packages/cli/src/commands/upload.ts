import { readdir, stat } from 'node:fs/promises';
import { existsSync, openAsBlob } from 'node:fs';
import { CreateMediaUploadBody } from '@cueframe/sdk/zod';
import { basename, extname, join, resolve } from 'node:path';
import {
  ApiError,
  media,
  type MediaUploadRequestContentType,
  type MediaFinalizeRequestAudioRole,
  type MediaResponse,
} from '@cueframe/sdk';
import { initSdk, formatError } from '../remote/sdkClient.js';
import { ExitCode, exitCodeForError, exitWith, type ExitCodeValue } from '../remote/exitCodes.js';
import type { CliEvent } from '../remote/events.js';
import { emitResult, emitEvent, emitError, emitErrorJson, spinner as oraSpinner, info } from '../remote/output.js';

const POLL_INTERVAL_MS = 4000;
const POLL_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_CONSECUTIVE_POLL_FAILURES = 5;

/** Media items a batch keeps processing at once; the uploads themselves run one at a time. */
export const MAX_PROCESSING_IN_FLIGHT = 4;

const CONTENT_TYPES: Record<string, MediaUploadRequestContentType> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

const AUDIO_ROLES = ['vo', 'music', 'sfx', 'ambience'] as const;

export interface UploadOptions {
  target: string;
  analyze: boolean;
  audioRole?: string;
  json?: boolean;
  dryRun?: boolean;
}

/** One file's failure. A single upload reports it and exits; a batch records it and continues. */
class UploadFailure extends Error {
  constructor(
    readonly phase: string,
    readonly reason: unknown,
    readonly exitCode: ExitCodeValue,
    /** Preflight failures have no spinner, so people see them through emitError. */
    readonly preflight = false,
  ) {
    super(reason instanceof Error ? reason.message : String(reason));
  }
}

const preflightFailure = (message: string) =>
  new UploadFailure('preflight', new Error(message), ExitCode.UserError, true);

/** A batch tags every event with its file; a single upload's events stay as they were. */
interface FileRun {
  opts: UploadOptions;
  tag: { file?: string };
  batch: boolean;
}

const event = (run: FileRun, name: CliEvent, payload: Record<string, unknown> = {}) =>
  emitEvent(run.opts, name, { ...run.tag, ...payload });

// Concurrent spinners overwrite each other, so a batch prints plain lines instead.
const spin = (run: FileRun, text: string) => oraSpinner(text, run.opts.json || run.batch);

interface PreparedFile {
  path: string;
  filename: string;
  size: number;
  contentType: MediaUploadRequestContentType;
}

function unsupportedExtension(filename: string): string | undefined {
  const ext = extname(filename).toLowerCase();
  if (CONTENT_TYPES[ext]) return undefined;
  return `Unsupported file extension "${ext || '(none)'}" for ${filename}. Supported: ${Object.keys(CONTENT_TYPES).join(', ')}.`;
}

async function prepareFile(filePath: string): Promise<PreparedFile> {
  if (!existsSync(filePath)) throw preflightFailure(`File not found: ${filePath}`);
  const filename = basename(filePath);
  const fileStat = await stat(filePath);
  const unsupported = unsupportedExtension(filename);
  if (unsupported) throw preflightFailure(unsupported);
  const contentType = CONTENT_TYPES[extname(filename).toLowerCase()]!;
  const spec = CreateMediaUploadBody.safeParse({ filename, contentType, size: fileStat.size });
  if (!fileStat.isFile() || !spec.success) {
    throw preflightFailure(
      !fileStat.isFile() ? 'Upload input must be a regular file.' : `Invalid upload: ${spec.error?.message}`,
    );
  }
  return { path: filePath, filename, size: fileStat.size, contentType };
}

function parseAudioRole(audioRole: string | undefined): MediaFinalizeRequestAudioRole | undefined {
  if (audioRole && !AUDIO_ROLES.includes(audioRole as any)) {
    throw preflightFailure(`--audio-role must be one of ${AUDIO_ROLES.join('|')} (got "${audioRole}")`);
  }
  return audioRole as MediaFinalizeRequestAudioRole | undefined;
}

function dryRun(run: FileRun, file: PreparedFile) {
  const { opts } = run;
  event(run, 'upload_dry_run', {
    file: file.filename,
    sizeBytes: file.size,
    contentType: file.contentType,
    target: opts.target,
    analyzeAfter: !!opts.analyze,
    wouldCall: 'POST /v1/media → presigned PUT → POST /v1/media/:id/finalize → poll processing',
  });
  if (!opts.json) {
    console.log(
      `[dry-run] Would upload ${file.filename} ` +
        `(${(file.size / 1024 / 1024).toFixed(1)} MB, ${file.contentType}) to ${opts.target}.`,
    );
  }
}

/** Reserve, PUT and finalize one file; returns its media item ID. */
async function transfer(
  run: FileRun,
  file: PreparedFile,
  audioRole: MediaFinalizeRequestAudioRole | undefined,
): Promise<string> {
  const { filename, size: fileSize, contentType } = file;
  event(run, 'upload_prepare', {
    file: filename,
    sizeBytes: fileSize,
    contentType,
    target: run.opts.target,
  });

  const spinner = spin(run, 'Preparing upload…');
  let mediaItemId: string;
  let uploadUrl: string;
  try {
    const result = await media.createMediaUpload({ filename, contentType, size: fileSize });
    mediaItemId = result.id;
    uploadUrl = result.uploadUrl;
    spinner.succeed('Ready');
    event(run, 'upload_ready', {
      mediaItemId,
    });
  } catch (err) {
    spinner.fail(`Failed: ${formatError(err)}`);
    throw new UploadFailure('upload_prepare', err, exitCodeForError(err));
  }

  const uploadStart = Date.now();
  const uploadSpinner = spin(run, `Uploading ${filename} (${(fileSize / 1024 / 1024).toFixed(1)} MB)…`);
  try {
    // Node's file-backed Blob streams with bounded memory and checks that the
    // file has not changed during transfer. Fetch supplies its Content-Length.
    const body = await openAsBlob(file.path, { type: contentType });
    if (body.size !== fileSize) throw new Error('Upload file changed after reservation.');
    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body,
    });
    if (!putRes.ok) {
      throw new Error(`presigned PUT failed: ${putRes.status} ${putRes.statusText}`);
    }
    await media.finalizeMedia(mediaItemId, audioRole ? { audioRole } : {});
    uploadSpinner.succeed(`Uploaded: ${filename}`);
    event(run, 'upload_complete', {
      mediaItemId,
      bytesUploaded: fileSize,
      ...(audioRole ? { audioRole } : {}),
      durationMs: Date.now() - uploadStart,
    });
  } catch (err) {
    uploadSpinner.fail(`Upload failed: ${formatError(err)}`);
    throw new UploadFailure('upload', err, ExitCode.NetworkError);
  }
  return mediaItemId;
}

/** Poll one media item until its processing completes. */
async function waitForProcessing(run: FileRun, mediaItemId: string): Promise<MediaResponse> {
  const processSpinner = spin(run, 'Processing (transcription)…');
  const start = Date.now();
  let consecutivePollFailures = 0;
  const failure = (text: string, reason: unknown, exitCode: ExitCodeValue) => {
    processSpinner.fail(text);
    return new UploadFailure('process', reason, exitCode);
  };
  while (true) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));

    if (Date.now() - start > POLL_TIMEOUT_MS) {
      const message = `Processing did not complete within ${Math.round(POLL_TIMEOUT_MS / 60000)}m. Media item ID: ${mediaItemId}.`;
      throw failure(message, new Error(message), ExitCode.ApiServerError);
    }

    let item: MediaResponse;
    try {
      item = await media.getMedia(mediaItemId);
    } catch (err) {
      if (err instanceof ApiError && [401, 403, 404].includes(err.status)) {
        throw failure(`Processing check failed: ${formatError(err)}`, err, exitCodeForError(err));
      }
      consecutivePollFailures++;
      if (consecutivePollFailures >= MAX_CONSECUTIVE_POLL_FAILURES) {
        throw failure(
          `Processing check failed: ${formatError(err)}`,
          new Error(
            `Processing status unreadable after ${MAX_CONSECUTIVE_POLL_FAILURES} consecutive failures: ${formatError(err)}`,
          ),
          exitCodeForError(err),
        );
      }
      continue;
    }
    consecutivePollFailures = 0;
    const phase: string = item?.processingStatus?.phase ?? 'unknown';
    const percent = item?.processingStatus?.percent ?? null;
    const elapsedSec = Math.round((Date.now() - start) / 1000);
    const pct = percent != null ? ` · ${Math.round(percent * 100)}%` : '';
    processSpinner.text = `Processing… ${phase}${pct} (${elapsedSec}s)`;
    event(run, 'process_progress', {
      phase,
      percent,
      elapsedSec,
    });
    if (phase === 'complete' || phase === 'completed') {
      processSpinner.succeed(`Ready: ${mediaItemId}`);
      event(run, 'process_complete', {
        mediaItemId,
        durationMs: Date.now() - start,
        item,
      });
      return item;
    }
    if (phase === 'error') {
      const message = item?.processingStatus?.error ?? 'unknown error';
      throw failure(`Processing failed: ${message}`, new Error(message), ExitCode.ApiServerError);
    }
  }
}

function reportAndExit(opts: UploadOptions, failure: unknown): never {
  if (!(failure instanceof UploadFailure)) throw failure;
  if (failure.preflight) emitError(opts, failure.phase, failure.reason, failure.exitCode);
  else emitErrorJson(opts, failure.phase, failure.reason, failure.exitCode);
  exitWith(failure.exitCode);
}

/** Upload one file and wait for its processing; any failure exits the process. */
export async function uploadCommand(filePath: string, opts: UploadOptions) {
  const run: FileRun = { opts, tag: {}, batch: false };
  let mediaItemId: string;
  let finalItem: MediaResponse;
  try {
    const file = await prepareFile(filePath);
    const audioRole = parseAudioRole(opts.audioRole);
    if (opts.dryRun) {
      dryRun(run, file);
      return;
    }
    initSdk(opts.target);
    mediaItemId = await transfer(run, file, audioRole);
    finalItem = await waitForProcessing(run, mediaItemId);
  } catch (failure) {
    reportAndExit(opts, failure);
  }

  if (opts.analyze) {
    info(`\nMedia item ID: ${mediaItemId}`, opts);
    const { analyzeCommand } = await import('./analyze.js');
    await analyzeCommand(mediaItemId, { target: opts.target, wait: true, json: opts.json });
    return { mediaItemId, item: finalItem };
  }

  if (!opts.json) {
    emitResult(opts, { mediaItemId, item: finalItem }, () => {
      console.log(`\nMedia item ID: ${mediaItemId}`);
      console.log(`\nRun \`cueframe analyze ${mediaItemId} --target ${opts.target}\` to generate clip suggestions.`);
    });
  }

  return { mediaItemId, item: finalItem };
}

export interface SkippedFile {
  path: string;
  reason: string;
}

export interface BatchFileResult {
  file: string;
  status: 'ready' | 'failed' | 'dry_run';
  mediaItemId?: string;
  phase?: string;
  error?: string;
  exitCode?: ExitCodeValue;
}

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/**
 * Expand arguments into the files to upload. A folder contributes the supported
 * regular files directly inside it, in name order, and skips everything else
 * with a reason. A file named on the command line is kept even when it is
 * unsupported, so its failure appears in the summary.
 */
export async function expandUploadPaths(paths: string[]): Promise<{ files: string[]; skipped: SkippedFile[] }> {
  const files: string[] = [];
  const skipped: SkippedFile[] = [];
  const seen = new Set<string>();
  const add = (path: string) => {
    const key = resolve(path);
    if (seen.has(key)) return;
    seen.add(key);
    files.push(path);
  };
  for (const path of paths) {
    const pathStat = await stat(path).catch(() => undefined);
    if (!pathStat?.isDirectory()) {
      add(path);
      continue;
    }
    const entries = (await readdir(path, { withFileTypes: true })).sort((a, b) => byName(a.name, b.name));
    for (const entry of entries) {
      const entryPath = join(path, entry.name);
      // A symbolic link counts as what it points at.
      const target = entry.isSymbolicLink() ? await stat(entryPath).catch(() => undefined) : entry;
      const ext = extname(entry.name).toLowerCase();
      if (target?.isDirectory()) {
        skipped.push({ path: entryPath, reason: 'folder; only files directly inside a folder are uploaded' });
      } else if (!target?.isFile()) {
        skipped.push({ path: entryPath, reason: 'not a regular file' });
      } else if (unsupportedExtension(entry.name)) {
        skipped.push({ path: entryPath, reason: `unsupported file extension "${ext || '(none)'}"` });
      } else {
        add(entryPath);
      }
    }
  }
  return { files, skipped };
}

/**
 * Upload several files and folders. Uploads run one at a time in order, and
 * each file's processing is polled while the next one uploads, with at most
 * MAX_PROCESSING_IN_FLIGHT items processing at once. A failed file does not
 * stop the others; when any failed, the process exits with the first failed
 * file's exit code after the summary.
 */
export async function uploadManyCommand(paths: string[], opts: UploadOptions): Promise<BatchFileResult[]> {
  let audioRole: MediaFinalizeRequestAudioRole | undefined;
  try {
    audioRole = parseAudioRole(opts.audioRole);
    if (opts.analyze) {
      throw preflightFailure(
        '--analyze takes a single file. Upload the batch, then run `cueframe analyze <mediaItemId>` for each item.',
      );
    }
  } catch (failure) {
    reportAndExit(opts, failure);
  }

  const { files, skipped } = await expandUploadPaths(paths);
  for (const skip of skipped) {
    emitEvent(opts, 'upload_skipped', { file: skip.path, reason: skip.reason });
    info(`- Skipped ${skip.path}: ${skip.reason}`, opts);
  }
  if (files.length === 0) {
    reportAndExit(opts, preflightFailure(`No supported files to upload in ${paths.join(', ')}.`));
  }

  if (!opts.dryRun) initSdk(opts.target);
  const results: BatchFileResult[] = files.map((file) => ({ file, status: 'failed' }));
  const record = (index: number, failure: unknown) => {
    if (!(failure instanceof UploadFailure)) throw failure;
    const result = results[index]!;
    Object.assign(result, { status: 'failed', phase: failure.phase, error: failure.message, exitCode: failure.exitCode });
    emitEvent(opts, 'upload_failed', { file: result.file, phase: failure.phase, message: failure.message, exitCode: failure.exitCode });
    if (!opts.json) process.stderr.write(`✖ ${result.file} (${failure.phase}): ${formatError(failure.reason)}\n`);
  };

  const processing = new Set<Promise<void>>();
  for (const [index, path] of files.entries()) {
    const run: FileRun = { opts, tag: { file: path }, batch: true };
    let mediaItemId: string;
    try {
      const file = await prepareFile(path);
      if (opts.dryRun) {
        dryRun(run, file);
        results[index]!.status = 'dry_run';
        continue;
      }
      while (processing.size >= MAX_PROCESSING_IN_FLIGHT) await Promise.race(processing);
      info(`↑ Uploading ${path} (${(file.size / 1024 / 1024).toFixed(1)} MB)…`, opts);
      mediaItemId = await transfer(run, file, audioRole);
      results[index]!.mediaItemId = mediaItemId;
    } catch (failure) {
      record(index, failure);
      continue;
    }
    info(`  Uploaded ${path} as ${mediaItemId}; processing continues while the next file uploads.`, opts);
    const job: Promise<void> = waitForProcessing(run, mediaItemId)
      .then(
        () => {
          results[index]!.status = 'ready';
          info(`✓ Ready: ${path} (${mediaItemId})`, opts);
        },
        (failure) => record(index, failure),
      )
      .finally(() => processing.delete(job));
    processing.add(job);
  }
  await Promise.all(processing);

  const failed = results.filter((result) => result.status === 'failed');
  emitEvent(opts, 'upload_batch_complete', {
    target: opts.target,
    files: results,
    skipped,
    ready: results.filter((result) => result.status === 'ready').length,
    failed: failed.length,
  });
  if (!opts.json) {
    console.log('\nUpload summary:');
    for (const result of results) {
      const detail =
        result.status === 'ready'
          ? `ready, media item ID ${result.mediaItemId}`
          : result.status === 'dry_run'
            ? 'dry run'
            : `failed (${result.phase}): ${result.error}`;
      console.log(`  ${result.file}: ${detail}`);
    }
    for (const skip of skipped) console.log(`  ${skip.path}: skipped, ${skip.reason}`);
  }
  if (failed.length > 0) exitWith(failed[0]!.exitCode ?? ExitCode.UserError);
  return results;
}

/** `cueframe upload <paths...>`: one file keeps the single-file flow and output; anything else is a batch. */
export async function uploadPathsCommand(paths: string[], opts: UploadOptions) {
  const single = paths.length === 1 && !(await stat(paths[0]!).catch(() => undefined))?.isDirectory();
  if (single) await uploadCommand(paths[0]!, opts);
  else await uploadManyCommand(paths, opts);
}
