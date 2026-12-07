import { fetchPicture, readWithRetry } from './provider-wire.ts';

/** What a client reads a picture with: the provider's address, `fetch` and the wait between two tries. */
export interface PictureReaderDeps {
  readonly baseUrl: string;
  readonly fetch: typeof fetch;
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /** The key header's value to send with a picture's address, or none: a provider whose files are read with no key leaves it out. */
  readonly authorization?: (url: string) => string | undefined;
}

/** The client's read of a picture from an address the answer named (`fetchPicture`, tried again when the provider is unreachable). */
export const pictureReader =
  (provider: string, deps: PictureReaderDeps) =>
  (url: string, signal: AbortSignal): Promise<Uint8Array> =>
    readWithRetry(deps.sleep, signal, () =>
      fetchPicture(
        { provider, fetch: deps.fetch, baseUrl: deps.baseUrl },
        url,
        signal,
        deps.authorization?.(url),
      ),
    );
