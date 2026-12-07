import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { formatGb } from '../../shared/lib/index.ts';
import { runFor } from './environment-view.ts';
import { llamaLineOf, llamaView } from './llama-view.ts';

import type { ViewContext } from './environment-view.ts';

const desktop: ViewContext = { phone: false, busy: false, hardware: null };

describe('llamaView: the row in every state of ComfyUI’s', () => {
  it('shows the check by the build when it is the pinned one, and the white «Оновити рушій» with what moves when the pinned one is newer', () => {
    expect(
      llamaView({ state: 'supplied', build: 12327, update: false, pinned: 12327 }, desktop),
    ).toMatchObject({
      version: 'b12327',
      latest: true,
      action: null,
    });
    const older = llamaView(
      { state: 'supplied', build: 11620, update: true, pinned: 12327 },
      desktop,
    );
    expect(older).toMatchObject({
      version: 'b11620',
      latest: false,
      words: '→ b12327',
      meta: null,
      action: { kind: 'sync', label: w().web.shared.lib.engineWords.updateEngine, primary: true },
      enabled: true,
    });
  });

  it('stands a server it did not read as it is, with no button and a reason for it', () => {
    expect(llamaView({ state: 'supplied', update: false, pinned: 12327 }, desktop)).toMatchObject({
      version: null,
      latest: false,
      action: null,
      words: w().common.installed,
      wordsHint: w().web.shared.lib.engineWords.llamaOwn,
    });
  });

  it('offers its own download with the size when none is there, and «Черга не порожня» refuses the button while work runs', () => {
    const sized = { ...desktop, download: { llama: Math.round(0.7 * 1024 ** 3) } };
    expect(llamaView({ state: 'not-supplied', pinned: 12327 }, sized)).toMatchObject({
      words: w().web.shared.lib.engineWords.notInstalled,
      action: {
        kind: 'install',
        label: formatGb(Math.round(0.7 * 1024 ** 3)),
        icon: 'download',
        title: w().common.engineDownload,
        primary: false,
      },
      enabled: true,
    });
    // an app that ships no build offers none
    expect(llamaView({ state: 'not-supplied' }, desktop)?.action).toBeNull();
    const busy = llamaView(
      { state: 'supplied', build: 11620, update: true, pinned: 12327 },
      { ...desktop, busy: true },
    );
    expect(busy).toMatchObject({ enabled: false, meta: w().web.entities.environment.busy });
  });

  it('draws a run as the install: the step’s word, the bytes of the zips and the percent on one line, and «Зупинити»', () => {
    const run = {
      state: 'updating',
      step: 'download',
      index: 1,
      total: 4,
      from: 11620,
      to: 12327,
    } as const;
    const view = llamaView(
      { ...run, bytes: { done: 350 * 1024 ** 2, total: 700 * 1024 ** 2 } },
      desktop,
    );
    expect(view).toMatchObject({
      state: 'installing',
      hero: true,
      words: w().web.entities.environment.updating,
      run: {
        value: 0.5,
        label: w().web.entities.environment.llamaSteps.download,
        figures: [w().web.shared.lib.hubSlot.progress('350', '700MB'), '50%'],
      },
      stop: true,
    });
    // before a byte is known the bar runs with no total, and the step's count is the tooltip
    const first = llamaView(run, desktop)?.run;
    expect(first).toMatchObject({ value: null, figures: [] });
    expect(first?.hint).toContain(
      w().web.entities.environment.run.stepOf(w().web.entities.environment.position('1', '4')),
    );
  });

  it('words a failure by its typed reason, keeps the build in use, and retries with the call the status names', () => {
    const failed = {
      state: 'failed',
      reason: 'x',
      step: 'download',
      build: 11620,
      retry: 'sync',
      failure: { kind: 'network', way: 'retry' },
    } as const;
    expect(llamaView(failed, desktop)).toMatchObject({
      state: 'failed',
      version: 'b11620',
      failure: { why: w().web.entities.environment.failure.network },
      action: { kind: 'retry', label: w().web.entities.environment.retry },
      copy: true,
    });
    expect(runFor('retry', { state: 'not-installed', llama: failed }, 'llama')).toBe('sync');
    expect(
      runFor('retry', { state: 'not-installed', llama: { ...failed, retry: 'install' } }, 'llama'),
    ).toBe('install');
  });

  it('is the facts alone on another device, and nothing before the studio has said', () => {
    expect(
      llamaView(
        { state: 'supplied', build: 11620, update: true, pinned: 12327 },
        { ...desktop, phone: true },
      ),
    ).toMatchObject({ action: null, pc: false });
    expect(llamaView(undefined, desktop)).toBeNull();
  });
});

describe('llamaLineOf: what the memory window’s «Language» row reads', () => {
  it.each([
    [
      'the latest build: the check, no word',
      { state: 'supplied', build: 12327, update: false, pinned: 12327 },
      { version: 'b12327', word: null, mark: 'latest' },
    ],
    [
      'a build with a newer one waiting: the update mark, no word',
      { state: 'supplied', build: 11620, update: true, pinned: 12327 },
      { version: 'b11620', word: null, mark: 'update' },
    ],
    [
      'a server not read: a word and no mark',
      { state: 'supplied', update: false, pinned: 12327 },
      { version: null, word: expect.any(String) as string, mark: null },
    ],
    [
      'not supplied: a word, no build',
      { state: 'not-supplied', pinned: 12327 },
      { version: null, word: expect.any(String) as string, mark: null },
    ],
    [
      'an update running: the build it leaves and a word',
      { state: 'updating', step: 'download', index: 2, total: 5, from: 11620, to: 12327 },
      { version: 'b11620', word: expect.any(String) as string, mark: null },
    ],
  ] as const)('%s', (_name, llama, line) => {
    expect(llamaLineOf(llama)).toMatchObject(line);
  });

  it('opens each word with a lower-case letter, as it follows the name on one line', () => {
    const word = llamaLineOf({ state: 'not-supplied', pinned: 12327 })?.word ?? '';
    expect(word).toBe(word.charAt(0).toLowerCase() + word.slice(1));
    expect(llamaLineOf(undefined)).toBeNull();
  });
});
