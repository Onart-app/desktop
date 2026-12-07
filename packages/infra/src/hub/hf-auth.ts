import type { SourceKeyName } from '@onart/contracts';

/** The one host each source's key goes to: a pinned download URL on it gets the key, no other host does. */
const KEY_HOSTS: Readonly<Record<SourceKeyName, string>> = {
  huggingface: 'huggingface.co',
  civitai: 'civitai.com',
};

/**
 * The `Authorization` value of a download (`ModelDownloaderDeps.authorize`) for both sources: the stored token or key of the source whose
 * host the pinned `https://` URL is on (`huggingface.co`, `civitai.com`), as a bearer. The CDN a download is redirected to is another origin and
 * never gets it (the downloader's fetch drops it on the hop); any other host never does either. Each key is read at each call (a stored or removed
 * one is in force at once); `undefined` when the source has none stored.
 */
export const sourceAuthorization =
  (keys: Readonly<Record<SourceKeyName, () => string | undefined>>) =>
  (url: string): string | undefined => {
    try {
      const { protocol, hostname } = new URL(url);
      const name = (Object.keys(KEY_HOSTS) as SourceKeyName[]).find(
        (source) => KEY_HOSTS[source] === hostname,
      );
      const key = protocol === 'https:' && name !== undefined ? keys[name]() : undefined;
      return key === undefined || key === '' ? undefined : `Bearer ${key}`;
    } catch {
      // not a URL: nothing is sent
      return undefined;
    }
  };

/** What Hugging Face says of a token: it knows it, it refuses it, or it could not be asked (no network, a timeout, another answer). */
export type HuggingFaceTokenVerdict = 'accepted' | 'refused' | 'unreachable';

/** What {@link makeHuggingFaceTokenCheck} takes; every option has a default for the real Hugging Face. */
export interface HuggingFaceTokenCheckOptions {
  /** Node's `fetch`; tests pass their own. */
  fetch?: typeof fetch;
  /** The origin of the API; `https://huggingface.co`. */
  baseUrl?: string;
  /** How long the host may take to answer; 10 s. */
  timeoutMs?: number;
}

/** How long the token check waits for Hugging Face. */
const TOKEN_CHECK_TIMEOUT_MS = 10_000;

/**
 * The check of a token before it is stored: `GET /api/whoami-v2` with it as a bearer, to the API's origin only, no redirect followed. A 200 is
 * `accepted`, a 401 or 403 `refused`; anything else, or no answer, is `unreachable`. The token is never in a URL, a log or the verdict.
 */
export const makeHuggingFaceTokenCheck =
  (options: HuggingFaceTokenCheckOptions = {}) =>
  async (token: string): Promise<HuggingFaceTokenVerdict> => {
    const base = (options.baseUrl ?? 'https://huggingface.co').replace(/\/+$/, '');
    try {
      const response = await (options.fetch ?? fetch)(`${base}/api/whoami-v2`, {
        headers: { authorization: `Bearer ${token}` },
        redirect: 'manual',
        signal: AbortSignal.timeout(options.timeoutMs ?? TOKEN_CHECK_TIMEOUT_MS),
      });
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 200) {
        return 'accepted';
      }
      return response.status === 401 || response.status === 403 ? 'refused' : 'unreachable';
    } catch {
      // no answer (offline, a timeout): the verdict says so, and the error, which may name the request, goes nowhere
      return 'unreachable';
    }
  };
