import { describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { qwenInfo, withAreaMode } from '../../testing/fake-models.ts';
import { helperPictures, llmFix } from './helper-task.ts';

import type { FrameId, ModelInfo } from '@onart/contracts';

const unavailable = (data?: unknown): Error =>
  Object.assign(new Error('English'), {
    code: 'LLM_UNAVAILABLE',
    ...(data === undefined ? {} : { data }),
  });

describe('llmFix', () => {
  it('gives the toast an «Асистент» button for a model the studio runs and cannot use', () => {
    const open = vi.fn();
    for (const reason of ['no-model', 'failed', 'no-engine']) {
      const fix = llmFix(unavailable({ reason }), open);
      expect(fix.action?.label).toBe(w().common.assistant);
      fix.action?.run();
    }
    expect(open).toHaveBeenCalledTimes(3);
  });

  it('gives nothing for another server, another error, or a caller that cannot open the section', () => {
    const open = vi.fn();
    expect(llmFix(unavailable({ kind: 'timeout' }), open)).toEqual({});
    expect(llmFix(new Error('x'), open)).toEqual({});
    expect(llmFix(unavailable({ reason: 'no-model' }), undefined)).toEqual({});
    expect(open).not.toHaveBeenCalled();
  });
});

describe('helperPictures', () => {
  const chip = (id: string) => ({ id: id as FrameId });
  const draft = (over: Partial<Parameters<typeof helperPictures>[0]> = {}) => ({
    refs: [],
    images: {},
    base: false,
    startImage: false,
    mask: null,
    ...over,
  });

  it('lists the base first, then the references; without a base every picture is a reference', () => {
    const refs = [chip('frm_base000001'), chip('frm_ref0000002')];
    expect(helperPictures(draft({ refs, base: true }), qwenInfo()).pictures).toEqual([
      { role: 'base', image: 'frm_base000001' },
      { role: 'reference', image: 'frm_ref0000002' },
    ]);
    expect(
      helperPictures(draft({ refs, base: false }), qwenInfo()).pictures?.map(({ role }) => role),
    ).toEqual(['reference', 'reference']);
  });

  it('sends the painted area with the base, for a mode that edits by mask, so the helper sees its contour', () => {
    const refs = [chip('frm_base000001'), chip('frm_ref0000002')];
    const mask = { id: 'ast_mask000001' as const, width: 1024, height: 1024 };
    const info = withAreaMode(qwenInfo());
    expect(helperPictures(draft({ refs, base: true, mask }), info).pictures).toEqual([
      { role: 'base', image: 'frm_base000001', area: 'ast_mask000001' },
      { role: 'reference', image: 'frm_ref0000002' },
    ]);
    // a mode that takes no mask never carries the area
    expect(helperPictures(draft({ refs, base: true, mask }), qwenInfo()).pictures?.[0]).toEqual({
      role: 'base',
      image: 'frm_base000001',
    });
  });

  it('puts the mode’s named inputs after the base and before the references, the style picture last', () => {
    const info = qwenInfo();
    const mixed = {
      ...info,
      modes: [
        {
          name: 'mixed',
          label: 'Mixed',
          inputs: {
            refs: { min: 0, max: 3 },
            init: false,
            mask: false,
            images: [
              { name: 'style', min: 0, max: 1 },
              { name: 'control', min: 1, max: 1 },
            ],
          },
        },
      ],
    } as ModelInfo;
    const pictures = helperPictures(
      draft({
        refs: [chip('frm_ref0000001')],
        images: { style: [chip('frm_style00001')], control: [chip('frm_pose000001')] },
      }),
      mixed,
    ).pictures;
    expect(pictures?.map(({ role }) => role)).toEqual(['input', 'reference', 'style']);
  });

  it('sends none for a model that takes no pictures, or for a draft with none', () => {
    expect(helperPictures(draft(), qwenInfo())).toEqual({});
    expect(helperPictures(draft({ refs: [chip('frm_ref0000001')] }), undefined)).toEqual({});
  });
});
