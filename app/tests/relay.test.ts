import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { Service } from '../src/core/service';
import { relayRouting } from '../src/shared/relay';
import type { AppEvent, NodeConfig, SendRequest } from '../src/shared/types';
import { tmpDir, write, read, pathNode, defaultOptions, sleep } from './helpers';

async function until(fn: () => boolean | Promise<boolean>, ms = 15000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(100);
  }
  throw new Error('zaman aşımı');
}

describe('relay routing', () => {
  it('sends the group through its relay only when the relay is chosen too', () => {
    const T = pathNode('T', 'x', { group: 'G', relay: true });
    const PC1 = pathNode('PC1', 'y', { group: 'G' });
    const PC2 = pathNode('PC2', 'z', { group: 'G' });
    const Other = pathNode('O', 'o', { group: 'H' });
    const r = relayRouting([T, PC1, PC2, Other]);
    expect(r.direct.map((n) => n.id)).toEqual(['T', 'O']);
    expect([...r.via.entries()].map(([k, v]) => [k, v.map((n) => n.id)])).toEqual([['T', ['PC1', 'PC2']]]);
    // one PC alone: straight to it, the relay is not touched
    expect(relayRouting([PC1]).direct.map((n) => n.id)).toEqual(['PC1']);
    expect(relayRouting([PC1]).via.size).toBe(0);
  });
});

interface Side {
  svc: Service;
  base: string;
}

/** A sender ("Me") and a relay ("T") in one process, sharing one configuration; the machines behind it are plain folders. */
async function setup(opts: { relayRunning: boolean; ackSeconds?: number; agentOn?: boolean; copy?: Record<string, unknown> }) {
  const base = await tmpDir();
  const src = path.join(base, 'me', 'Data');
  const server = path.join(base, 'server');
  const pc1 = path.join(base, 'pc1');
  const pc2 = path.join(base, 'pc2');
  for (const d of [src, server, pc1, pc2]) await fsp.mkdir(d, { recursive: true });
  const nodes: NodeConfig[] = [
    { ...pathNode('Me', path.join(base, 'me')), localRoots: [path.join(base, 'me')] },
    { ...pathNode('T', server, { group: 'G', relay: true }), localRoots: [server] },
    { ...pathNode('PC1', pc1, { group: 'G' }), localRoots: opts.agentOn ? [pc1] : [] },
    pathNode('PC2', pc2, { group: 'G' }),
  ];
  const cfgFile = path.join(base, 'config.json');
  await fsp.writeFile(cfgFile, JSON.stringify({ schema: 2, nodes, copy: { retryCount: 0, waitSeconds: 0, relayAckSeconds: opts.ackSeconds ?? 60, ...opts.copy } }));
  // what the sender's window would get
  const events: AppEvent[] = [];
  const side = async (id: string): Promise<Side> => {
    const ud = path.join(base, `ud-${id}`);
    await fsp.mkdir(ud, { recursive: true });
    await fsp.writeFile(path.join(ud, 'settings.json'), JSON.stringify({ configPath: cfgFile, localNodeId: id }));
    const svc = new Service({ isElectron: false, appVersion: '2.5.0', userDataPath: ud, initialPaths: [], emit: id === 'Me' ? (e) => events.push(e) : () => undefined });
    await svc.init();
    return { svc, base };
  };
  const me = await side('Me');
  const relay = opts.relayRunning ? await side('T') : null;
  const agent = opts.agentOn ? await side('PC1') : null;
  // a plan made before the first heartbeat is written sees no SamSync there and writes directly: wait for it
  if (relay) await until(() => fs.existsSync(path.join(server, '_SamSyncRelay', 'alive.json')));
  if (agent) await until(() => fs.existsSync(path.join(pc1, '_SamSyncRelay', 'alive.json')));
  const stop = () => {
    agent?.svc.automation?.stop();
    agent?.svc.relay?.stop();
    me.svc.automation?.stop();
    relay?.svc.automation?.stop();
    relay?.svc.relay?.stop();
    me.svc.relay?.stop();
  };
  return { base, src, server, pc1, pc2, me: me.svc, relay: relay?.svc ?? null, agent: agent?.svc ?? null, stop, events };
}

const req = (src: string, extra: Partial<SendRequest> = {}): SendRequest => ({ sources: [{ kind: 'fs', path: src }], targetIds: ['T', 'PC1', 'PC2'], options: { ...defaultOptions, propagateDeletes: false }, origin: 'send', label: 'deneme', ...extra });

describe('relay end to end', () => {
  it('writes to the relay only; SamSync on the relay sends on and the result shows per machine', async () => {
    const s = await setup({ relayRunning: true });
    try {
      expect(s.relay!.relay).not.toBeNull();
      await write(path.join(s.src, 'a.txt'), 'A');
      await write(path.join(s.src, 'sub', 'b.txt'), 'B');
      const plan = await s.me.planSend(req(s.src), 't1');
      expect(plan.targets.map((tp) => [tp.targetId, tp.via ?? '-', tp.reachable])).toEqual([
        ['T', '-', true],
        ['PC1', 'T', true],
        ['PC2', 'T', true],
      ]);
      expect(plan.warnings.some((w) => w.includes('PC1'))).toBe(true);
      const h = s.me.runPlan(plan, 'default', { notify: false });
      const d = await h.done;
      expect(d.status).toBe('ok');
      const rows = Object.fromEntries(d.targets.map((x) => [x.key, x]));
      expect(rows.T.status).toBe('ok');
      expect(rows.PC1.via).toBe('T');
      expect(rows.PC1.status).toBe('ok');
      expect(rows.PC2.status).toBe('ok');
      expect(rows.PC1.done).toBeGreaterThan(0);
      expect(read(path.join(s.server, 'Data', 'a.txt'))).toBe('A');
      expect(read(path.join(s.pc1, 'Data', 'sub', 'b.txt'))).toBe('B');
      expect(read(path.join(s.pc2, 'Data', 'a.txt'))).toBe('A');
      // the job folder is tidy again and is never sent along
      expect(fs.readdirSync(path.join(s.server, '_SamSyncRelay', 'jobs'))).toEqual([]);
      expect(fs.existsSync(path.join(s.pc1, '_SamSyncRelay'))).toBe(false);
      expect(d.log.some((l) => /röle dağıttı|passed on by the relay/.test(l.message))).toBe(true);
      // the relay's own files came as one compressed pack, applied there, and the pack is gone again
      expect(d.log.some((l) => /^Paket: |^Pack: /.test(l.message))).toBe(true);
      // both ends open zstd: the relay's (slow) link gets the smaller level
      expect(d.log.some((l) => /^(Paket|Pack): .* • zstd 6( • |$)/.test(l.message))).toBe(true);
      // where the time went: the relay's own copy, then the distribution
      expect(d.log.some((l) => l.key === 'T' && /^Röle kendi kopyasını [\d.,]+ sn, dağıtımı [\d.,]+ sn|^The relay finished its own copy in [\d.,]+ s/.test(l.message))).toBe(true);
      expect(rows.T.done).toBe(rows.T.total);
      // the phase it waited in ("applying the pack…") is gone from the finished row
      expect(rows.T.current).toBeUndefined();
      expect(fs.existsSync(path.join(s.server, '_SamSyncRelay', 'jobs', `${d.id}.pack`))).toBe(false);
      // the relay told its own apply on the way (said once in the log) and left no progress file behind
      expect(d.log.filter((l) => l.key === 'T' && /^Paket uygulandı|^Pack applied/.test(l.message))).toHaveLength(1);
      expect(fs.readdirSync(path.join(s.server, '_SamSyncRelay', 'results')).filter((n) => n.endsWith('.progress.json'))).toEqual([]);
      // the relay's own history shows the apply, and its card state counts the job
      const relayRuns = await s.relay!.runs();
      expect(relayRuns.some((r) => /^Paket: |^Pack: /.test(r.label))).toBe(true);
      const state = await s.relay!.relayState();
      expect(state).toMatchObject({ active: true, group: 'G', jobs: 1, lastOk: true, lastLabel: 'deneme' });
      // the relay left its manifest from its own disk, so the sender's next plan starts from it
      const manifest = JSON.parse(fs.readFileSync(path.join(s.server, 'samsync-manifest.json'), 'utf8'));
      expect(manifest.subtrees['Data'].entries.length).toBe(3);
      const again = await s.me.planSend(req(s.src), 't1b');
      expect(again.targets.find((tp) => tp.targetId === 'T')!.fromManifest).toBeTruthy();
      // and so did the machines behind it: the relay wrote their manifests after copying to them
      for (const dir of [s.pc1, s.pc2]) expect(JSON.parse(fs.readFileSync(path.join(dir, 'samsync-manifest.json'), 'utf8')).subtrees['Data'].entries.length).toBeGreaterThan(0);
      // the sender runs SamSync too, so it takes packs itself: an agent, not a relay
      expect(await s.me.relayState()).toMatchObject({ active: true, role: 'agent', jobs: 0 });
    } finally {
      s.stop();
    }
  }, 30000);

  it('only the sender tells the team channel, once, when the whole send is done', async () => {
    const http = await import('node:http');
    const posts: string[] = [];
    const srv = http.createServer((q, r) => {
      posts.push(q.url ?? '');
      q.resume();
      q.on('end', () => r.end('ok'));
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const port = (srv.address() as { port: number }).port;
    const s = await setup({ relayRunning: true });
    try {
      await s.me.saveSettings({ notifications: { webhookUrl: `http://127.0.0.1:${port}/sender`, onSuccess: true, onFailure: true } });
      await s.relay!.saveSettings({ notifications: { webhookUrl: `http://127.0.0.1:${port}/relay`, onSuccess: true, onFailure: true } });
      await write(path.join(s.src, 'n.txt'), 'N');
      const d = await s.me.runPlan(await s.me.planSend(req(s.src), 'n1'), 'default', { notify: false }).done;
      expect(d.status).toBe('ok');
      await until(() => posts.includes('/sender'));
      await sleep(800);
      // the relay applied a pack and passed the files on, but that is part of the sender's send
      expect(posts).toEqual(['/sender']);
    } finally {
      s.stop();
      srv.close();
    }
  }, 30000);

  it('passes a pack on to a machine behind it that runs SamSync, and writes the others directly', async () => {
    const s = await setup({ relayRunning: true, agentOn: true });
    try {
      await write(path.join(s.src, 'a.txt'), 'A');
      await write(path.join(s.src, 'sub', 'b.txt'), 'B');
      const d = await s.me.runPlan(await s.me.planSend(req(s.src), 'rp1'), 'default', { notify: false }).done;
      expect(d.status).toBe('ok');
      expect(read(path.join(s.pc1, 'Data', 'sub', 'b.txt'))).toBe('B');
      expect(read(path.join(s.pc2, 'Data', 'a.txt'))).toBe('A');
      // PC1 took its changes from the relay as one pack and applied them itself
      expect(await s.agent!.relayState()).toMatchObject({ role: 'agent', jobs: 1, lastOk: true });
      expect(fs.readdirSync(path.join(s.pc1, '_SamSyncRelay', 'jobs'))).toEqual([]);
      // PC1 wrote its manifest from its own disk, PC2's came from the relay
      expect(JSON.parse(fs.readFileSync(path.join(s.pc1, 'samsync-manifest.json'), 'utf8')).subtrees['Data'].entries.length).toBeGreaterThan(0);
      expect(fs.existsSync(path.join(s.pc2, 'samsync-manifest.json'))).toBe(true);
    } finally {
      s.stop();
    }
  }, 30000);

  it('a machine marked as relay takes its own changes as a pack even when nothing is behind it', async () => {
    const s = await setup({ relayRunning: true });
    try {
      await write(path.join(s.src, 'alone.txt'), 'X'.repeat(50_000));
      const plan = await s.me.planSend(req(s.src, { targetIds: ['T'] }), 't-alone');
      expect(plan.targets.map((tp) => tp.targetId)).toEqual(['T']);
      const d = await s.me.runPlan(plan, 'default', { notify: false }).done;
      expect(d.status).toBe('ok');
      expect(read(path.join(s.server, 'Data', 'alone.txt'))?.length).toBe(50_000);
      expect(d.log.some((l) => /^Paket: |^Pack: /.test(l.message))).toBe(true);
    } finally {
      s.stop();
    }
  }, 30000);

  it('writes directly, without waiting, when the relay has no fresh heartbeat', async () => {
    const s = await setup({ relayRunning: false });
    try {
      await write(path.join(s.src, 'h.txt'), 'H');
      const started = Date.now();
      const plan = await s.me.planSend(req(s.src), 't-down');
      expect(plan.targets.find((tp) => tp.targetId === 'T')!.relayDown).toBe(true);
      expect(plan.targets.map((tp) => [tp.targetId, tp.via ?? '-'])).toEqual([
        ['T', '-'],
        ['PC1', '-'],
        ['PC2', '-'],
      ]);
      expect(plan.warnings.some((w) => /SamSync çalışmıyor|no SamSync runs/.test(w))).toBe(true);
      const d = await s.me.runPlan(plan, 'default', { notify: false }).done;
      expect(d.status).toBe('ok');
      expect(Date.now() - started).toBeLessThan(5000);
      for (const dir of [s.server, s.pc1, s.pc2]) expect(read(path.join(dir, 'Data', 'h.txt'))).toBe('H');
      expect(fs.existsSync(path.join(s.server, '_SamSyncRelay', 'jobs'))).toBe(false);
    } finally {
      s.stop();
    }
  });

  it('falls back to a direct send when the relay stops answering after a fresh heartbeat', async () => {
    const s = await setup({ relayRunning: false, ackSeconds: 5 });
    try {
      // a heartbeat from a SamSync that has just died: the plan still trusts it
      await write(path.join(s.server, '_SamSyncRelay', 'alive.json'), JSON.stringify({ at: Date.now(), node: 'T' }));
      await write(path.join(s.src, 'c.txt'), 'C');
      const plan = await s.me.planSend(req(s.src), 't2');
      const d = await s.me.runPlan(plan, 'default', { notify: false }).done;
      const pc1 = d.targets.find((x) => x.key === 'PC1')!;
      expect(pc1.status).toBe('failed');
      expect(pc1.relayUnanswered).toBe(true);
      expect(pc1.error).toMatch(/işi almadı|did not pick the job up/);
      // the job was taken back, and a direct run brings the file anyway
      expect(fs.readdirSync(path.join(s.server, '_SamSyncRelay', 'jobs'))).toEqual([]);
      // the relay itself got nothing but a pack nobody opened: the direct run covers it too
      expect(d.targets.find((x) => x.key === 'T')!.relayUnanswered).toBe(true);
      expect(fs.readdirSync(path.join(s.server, '_SamSyncRelay', 'jobs')).filter((n) => n.endsWith('.pack'))).toEqual([]);
      await until(() => read(path.join(s.pc1, 'Data', 'c.txt')) === 'C' && read(path.join(s.pc2, 'Data', 'c.txt')) === 'C' && read(path.join(s.server, 'Data', 'c.txt')) === 'C');
      await until(async () => (await s.me.runs()).length >= 2);
      const runs = await s.me.runs();
      expect(runs.some((r) => /doğrudan|direct/.test(r.label))).toBe(true);
    } finally {
      s.stop();
    }
  }, 30000);

  it('compares directly even where a relay would send', async () => {
    const s = await setup({ relayRunning: false });
    try {
      await write(path.join(s.src, 'd.txt'), 'D');
      const plan = await s.me.planSend(req(s.src, { direct: true }), 't3');
      expect(plan.targets.every((tp) => !tp.via)).toBe(true);
      expect(plan.targets.find((tp) => tp.targetId === 'PC1')!.counts.new).toBe(2);
    } finally {
      s.stop();
    }
  });
});

describe('agent on a machine without a group', () => {
  it('a machine running SamSync takes the send as one pack and applies it with its own commands', async () => {
    const s = await setup({ relayRunning: false, agentOn: true });
    const send = async (label: string) => (await s.me.runPlan(await s.me.planSend(req(s.src, { targetIds: ['PC1'] }), label), 'default', { notify: false }).done);
    try {
      await write(path.join(s.src, 'a.txt'), 'A');
      await write(path.join(s.src, 'sub', 'b.txt'), 'B');
      const plan = await s.me.planSend(req(s.src, { targetIds: ['PC1'] }), 'ag1');
      expect(plan.targets[0]).toMatchObject({ targetId: 'PC1', agent: true });
      expect(plan.targets[0].via).toBeUndefined();
      const d = await s.me.runPlan(plan, 'default', { notify: false }).done;
      expect(d.status).toBe('ok');
      expect(read(path.join(s.pc1, 'Data', 'sub', 'b.txt'))).toBe('B');
      expect(d.log.some((l) => /^(Paket|Pack): .* • zstd 3( • |$)/.test(l.message))).toBe(true);
      expect(d.log.some((l) => /^Makine paketi [\d.,]+ sn içinde uyguladı|^The machine applied the pack in/.test(l.message))).toBe(true);
      expect(fs.readdirSync(path.join(s.pc1, '_SamSyncRelay', 'jobs'))).toEqual([]);
      expect(await s.agent!.relayState()).toMatchObject({ active: true, role: 'agent', jobs: 1, lastOk: true });
      // an older SamSync there says nothing of zstd: it gets gzip, which it opens
      const alive = path.join(s.pc1, '_SamSyncRelay', 'alive.json');
      const beat = JSON.parse(fs.readFileSync(alive, 'utf8'));
      fs.writeFileSync(alive, JSON.stringify({ ...beat, zstd: undefined, version: '2.0.0', at: Date.now() }));
      await write(path.join(s.src, 'a.txt'), 'A-gzip');
      const dz = await send('ag1b');
      expect(dz.status).toBe('ok');
      expect(read(path.join(s.pc1, 'Data', 'a.txt'))).toBe('A-gzip');
      expect(dz.log.some((l) => /^(Paket|Pack): /.test(l.message) && !/zstd/.test(l.message))).toBe(true);
      // and the run says the machine runs an older SamSync, and how to bring it up to date
      expect(dz.log.some((l) => l.level === 'warn' && /SamSync 2.0.0/.test(l.message))).toBe(true);
      // after the apply its own command runs (start the program again)
      const marker = path.join(s.base, 'after.txt');
      await s.agent!.saveSettings({ agent: { receivePacks: true, notifyOnApply: false, afterApply: `echo ok> "${marker}"` } });
      await write(path.join(s.src, 'a.txt'), 'A2');
      expect((await send('ag2')).status).toBe('ok');
      expect(read(path.join(s.pc1, 'Data', 'a.txt'))).toBe('A2');
      expect(fs.existsSync(marker)).toBe(true);
      // a command before the apply that fails leaves the files as they were
      await s.agent!.saveSettings({ agent: { receivePacks: true, notifyOnApply: false, beforeApply: 'exit 1' } });
      await write(path.join(s.src, 'a.txt'), 'A333');
      const d3 = await send('ag3');
      expect(d3.status).toBe('failed');
      expect(d3.targets[0].error).toMatch(/Uygulama öncesi|before applying/);
      expect(read(path.join(s.pc1, 'Data', 'a.txt'))).toBe('A2');
      // turned off: the heartbeat goes at once and the sender writes over the share again
      await s.agent!.saveSettings({ agent: { receivePacks: false, notifyOnApply: false } });
      expect((await s.agent!.relayState()).active).toBe(false);
      // and its folder is gone again
      expect(fs.existsSync(path.join(s.pc1, '_SamSyncRelay'))).toBe(false);
      const plan4 = await s.me.planSend(req(s.src, { targetIds: ['PC1'] }), 'ag4');
      expect(plan4.targets[0].agent).toBeUndefined();
      expect((await s.me.runPlan(plan4, 'default', { notify: false }).done).status).toBe('ok');
      expect(read(path.join(s.pc1, 'Data', 'a.txt'))).toBe('A333');
    } finally {
      s.stop();
    }
  }, 40000);
});

describe('content comparison through the agent', () => {
  it('SamSync on the target hashes its own disk; nothing is read back over the network', async () => {
    const s = await setup({ relayRunning: false, agentOn: true });
    try {
      // same size on both sides: only the contents can tell
      await write(path.join(s.src, 'same.txt'), 'AAAA');
      await write(path.join(s.src, 'diff.txt'), 'BBBB');
      await write(path.join(s.src, 'deep', 'one.txt'), 'CCCC');
      await write(path.join(s.pc1, 'Data', 'same.txt'), 'AAAA');
      await write(path.join(s.pc1, 'Data', 'diff.txt'), 'bbbb');
      await write(path.join(s.pc1, 'Data', 'deep', 'one.txt'), 'CCCC');
      const r = req(s.src, { targetIds: ['PC1'], options: { ...defaultOptions, propagateDeletes: false, compare: 'content' } });
      const plan = await s.me.planSend(r, 'h1');
      const tp = plan.targets[0];
      expect(tp.agentHashed).toBe(3);
      expect(tp.ops.filter((o) => o.selected).map((o) => o.rel)).toEqual(['Data/diff.txt']);
      expect(tp.counts.same).toBe(2);
      // the questions and answers are gone again
      expect(fs.readdirSync(path.join(s.pc1, '_SamSyncRelay', 'hashes'))).toEqual([]);
    } finally {
      s.stop();
    }
  }, 30000);

  it('reads over the network when SamSync there does not answer', async () => {
    const s = await setup({ relayRunning: false });
    try {
      // a heartbeat that says hashes are answered, from a SamSync that has just died
      await write(path.join(s.pc1, '_SamSyncRelay', 'alive.json'), JSON.stringify({ at: Date.now(), node: 'PC1', hashes: true }));
      await write(path.join(s.src, 'x.txt'), 'XXXX');
      await write(path.join(s.pc1, 'Data', 'x.txt'), 'xxxx');
      const r = req(s.src, { targetIds: ['PC1'], options: { ...defaultOptions, propagateDeletes: false, compare: 'content' } });
      const plan = await s.me.planSend(r, 'h2');
      const tp = plan.targets[0];
      expect(tp.agentHashed).toBeUndefined();
      expect(tp.ops.filter((o) => o.selected).map((o) => o.rel)).toEqual(['Data/x.txt']);
      expect(fs.readdirSync(path.join(s.pc1, '_SamSyncRelay', 'hashes'))).toEqual([]);
    } finally {
      s.stop();
    }
  }, 30000);
});

describe('direct comparisons through the agent', () => {
  it('the Compare page and a machine-to-machine comparison use the hashes SamSync on the target makes', async () => {
    const s = await setup({ relayRunning: false, agentOn: true });
    try {
      await write(path.join(s.src, 'same.txt'), 'AAAA');
      await write(path.join(s.src, 'diff.txt'), 'BBBB');
      await write(path.join(s.pc1, 'Data', 'same.txt'), 'AAAA');
      await write(path.join(s.pc1, 'Data', 'diff.txt'), 'bbbb');
      // the Compare page plans directly: no relay, no pack, but the hashes are still asked for
      const plan = await s.me.planSend(req(s.src, { targetIds: ['PC1'], direct: true, options: { ...defaultOptions, propagateDeletes: false, compare: 'content' } }), 'c1');
      expect(plan.targets[0].agent).toBeUndefined();
      expect(plan.targets[0].agentHashed).toBe(2);
      expect(plan.targets[0].ops.filter((o) => o.selected).map((o) => o.rel)).toEqual(['Data/diff.txt']);
      // a folder here against the machine's Data folder: the machine side answers by path under its root
      const job = {
        id: 'mm',
        name: 'mm',
        pairs: [{ id: 'p', left: { kind: 'local' as const, path: s.src }, right: { kind: 'node' as const, nodeId: 'PC1', subPath: 'Data' } }],
        compare: 'content' as const,
        variant: 'mirror' as const,
        filter: { include: [], exclude: [] },
        deletion: 'versioning' as const,
        versioningKeep: 0,
      };
      const r = await s.me.compareJob(job, 'c2');
      const pair = r.pairs[0];
      expect(pair.remoteHashed).toBe(2);
      expect(Object.fromEntries(pair.items.map((it) => [it.rel, it.category]))).toEqual({ 'same.txt': 'equal', 'diff.txt': 'different' });
      expect(fs.readdirSync(path.join(s.pc1, '_SamSyncRelay', 'hashes'))).toEqual([]);
    } finally {
      s.stop();
    }
  }, 30000);
});

describe('block delta through the agent', () => {
  it('a big file already on the target goes as the blocks that differ', async () => {
    const s = await setup({ relayRunning: false, agentOn: true });
    try {
      const MB = 1024 * 1024;
      const old = Buffer.alloc(9 * MB + 123);
      for (let i = 0; i < old.length; i += 4096) old.writeUInt32LE((i * 2654435761) >>> 0, i);
      const next = Buffer.from(old);
      next[4 * MB + 10] ^= 0xff;
      await fsp.mkdir(path.join(s.pc1, 'Data'), { recursive: true });
      await fsp.writeFile(path.join(s.pc1, 'Data', 'big.bin'), old);
      fs.utimesSync(path.join(s.pc1, 'Data', 'big.bin'), new Date(Date.now() - 86400_000), new Date(Date.now() - 86400_000));
      await fsp.mkdir(s.src, { recursive: true });
      await fsp.writeFile(path.join(s.src, 'big.bin'), next);
      const plan = await s.me.planSend(req(s.src, { targetIds: ['PC1'] }), 'd1');
      expect(plan.targets[0].agent).toBe(true);
      const d = await s.me.runPlan(plan, 'default', { notify: false }).done;
      expect(d.status).toBe('ok');
      expect(fs.readFileSync(path.join(s.pc1, 'Data', 'big.bin')).equals(next)).toBe(true);
      expect(d.log.some((l) => /^Blok farkı: |^Block delta: /.test(l.message))).toBe(true);
      // one block of nine went into the pack
      const packLine = d.log.find((l) => /^Paket: |^Pack: /.test(l.message))!.message;
      expect(packLine).toMatch(/→ (\d+([.,]\d+)? KB|1([.,]\d+)? MB)/);
      expect(d.log.find((l) => /^Blok farkı: |^Block delta: /.test(l.message))!.message).toMatch(/(^|\s)1 MB/);
    } finally {
      s.stop();
    }
  }, 40000);
});

describe('a pack applied on the machine', () => {
  const MB = 1024 * 1024;
  const bytes = (n: number, seed: number) => {
    const b = Buffer.alloc(n);
    for (let i = 0; i + 4 <= n; i += 4096) b.writeUInt32LE(((i + seed) * 2654435761) >>> 0, i);
    return b;
  };

  it('only gets the date of a big file whose bytes are already there, without writing it again', async () => {
    const s = await setup({ relayRunning: false, agentOn: true });
    try {
      const same = bytes(9 * MB + 5, 1);
      const there = path.join(s.pc1, 'Data', 'big.bin');
      await fsp.mkdir(path.dirname(there), { recursive: true });
      await fsp.writeFile(there, same);
      fs.utimesSync(there, new Date(Date.now() - 86400_000), new Date(Date.now() - 86400_000));
      const before = fs.statSync(there, { bigint: true }).ino;
      await fsp.writeFile(path.join(s.src, 'big.bin'), same);
      await write(path.join(s.src, 'small.txt'), 'S');
      const plan = await s.me.planSend(req(s.src, { targetIds: ['PC1'] }), 'same1');
      // compared by date and size: the newer date picks it
      expect(plan.targets[0].ops.some((o) => o.rel.endsWith('big.bin') && o.selected)).toBe(true);
      const d = await s.me.runPlan(plan, 'default', { notify: false }).done;
      expect(d.status).toBe('ok');
      expect(fs.readFileSync(there).equals(same)).toBe(true);
      expect(Math.abs(fs.statSync(there).mtimeMs - fs.statSync(path.join(s.src, 'big.bin')).mtimeMs)).toBeLessThan(2000);
      // the same file: its date was set, it was not built again and put in place
      expect(fs.statSync(there, { bigint: true }).ino).toBe(before);
      expect(read(path.join(s.pc1, 'Data', 'small.txt'))).toBe('S');
      // the sender set the date over the share and left the file out of the job: SamSync there never touched it
      expect(d.log.some((l) => /içeriği zaten aynıydı|already had the same content/.test(l.message))).toBe(true);
      expect(d.log.some((l) => /^Paket uygulandı: 1\/1 |^Pack applied: 1\/1 /.test(l.message))).toBe(true);
      expect(d.results.filter((r) => r.rel.endsWith('big.bin')).map((r) => r.ok)).toEqual([true]);
      expect(d.opsFailed).toBe(0);
    } finally {
      s.stop();
    }
  }, 40000);

  it('tells the sender how far its own copy is while it applies it', async () => {
    // 2 MB/s on both sides: the upload and the apply take a few seconds each
    const s = await setup({ relayRunning: false, agentOn: true, copy: { bandwidthMBps: 2 } });
    try {
      await fsp.writeFile(path.join(s.src, 'a.bin'), bytes(7 * MB, 2));
      const plan = await s.me.planSend(req(s.src, { targetIds: ['PC1'] }), 'prog1');
      expect(plan.targets[0].agent).toBe(true);
      const h = s.me.runPlan(plan, 'default', { notify: false });
      const d = await h.done;
      expect(d.status).toBe('ok');
      const seen = s.events.flatMap((e) => (e.type === 'run-progress' && e.runId === d.id ? e.targets.filter((x) => x.key === 'PC1' && x.applying) : []));
      expect(seen.length).toBeGreaterThan(0);
      const last = seen[seen.length - 1].applying!;
      expect(last.total).toBe(plan.targets[0].ops.filter((o) => o.selected).length);
      expect(last.bytesTotal).toBe(7 * MB);
      expect(last.bytesDone).toBeGreaterThan(0);
      // and once it is done, the row is the run's again
      expect(d.targets[0].applying).toBeUndefined();
      expect(d.targets[0].quietApply).toBeUndefined();
    } finally {
      s.stop();
    }
  }, 60000);
});

describe('relay delivery queue', () => {
  it('keeps the job of a machine that is off and delivers it once the machine answers', async () => {
    const s = await setup({ relayRunning: true });
    try {
      // PC2 is off: its folder does not exist while the job comes
      await fsp.rm(s.pc2, { recursive: true, force: true });
      await write(path.join(s.src, 'a.txt'), 'A');
      const plan = await s.me.planSend(req(s.src), 'q1');
      const d = await s.me.runPlan(plan, 'default', { notify: false }).done;
      const rows = Object.fromEntries(d.targets.map((x) => [x.key, x]));
      expect(rows.PC1.status).toBe('ok');
      expect(rows.PC2.status).toBe('failed');
      expect(rows.PC2.deferred).toBe(true);
      expect(rows.PC2.error).toMatch(/teslim|deliver/);
      expect(d.status).toBe('partial');
      expect(d.log.some((l) => l.key === 'PC2' && /röle açılınca|relay delivers/.test(l.message))).toBe(true);
      // the queue on the relay: one file for PC2 with the job in it, and the card shows it
      const pendingDir = path.join(s.server, '_SamSyncRelay', 'pending');
      await until(() => fs.existsSync(path.join(pendingDir, 'PC2.json')));
      const pending = JSON.parse(fs.readFileSync(path.join(pendingDir, 'PC2.json'), 'utf8'));
      expect(pending.jobs).toHaveLength(1);
      expect(pending.jobs[0].sources[0].rel).toBe('Data');
      const relay = s.relay!.relay!;
      await until(async () => ((await s.relay!.relayState()).pending?.length ?? 0) === 1);
      // a second job while PC2 is still off joins the queue
      await write(path.join(s.src, 'b.txt'), 'B');
      const plan2 = await s.me.planSend(req(s.src), 'q2');
      await s.me.runPlan(plan2, 'default', { notify: false }).done;
      await until(() => JSON.parse(fs.readFileSync(path.join(pendingDir, 'PC2.json'), 'utf8')).jobs.length === 2);
      // still off: a pass over the queue changes nothing but the attempt count
      await relay.deliverPending();
      expect(JSON.parse(fs.readFileSync(path.join(pendingDir, 'PC2.json'), 'utf8')).attempts).toBe(1);
      expect(fs.existsSync(path.join(s.pc2, 'Data', 'a.txt'))).toBe(false);
      // PC2 comes back: the next pass delivers both jobs and empties the queue
      await fsp.mkdir(s.pc2, { recursive: true });
      await relay.deliverPending();
      expect(read(path.join(s.pc2, 'Data', 'a.txt'))).toBe('A');
      expect(read(path.join(s.pc2, 'Data', 'b.txt'))).toBe('B');
      expect(fs.existsSync(path.join(pendingDir, 'PC2.json'))).toBe(false);
      expect((await s.relay!.relayState()).pending).toEqual([]);
      // the run's record is written just after the run ends: a slow machine may not have it at once
      await until(async () => (await s.relay!.runs()).some((r) => /kuyruktan|from the queue/.test(r.label)));
    } finally {
      s.stop();
    }
  }, 40000);
});
