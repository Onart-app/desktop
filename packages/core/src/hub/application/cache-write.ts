/**
 * Runs a write to the hub's disposable cache and lets it fail: the answer in hand is still good for this call, and the
 * next call fetches it again (an antivirus can hold the file, the drive can be full).
 */
export async function writeCacheQuietly(write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch {
    // The cache is an extra: nothing is lost but a later call's shortcut.
  }
}
