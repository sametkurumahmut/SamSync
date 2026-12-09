import { describe, it, expect, vi, afterEach } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { buildSendPlan } from '../src/core/plan';
import { startRun, type ExecSettings } from '../src/core/executor';
import { FsTransport, transportForNode, type Transport } from '../src/core/transport';
import type { WriteOptions } from '../src/core/transport/types';
import { brokenWhy, isImageFile, sampleOfLocal, sampler } from '../src/core/integrity';
import { Service } from '../src/core/service';
import type { NodeConfig, SendOptions, SendRequest } from '../src/shared/types';
import { tmpDir, pathNode, makeCtx, defaultOptions, sleep, read } from './helpers';

const OLD = new Date('2026-03-01T10:00:00Z');

const settings: ExecSettings = {
  label: 'integrity',
  origin: 'send',
  dryRun: false,
  backup: false,
  backupKeep: 5,
  backupFolderName: '_y',
  verify: false,
  retryCount: 0,
  waitSeconds: 0,
  parallelGroups: 1,
  parallelFiles: 2,
  postCommandTimeoutSeconds: 5,
  sources: [],
  targetIds: [],
};

/** A program file as a build leaves it: "MZ", then bytes that differ from build to build. */
function image(size: number): Buffer {
  const b = randomBytes(size);
  b[0] = 0x4d;
  b[1] = 0x5a;
  return b;
}

async function put(file: string, data: Buffer | string, mtime = OLD): Promise<void> {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, data);
  await fsp.utimes(file, mtime, mtime);
}

/** The copy on a machine that lost power before its data reached the disk: same name, size and date, all zeros. */
async function lost(file: string): Promise<void> {
  const st = fs.statSync(file);
  await fsp.writeFile(file, Buffer.alloc(st.size));
  await fsp.utimes(file, st.mtime, st.mtime);
}

async function setup() {
  const base = await tmpDir();
  const src = path.join(base, 'src');
  const tgt = path.join(base, 't');
  await fsp.mkdir(tgt, { recursive: true });
  const ctx = makeCtx({ nodes: [pathNode('T', tgt)] }, [src], path.join(base, 'ud'));
  return { base, src, tgt, ctx };
}

async function plan(ctx: ReturnType<typeof makeCtx>, src: string, options: Partial<SendOptions> = {}) {
  const p = await buildSendPlan(ctx, { sources: [{ kind: 'fs', path: src }], targetIds: ['T'], options: { ...defaultOptions, ...options }, origin: 'send' });
  return p.targets[0];
}

function execOps(tp: Awaited<ReturnType<typeof plan>>) {
  return tp.ops.filter((o) => o.selected).map((o) => ({ id: o.id, kind: o.kind, rel: o.rel, isDir: o.isDir, size: o.size, mtimeMs: o.srcMtime, src: o.src, dstExists: o.dstMtime != null }));
}

async function run(ctx: ReturnType<typeof makeCtx>, tp: Awaited<ReturnType<typeof plan>>, extra: Partial<ExecSettings> = {}, open?: () => Promise<Transport>) {
  return startRun(ctx, [{ key: 'T', title: 'T', rootLabel: tp.root, open: open ?? (() => transportForNode(ctx, ctx.config.nodes[0])), ops: execOps(tp) }], { ...settings, ...extra }).done;
}

const msgs = (d: { log: { message: string }[] }) => d.log.map((l) => l.message).join('\n');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('quick looks inside a file', () => {
  it('tells a program file and a zeroed copy', async () => {
    expect(isImageFile('bin/App.DLL')).toBe(true);
    expect(isImageFile('Launcher.exe')).toBe(true);
    expect(isImageFile('notes.txt')).toBe(false);
    expect(isImageFile('dir.dll/readme')).toBe(false);
    const ok = { head: Buffer.from('MZ\x90\x00'), tail: Buffer.from('tail') };
    expect(brokenWhy('a.dll', 1000, ok)).toBeNull();
    expect(brokenWhy('a.dll', 1000, { head: Buffer.alloc(4096), tail: Buffer.alloc(4096) })).toMatch(/sıfır|zero/);
    expect(brokenWhy('a.txt', 1000, { head: Buffer.alloc(4096), tail: Buffer.alloc(4096) })).toMatch(/sıfır|zero/);
    expect(brokenWhy('a.dll', 1000, { head: Buffer.from('PK\x03\x04'), tail: Buffer.from('x') })).toMatch(/MZ/);
    expect(brokenWhy('a.txt', 1000, { head: Buffer.from('PK\x03\x04'), tail: Buffer.from('x') })).toBeNull();
    expect(brokenWhy('a.dll', 0, { head: Buffer.alloc(0), tail: Buffer.alloc(0) })).toBeNull();
  });

  it('keeps the start and end of what streams through, for any chunking', async () => {
    const base = await tmpDir();
    for (const size of [0, 10, 4096, 5000, 8192, 9000, 300_000]) {
      const data = randomBytes(size);
      const file = path.join(base, `f${size}`);
      await fsp.writeFile(file, data);
      const s = sampler(size);
      const chunks: Buffer[] = [];
      for (let i = 0; i < size; i += 777) chunks.push(data.subarray(i, i + 777));
      for await (const c of Readable.from(chunks).pipe(s.stream)) void c;
      const want = await sampleOfLocal(file, size);
      expect(s.sample().head.equals(want.head)).toBe(true);
      expect(s.sample().tail.equals(want.tail)).toBe(true);
    }
  });
});

describe('a copy whose data never reached the disk (same size and date, all zeros)', () => {
  it('is found by the plan and sent again, and the zeros are not backed up as a sound version', async () => {
    const { src, tgt, ctx } = await setup();
    const dll = image(457_216);
    await put(path.join(src, 'Data', 'Loader.dll'), dll);
    await put(path.join(src, 'Data', 'readme.txt'), 'hello');
    await put(path.join(tgt, 'Data', 'Loader.dll'), dll);
    await put(path.join(tgt, 'Data', 'readme.txt'), 'hello');
    // the machine lost power after the last send: the name, size and date are there, the data is not
    await lost(path.join(tgt, 'Data', 'Loader.dll'));

    const tp = await plan(ctx, src);
    const op = tp.ops.find((o) => o.rel === 'Data/Loader.dll')!;
    expect(op.category).toBe('changed');
    expect(op.selected).toBe(true);
    expect(op.note).toMatch(/bozuk|broken/);
    // a sound file next to it is not read back whole for that, and stays the same
    expect(tp.ops.find((o) => o.rel === 'Data/readme.txt')).toBeUndefined();

    const d = await run(ctx, tp, { backup: true });
    expect(d.status).toBe('ok');
    expect(fs.readFileSync(path.join(tgt, 'Data', 'Loader.dll')).equals(dll)).toBe(true);
    expect(msgs(d)).toMatch(/Data\/Loader\.dll: hedefteki eski hâli bozuk|Data\/Loader\.dll: the old copy on the target is broken/);
    // nothing in the backup folder for it: going back would bring the zeros back
    const backups = fs.existsSync(path.join(tgt, '_y')) ? fs.readdirSync(path.join(tgt, '_y'), { recursive: true }).map(String) : [];
    expect(backups.some((x) => x.endsWith('Loader.dll'))).toBe(false);

    // repaired: the next plan has nothing to send
    expect((await plan(ctx, src)).ops.filter((o) => o.selected)).toEqual([]);
  });

  it('with Verify on, any file whose content differs is sent, not only program files', async () => {
    const { src, tgt, ctx } = await setup();
    const data = randomBytes(200_000);
    await put(path.join(src, 'Data', 'terrain.bin'), data);
    await put(path.join(tgt, 'Data', 'terrain.bin'), data);
    await lost(path.join(tgt, 'Data', 'terrain.bin'));
    // size and date alone call it the same
    expect((await plan(ctx, src)).ops.filter((o) => o.selected)).toEqual([]);
    // the content says otherwise
    const tp = await plan(ctx, src, { verify: true });
    const op = tp.ops.find((o) => o.rel === 'Data/terrain.bin')!;
    expect(op.selected).toBe(true);
    expect(op.note).toMatch(/İçeriği kaynaktan farklı|content differs/);
    const d = await run(ctx, tp, { verify: true });
    expect(d.status).toBe('ok');
    expect(fs.readFileSync(path.join(tgt, 'Data', 'terrain.bin')).equals(data)).toBe(true);
    expect((await plan(ctx, src, { verify: true })).ops.filter((o) => o.selected)).toEqual([]);
  });

  it('a hash remembered for the size and date does not hide it from Verify', async () => {
    const { src, tgt, ctx } = await setup();
    const { HashCache } = await import('../src/core/hashcache');
    const cache = new HashCache(path.join(ctx.userDataPath, 'hashes.json'));
    const c2 = { ...ctx, hashCache: cache };
    const data = randomBytes(300_000);
    await put(path.join(src, 'big.bin'), data);
    // a content send writes it and remembers its hash on the target
    let tp = await plan(c2, src, { compare: 'content' });
    expect((await run(c2, tp, { options: { compare: 'content' } })).status).toBe('ok');
    await lost(path.join(tgt, 'big.bin'));
    // Verify reads the target anew instead of trusting the remembered hash
    tp = await plan(c2, src, { compare: 'content', verify: true });
    expect(tp.ops.find((o) => o.rel === 'big.bin')?.selected).toBe(true);
    expect((await run(c2, tp, { verify: true })).status).toBe('ok');
    expect(fs.readFileSync(path.join(tgt, 'big.bin')).equals(data)).toBe(true);
  });
});

/** A target whose writes go wrong one way or another; everything else as on disk. */
class FaultyTarget extends FsTransport {
  constructor(
    root: string,
    private fault: 'cut' | 'zeros',
  ) {
    super(root);
    // every write goes through writeStream below
    (this as { copyFromLocal?: unknown }).copyFromLocal = undefined;
  }
  override async writeStream(rel: string, data: Readable, opts: WriteOptions = {}): Promise<number> {
    const chunks: Buffer[] = [];
    for await (const c of data) chunks.push(c as Buffer);
    const all = Buffer.concat(chunks);
    if (this.fault === 'cut') {
      // the link drops halfway: half the file is there, then the write fails
      await super.writeStream(rel, Readable.from([all.subarray(0, all.length >> 1)]), {});
      throw Object.assign(new Error('The specified network name is no longer available.'), { code: 'ENETRESET' });
    }
    // the share takes all of it and says so, but what lands is zeros (lost on the way to the disk)
    return super.writeStream(rel, Readable.from([Buffer.alloc(all.length)]), opts);
  }
}

describe('a write that goes wrong', () => {
  for (const fault of ['cut', 'zeros'] as const) {
    it(`${fault === 'cut' ? 'cut off halfway' : 'that lands as zeros'}: the old file stays whole in its place, and the next send repairs it`, async () => {
      const { src, tgt, ctx } = await setup();
      const oldDll = image(120_000);
      const newDll = image(120_000);
      await put(path.join(tgt, 'App.dll'), oldDll, OLD);
      await put(path.join(src, 'App.dll'), newDll, new Date('2026-04-01T10:00:00Z'));
      const tp = await plan(ctx, src);
      expect(tp.ops.find((o) => o.rel === 'App.dll')?.selected).toBe(true);
      const d = await run(ctx, tp, { retryCount: 1 }, async () => new FaultyTarget(tgt, fault));
      expect(d.status).not.toBe('ok');
      if (fault === 'zeros') expect(msgs(d)).toMatch(/Yazılan dosya kaynakla aynı değil: içi sıfır|The written file is not the same as the source: all zeros/);
      // never half a file, never zeros under the real name: the old one is untouched, and no temporary file is left
      expect(fs.readFileSync(path.join(tgt, 'App.dll')).equals(oldDll)).toBe(true);
      expect(fs.readdirSync(tgt).filter((n) => n.endsWith('.samsync-tmp'))).toEqual([]);
      // the link is back: the same send goes through
      const again = await plan(ctx, src);
      expect((await run(ctx, again)).status).toBe('ok');
      expect(fs.readFileSync(path.join(tgt, 'App.dll')).equals(newDll)).toBe(true);
    });
  }

  it('a read-only source file still goes, and stays read-only on the target', async () => {
    const { src, tgt, ctx } = await setup();
    await put(path.join(src, 'locked.txt'), 'from a checkout that keeps files read-only');
    await put(path.join(src, 'locked.dll'), image(9000));
    await fsp.chmod(path.join(src, 'locked.txt'), 0o444);
    await fsp.chmod(path.join(src, 'locked.dll'), 0o444);
    try {
      const d = await run(ctx, await plan(ctx, src));
      expect(d.status).toBe('ok');
      expect(read(path.join(tgt, 'locked.txt'))).toBe('from a checkout that keeps files read-only');
      expect(Math.abs(fs.statSync(path.join(tgt, 'locked.txt')).mtimeMs - OLD.getTime())).toBeLessThan(2000);
      if (process.platform === 'win32') expect(fs.statSync(path.join(tgt, 'locked.txt')).mode & 0o200).toBe(0);
      expect((await plan(ctx, src)).ops.filter((o) => o.selected)).toEqual([]);
    } finally {
      for (const d of [src, tgt]) for (const n of ['locked.txt', 'locked.dll']) await fsp.chmod(path.join(d, n), 0o666).catch(() => undefined);
    }
  });

  it('asks the machine to put every copy on its disk before it goes in its place', async () => {
    const { src, tgt, ctx } = await setup();
    await put(path.join(src, 'small.txt'), 'small but sent by CopyFile');
    await put(path.join(src, 'Data', 'part.bin'), randomBytes(70_000));
    const opened = vi.spyOn(fsp, 'open');
    const streams = vi.spyOn(fs, 'createWriteStream');
    const tp = await plan(ctx, src);
    expect((await run(ctx, tp)).status).toBe('ok');
    // CopyFile is followed by a flush of the copy, a streamed write is flushed before it is closed
    expect(opened.mock.calls.some(([p, flags]) => String(p).includes('small.txt') && String(p).endsWith('.samsync-tmp') && flags === 'r+')).toBe(true);
    const t = new FsTransport(tgt);
    await t.writeStream('x.bin', Readable.from([Buffer.from('abc')]));
    expect(streams.mock.calls.some(([p, o]) => String(p).endsWith('x.bin') && (o as { flush?: boolean })?.flush === true)).toBe(true);
  });
});

describe('a source a build is still writing', () => {
  it('waits until the fresh files are left alone, then sends', async () => {
    const { src, tgt, ctx } = await setup();
    await put(path.join(src, 'old.txt'), 'old');
    await put(path.join(src, 'fresh.dll'), image(3000), new Date());
    const tp = await plan(ctx, src);
    const t0 = Date.now();
    const d = await run(ctx, tp, { sourceSettleMs: 1200 });
    expect(d.status).toBe('ok');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(900);
    expect(msgs(d)).toMatch(/bir derleme sürüyor olabilir|a build may be running/);
    expect(msgs(d)).toMatch(/Kaynak durdu|The source has settled/);
    expect(read(path.join(tgt, 'old.txt'))).toBe('old');
  });

  it('stops before anything is written when a file is written again during the wait', async () => {
    const { src, tgt, ctx } = await setup();
    await put(path.join(src, 'a.txt'), 'a');
    await put(path.join(src, 'b.dll'), image(3000), new Date());
    const tp = await plan(ctx, src);
    const h = startRun(ctx, [{ key: 'T', title: 'T', rootLabel: tp.root, open: () => transportForNode(ctx, ctx.config.nodes[0]), ops: execOps(tp) }], { ...settings, sourceSettleMs: 1500 });
    await sleep(300);
    // the build writes it once more
    await fsp.writeFile(path.join(src, 'b.dll'), image(3100));
    const d = await h.done;
    expect(d.status).toBe('failed');
    expect(msgs(d)).toMatch(/Kaynak hâlâ yazılıyor|The source is still being written/);
    expect(fs.readdirSync(tgt)).toEqual([]);
  });

  it('a file changed between the plan and the copy is not sent with the old date, and not tried again', async () => {
    const { src, tgt, ctx } = await setup();
    await put(path.join(src, 'lib.dll'), image(4000));
    const tp = await plan(ctx, src);
    // rebuilt after the plan: the same size, another content and date
    await put(path.join(src, 'lib.dll'), image(4000), new Date('2026-05-01T10:00:00Z'));
    const d = await run(ctx, tp, { retryCount: 2 });
    expect(d.status).toBe('failed');
    expect(msgs(d)).toMatch(/plandan sonra değişti|changed after the plan/);
    expect(msgs(d)).not.toMatch(/yeniden denenecek|will be tried again/);
    expect(fs.existsSync(path.join(tgt, 'lib.dll'))).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------------ through a relay

async function until(fn: () => boolean | Promise<boolean>, ms = 15000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(100);
  }
  throw new Error('zaman aşımı');
}

/** A sender ("Me") and a relay ("T") in one process; the machines behind the relay are plain folders. */
async function relaySetup() {
  const base = await tmpDir();
  const src = path.join(base, 'me', 'Data');
  const server = path.join(base, 'server');
  const pc1 = path.join(base, 'pc1');
  const pc2 = path.join(base, 'pc2');
  for (const d of [src, server, pc1, pc2]) await fsp.mkdir(d, { recursive: true });
  const nodes: NodeConfig[] = [
    { ...pathNode('Me', path.join(base, 'me')), localRoots: [path.join(base, 'me')] },
    { ...pathNode('T', server, { group: 'G', relay: true }), localRoots: [server] },
    pathNode('PC1', pc1, { group: 'G' }),
    pathNode('PC2', pc2, { group: 'G' }),
  ];
  const cfgFile = path.join(base, 'config.json');
  await fsp.writeFile(cfgFile, JSON.stringify({ schema: 2, nodes, copy: { retryCount: 0, waitSeconds: 0 } }));
  const side = async (id: string) => {
    const ud = path.join(base, `ud-${id}`);
    await fsp.mkdir(ud, { recursive: true });
    await fsp.writeFile(path.join(ud, 'settings.json'), JSON.stringify({ configPath: cfgFile, localNodeId: id }));
    const svc = new Service({ isElectron: false, appVersion: '2.5.0', userDataPath: ud, initialPaths: [], emit: () => undefined });
    await svc.init();
    return svc;
  };
  const me = await side('Me');
  const relay = await side('T');
  await until(() => fs.existsSync(path.join(server, '_SamSyncRelay', 'alive.json')));
  const stop = () => {
    me.automation?.stop();
    me.relay?.stop();
    relay.automation?.stop();
    relay.relay?.stop();
  };
  return { src, server, pc1, pc2, me, relay, stop };
}

const relayReq = (src: string, options: Partial<SendOptions> = {}): SendRequest => ({ sources: [{ kind: 'fs', path: src }], targetIds: ['T', 'PC1', 'PC2'], options: { ...defaultOptions, propagateDeletes: false, ...options }, origin: 'send', label: 'onarım' });

describe('a machine behind a relay with a zeroed copy', () => {
  it('gets it again from the relay: the relay looks inside before it calls the file the same', async () => {
    const s = await relaySetup();
    try {
      const dll = image(457_216);
      const exe = image(948_736);
      await put(path.join(s.src, 'Loader.dll'), dll);
      await put(path.join(s.src, 'Launcher.exe'), exe);
      // a first send brings the release everywhere
      const first = await s.me.planSend(relayReq(s.src), 'r1');
      expect((await s.me.runPlan(first, 'default', { notify: false }).done).status).toBe('ok');
      for (const d of [s.server, s.pc1, s.pc2]) expect(fs.readFileSync(path.join(d, 'Data', 'Loader.dll')).equals(dll)).toBe(true);
      // PC1 loses power before its disk had the data of both
      await lost(path.join(s.pc1, 'Data', 'Loader.dll'));
      await lost(path.join(s.pc1, 'Data', 'Launcher.exe'));

      // the relay compares the machines behind it itself: the job goes to it although its own copy is sound
      const again = await s.me.planSend(relayReq(s.src), 'r2');
      expect(again.targets.find((tp) => tp.targetId === 'T')!.ops.filter((o) => o.selected)).toEqual([]);
      const d = await s.me.runPlan(again, 'default', { notify: false }).done;
      expect(d.status).toBe('ok');
      const rows = Object.fromEntries(d.targets.map((x) => [x.key, x]));
      // the relay found both on PC1 and nothing on PC2
      expect(rows.PC1.done).toBe(2);
      expect(rows.PC2.done).toBe(0);
      expect(fs.readFileSync(path.join(s.pc1, 'Data', 'Loader.dll')).equals(dll)).toBe(true);
      expect(fs.readFileSync(path.join(s.pc1, 'Data', 'Launcher.exe')).equals(exe)).toBe(true);
      expect(fs.readFileSync(path.join(s.pc2, 'Data', 'Loader.dll')).equals(dll)).toBe(true);
      // and nothing is left to repair
      const after = await s.me.runPlan(await s.me.planSend(relayReq(s.src), 'r3'), 'default', { notify: false }).done;
      expect(after.targets.find((x) => x.key === 'PC1')!.done).toBe(0);
    } finally {
      s.stop();
    }
  });

  it('a file rebuilt after the plan does not go into the pack of the relay', async () => {
    const s = await relaySetup();
    try {
      await put(path.join(s.src, 'App.dll'), image(20_000));
      const p = await s.me.planSend(relayReq(s.src), 'p1');
      await put(path.join(s.src, 'App.dll'), image(20_000), new Date('2026-06-01T10:00:00Z'));
      const d = await s.me.runPlan(p, 'default', { notify: false }).done;
      expect(d.status).not.toBe('ok');
      expect(msgs(d)).toMatch(/App\.dll: Kaynak dosya plandan sonra değişti|App\.dll: The source file changed after the plan/);
      expect(fs.existsSync(path.join(s.server, 'Data', 'App.dll'))).toBe(false);
      expect(fs.existsSync(path.join(s.pc1, 'Data', 'App.dll'))).toBe(false);
    } finally {
      s.stop();
    }
  });

  it('Verify and repair finds any file the relay passed on that lost its data', async () => {
    const s = await relaySetup();
    try {
      const data = randomBytes(150_000);
      await put(path.join(s.src, 'map.dat'), data);
      expect((await s.me.runPlan(await s.me.planSend(relayReq(s.src), 'v1'), 'default', { notify: false }).done).status).toBe('ok');
      await lost(path.join(s.pc2, 'Data', 'map.dat'));
      // size and date call it the same: the relay passes nothing on
      const plain = await s.me.runPlan(await s.me.planSend(relayReq(s.src), 'v2'), 'default', { notify: false }).done;
      expect(plain.targets.find((x) => x.key === 'PC2')!.done).toBe(0);
      expect(fs.readFileSync(path.join(s.pc2, 'Data', 'map.dat')).equals(data)).toBe(false);
      // Verify goes with the job: the relay reads the files behind it and sends the one that lost its data
      const verify = await s.me.runPlan(await s.me.planSend(relayReq(s.src, { verify: true, fullScan: true }), 'v3'), 'default', { notify: false }).done;
      expect(verify.status).toBe('ok');
      expect(verify.targets.find((x) => x.key === 'PC2')!.done).toBe(1);
      expect(fs.readFileSync(path.join(s.pc2, 'Data', 'map.dat')).equals(data)).toBe(true);
    } finally {
      s.stop();
    }
  });
});
