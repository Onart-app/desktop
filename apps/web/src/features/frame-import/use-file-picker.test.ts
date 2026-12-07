import { afterEach, describe, expect, it } from 'vitest';

import { openPicker } from './use-file-picker.ts';

afterEach(() => {
  document.querySelectorAll('input[type="file"]').forEach((one) => {
    one.remove();
  });
});

const dialog = (): HTMLInputElement => {
  const found = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (found === null) {
    throw new Error('no file input on the page');
  }
  return found;
};

/** Hands `files` to the input as the dialog does, and fires `change`. */
function choose(input: HTMLInputElement, files: File[]): void {
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
}

describe('openPicker', () => {
  it('opens one hidden multiple input and answers the chosen files', async () => {
    const open = openPicker();
    const input = dialog();
    expect(input.multiple).toBe(true);
    expect(input.hidden).toBe(true);
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    choose(input, [file]);
    await expect(open).resolves.toEqual([file]);
    // cleared after the pick, so the same file can be chosen twice
    expect(input.value).toBe('');
  });

  it('clicks the input synchronously, so the dialog keeps the gesture of the click that asked', () => {
    const first = openPicker();
    const input = dialog();
    let clicked = false;
    input.click = () => {
      clicked = true;
    };
    void openPicker();
    expect(clicked).toBe(true);
    choose(input, []);
    return expect(first).resolves.toEqual([]);
  });

  it('answers no files when the dialog is closed with nothing chosen', async () => {
    const open = openPicker();
    dialog().dispatchEvent(new Event('cancel'));
    await expect(open).resolves.toEqual([]);
  });

  it('reuses its input and ends an earlier, unanswered pick with no files', async () => {
    const first = openPicker();
    const input = dialog();
    const second = openPicker();
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(1);
    await expect(first).resolves.toEqual([]);
    const file = new File(['x'], 'b.jpg', { type: 'image/jpeg' });
    choose(input, [file]);
    await expect(second).resolves.toEqual([file]);
  });
});
