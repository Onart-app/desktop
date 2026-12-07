import { parseLlamaHelp } from '@onart/infra';
import { LLAMA_HELP } from '@onart/infra/testing';
import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { correct, serverStatus as status, startLlm, useLlmWorld } from './testing/llm-world.ts';
import { loadLlm } from './testing/llm-load.ts';
import { refusalOf } from './testing/refusal.ts';

// `llm.flags` is checked by the installed llama-server's own `--help` (here the one recorded from the pinned build) before
// it is kept, reaches the next start of the helper, and a change ends a running helper once no call holds it.

useLlmWorld();

/** A studio whose llama-server's options are the recorded `--help` of the pinned build. */
const start = () => startLlm({ llm: { flags: () => Promise.resolve(parseLlamaHelp(LLAMA_HELP)) } });

describe('the helper’s start flags (llm.flags)', () => {
  it('refuses a name llama-server does not list and one of the studio’s own under any alias, with that name, and keeps nothing', async () => {
    const h = await start();

    const unknown = await refusalOf(h.client.settings.set({ llm: { flags: '--flash-atn on' } }));
    expect(unknown).toMatchObject({
      code: 'INVALID_INPUT',
      data: { key: 'llm.flags', reason: 'unknown', flag: '--flash-atn' },
    });
    const own = await refusalOf(h.client.settings.set({ llm: { flags: '--n-gpu-layers 10' } }));
    expect(own).toMatchObject({
      data: { key: 'llm.flags', reason: 'studio', flag: '--n-gpu-layers' },
    });

    expect(h.configText()).not.toContain('flags');
    expect((await h.client.settings.get()).llm.flags).toBe('');
  });

  it('keeps a known flag, passes it at the next start, and ends a running helper so the next call starts it with the flags', async () => {
    const h = await start();
    await loadLlm(h);
    expect(h.host.processes[0]?.launch.args).not.toContain('--flash-attn');

    const set = await h.client.settings.set({ llm: { flags: '--flash-attn   on' } });
    expect(set.llm.flags).toBe('--flash-attn on'); // one line of single-spaced words
    expect(JSON.parse(h.configText()) as { llm: { flags: string } }).toMatchObject({
      llm: { flags: '--flash-attn on' },
    });

    // no call runs: the helper is ended by the lane at once and comes back with the next call, with the flags
    await waitFor(
      async () => (await status(h)).state === 'stopped',
      'the helper to stop for its new flags',
    );
    expect(await correct(h)).toBe('A red fox in fresh snow at dawn.');
    const args = h.host.processes.at(-1)?.launch.args ?? [];
    expect(args.slice(-2)).toEqual(['--flash-attn', 'on']);
    expect(args).toContain('--alias');
    await waitFor(
      async () => (await h.client.settings.get()).llm.flagsFacts?.pending === false,
      'the running helper to be on the stored flags',
    );
  });
});
