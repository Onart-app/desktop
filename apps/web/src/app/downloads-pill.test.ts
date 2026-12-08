import { PRODUCT_NAME } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { useActStore } from '../shared/lib/index.ts';
import {
  actFile,
  helperFile,
  hubFile,
  makeDownloadsScene,
  modelFile,
} from '../testing/downloads-studio.ts';
import { setHost } from '../testing/host.ts';
import { until } from '../testing/until.ts';
import {
  GIB,
  installDownloadsHooks,
  MIB,
  mountScene,
  openPopover,
  openScene,
  percentOf,
  trigger,
} from './downloads-harness.ts';
import { click, need } from './gallery-harness.ts';

import type { ActiveDownload } from '@onart/contracts';

installDownloadsHooks();

const open = (files: ActiveDownload[] = []) => openScene(makeDownloadsScene(files));

/** The rows of the popover's one list as `[name, kind]`, in order. */
const rowsOf = (popover: ParentNode): string[][] =>
  [...popover.querySelectorAll('[data-queue-row]')].map((row) => [
    row.querySelector('[data-testid="downloads-row-name"]')?.textContent.trim() ?? '',
    row.getAttribute('data-kind') ?? '',
  ]);

/** The names of the popover's rows. */
const namesOf = (popover: ParentNode): string[] => rowsOf(popover).map(([name]) => name ?? '');

/** The row whose name starts with `start`. */
const rowNamed = (popover: ParentNode, start: string): Element | undefined =>
  [...popover.querySelectorAll('[data-queue-row]')].find((row) =>
    row.querySelector('[data-testid="downloads-row-name"]')?.textContent.trim().startsWith(start),
  );

// 4 of 12 GiB on its way, a 256 MiB LoRA and a 2,75 GiB GGUF behind it: 4 of 15 GiB in all
const running = modelFile({
  target: 'stub',
  state: 'downloading',
  received: 4 * GIB,
  total: 12 * GIB,
  percent: 33,
});
const waitingLora = hubFile('loras', { total: 256 * MIB, model: 'qwen-image-2.1' });
const waitingGguf = hubFile('llm', {
  repo: 'unsloth/gemma-GGUF',
  path: 'gemma-Q4.gguf',
  name: 'hf/unsloth/gemma-GGUF/gemma-Q4.gguf',
  total: 2.75 * GIB,
});

const waitingHelper = helperFile({ total: 64 * MIB });

describe('the downloads icon in the top bar', () => {
  it('opens and closes its list with [J], from the page and from inside the list', async () => {
    const { root } = await open();
    const press = (target: Element): void => {
      target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', bubbles: true }));
    };
    const list = (): Element | null =>
      document.body.querySelector('[data-testid="downloads-popover"]');

    press(document.body);
    await until(() => {
      expect(list()).not.toBeNull();
    });
    press(need(document.body, '[data-testid="downloads-popover"]'));
    await until(() => {
      expect(list()).toBeNull();
    });
    expect(trigger(root).getAttribute('aria-expanded')).toBe('false');
  });

  it('opens nothing with [J] before the studio answers, and nothing by itself when it does', async () => {
    const scene = makeDownloadsScene();
    const { studio } = scene.queue.gallery;
    let answer: (list: { downloads: ActiveDownload[] }) => void = () => undefined;
    const held = new Promise((resolve) => {
      answer = resolve;
    });
    (studio.client as unknown as { models: Record<string, unknown> }).models.downloads = () => held;
    const one = await mountScene(scene);
    // the bar stands (its key listens) while the downloads have no answer yet
    await until(() => {
      expect(one.root.querySelector('[data-testid="history-trigger"]')).not.toBeNull();
    });

    document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', bubbles: true }));
    answer({ downloads: [] });
    await until(() => {
      expect(one.root.querySelector('[data-testid="downloads-trigger"]')).not.toBeNull();
    });
    expect(document.body.querySelector('[data-testid="downloads-popover"]')).toBeNull();
  });

  it('lists the file that runs first and the others after it in the order of the chain, in one list with no heads', async () => {
    const { root } = await open([running, waitingLora, waitingGguf]);

    const popover = await openPopover(root);

    // the model's name arrives with `models.list`, which is read once the popover opens
    await until(() => {
      expect(rowsOf(popover)).toEqual([
        ['Qwen-Image 2.1', 'running'],
        [expect.stringMatching(/^ink, LoRA /), 'queued'],
        [expect.stringMatching(/^gemma-GGUF, /), 'queued'],
      ]);
    });
    expect(popover.querySelectorAll('[role="list"]')).toHaveLength(1);
    expect(popover.querySelectorAll('h3')).toHaveLength(0);
  });

  it('follows the events: progress moves the percent, and a file that ends leaves the list', async () => {
    const { root, downloads } = await open([
      {
        ...running,
        target: 'stub',
        received: 0,
        percent: 0,
        total: 1000,
        run: { received: 0, total: 1000, percent: 0 },
      },
      { ...waitingLora, total: 1000 },
    ]);
    await until(() => {
      expect(percentOf(root)).toBe('0%');
    });

    downloads.send(
      {
        ...running,
        received: 500,
        total: 1000,
        percent: 50,
        run: { received: 500, total: 1000, percent: 50 },
      },
      'downloading',
    );
    await until(() => {
      // the pill says the running model's percent, as its row does; the whole run (a queued model too) is in the tooltip
      expect(percentOf(root)).toBe('50%');
      expect(trigger(root).getAttribute('aria-label')).toContain(
        w().web.widgets.cTopBar.downloads.total('25%'),
      );
    });

    // the first file lands: the studio's list no longer holds it, the second is 0 of 1000
    downloads.files = [{ ...waitingLora, total: 1000 }];
    downloads.send({ ...running, received: 1000, total: 1000, percent: 100 }, 'downloaded');
    await until(() => {
      expect(trigger(root).getAttribute('aria-label')).toBe(
        w().web.widgets.cTopBar.downloads.running(w().web.shared.lib.plural.fileCount(1)),
      );
    });
  });
});

describe('the × of a download row', () => {
  const cancelOf = (popover: ParentNode, start: string): HTMLElement =>
    need(rowNamed(popover, start) ?? document.body, '[data-testid="downloads-row-stop"]');

  /** Waits for the model's name, which arrives with `models.list` once the popover opens: the rows are found by it. */
  const named = (popover: ParentNode): Promise<void> =>
    until(() => {
      expect(namesOf(popover)[0]).toBe('Qwen-Image 2.1');
    });

  it('makes one row of a model’s files, unfolds it into them when pressed, and stops them all with one ×', async () => {
    const vae = modelFile({ target: 'stub', role: 'vae', name: 'vae.safetensors', total: GIB });
    const { root, downloads } = await open([running, vae]);
    const popover = await openPopover(root);
    await named(popover);

    expect(namesOf(popover)).toEqual(['Qwen-Image 2.1']);
    click(need(popover, '[data-queue-row]'));
    // the files inside are named by their role: the diffusion file by the word for a model, the VAE by its own
    await until(() => {
      expect(namesOf(popover)).toEqual(['Qwen-Image 2.1', expect.any(String), 'VAE']);
    });
    // a file inside has no × of its own: the model’s row stops them all, in one call
    expect(popover.querySelectorAll('[data-testid="downloads-row-stop"]')).toHaveLength(1);
    click(cancelOf(popover, 'Qwen-Image 2.1'));
    await until(() => {
      expect(downloads.cancels).toEqual([{ catalog: 'models', input: { target: 'stub' } }]);
    });
  });

  it('stops a model through models.cancelDownload with its target, a LoRA or a GGUF file through its catalog with repo and path, a helper model by its id', async () => {
    const { root, downloads } = await open([running, waitingLora, waitingGguf, waitingHelper]);
    const popover = await openPopover(root);
    await named(popover);

    click(cancelOf(popover, 'Qwen-Image 2.1'));
    click(cancelOf(popover, 'ink,'));
    click(cancelOf(popover, 'gemma-GGUF,'));
    click(cancelOf(popover, 'upscaler:4x_foolhardy_Remacri'));

    await until(() => {
      expect(downloads.cancels).toEqual([
        { catalog: 'models', input: { target: 'stub' } },
        { catalog: 'loras', input: { repo: 'acme/ink', path: 'ink.safetensors' } },
        { catalog: 'llm', input: { repo: 'unsloth/gemma-GGUF', path: 'gemma-Q4.gguf' } },
        { catalog: 'helpers', input: { id: 'upscaler:4x_foolhardy_Remacri.pth' } },
      ]);
    });
  });

  it('stops the rows of an act by the act’s own cancel: the update, the engine’s install, llama.cpp’s install', async () => {
    const words = w().web.entities.downloads;
    const update = actFile({ state: 'downloading' });
    const engine = actFile({
      catalog: 'engine',
      sha256: 'b'.repeat(64),
      label: { what: 'comfy' },
      name: 'comfy.zip',
    });
    const llama = actFile({
      catalog: 'llama',
      sha256: 'c'.repeat(64),
      label: { what: 'llama' },
      name: 'llama.zip',
    });
    const { root, downloads } = await open([update, engine, llama]);
    const popover = await openPopover(root);

    click(cancelOf(popover, words.updateInstaller({ product: PRODUCT_NAME, version: '0.8.5' })));
    click(cancelOf(popover, words.engineComfy));
    click(cancelOf(popover, words.llamaBuild));

    await until(() => {
      expect(downloads.cancels).toEqual([
        { catalog: 'update', input: undefined },
        { catalog: 'engine', input: {} },
        { catalog: 'llama', input: { engine: 'llama' } },
      ]);
    });
  });

  it('records each stop as a history row whose «Скасувати» queues the files again, a LoRA for the model it was queued for', async () => {
    const { root, downloads } = await open([running, waitingLora, waitingGguf]);
    const popover = await openPopover(root);
    await named(popover);

    click(cancelOf(popover, 'Qwen-Image 2.1'));
    click(cancelOf(popover, 'ink,'));
    click(cancelOf(popover, 'gemma-GGUF,'));
    await until(() => {
      expect(downloads.cancels).toHaveLength(3);
      expect(useActStore().rows.map((row) => row.label)).toEqual([
        w().web.entities.downloads.stopped,
        w().web.entities.downloads.stopped,
        w().web.entities.downloads.stopped,
      ]);
    });

    // the newest first: the GGUF file, the LoRA, the model
    for (let step = 0; step < 3; step += 1) {
      await useActStore().flipLatest('undo');
    }
    expect(downloads.queued).toEqual([
      { catalog: 'llm', input: { repo: 'unsloth/gemma-GGUF', path: 'gemma-Q4.gguf' } },
      {
        catalog: 'loras',
        input: { model: 'qwen-image-2.1', repo: 'acme/ink', path: 'ink.safetensors' },
      },
      { catalog: 'models', input: { files: [{ target: 'stub', role: 'diffusion' }] } },
    ]);
  });

  it('queues a LoRA again for its model after events: one the list held that moved on, and one an event told first', async () => {
    const fresh = hubFile('loras', {
      repo: 'acme/fresh',
      path: 'fresh.safetensors',
      name: 'hf\\acme\\fresh\\fresh.safetensors',
      model: 'qwen-image-2.1',
    });
    const { root, downloads } = await open([waitingLora]);
    const popover = await openPopover(root);

    // a file that joins by an event comes without its title: the list is read again, and the studio's answer holds both
    downloads.files = [waitingLora, fresh];
    downloads.send(waitingLora, 'downloading');
    downloads.send(fresh, 'queued');
    await until(() => {
      expect(namesOf(popover)).toEqual([
        expect.stringMatching(/^ink, /),
        expect.stringMatching(/^fresh, /),
      ]);
    });
    click(cancelOf(popover, 'ink,'));
    click(cancelOf(popover, 'fresh,'));
    await until(() => {
      expect(useActStore().rows).toHaveLength(2);
    });

    await useActStore().flipLatest('undo');
    await useActStore().flipLatest('undo');
    expect(downloads.queued.map((one) => (one.input as { model?: string }).model)).toEqual([
      'qwen-image-2.1',
      'qwen-image-2.1',
    ]);
  });

  it('keeps the keys working after a row is stopped: Esc still closes the popover', async () => {
    const { root, downloads } = await open([running, waitingLora]);
    const popover = await openPopover(root);
    const rows = popover.querySelectorAll<HTMLElement>('[data-queue-row]');
    rows[1]?.focus();

    downloads.files = [running];
    rows[1]?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true }),
    );
    downloads.send(waitingLora, 'cancelled');
    await until(() => {
      expect(popover.querySelectorAll('[data-queue-row]')).toHaveLength(1);
    });
    expect(popover.contains(document.activeElement)).toBe(true);

    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );

    await until(() => {
      expect(document.body.querySelector('[data-testid="downloads-popover"]')).toBeNull();
    });
  });

  it('is not drawn on another device, which only watches', async () => {
    setHost('192.168.1.5');
    const { root } = await open([running, waitingLora]);
    const popover = await openPopover(root);

    expect(namesOf(popover)).toHaveLength(2);
    expect(popover.querySelector('[data-testid="downloads-row-stop"]')).toBeNull();
  });
});
