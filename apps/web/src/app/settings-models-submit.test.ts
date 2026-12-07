import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeModelsStudio, QWEN } from '../testing/models-studio.ts';
import { click } from './gallery-harness.ts';
import { toastButton, toasts, useModelsHarness } from './models-harness.ts';
import { find, onPage, openApp, settingsReady, studioReady } from './settings-harness.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { ModelsStudio } from '../testing/models-studio.ts';
import { until } from '../testing/until.ts';

useModelsHarness();

/** The word a toast of sent frames opens with. */
const SENT = w().web.entities.modelFiles.sentOf('', '', '').split(' ')[0] ?? '';

/** What the studio answers when the chosen INT4 file of the diffusion model is not on disk. */
const refusal = (): Error =>
  Object.assign(new Error('a model file is missing'), {
    code: 'CONFLICT',
    data: {
      reason: 'model-files',
      model: QWEN,
      files: [{ role: 'diffusion', variant: 'int4_convrot', name: 'qwen_image_int4.safetensors' }],
    },
  });

/** A studio whose `generate.submit` refuses like that. */
function refusing(): ModelsStudio {
  const studio = fakeModelsStudio();
  const feed = studio.gallery.studio;
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  feed.client = {
    ...client,
    generate: { submit: () => Promise.reject(refusal()) },
  } as unknown as StudioClient;
  return studio;
}

/** A studio whose `generate.submit` takes the first `sent` requests and refuses the next like that. */
function refusingAfter(sent: number): ModelsStudio {
  const studio = refusing();
  const feed = studio.gallery.studio;
  let calls = 0;
  const submitted = {
    turnId: 'trn_0000000002',
    jobIds: ['job_0000000002'],
    cached: [],
    warnings: [],
  };
  feed.client = {
    ...(feed.client as unknown as Record<string, unknown>),
    generate: {
      submit: () => (calls++ < sent ? Promise.resolve(submitted) : Promise.reject(refusal())),
    },
  } as unknown as StudioClient;
  return studio;
}

/** The studio page with a prompt typed, «Згенерувати» pressed. */
async function generate(studio: ModelsStudio, text = 'жовте морозиво') {
  const m = await openApp('/', studio);
  await studioReady(m);
  await until(() => {
    expect(find('[data-testid="generate"]')?.textContent).toContain(w().common.generate);
  });
  const prompt = onPage('textarea[placeholder="Опис кадру"]') as HTMLTextAreaElement;
  prompt.value = text;
  prompt.dispatchEvent(new Event('input', { bubbles: true }));
  click(onPage('[data-testid="generate"]'));
  return m;
}

describe('a submit whose chosen model file is missing', () => {
  it('says which file and offers one press that installs the model and sends the frame', async () => {
    const m = await generate(refusing());
    await until(() => {
      expect(
        toasts().some((toast) =>
          toast.startsWith(w().web.shared.lib.engineWords.modelFilesMissing),
        ),
      ).toBe(true);
    });
    // «Моделі» was never opened, so the toast fetched the listing to name the variant, not the file; the studio's English line is never shown
    const toast = toasts().find((one) =>
      one.startsWith(w().web.shared.lib.engineWords.modelFilesMissing),
    );
    expect(toast).toContain(w().web.shared.lib.engineWords.modelFilesMissingText('INT4'));
    expect(toast).not.toContain('safetensors');
    expect(document.body.textContent).not.toContain('a model file is missing');
    const offer = toastButton(w().web.shared.lib.engineWords.modelFilesMissing);
    // «Встановити <model> і згенерувати»: its words around whatever model and size the card names
    const [before = '', after = ''] = w().common.installAndGenerate('\u0000').split('\u0000');
    expect(offer.textContent.startsWith(before) && offer.textContent.endsWith(after)).toBe(true);
    click(offer);
    await until(() => {
      expect(m.studio.downloads).toEqual([{ targets: [QWEN] }]);
    });
  });

  it('opens «Моделі зображень» from the toast when only part of a matrix went', async () => {
    const m = await generate(refusingAfter(2), 'морозиво {жовте|червоне|синє|зелене}');
    await until(() => {
      expect(toasts().some((toast) => toast.startsWith(SENT))).toBe(true);
    });
    click(toastButton('Надіслано'));
    await settingsReady();
    expect(m.router.currentRoute.value.fullPath).toBe(
      `/p/${m.studio.project}?settings=local-models`,
    );
    // the section opens on the whole list (no «Встановлені» tab), with no card over it
    await until(() => {
      expect(find('[data-testid="diffusion-catalog"]')).not.toBeNull();
    });
    expect(find('[data-testid="settings-models"]')?.dataset.card).toBe('');
  });

  it('says what a matrix sent before the refusal, with the missing file', async () => {
    await generate(refusingAfter(2), 'морозиво {жовте|червоне|синє|зелене}');
    await until(() => {
      expect(toasts().some((toast) => toast.startsWith(SENT))).toBe(true);
    });
    expect(toasts().find((one) => one.startsWith(SENT))).toContain(
      w().web.entities.modelFiles.sentOf(
        '2',
        '4',
        w().web.shared.lib.engineWords.modelFilesMissingText('INT4'),
      ),
    );
  });

  it('keeps the plain refusal when the matrix sent nothing', async () => {
    await generate(refusing(), 'морозиво {жовте|червоне}');
    await until(() => {
      expect(
        toasts().some((toast) =>
          toast.startsWith(w().web.shared.lib.engineWords.modelFilesMissingText('INT4')),
        ),
      ).toBe(true);
    });
    expect(toasts().some((toast) => toast.startsWith(SENT))).toBe(false);
  });
});
