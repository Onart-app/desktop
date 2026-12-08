import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { llmFile, llmRepo, mib } from '../../testing/llm-catalog.ts';
import { fileSlot, projectorRows, quantRows, repoSlot, rowSize } from './file-state.ts';

const REPO = 'unsloth/q';
const PC = { failures: {}, phone: false };
const PHONE = { failures: {}, phone: true };
const QUEUED = () => w().web.shared.lib.hubSlot.queued;

describe('fileSlot', () => {
  it('says in the check’s tooltip that a file the user placed is here', () => {
    const byHand = llmFile('a.gguf', { state: { state: 'present', name: 'x', byHand: true } });
    expect(fileSlot(REPO, byHand, PC)).toMatchObject({
      action: 'installed',
      label: `${w().common.installed}: ${w().web.shared.lib.hubWords.placedByHand}`,
    });
  });

  it('has no slot for a split file', () => {
    expect(fileSlot(REPO, llmFile('a.gguf', { split: true }), PC).action).toBeNull();
    expect(fileSlot(REPO, llmFile('a.gguf'), PC).action).toBe('download');
  });
});

describe('repoSlot', () => {
  it('acts on the recommended quant', () => {
    const repo = llmRepo(REPO);
    expect(repoSlot(repo, PC).action).toBe('download');
    expect(rowSize(repo)).toBe('3,2GB');
  });

  it('shows the check of a repo with some quant here and no recommended one, and nothing otherwise', () => {
    expect(repoSlot(llmRepo(REPO, { recommended: undefined, installed: true }), PC).action).toBe(
      'installed',
    );
    expect(repoSlot(llmRepo(REPO, { recommended: undefined }), PC).action).toBeNull();
    expect(rowSize(llmRepo(REPO, { recommended: undefined }))).toBe('');
  });

  it('shows the size of the smallest quant beside «Оберіть квант» when none is recommended', () => {
    const smallest = llmFile('s.gguf', { bytes: mib(1500) });
    const repo = llmRepo(REPO, { recommended: undefined, smallest });
    expect(rowSize(repo)).toBe('1,5GB');
    expect(repoSlot(repo, PC).word).toBe(w().web.shared.lib.hubWords.pickQuant);
  });

  it('says the word of the repo’s own download when the session’s downloads name none', () => {
    const queued = llmRepo(REPO, { download: { received: 0, total: 10, percent: 0 } });
    expect(repoSlot(queued, PC)).toMatchObject({ word: QUEUED(), running: true });
    const moving = llmRepo(REPO, { download: { received: 5, total: 10, percent: 50 } });
    expect(repoSlot(moving, PC)).toMatchObject({ word: '50%', running: true });
    // the studio's figure is the row's; the session's downloads word a repo whose figure the list has not carried yet
    const afloat = new Map([[REPO, '61%']]);
    expect(repoSlot(moving, { ...PC, afloat }).word).toBe('50%');
    expect(repoSlot(llmRepo(REPO), { ...PC, afloat }).word).toBe('61%');
  });

  it('shows the check when the recommended quant is not here but another is, with no button on a phone', () => {
    expect(repoSlot(llmRepo(REPO, { installed: true }), PHONE).action).toBe('installed');
    expect(repoSlot(llmRepo(REPO, { installed: true }), PC).action).toBe('download');
  });
});

describe('the rows of a card', () => {
  it("describes a quant: label, the studio's pick, the fit and the memory, the size, the word", () => {
    const rows = quantRows(
      REPO,
      [
        llmFile('q-Q6_K.gguf', { recommended: true }),
        llmFile('q-Q8_0-00001-of-00002.gguf', {
          split: true,
          label: 'Q8_0',
          fit: 'none',
          needMb: 9000,
        }),
        llmFile('q-Q2_K.gguf', { fit: 'unknown', needMb: undefined }),
      ],
      PC,
      { gpuTotalMb: 12_288, ramMb: 65_536 },
    );
    expect(rows[0]).toMatchObject({
      name: 'Q6_K',
      recommended: true,
      fit: 'full',
      need: '≈ 4,4GB',
      needHint: w().web.shared.lib.fitWords.takes.full('≈ 4,4GB'),
      word: null,
      action: 'download',
    });
    // a split file is listed with the mark and no memory (it is never run) and no slot
    expect(rows[1]).toMatchObject({
      recommended: false,
      fit: 'none',
      word: w().web.entities.llm.fileState.unsupported,
      action: null,
    });
    expect(rows[1]).not.toHaveProperty('need');
    // a file with no judgement: the mark's box stays empty
    expect(rows[2]).toMatchObject({ recommended: false, fit: 'unknown' });
    expect(rows[2]).not.toHaveProperty('need');
  });

  it("marks the studio's projector as the pick", () => {
    const rows = projectorRows(
      REPO,
      [
        llmFile('mmproj-F16.gguf', { role: 'projector', label: 'F16', recommended: true }),
        llmFile('mmproj-BF16.gguf', { role: 'projector', label: 'BF16' }),
      ],
      PC,
    );
    expect(rows.map((row) => row.recommended)).toEqual([true, false]);
  });
});
