import { PRODUCT_NAME } from '@onart/contracts';
import { z } from 'zod';

import type { FeedAnswer, FeedQuery, FeedRelease, ReleaseFeed } from '@onart/core';

/** GitHub's API host: the base the real feed reads from (a test brings the address of its own fake). */
export const GITHUB_API_BASE = 'https://api.github.com';

/** How long GitHub may take before it counts as unreachable. */
const TIMEOUT_MS = 15_000;

/** What the studio reads of a release; every other field is dropped. */
const ReleaseSchema = z.object({
  tag_name: z.string().min(1),
  draft: z.boolean().optional(),
  prerelease: z.boolean(),
  body: z.string().nullable().optional(),
  published_at: z.string().nullable().optional(),
  assets: z.array(
    z.object({
      name: z.string(),
      url: z.string(),
      size: z.number().int(),
      /** `sha256:<hex>`, which GitHub states for every asset it holds; absent on an older release. */
      digest: z.string().nullable().optional(),
    }),
  ),
});

/** The SHA-256 of an asset's `digest` (`sha256:<64 hex>`), lower-cased; undefined for none or another algorithm. */
const sha256OfDigest = (digest: string | null | undefined): string | undefined =>
  /^sha256:([0-9a-fA-F]{64})$/.exec(digest ?? '')?.[1]?.toLowerCase();

/** What {@link makeGithubReleaseFeed} is built from. */
export interface GithubFeedOptions {
  /** The API's address, without a trailing slash. */
  readonly base: string;
  /** The `fetch` to use; the global one unless a test brings its own. */
  readonly fetch?: typeof fetch | undefined;
}

/** The headers of the one request: what GitHub requires, and nothing that names this PC or carries a credential. */
const HEADERS: Readonly<Record<string, string>> = {
  accept: 'application/vnd.github+json',
  'user-agent': PRODUCT_NAME,
  'x-github-api-version': '2022-11-28',
};

/**
 * The release feed over GitHub's REST API, anonymously (the repository is public): `GET /repos/<owner>/<repo>/releases/latest`, and
 * `GET /repos/<owner>/<repo>/releases/tags/<tag>` for the running version's own release (its installer is kept as the way back).
 * It sends that one request and nothing else (no key, no id of the PC, no version, no cookie), follows a moved repository's redirect,
 * and never rejects: every failure is an answer. A `404` is `not-found`; every other failure (including the `403` or `429` of the
 * anonymous limit) is `unreachable`, so the last good answer stays.
 * GitHub's «latest» is the newest published release that is neither a draft nor a pre-release.
 */
export const makeGithubReleaseFeed = (options: GithubFeedOptions): ReleaseFeed => {
  const send = options.fetch ?? fetch;
  const read = async (url: string): Promise<FeedAnswer> => {
    try {
      const response = await send(url, {
        headers: HEADERS,
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return { kind: response.status === 404 ? 'not-found' : 'unreachable' };
      }
      const parsed = ReleaseSchema.safeParse(await response.json());
      if (!parsed.success || parsed.data.draft === true) {
        return { kind: 'unreachable' };
      }
      const release: FeedRelease = {
        tag: parsed.data.tag_name,
        prerelease: parsed.data.prerelease,
        notes: parsed.data.body ?? '',
        publishedAt: parsed.data.published_at ?? null,
        assets: parsed.data.assets.map((asset) => {
          const sha256 = sha256OfDigest(asset.digest);
          return {
            name: asset.name,
            url: asset.url,
            bytes: asset.size,
            ...(sha256 === undefined ? {} : { sha256 }),
          };
        }),
      };
      return { kind: 'release', release };
    } catch {
      // no answer at all (offline, a timeout, an unreadable body): the check reads it as unreachable and asks again later
      return { kind: 'unreachable' };
    }
  };
  const releases = ({ repo }: FeedQuery): string => {
    const [owner = '', name = ''] = repo.split('/');
    return `${options.base}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/releases`;
  };
  return {
    latest: (query: FeedQuery) => read(`${releases(query)}/latest`),
    byTag: (query) => read(`${releases(query)}/tags/${encodeURIComponent(query.tag)}`),
  };
};
