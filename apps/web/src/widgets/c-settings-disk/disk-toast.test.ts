import { afterEach, describe, expect, it } from 'vitest';

import { f } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { sayDeleted } from './disk-toast.ts';

import type { Went } from './disk-delete.ts';

afterEach(() => {
  clearToasts();
});

const went = (bytes: number): Went => ({ bytes, broken: [], kept: 0, project: false, back: null });

describe('the toast of a delete of several rows', () => {
  it("says the rows' bytes added by the storage view's one sum", () => {
    sayDeleted([went(3 * 1024 ** 3), went(1.5 * 1024 ** 3)]);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.text).toContain(f().gb(4.5 * 1024 ** 3));
  });
});
