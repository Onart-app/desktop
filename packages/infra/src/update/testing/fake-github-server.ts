import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

import type { ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A release the fake serves: the tag, its notes and the files it carries (names only; each is served at the address the release names). */
export interface FakeGithubRelease {
  readonly tag: string;
  readonly notes?: string;
  readonly prerelease?: boolean;
  readonly assets: readonly string[];
  /** The bytes each asset serves, by its name (the size the release states is theirs); an asset without bytes answers `404`. */
  readonly files?: Readonly<Record<string, string | Uint8Array>> | undefined;
  /** The digest an asset states instead of its bytes' own: a hex SHA-256, or `null` for an asset GitHub states none for. */
  readonly digests?: Readonly<Record<string, string | null>> | undefined;
}

/** One request the fake saw: what a test asserts the studio sent (and never sent). */
export interface FakeGithubRequest {
  readonly method: string;
  /** The path and query as sent. */
  readonly url: string;
  /** Every header, lower-cased by Node. */
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

/** What `startFakeGithub` takes. */
export interface FakeGithubOptions {
  /** The repository the fake serves, `owner/name`; any other is `404`. */
  readonly repo: string;
  /** The release `releases/latest` answers; absent, the repository has none (`404`). */
  readonly release?: FakeGithubRelease | undefined;
  /** Older releases, answered by their tag (`releases/tags/<tag>`) and serving their files. */
  readonly earlier?: readonly FakeGithubRelease[] | undefined;
  /** A repository that moved: every request is answered `301` with this address as its `Location`. */
  readonly movedTo?: string | undefined;
  /** A limit of the anonymous reader: every request is answered with this status (`403`, `429`) and no body of a release. */
  readonly limitedWith?: number | undefined;
}

/** A running fake of GitHub's releases API. */
export interface FakeGithub {
  /** `http://127.0.0.1:<port>`: the API's address for the feed under test. */
  readonly baseUrl: string;
  /** Every request, in order. */
  readonly requests: FakeGithubRequest[];
  /** The names of the assets whose body stays open after its first half, until the client stops reading (a download in flight). */
  readonly hold: Set<string>;
  /** Serves another release from now on (`undefined`: none). */
  setRelease(release: FakeGithubRelease | undefined): void;
  /** From now on the server drops each connection without an answer (the PC is offline) or answers again. */
  setOffline(offline: boolean): void;
  close(): Promise<void>;
}

const NOT_FOUND = [404, { message: 'Not Found' }] as const;

/** The status and body GitHub gives: `404` for a repository with no release, else the release. */
const answerOf = (
  release: FakeGithubRelease | undefined,
  host: string,
): readonly [number, unknown] => {
  if (release === undefined) {
    return NOT_FOUND;
  }
  return [
    200,
    {
      tag_name: release.tag,
      draft: false,
      prerelease: release.prerelease ?? false,
      body: release.notes ?? '',
      published_at: '2026-12-01T10:00:00Z',
      assets: release.assets.map((name, index) => {
        const bytes = release.files?.[name];
        const stated = release.digests?.[name];
        return {
          name,
          url: `http://${host}/assets/${encodeURIComponent(release.tag)}/${String(index)}`,
          size: Buffer.byteLength(bytes ?? '') || 1000 + index,
          // GitHub states the SHA-256 of every asset it holds
          ...(stated === null || (bytes === undefined && stated === undefined)
            ? {}
            : {
                digest: `sha256:${
                  stated ??
                  createHash('sha256')
                    .update(bytes ?? '')
                    .digest('hex')
                }`,
              }),
        };
      }),
    },
  ];
};

/**
 * Answers a request for an asset (`/assets/<tag>/<n>`) with the bytes its release gives it, or `404` when it has none; false when the
 * request is no asset's. An asset whose name is in `hold` sends the first half of its bytes and never the end, until the client leaves.
 */
const serveAsset = (
  releases: readonly FakeGithubRelease[],
  hold: ReadonlySet<string>,
  url: string,
  response: ServerResponse,
): boolean => {
  const asset = /^\/assets\/([^/]+)\/(\d+)$/.exec(url);
  if (asset === null) {
    return false;
  }
  const release = releases.find((one) => one.tag === decodeURIComponent(asset[1] ?? ''));
  const name = release?.assets[Number(asset[2])] ?? '';
  const bytes = release?.files?.[name];
  if (bytes !== undefined && hold.has(name)) {
    const body = Buffer.from(bytes);
    response.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-length': body.length,
    });
    response.write(body.subarray(0, Math.floor(body.length / 2)));
    return true;
  }
  response.writeHead(bytes === undefined ? 404 : 200, {
    'content-type': 'application/octet-stream',
  });
  response.end(bytes);
  return true;
};

/** The release a request for the repository's releases asks for: the latest one, or the one of a tag; none for any other path. */
const servedAt = (
  repo: string,
  releases: readonly FakeGithubRelease[],
  latest: FakeGithubRelease | undefined,
  url: string,
): FakeGithubRelease | undefined => {
  const base = `/repos/${repo}/releases/`;
  if (url === `${base}latest`) {
    return latest;
  }
  return url.startsWith(`${base}tags/`)
    ? releases.find((one) => one.tag === decodeURIComponent(url.slice(`${base}tags/`.length)))
    : undefined;
};

/** Starts the fake on a port the OS picks, on the loopback only. */
export const startFakeGithub = async (options: FakeGithubOptions): Promise<FakeGithub> => {
  const requests: FakeGithubRequest[] = [];
  let release = options.release;
  let offline = false;
  const hold = new Set<string>();
  const server = createServer((request, response) => {
    requests.push({
      method: request.method ?? 'GET',
      url: request.url ?? '',
      headers: { ...request.headers },
    });
    if (offline) {
      request.socket.destroy();
      return;
    }
    if (options.movedTo !== undefined) {
      response.writeHead(301, { location: options.movedTo });
      response.end();
      return;
    }
    if (options.limitedWith !== undefined) {
      response.writeHead(options.limitedWith, {
        'content-type': 'application/json',
        'x-ratelimit-remaining': '0',
      });
      response.end(JSON.stringify({ message: 'API rate limit exceeded' }));
      return;
    }
    const releases = [...(release === undefined ? [] : [release]), ...(options.earlier ?? [])];
    if (serveAsset(releases, hold, request.url ?? '', response)) {
      return;
    }
    const [status, body] = answerOf(
      servedAt(options.repo, releases, release, request.url ?? ''),
      request.headers.host ?? '',
    );
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${String(port)}`,
    requests,
    hold,
    setRelease: (next) => {
      release = next;
    },
    setOffline: (next) => {
      offline = next;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
};
