import { afterEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { useHelperDownloadsStore } from '../entities/helpers/index.ts';
import { useLlmDownloadsStore } from '../entities/llm/index.ts';
import { useModelDownloadsStore } from '../entities/model-files/index.ts';
import { helperFile, hubFile, makeDownloadsScene, modelFile } from '../testing/downloads-studio.ts';
import { until } from '../testing/until.ts';
import { GIB, installDownloadsHooks, openPopover, openScene } from './downloads-harness.ts';
import { click, need } from './gallery-harness.ts';

import type {
  ActDownloadLabel,
  DownloadLeftover,
  EndedDownloads,
  FailedDownload,
} from '@onart/contracts';

installDownloadsHooks();

const open = (ended?: EndedDownloads) => openScene(makeDownloadsScene([], ended));

/** The rows of the popover's one list: their kinds (running, queued, failed, stopped), in order. */
const kindsOf = (popover: ParentNode): string[] =>
  [...popover.querySelectorAll('[data-queue-row]')].map(
    (row) => row.getAttribute('data-kind') ?? '',
  );

/** The names of the rows of the popover's list, in order. */
const namesOf = (popover: ParentNode): string[] =>
  [...popover.querySelectorAll('[data-testid="downloads-row-name"]')].map((one) =>
    one.textContent.trim(),
  );

describe('the downloads that ended without their file', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const failedGguf: FailedDownload = {
    catalog: 'llm',
    repo: 'unsloth/gemma-GGUF',
    path: 'gemma-Q4.gguf',
    name: 'hf/unsloth/gemma-GGUF/gemma-Q4.gguf',
    received: GIB,
    total: 3 * GIB,
    error: { reason: 'low-disk', message: 'ENOSPC' },
  };
  const leftover: DownloadLeftover = {
    catalog: 'models',
    target: 'stub',
    role: 'diffusion',
    name: 'stub_model.safetensors',
    received: 4 * GIB,
    total: 12 * GIB,
  };
  const rowButton = (popover: ParentNode, testid: string): HTMLElement =>
    need(popover, `[data-testid="${testid}"]`);

  it('lists a failure the studio keeps with a retry, and a dismiss that only drops the row', async () => {
    const { root, downloads } = await open({ failed: [failedGguf], leftovers: [] });
    const popover = await openPopover(root);
    await until(() => {
      expect(kindsOf(popover)).toEqual(['failed']);
      expect(namesOf(popover)).toEqual([expect.stringMatching(/^gemma-GGUF, /)]);
    });

    click(rowButton(popover, 'downloads-row-retry'));
    await until(() => {
      expect(downloads.queued).toHaveLength(1);
    });
    expect(downloads.queued[0]).toMatchObject({
      catalog: 'llm',
      input: { repo: 'unsloth/gemma-GGUF', path: 'gemma-Q4.gguf' },
    });

    click(rowButton(popover, 'downloads-row-remove'));
    await until(() => {
      expect(kindsOf(popover)).toEqual([]);
    });
    expect(downloads.removed).toEqual([
      {
        call: 'dismissFailed',
        input: { catalog: 'llm', repo: 'unsloth/gemma-GGUF', path: 'gemma-Q4.gguf' },
      },
    ]);
  });

  it('runs an act again from the retry of its failed file: the update’s apply, the engine’s and llama.cpp’s install', async () => {
    const act = (catalog: 'update' | 'engine' | 'llama', label: ActDownloadLabel, at: string) =>
      ({
        catalog,
        sha256: at.repeat(64),
        label,
        name: `${label.what}.bin`,
        received: 10,
        total: 100,
        error: { reason: 'network', message: 'reset' },
      }) satisfies FailedDownload;
    const { root, downloads } = await open({
      failed: [
        act('update', { what: 'installer', version: '0.8.5' }, 'a'),
        act('engine', { what: 'comfy' }, 'b'),
        act('llama', { what: 'llama' }, 'c'),
      ],
      leftovers: [],
    });
    const popover = await openPopover(root);
    await until(() => {
      expect(kindsOf(popover)).toEqual(['failed', 'failed', 'failed']);
    });

    for (const button of popover.querySelectorAll('[data-testid="downloads-row-retry"]')) {
      click(button);
    }

    // the engine's start waits for the idle ComfyUI to stop, so the order of the three is not the order of the rows
    await until(() => {
      expect(downloads.queued).toHaveLength(3);
    });
    expect(downloads.queued).toEqual(
      expect.arrayContaining([
        { catalog: 'update', input: undefined },
        { catalog: 'engine', input: undefined },
        { catalog: 'llama', input: { engine: 'llama' } },
      ]),
    );
  });

  it('forgets every failure at once from the head’s «Очистити», and keeps the leftovers', async () => {
    const other: FailedDownload = {
      ...failedGguf,
      path: 'gemma-Q8.gguf',
      name: 'hf/gemma-Q8.gguf',
    };
    const { root, downloads } = await open({ failed: [failedGguf, other], leftovers: [leftover] });
    const popover = await openPopover(root);
    await until(() => {
      expect(kindsOf(popover)).toEqual(['failed', 'failed', 'stopped']);
    });
    click(rowButton(popover, 'downloads-clear'));
    await until(() => {
      expect(kindsOf(popover)).not.toContain('failed');
    });
    expect(downloads.removed.map((one) => one.call)).toEqual(['dismissFailed', 'dismissFailed']);
    expect(kindsOf(popover)).toEqual(['stopped']);
  });

  it('reads the list again when a file is queued anew, so a failure leaves it', async () => {
    const { root, downloads } = await open({ failed: [failedGguf], leftovers: [] });
    const popover = await openPopover(root);
    await until(() => {
      expect(kindsOf(popover)).toEqual(['failed']);
    });

    // the list is read again after the window that gathers a burst of events: the fake clock runs it
    vi.useFakeTimers();
    downloads.ended = { failed: [], leftovers: [] };
    downloads.send(
      hubFile('llm', {
        repo: failedGguf.repo,
        path: failedGguf.path,
        name: failedGguf.name,
        total: 3 * GIB,
      }),
      'queued',
    );
    await until(() => {
      expect(kindsOf(popover)).not.toContain('failed');
    });
  });

  it('lists a stopped file as a row with ↻ «Продовжити», which queues it again, and the bin, which asks first', async () => {
    const { root, downloads } = await open({ failed: [], leftovers: [leftover] });
    const popover = await openPopover(root);
    await until(() => {
      expect(kindsOf(popover)).toEqual(['stopped']);
    });
    expect(rowButton(popover, 'downloads-row-retry').getAttribute('aria-label')).toBe(
      w().web.entities.downloads.resume,
    );

    click(rowButton(popover, 'downloads-row-retry'));
    await until(() => {
      expect(downloads.queued).toEqual([
        { catalog: 'models', input: { files: [{ target: 'stub', role: 'diffusion' }] } },
      ]);
    });

    click(rowButton(popover, 'downloads-row-remove'));
    await until(() => {
      expect(document.body.querySelector('[role="alertdialog"]')).not.toBeNull();
    });
    const dialog = need(document.body, '[role="alertdialog"]');
    expect(downloads.removed).toHaveLength(0);
    click(need(dialog, '[data-testid="confirm-action"]'));
    await until(() => {
      expect(downloads.removed).toEqual([
        {
          call: 'deleteLeftover',
          input: { catalog: 'models', target: 'stub', role: 'diffusion' },
        },
      ]);
    });
    await until(() => {
      expect(kindsOf(popover)).toEqual([]);
    });
  });

  it('lists the finished parts of a split download as a row of their own beside the .part of its first file, and the bin deletes by the set', async () => {
    const first = {
      catalog: 'llm',
      repo: 'acme/chat-GGUF',
      path: 'chat-Q4-00001-of-00003.gguf',
    } as const;
    const set: DownloadLeftover = {
      ...first,
      set: true,
      name: 'chat-Q4',
      received: 4 * GIB,
      parts: 2,
      of: 3,
    };
    const part: DownloadLeftover = {
      ...first,
      name: 'hf/acme/chat-GGUF/chat-Q4-00001-of-00003.gguf',
      received: GIB,
    };
    const { root, downloads } = await open({ failed: [], leftovers: [part, set] });
    const popover = await openPopover(root);
    await until(() => {
      expect(kindsOf(popover)).toEqual(['stopped', 'stopped']);
    });

    const setBin = [
      ...popover.querySelectorAll<HTMLElement>('[data-testid="downloads-row-remove"]'),
    ].at(1);
    if (setBin === undefined) {
      throw new Error('the set has no bin');
    }
    click(setBin);
    await until(() => {
      expect(document.body.querySelector('[role="alertdialog"]')).not.toBeNull();
    });
    click(need(need(document.body, '[role="alertdialog"]'), '[data-testid="confirm-action"]'));
    await until(() => {
      expect(downloads.removed).toEqual([
        { call: 'deleteLeftover', input: { ...first, set: true } },
      ]);
    });
    await until(() => {
      expect(kindsOf(popover)).toEqual(['stopped']);
    });
  });

  it.each([
    {
      catalog: 'helpers',
      file: helperFile(),
      failed: { catalog: 'helpers', id: helperFile().id },
      store: () => useHelperDownloadsStore(),
    },
    {
      catalog: 'llm',
      file: hubFile('llm'),
      failed: { catalog: 'llm', repo: 'acme/ink', path: 'ink.safetensors' },
      store: () => useLlmDownloadsStore(),
    },
    {
      catalog: 'models',
      file: modelFile({ variant: 'fp8' }),
      failed: { catalog: 'models', target: 'qwen-image-2.1', role: 'diffusion', variant: 'fp8' },
      store: () => useModelDownloadsStore(),
    },
  ] as const)(
    'takes a dismissed $catalog failure out of the rows of its catalog too',
    async ({ file, failed, store }) => {
      const gone = {
        name: file.name,
        received: 0,
        total: 1000,
        error: { reason: 'other', message: '' },
      };
      const { root, downloads } = await open({ failed: [{ ...failed, ...gone }], leftovers: [] });
      const popover = await openPopover(root);
      downloads.send(file, 'failed');
      await until(() => {
        expect(Object.keys(store().failures)).toHaveLength(1);
      });

      click(rowButton(popover, 'downloads-row-remove'));
      await until(() => {
        expect(Object.keys(store().failures)).toHaveLength(0);
      });
    },
  );
});
