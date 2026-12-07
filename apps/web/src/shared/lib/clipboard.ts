/**
 * Whether this page can put text on the clipboard: a page that is not a secure context (the phone over http) has no
 * `navigator.clipboard`. Feature detection, so a control that only copies is hidden there instead of failing on press.
 */
export function canCopyText(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof (navigator as { clipboard?: Clipboard }).clipboard?.writeText === 'function'
  );
}

/**
 * Puts `text` on the clipboard; answers whether it worked. A page that is not a secure context
 * (or a browser that refuses) has no `navigator.clipboard`, and that is `false`, not an error.
 */
export async function copyText(text: string): Promise<boolean> {
  if (!canCopyText()) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether this page can put a picture on the clipboard: a secure context, a `ClipboardItem`, a
 * `navigator.clipboard.write` and PNG among the types it takes. Feature detection, not phone detection: the
 * phone over http has none of it (the row is hidden there), the phone over https may have it.
 */
export function canCopyImage(): boolean {
  if (typeof window === 'undefined' || !window.isSecureContext) {
    return false;
  }
  if (typeof ClipboardItem === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  // outside a secure context `navigator.clipboard` does not exist, whatever the DOM typings say
  if (typeof (navigator as { clipboard?: Clipboard }).clipboard?.write !== 'function') {
    return false;
  }
  const supports = (ClipboardItem as { supports?: (type: string) => boolean }).supports;
  return typeof supports !== 'function' || supports.call(ClipboardItem, 'image/png');
}

/**
 * Puts a PNG on the clipboard; answers whether it worked. `blob` makes the picture and is handed to the
 * `ClipboardItem` as a promise, so `navigator.clipboard.write` is called **synchronously** from the key or
 * click that asked (before any `await`): the user activation lasts while the PNG is fetched. Any rejection
 * (the fetch, the permission, a browser that refuses) is `false`.
 */
export async function copyImage(blob: () => Promise<Blob>): Promise<boolean> {
  let picture: Promise<Blob> | undefined;
  try {
    picture = blob();
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]);
    return true;
  } catch {
    // a picture nobody waits for must not become an unhandled rejection
    picture?.catch(() => undefined);
    return false;
  }
}
