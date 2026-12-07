import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import {
  missingFilesText,
  missingLabel,
  missingModelFiles,
  onlyLocalFiles,
} from './missing-files.ts';

import type { ModelTargetFiles } from '@onart/contracts';

const refusal = (files: unknown[]) =>
  Object.assign(new Error('a model file is missing'), {
    code: 'CONFLICT',
    data: { reason: 'model-files', model: 'qwen', files },
  });
const int4 = { role: 'diffusion', variant: 'int4_convrot', name: 'qwen_image_int4.safetensors' };
const vae = { role: 'vae', variant: 'bf16', name: 'qwen_image_vae.safetensors' };

const listing = (): ModelTargetFiles[] => [
  {
    id: 'qwen',
    kind: 'model',
    complete: false,
    files: [int4, vae, { ...vae, role: 'textEncoder', name: 'enc_bf16.safetensors' }].map(
      (file) => ({
        role: file.role,
        name: file.name,
        folder: 'f',
        bytes: 1,
        status: { state: 'missing' as const },
        variant: {
          id: file.variant,
          label: file.variant === 'bf16' ? 'BF16' : 'INT4',
          origin: 'official' as const,
          cpu: false,
          default: false,
          chosen: true,
        },
      }),
    ),
  },
];

describe('missingModelFiles', () => {
  it('reads the model and the files from the refusal’s data', () => {
    expect(missingModelFiles(refusal([int4]))).toEqual({ model: 'qwen', files: [int4] });
  });

  it('reads a procedure’s refusal, whose files have no variant', () => {
    const file = { role: 'cutout', name: 'cutout.safetensors' };
    const refused = Object.assign(new Error('a file is missing'), {
      code: 'CONFLICT',
      data: { reason: 'model-files', model: 'cutout', files: [file] },
    });
    expect(missingModelFiles(refused)).toEqual({ model: 'cutout', files: [file] });
  });

  it('is null for any other failure', () => {
    expect(missingModelFiles(new Error('boom'))).toBeNull();
    expect(missingModelFiles({ data: { reason: 'no-model-root' } })).toBeNull();
    expect(missingModelFiles(refusal([]))).toBeNull();
    expect(missingModelFiles(refusal([{ role: 'vae' }]))).toBeNull();
    expect(missingModelFiles(null)).toBeNull();
  });
});

describe('missingLabel', () => {
  it('names the variant by its label from the listing', () => {
    expect(missingLabel({ model: 'qwen', files: [int4] }, listing())).toBe('INT4');
  });

  it('says a label once, whichever roles share it', () => {
    const encoder = { ...vae, role: 'textEncoder', name: 'enc_bf16.safetensors' };
    expect(missingLabel({ model: 'qwen', files: [vae, encoder, int4] }, listing())).toBe(
      'BF16, INT4',
    );
  });

  it('falls back to the role, never the file name, when the listing is not at hand or lacks the file', () => {
    const model = w().common.modelNoun;
    expect(missingLabel({ model: 'qwen', files: [int4] }, undefined)).toBe(model);
    expect(missingLabel({ model: 'other', files: [int4] }, listing())).toBe(model);
    const encoder = { role: 'textEncoder', variant: 'w4a8', name: 'enc_w4a8.safetensors' };
    expect(missingLabel({ model: 'qwen', files: [int4, encoder, vae] }, undefined)).toBe(
      `${model}, ${w().common.textEncoder.toLowerCase()}, VAE`,
    );
    expect(missingLabel({ model: 'qwen', files: [{ ...vae, role: 'lora2' }] }, undefined)).toBe(
      'LoRA',
    );
    expect(
      missingLabel({ model: 'qwen', files: [{ ...vae, role: 'styleModels' }] }, undefined),
    ).toBe('styleModels');
  });
});

describe('a refusal that names only files of his own', () => {
  const own = { role: 'checkpoint', variant: 'local', name: 'My Finetune.safetensors' };

  it('is told from one that names a file to fetch', () => {
    expect(onlyLocalFiles({ model: 'local-x', files: [own] })).toBe(true);
    expect(onlyLocalFiles({ model: 'local-x', files: [own, vae] })).toBe(false);
  });

  it('says the file is gone from the folder, with no file label and the matrix’s count kept', () => {
    const gone = w().web.shared.lib.engineWords.localFileGone;
    expect(missingFilesText('Own', undefined, true)).toBe(gone);
    expect(missingFilesText('Own', { sent: 2, total: 6 }, true)).toBe(
      w().web.entities.modelFiles.sentOf('2', '6', gone),
    );
    expect(missingFilesText('INT4')).toBe(
      w().web.shared.lib.engineWords.modelFilesMissingText('INT4'),
    );
  });
});
