/**
 * The anonymous session leaves no trace over a studio on port 0 with its own data dir,
 * the stub and fake ComfyUI engines and a fake llama-server: a helper call of the session shows an agent nothing in the queue, and a
 * session that ran jobs (one failed) and helper calls (one failed) with a marker prompt, logging at debug, leaves the marker
 * in no file of the data dir once it ended. The user is `web`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { CLIENT_HEADER } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { startLlm, useLlmWorld } from './testing/llm-world.ts';
import { loadLlm } from './testing/llm-load.ts';
import { waitFor } from '@onart/contracts/testing';
import { generateIn, SESSION_MARKER as MARKER } from './testing/session-jobs.ts';
import { clientFor, engineSetup, onSide } from './testing/studio-world.ts';

import type { QueueStatus } from '@onart/contracts';

useLlmWorld();

/** Every file under `dir`, its path and its bytes. */
const filesUnder = (dir: string): { path: string; bytes: Buffer }[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => ({ path, bytes: readFileSync(path) }));

/** Every file in the engine's `input\` and `output\` folders (a folder never made holds none). */
const engineFiles = (dataDir: string): string[] =>
  ['input', 'output'].flatMap((folder) => {
    const dir = join(dataDir, 'engine', folder);
    return existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String) : [];
  });

describe('a helper call of the anonymous session', () => {
  it('shows an agent no trace of it in the queue (in system.status too), and the user its label', async () => {
    const h = await startLlm();
    await loadLlm(h);
    const agent = clientFor(h.studio.url, { [CLIENT_HEADER]: 'cli' });
    const session = await h.client.anonymous.start();
    h.host.holdChats(true);
    const call = h.client.prompt.correct({
      positive: `a fox, ${MARKER}`,
      projectId: session.projectId,
    });
    await waitFor(() => h.host.waitingChats() === 1, 'the call to reach the helper');

    const lead: QueueStatus = await onSide(h.client, 'session').queue.status();
    const normal: QueueStatus = await h.client.queue.status();
    const seen: QueueStatus = await agent.queue.status();
    // the helper's label is its kind, never a line of the prompt; the normal side hears of it as one row
    expect(lead.llm).toMatchObject([{ label: 'prompt', projectId: session.projectId }]);
    expect(normal.llm).toEqual([]);
    expect(normal.other).toMatchObject({ running: true, helper: 1 });
    expect(JSON.stringify([lead, normal, seen])).not.toContain(MARKER);
    expect(seen.llm).toEqual([]);
    expect(seen.other ?? null).toBeNull();
    expect((await agent.system.status()).queue.llm).toEqual([]);

    h.host.releaseChats();
    await call;
  });
});

describe('an ended anonymous session', () => {
  it('leaves its marker in no file of the data dir — no frame, row, log line (debug ones too) or engine file — failures included', async () => {
    const failing = { on: false };
    const h = await startLlm({
      logLevel: 'debug',
      engines: engineSetup({ stubFail: () => (failing.on ? { kind: 'other' } : undefined) }),
    });
    await loadLlm(h);
    const session = await h.client.anonymous.start();
    const job = await generateIn(h.client, session, `a coin, ${MARKER}`);
    expect(job?.state).toBe('done');
    const frameId = job?.frameId ?? 'frm_0000000000';
    // a ref staged in the engine's input folder, a job on the (fake) ComfyUI, and a job that fails
    const remix = await generateIn(h.client, session, `a coin again, ${MARKER}`, {
      mode: 'remix',
      refs: [frameId],
    });
    expect(remix?.state).toBe('done');
    const comfy = await generateIn(h.client, session, `a fox, ${MARKER}`, {
      model: 'qwen-image-2.1',
      mode: 't2i',
    });
    expect(comfy?.state).toBe('done');
    failing.on = true;
    expect((await generateIn(h.client, session, `a broken coin, ${MARKER}`))?.state).toBe('failed');
    // the session's frames load (the request lines are debug ones), its helper calls answer, and one fails
    await fetch(`${h.studio.url}/files/${frameId}`, { headers: { [CLIENT_HEADER]: 'web' } });
    await h.client.prompt.correct({ positive: `a fox, ${MARKER}`, projectId: session.projectId });
    await h.client.prompt.describe({ frameId });
    h.host.failChats(true);
    await expect(
      h.client.prompt.correct({ positive: `a wolf, ${MARKER}`, projectId: session.projectId }),
    ).rejects.toThrow();
    h.host.failChats(false);
    // the session's pictures and prompts lie sealed: no file holds the marker even while it lives
    expect(filesUnder(h.dataDir).filter(({ bytes }) => bytes.includes(MARKER))).toEqual([]);
    const sessionDir = join(h.dataDir, 'anonymous');
    const sealed = filesUnder(sessionDir).map(({ path }) => relative(sessionDir, path));
    expect(sealed.length).toBeGreaterThan(0); // and the look reaches its files
    // its log lines (debug ones, a failed job's, ComfyUI's output) are in memory alone, in no `logs` folder of the session
    // (read below the session's folder: a checkout's own path may hold the letters)
    expect(sealed.filter((path) => path.includes('logs'))).toEqual([]);
    // the engines kept every input and picture in memory: nothing of the session lies in their folders even now
    expect(engineFiles(h.dataDir)).toEqual([]);
    const jobIds = [job, remix, comfy].map((one) => one?.id ?? 'job_0000000000');

    expect(await h.client.anonymous.end({ discard: true })).toEqual({ ended: true });

    const left = filesUnder(h.dataDir)
      .filter(({ bytes, path }) => bytes.includes(MARKER) || jobIds.some((id) => path.includes(id)))
      .map(({ path }) => path);
    expect(left).toEqual([]);
    expect(engineFiles(h.dataDir)).toEqual([]);
    // nor an id of the session in the permanent log: a line about it went to the session's own log, gone with it
    const permanent = readFileSync(h.studio.logFile, 'utf8');
    const ids = [session.workspaceId, session.projectId, frameId, ...jobIds];
    expect(ids.filter((id) => permanent.includes(id))).toEqual([]);
  });
});

describe('the helper’s memory of an ended session', () => {
  it('is erased at the session’s end — llama-server’s prompt cache holds no session prompt — and not at a normal call', async () => {
    const h = await startLlm();
    await loadLlm(h);
    expect(await h.client.prompt.correct({ positive: 'a fox' })).toBeDefined();
    const session = await h.client.anonymous.start();
    await h.client.prompt.correct({ positive: `a wolf, ${MARKER}`, projectId: session.projectId });
    expect(h.host.erased).toEqual([]);

    expect(await h.client.anonymous.end({ discard: true })).toEqual({ ended: true });
    expect(h.host.erased.length).toBe(1);
  });
});
