import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { useNotificationStore } from '../shared/lib/index.ts';
import {
  gib,
  fakeModelsStudio,
  INT4,
  INT8,
  presentTargets,
  QWEN,
} from '../testing/models-studio.ts';
import { toastWith } from './environment-harness.ts';
import { click } from './gallery-harness.ts';
import { fileRow, openSection, toastButton, useModelsHarness } from './models-harness.ts';
import { find, onPage, openApp, settingsReady } from './settings-harness.ts';

import type { ModelsStudio } from '../testing/models-studio.ts';
import { hintOf } from '../testing/hint.ts';
import { pastSettle } from '../testing/settle.ts';
import { until } from '../testing/until.ts';

// The model page's downloads on the kit's rows: what the deleted «Встановлені» view tested — progress, the failure word, the refusals,
// a damaged copy, another device — now on «Встановити», the file rows' slots and the head of «Файли».

useModelsHarness();

const install = (): HTMLElement => onPage('[data-testid="diffusion-install"]');
const word = (role: string): string =>
  fileRow(role).querySelector('[data-testid="diffusion-card-file-word"]')?.textContent.trim() ?? '';
const check = (role: string): boolean =>
  ['installed', 'delete', 'placed'].some(
    (mark) => fileRow(role).querySelector(`[data-testid="diffusion-card-file-${mark}"]`) !== null,
  );
const slot = (role: string, kind: 'download' | 'cancel'): HTMLElement | null =>
  fileRow(role).querySelector(`[data-testid="diffusion-card-file-${kind}"]`);
/** The hint of a file row's path (a tooltip: the mouse rests on it). */
const titleOf = async (role: string): Promise<string | undefined> =>
  hintOf(fileRow(role).querySelector('.c-hub-files__name') ?? document.body);

/** Presses «Встановити» and lets the diffusion file report `received` bytes (half of its 9,5GB by default). */
async function startAll(studio: ModelsStudio, received = gib(4.75)): Promise<void> {
  click(install());
  await until(() => {
    expect(word('diffusion')).toBe(w().web.entities.diffusion.slot.queued);
  });
  studio.progress(QWEN, 'diffusion', received);
}

describe('the model page: downloading', () => {
  it('queues the model’s chosen files by target, then follows the events: «у черзі» → «N %», the head’s word and no refetching', async () => {
    const m = await openSection(fakeModelsStudio());
    await startAll(m.studio);
    expect(m.studio.downloads).toEqual([{ targets: [QWEN] }]);
    await until(() => {
      expect(word('diffusion')).toBe('50%');
    });
    expect(word('textEncoder')).toBe(w().web.entities.diffusion.slot.queued);
    expect(slot('diffusion', 'cancel')).not.toBeNull();
    expect(slot('diffusion', 'download')).toBeNull();
    // «Встановити» is gone while the files come, and there is no icon on the head
    expect(find('[data-testid="diffusion-install"]')).toBeNull();
    expect(find('[data-testid="model-download"]')).toBeNull();
    const calls = m.studio.fileCalls();
    m.studio.progress(QWEN, 'diffusion', gib(7));
    await until(() => {
      expect(word('diffusion')).toBe('73%');
    });
    expect(m.studio.fileCalls()).toBe(calls);
  });

  it('sends one file from its own slot, only that file', async () => {
    const m = await openSection(fakeModelsStudio());
    click(slot('vae', 'download') ?? document.body);
    await until(() => {
      expect(m.studio.downloads).toEqual([
        { files: [{ target: QWEN, role: 'vae', variant: 'bf16' }] },
      ]);
    });
    await until(() => {
      expect(word('vae')).toBe(w().web.entities.diffusion.slot.queued);
    });
    expect(slot('diffusion', 'download')).not.toBeNull();
  });

  it('shows a finished file present, refetching the listing once when the file ends', async () => {
    const m = await openSection(fakeModelsStudio());
    await startAll(m.studio);
    const before = m.studio.fileCalls();
    m.studio.finish(QWEN, 'diffusion');
    await until(() => {
      expect(m.studio.fileCalls()).toBe(before + 1);
      expect(check('diffusion')).toBe(true);
    });
    expect(word('diffusion')).toBe('');
  });

  it('shows a failed file with «не вдалося», the reason in words with the raw message only on hover, and queues it again from its slot', async () => {
    const m = await openSection(fakeModelsStudio());
    await startAll(m.studio);
    m.studio.fail(QWEN, 'diffusion', 'http', 'HTTP 503 from the host');
    m.studio.send(QWEN, 'textEncoder', 'cancelled');
    m.studio.send(QWEN, 'vae', 'cancelled');
    await until(() => {
      expect(word('diffusion')).toBe(w().web.entities.diffusion.slot.failed);
    });
    expect(await titleOf('diffusion')).toBe(
      `${w().web.shared.lib.hubWords.failure.http ?? ''}\nHTTP 503 from the host`,
    );
    expect(document.body.textContent).not.toContain('HTTP 503');
    pastSettle();
    click(slot('diffusion', 'download') ?? document.body);
    await until(() => {
      expect(word('diffusion')).toBe(w().web.entities.diffusion.slot.queued);
    });
    expect(await titleOf('diffusion')).not.toContain('HTTP 503');
  });

  it('stops that file alone from its ×, offers «Скасувати» in the toast, and sends the same file again from it', async () => {
    const m = await openSection(fakeModelsStudio());
    await startAll(m.studio);
    pastSettle();
    click(slot('diffusion', 'cancel') ?? document.body);
    await until(() => {
      expect(toastWith(w().web.entities.downloads.stopped)).toBeDefined();
    });
    expect(m.studio.cancelInputs).toEqual([
      { file: { target: QWEN, role: 'diffusion', variant: INT8 } },
    ]);
    await until(() => {
      expect(word('diffusion')).toBe('');
    });
    // the model's other files keep their turn
    expect(word('textEncoder')).toBe(w().web.entities.diffusion.slot.queued);
    click(toastButton('Завантаження зупинено'));
    await until(() => {
      expect(m.studio.downloads).toHaveLength(2);
    });
    expect(m.studio.downloads[1]).toEqual({
      files: [{ target: QWEN, role: 'diffusion', variant: INT8 }],
    });
    await until(() => {
      expect(word('diffusion')).toBe(w().web.entities.diffusion.slot.queued);
    });
  });

  it('tells a user who is elsewhere when the queue drains', async () => {
    const away = fakeModelsStudio();
    await openApp('/settings/llm', away);
    await settingsReady();
    const files = [
      { target: QWEN, role: 'diffusion' },
      { target: QWEN, role: 'textEncoder' },
      { target: QWEN, role: 'vae' },
    ];
    for (const { target, role } of files) {
      away.send(target, role, 'queued');
    }
    for (const { target, role } of files) {
      away.finish(target, role);
    }
    await until(() => {
      expect(toastWith(w().web.app.modelsDownloaded)).toBeDefined();
    });
    // the end is also news in «Сповіщення»
    expect(useNotificationStore().rows.map((row) => [row.text, row.tone])).toEqual([
      [w().web.app.modelsDownloaded, 'notice'],
    ]);
  });

  it('toasts a broken download off screen and writes no notification: the downloads window keeps it', async () => {
    const away = fakeModelsStudio();
    await openApp('/settings/llm', away);
    await settingsReady();
    away.send(QWEN, 'diffusion', 'queued');
    away.fail(QWEN, 'diffusion', 'http');
    await until(() => {
      expect(toastWith(w().common.downloadFailed)).toBeDefined();
    });
    expect(useNotificationStore().rows).toEqual([]);
  });
});

describe('the model page: another variant on its way', () => {
  it('shows its progress on its own row, and its × stops that file alone', async () => {
    const m = await openSection(fakeModelsStudio(presentTargets()));
    m.studio.send(QWEN, 'diffusion', 'downloading', { variant: INT4, received: gib(1) });
    const line = (): HTMLElement =>
      onPage(`[data-testid="diffusion-card-file-${QWEN}/diffusion/${INT4}"]`);
    await until(() => {
      expect(
        line().querySelector('[data-testid="diffusion-card-file-word"]')?.textContent.trim(),
      ).toMatch(/%$/);
    });
    pastSettle();
    click(line().querySelector('[data-testid="diffusion-card-file-cancel"]') ?? document.body);
    await until(() => {
      expect(m.studio.cancelInputs).toEqual([
        { file: { target: QWEN, role: 'diffusion', variant: INT4 } },
      ]);
    });
  });
});
