import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';

import { useLivePicture } from './use-live-picture.ts';

import type { LivePictureHandover } from './use-live-picture.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Mounts a host of the hook over `url` and stubs `fetch` to a request that never answers; returns what each request saw. */
function hang(url: { value: string | null }): AbortSignal[] {
  const signals: AbortSignal[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init?: RequestInit) => {
      if (init?.signal !== undefined && init.signal !== null) {
        signals.push(init.signal);
      }
      return new Promise<Response>(() => undefined);
    }),
  );
  mount(
    defineComponent({
      setup() {
        useLivePicture(() => url.value);
        return () => h('div');
      },
    }),
  );
  return signals;
}

describe('useLivePicture', () => {
  it('asks for a newly offered preview at once, and cancels the load under way when the job offers none any more', async () => {
    const url = ref<string | null>('/jobs/j1/preview?rev=3');
    const signals = hang(url);
    await nextTick();
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);

    url.value = null;
    await nextTick();
    expect(signals[0]?.aborted).toBe(true);
  });
});

describe('useLivePicture handing a picture over', () => {
  const revoke = vi.fn();
  afterEach(() => {
    revoke.mockClear();
  });
  /** A host whose job is `owner`, drawing every picture that loads as `blob:<n>`; what it gave away is in `given`. */
  function host(url: { value: string | null }, owner: { value: string }) {
    let count = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(new Uint8Array([1]), { status: 200 }))),
    );
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        decode = () => Promise.resolve();
      },
    );
    URL.createObjectURL = vi.fn(() => `blob:${String((count += 1))}`);
    URL.revokeObjectURL = revoke;
    const given: [string, string][] = [];
    const handover: LivePictureHandover<string> = {
      owner: () => owner.value,
      give: (job, picture) => given.push([job, picture]),
    };
    const wrapper = mount(
      defineComponent({
        setup() {
          const shown = useLivePicture(() => url.value, handover);
          return () => h('div', shown.value ?? '');
        },
      }),
    );
    return { given, wrapper };
  }

  it('gives the picture away under its job when the job in front changes, and keeps it from being revoked', async () => {
    const url = ref<string | null>('/jobs/a/preview?rev=1');
    const owner = ref('a');
    const { given, wrapper } = host(url, owner);
    await flushPromises();
    expect(wrapper.text()).toBe('blob:1');

    owner.value = 'b';
    url.value = null;
    await flushPromises();
    expect(given).toEqual([['a', 'blob:1']]);
    expect(wrapper.text()).toBe('');
    expect(revoke).not.toHaveBeenCalled();
  });

  it('gives the picture away when the host goes', async () => {
    const url = ref<string | null>('/jobs/a/preview?rev=1');
    const { given, wrapper } = host(url, ref('a'));
    await flushPromises();
    wrapper.unmount();
    expect(given).toEqual([['a', 'blob:1']]);
    expect(revoke).not.toHaveBeenCalled();
  });
});
