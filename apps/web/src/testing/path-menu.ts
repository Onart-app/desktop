import { expect } from 'vitest';

import { until } from './until.ts';

/** The rows of a path picker's menu, in the order it draws them. */
const ROWS = { open: 0, change: 1 } as const;

/**
 * Does one act of a path picker (`c-path-buttons` with both acts): waits for the folder button `<testId>-menu`, presses it, waits for its menu and presses the
 * row of `act`. Returns the row, so a test can see it refused (`aria-disabled`).
 */
export async function pickFromPathMenu(
  testId: string,
  act: keyof typeof ROWS,
  press = true,
): Promise<HTMLElement> {
  const select = `[data-testid="${testId}-menu"]`;
  await until(() => {
    expect(document.body.querySelector(select)).not.toBeNull();
  });
  document.body.querySelector<HTMLElement>(select)?.click();
  await until(() => {
    expect(document.body.querySelector('[role="menu"]')).not.toBeNull();
  });
  const row = document.body.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')[
    ROWS[act]
  ];
  if (row === undefined) {
    throw new Error(`no row ${act} in the menu of ${testId}`);
  }
  if (press) {
    row.click();
  }
  return row;
}
