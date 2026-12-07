import { IMAGE_ACCEPT } from '../../shared/lib/index.ts';

/** The one hidden dialog input of the page, created the first time it is needed. */
let input: HTMLInputElement | null = null;
/** Ends the pick in progress, when a dialog is open. */
let finish: ((files: File[]) => void) | null = null;

/** The page's `<input type=file>`: hidden, several files, only the formats the studio keeps. */
function dialogInput(): HTMLInputElement {
  if (input?.isConnected === true) {
    return input;
  }
  const created = document.createElement('input');
  created.type = 'file';
  created.multiple = true;
  created.accept = IMAGE_ACCEPT;
  created.hidden = true;
  created.tabIndex = -1;
  created.setAttribute('aria-hidden', 'true');
  created.addEventListener('change', () => {
    const files = [...(created.files ?? [])];
    // cleared after every pick, so picking the same file twice still fires `change`
    created.value = '';
    finish?.(files);
  });
  // `cancel` fires when the dialog is closed with nothing chosen (Chromium, Safari 16.4+)
  created.addEventListener('cancel', () => {
    finish?.([]);
  });
  document.body.append(created);
  input = created;
  return created;
}

/**
 * Opens the system file dialog (several pictures: PNG, JPEG, WebP, TIFF, AVIF, GIF) and answers the chosen files, or none when the
 * dialog is closed. Call it straight from a click or a key: browsers open a dialog only on a user gesture. A second
 * call while a dialog is open ends the first with no files.
 */
export function openPicker(): Promise<File[]> {
  const dialog = dialogInput();
  finish?.([]);
  return new Promise((resolve) => {
    finish = (files) => {
      finish = null;
      resolve(files);
    };
    dialog.click();
  });
}
