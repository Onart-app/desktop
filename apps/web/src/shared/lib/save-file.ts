/** Starts a download of `href` through an `<a>` click. */
export function startDownload(href: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
}

/**
 * Hands `text` to the browser as a file named `name` (a download through a temporary link). Answers whether it could be
 * started: a page without `URL.createObjectURL` (or one the browser refuses) answers `false`, not an error.
 */
export function saveTextFile(name: string, text: string): boolean {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return false;
  }
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    // the download has started by now; the address is not needed any longer
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 0);
    return true;
  } catch {
    return false;
  }
}
