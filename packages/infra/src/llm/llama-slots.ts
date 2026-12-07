/** What `eraseLlamaSlots` takes; `fetch` and the timeout are for tests. */
export interface EraseSlotsOptions {
  /** The server's key (`--api-key`), sent as a bearer token; absent for the studio's own server. */
  apiKey?: string | undefined;
  /** Node's `fetch`. */
  fetch?: typeof fetch;
  /** The call may take this long; 3 s. */
  timeoutMs?: number;
}

/**
 * Asks a llama-server to forget what its first slot holds (`POST /slots/0?action=erase`; the studio starts its own with
 * `--parallel 1`): the last call's prompt and its cache stay in the server's memory after the call, and the server outlives
 * the studio. llama-server takes the call only when it was started with `--slot-save-path`. A best effort: the server may not
 * take the call (no such folder, another kind of server, one that is not up), so it never throws and answers whether the
 * server said it erased the slot.
 */
export const eraseLlamaSlots = async (
  origin: string,
  options: EraseSlotsOptions = {},
): Promise<boolean> => {
  try {
    const response = await (options.fetch ?? fetch)(`${origin}/slots/0?action=erase`, {
      method: 'POST',
      redirect: 'manual',
      ...(options.apiKey === undefined
        ? {}
        : { headers: { authorization: `Bearer ${options.apiKey}` } }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 3000),
    });
    await response.body?.cancel().catch(() => undefined);
    return response.ok;
  } catch {
    return false;
  }
};
