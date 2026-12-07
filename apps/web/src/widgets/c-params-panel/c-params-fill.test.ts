import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { useWindowDoor } from '../../features/window-door/index.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { cleanUp, mountReady } from './test-harness.ts';

afterEach(cleanUp);

describe('an agent’s window fill of the negative prompt', () => {
  it('opens the section for a text, and an empty one leaves it as it was, open or closed', async () => {
    await mountReady(fakeParamsStudio());
    const draft = useDraftStore();
    const fill = (negative: string) => useWindowDoor().panel?.fill({ negative });

    expect((await fill(''))?.done).toBe(true);
    expect(draft.negativeOn).toBe(false);
    expect(draft.negative).toBe('');

    expect((await fill('blurry'))?.done).toBe(true);
    expect(draft.negativeOn).toBe(true);
    expect(draft.negative).toBe('blurry');

    // his own emptied field stays open and empty; an agent's empty fill does the same
    expect((await fill(''))?.done).toBe(true);
    expect(draft.negativeOn).toBe(true);
    expect(draft.negative).toBe('');
  });
});
