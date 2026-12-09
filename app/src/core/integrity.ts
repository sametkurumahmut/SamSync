// Quick looks at a file's content: its first and last few kilobytes. A file whose data never reached the disk (the
// machine lost power, or the network share dropped the data it had accepted) keeps its name, size and date but reads
// as zeros; size and date alone cannot tell it from the real one. The start of a program file (MZ) and the start and
// end compared with the source can, for a few kilobytes read instead of the whole file.
import fs from 'node:fs';
import { Transform, type Readable } from 'node:stream';
import type { Transport } from './transport';
import { t } from '../shared/i18n';

/** Windows program files: the first two bytes of a sound one are "MZ". */
const IMAGE_EXTS = new Set(['.dll', '.exe', '.sys', '.ocx', '.drv', '.cpl', '.scr', '.pyd', '.mui', '.efi']);

export function isImageFile(rel: string): boolean {
  const dot = rel.lastIndexOf('.');
  return dot > rel.lastIndexOf('/') && IMAGE_EXTS.has(rel.slice(dot).toLowerCase());
}

/** How much of the start and of the end of a file a quick look reads. */
export const SAMPLE_BYTES = 4096;

/** The first and the last bytes of a file (tail is empty when the file is no longer than the head). */
export interface Sample {
  head: Buffer;
  tail: Buffer;
}

export function allZero(b: Buffer): boolean {
  for (let i = 0; i < b.length; i++) if (b[i] !== 0) return false;
  return true;
}

/** Where the tail of a file of this size starts (it may overlap the head; both sides use the same ranges). */
function tailStart(size: number, n: number): number {
  return size > n ? Math.max(n, size - n) : size;
}

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream as AsyncIterable<Buffer>) chunks.push(c);
  return Buffer.concat(chunks);
}

/** The start and end of a file on a target: one or two small reads. */
export async function sampleOf(tgt: Transport, rel: string, size: number, n = SAMPLE_BYTES): Promise<Sample> {
  if (size <= 0) return { head: Buffer.alloc(0), tail: Buffer.alloc(0) };
  const head = await readAll(await tgt.readStream(rel, { start: 0, end: Math.min(size, n) - 1 }));
  const from = tailStart(size, n);
  const tail = from < size ? await readAll(await tgt.readStream(rel, { start: from, end: size - 1 })) : Buffer.alloc(0);
  return { head, tail };
}

/** The same for a file on this machine's disk. */
export async function sampleOfLocal(abs: string, size: number, n = SAMPLE_BYTES): Promise<Sample> {
  if (size <= 0) return { head: Buffer.alloc(0), tail: Buffer.alloc(0) };
  const head = await readAll(fs.createReadStream(abs, { start: 0, end: Math.min(size, n) - 1 }));
  const from = tailStart(size, n);
  const tail = from < size ? await readAll(fs.createReadStream(abs, { start: from, end: size - 1 })) : Buffer.alloc(0);
  return { head, tail };
}

/** The same for content that only comes as a stream (a pack entry, a filled-in template): read through once. */
export async function sampleOfStream(stream: Readable, size: number, n = SAMPLE_BYTES): Promise<Sample> {
  const s = sampler(size, n);
  for await (const c of stream.pipe(s.stream) as AsyncIterable<Buffer>) void c;
  return s.sample();
}

/**
 * A pass-through that keeps the start and end of what flows through it, for a file of the given size: the sample of
 * the bytes a copy wrote, to hold against the file it left on the target.
 */
export function sampler(size: number, n = SAMPLE_BYTES): { stream: Transform; sample: () => Sample } {
  const headLen = Math.min(Math.max(size, 0), n);
  const from = tailStart(size, n);
  const head = Buffer.alloc(headLen);
  const tail = Buffer.alloc(Math.max(0, size - from));
  let pos = 0;
  const stream = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      const end = pos + chunk.length;
      if (pos < headLen) chunk.copy(head, pos, 0, Math.min(chunk.length, headLen - pos));
      if (end > from && tail.length) {
        const s = Math.max(pos, from);
        const e = Math.min(end, size);
        if (e > s) chunk.copy(tail, s - from, s - pos, e - pos);
      }
      pos = end;
      cb(null, chunk);
    },
  });
  return { stream, sample: () => ({ head, tail }) };
}

/**
 * Why the file on a target cannot be sound, or null: its start is read first, and its end only when the start is all
 * zeros (so a sound file costs one small read).
 */
export async function brokenOnTarget(tgt: Transport, rel: string, size: number, n = SAMPLE_BYTES): Promise<string | null> {
  if (size <= 0) return null;
  const head = await readAll(await tgt.readStream(rel, { start: 0, end: Math.min(size, n) - 1 }));
  if (!allZero(head)) return brokenWhy(rel, size, { head, tail: Buffer.from([1]) });
  const from = tailStart(size, n);
  const tail = from < size ? await readAll(await tgt.readStream(rel, { start: from, end: size - 1 })) : Buffer.alloc(0);
  return brokenWhy(rel, size, { head, tail });
}

export function samplesEqual(a: Sample, b: Sample): boolean {
  return a.head.equals(b.head) && a.tail.equals(b.tail);
}

/**
 * Why a file with this start and end cannot be sound, or null: zeros at both ends (its data never reached the disk),
 * or a program file that does not start with "MZ".
 */
export function brokenWhy(rel: string, size: number, s: Sample): string | null {
  if (size <= 0) return null;
  if (allZero(s.head) && allZero(s.tail)) return t('içi sıfır');
  if (isImageFile(rel) && (s.head.length < 2 || s.head[0] !== 0x4d || s.head[1] !== 0x5a)) return t('program dosyası başlığı (MZ) yok');
  return null;
}
