import { describe, expect, it } from 'vitest';

import { flush, GEMMA, HOME, QWEN, world } from '../../testing/llm-runtime-world.ts';

describe('the LLM runtime: loads that land while a load waits', () => {
  it('names the newest model on the row while it waits, and starts that one', async () => {
    const w = world({ active: undefined }, { hold: true });
    w.sched.add(1);
    await flush();
    await w.change({ active: QWEN });
    const first = w.runtime.load();
    await flush();
    expect(w.queue()).toMatchObject([{ kind: 'load', state: 'waiting', label: 'Qwen3.5 4B' }]);
    await w.change({ active: GEMMA });
    const second = w.runtime.load();
    await flush();
    expect(w.queue()).toMatchObject([{ kind: 'load', state: 'waiting', label: 'Gemma 4 E4B' }]);
    expect(w.runtime.status()).toMatchObject({ state: 'waiting', model: GEMMA });
    w.sched.release('job_0000000001');
    await Promise.all([first, second]);
    expect(w.llama.runs).toHaveLength(1);
    expect(w.llama.runs[0]?.launch.args).toEqual(
      expect.arrayContaining(['-m', `${HOME}\\llm\\${GEMMA.replaceAll('/', '\\')}`]),
    );
    expect(w.runtime.status()).toMatchObject({ state: 'ready', model: GEMMA });
  });
});
