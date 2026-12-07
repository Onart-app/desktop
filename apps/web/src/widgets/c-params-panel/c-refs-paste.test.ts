import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { cleanUp, mountReady, refLabels } from './test-harness.ts';

import type { VueWrapper } from '@vue/test-utils';

// Ctrl+V of a picture into the references.

afterEach(() => {
  vi.restoreAllMocks();
  cleanUp();
});
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:preview');
});

/** A `paste` event at `target` whose clipboard holds `files` and, when `text`, plain text too. */
function pasteAt(target: EventTarget, files: File[], text = false): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files,
      types: [...(files.length > 0 ? ['Files'] : []), ...(text ? ['text/plain'] : [])],
    },
  });
  target.dispatchEvent(event);
  return event;
}

const picture = new File(['x'], 'image.png', { type: 'image/png' });
const zone = (wrapper: VueWrapper): Element => wrapper.get('.c-refs-zone').element;

describe('a pasted picture and the references', () => {
  it('joins them when the pointer is over the zone, named by the page, and the gallery does not get it', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    zone(wrapper).dispatchEvent(new Event('pointerenter'));

    const event = pasteAt(document.body, [picture]);

    expect(event.defaultPrevented).toBe(true);
    await until(() => {
      expect(studio.uploaded).toHaveLength(1);
      expect(refLabels(wrapper)).toHaveLength(1);
    });
    expect(studio.uploaded[0]?.file.name).toMatch(/^paste-\d{8}-\d{6}\.png$/);
  });

  it('is left to the gallery with the pointer elsewhere', async () => {
    const { studio } = await mountReady(fakeParamsStudio());

    const event = pasteAt(document.body, [picture]);

    expect(event.defaultPrevented).toBe(false);
    expect(studio.uploaded).toEqual([]);
  });

  it('comes out of the prompt field when the clipboard holds a picture alone, and never with text', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    const prompt = wrapper.get('textarea').element;

    const withText = pasteAt(prompt, [picture], true);
    expect(withText.defaultPrevented).toBe(false);
    expect(studio.uploaded).toEqual([]);

    const alone = pasteAt(prompt, [picture]);
    expect(alone.defaultPrevented).toBe(true);
    await until(() => {
      expect(studio.uploaded).toHaveLength(1);
    });
  });

  it('leaves a text clipboard to the field even with the pointer over the zone', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    zone(wrapper).dispatchEvent(new Event('pointerenter'));

    const event = pasteAt(wrapper.get('textarea').element, [], true);

    expect(event.defaultPrevented).toBe(false);
    expect(studio.uploaded).toEqual([]);
  });
});
