/**
 * A fake Hugging Face on a free port: the four endpoint shapes the studio's HF client uses — the list
 * (`GET /api/models?filter=base_model:adapter:<id>`, or `filter=lora&search=<text>` over the repo ids, `Link` paging, no sizes; `filter=gguf` with `author`,
 * `search` and `pipeline_tag` answers the GGUF repos, most downloaded first), one repo (`GET /api/models/<id>?blobs=true`,
 * sizes and LFS sha256), the resolver (`GET /<id>/resolve/<rev>/<path>`, a 307 to `/cdn/…`, `Range`) — plus `RateLimit`
 * headers, a 429 switch and a switch that holds a file's body open, and the avatar answers of accounts (`GET /api/organizations|users/<name>/avatar`, the
 * picture itself under `/avatar-files/`). Repos, accounts and bytes are the test's; nothing here
 * reaches the real network, and a test's `fetch` (`hf.fetch`) rewrites `https://huggingface.co` to this host.
 */
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';

import { admitsGated, answersBearer } from './fake-hf-auth.ts';
import { idsHolding, imageIds } from './fake-hf-search.ts';

import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** One repo of the fake: its card fields and its files (path → bytes). */
export interface FakeRepo {
  readonly id: string;
  /** The commit; derived from the id when absent. */
  readonly sha?: string;
  readonly pipelineTag?: string;
  readonly tags?: readonly string[];
  /** Gated: the resolver (a file or a header read) answers 401 without the fake's `token` as a bearer. The repo call and the lists stay open, as Hugging Face's. */
  readonly gated?: boolean | string;
  /** The words of a 403 the resolver gives even a good token (the licence is not accepted for the account), in `X-Error-Message`. */
  readonly denies?: string;
  readonly license?: string;
  readonly instancePrompt?: string;
  /** Widget examples: the prompt and the path of the picture inside the repo. */
  readonly widget?: readonly { text?: string; output?: string }[];
  readonly readme?: string;
  /** A GGUF repo's card facts (`expand[]=gguf`); a repo with the `gguf` tag or this field answers the GGUF list. */
  readonly gguf?: { readonly architecture?: string; readonly contextLength?: number };
  readonly likes?: number;
  readonly downloads?: number;
  /** When the repo was created (ISO); the same early-2026 time for every repo without one. */
  readonly createdAt?: string;
  /** The size a file is LISTED with (`path` → bytes) instead of its bytes' length: a big model without big bytes (a header read still works). */
  readonly sizes?: Readonly<Record<string, number>>;
  /** Every file of the repo: `.safetensors` bytes, pictures. */
  readonly files: Readonly<Record<string, Buffer>>;
}

/** An account of the fake: an organisation or a user, with a picture of their own (PNG bytes) or the generated one. */
export interface FakeOwner {
  readonly kind: 'organization' | 'user';
  /** The picture's bytes; absent answers the generated `/avatars/<hash>.svg` a user without a picture gets. */
  readonly picture?: Buffer;
}

/** What the test sets up: the repos and which base model lists which. */
export interface FakeHfOptions {
  readonly repos: readonly FakeRepo[];
  /** Base model id → the ids of the repos its `base_model:adapter:` list holds, in order. */
  readonly lists: Readonly<Record<string, readonly string[]>>;
  /** Repos per list page (the `Link` paging); 100 like Hugging Face. */
  readonly pageSize?: number;
  /** Accounts by name for `GET /api/organizations|users/<name>/avatar`: the avatar answers of a Hugging Face (404 for the other kind or an unknown name). */
  readonly owners?: Readonly<Record<string, FakeOwner>>;
  /** The token a gated repo's files take as `Authorization: Bearer <token>`. */
  readonly token?: string;
}

/** A running fake and its switches. */
export interface FakeHf {
  readonly baseUrl: string;
  /** `fetch` with `https://huggingface.co` rewritten to this host: the studio's HF client and downloader use it. */
  readonly fetch: typeof fetch;
  /** Every request so far as `METHOD path?query`, in order. */
  readonly seen: string[];
  /** The requests that carried an `Authorization` header, as `METHOD path`, in order: where the token went. */
  readonly authed: string[];
  /**
   * The token the fake takes (the options' `token` at start): `/api/whoami-v2` accepts it alone, a gated repo's files take it, and any other
   * bearer is answered 401 on every `/api/` call and file, as Hugging Face answers a token it does not know. Set it to revoke a stored one.
   */
  token: string | undefined;
  /** `GET /api/whoami-v2` answers once this settles (resolved at start): set a held promise to keep a token's check waiting. */
  whoamiHeld: Promise<void>;
  /** Answer every `/api/` call with 429 and `Retry-After` while true. */
  rateLimited: boolean;
  /** Milliseconds `GET /api/models/<id>` waits before answering (a repo call that is still running at shutdown). */
  delayRepoMs: number;
  /** The calls left to report in the `RateLimit` header of `/api/` answers; absent sends none. */
  remaining: number | undefined;
  /** Repo-relative paths (`<id>/<path>`) whose full body is sent half and then held open; Range reads stay normal. */
  readonly hold: Set<string>;
  /** The sha256 of a file's bytes, as the repo call lists it. */
  sha256Of(id: string, path: string): string;
  /** Adds repos to the running fake (an id it has is replaced); the lists and the repo calls know them at once. */
  add(repos: readonly FakeRepo[]): void;
  /** Stops the server; the next connection is refused. */
  stop(): Promise<void>;
}

const sha1Of = (text: string): string => createHash('sha1').update(text).digest('hex');
const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
const commitOf = (repo: FakeRepo): string => repo.sha ?? sha1Of(repo.id);

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.md': 'text/markdown; charset=utf-8',
};

const mimeOf = (path: string): string =>
  MIME[path.slice(path.lastIndexOf('.')).toLowerCase()] ?? 'application/octet-stream';

/** Every file the resolver serves for a repo: its files and its README. */
const filesOf = (repo: FakeRepo): Record<string, Buffer> =>
  repo.readme === undefined ? repo.files : { ...repo.files, 'README.md': Buffer.from(repo.readme) };

/** A sibling entry; `blobs` adds the size and, for weights, the LFS hash. */
const siblingOf = (
  path: string,
  bytes: Buffer,
  blobs: boolean,
  listedSize: number | undefined,
): Record<string, unknown> => {
  if (!blobs) {
    return { rfilename: path };
  }
  const size = listedSize ?? bytes.length;
  const lfs = /\.(?:safetensors|gguf)$/.test(path) ? { lfs: { sha256: sha256(bytes), size } } : {};
  return { rfilename: path, size, ...lfs };
};

/** The card's `widget` examples; a picture is a `resolve/main/` URL, as Hugging Face writes it. */
const widgetOf = (repo: FakeRepo): Record<string, unknown>[] =>
  (repo.widget ?? []).map((item) => ({
    ...(item.text === undefined ? {} : { text: item.text }),
    ...(item.output === undefined
      ? {}
      : { output: { url: `https://huggingface.co/${repo.id}/resolve/main/${item.output}` } }),
  }));

/** The `gguf` expand of a GGUF repo's card (`architecture`, `context_length`); nothing for any other repo. */
const ggufOf = (repo: FakeRepo): { gguf?: Record<string, unknown> } =>
  repo.gguf === undefined
    ? {}
    : {
        gguf: {
          ...(repo.gguf.architecture === undefined ? {} : { architecture: repo.gguf.architecture }),
          ...(repo.gguf.contextLength === undefined
            ? {}
            : { context_length: repo.gguf.contextLength }),
        },
      };

/** The object `GET /api/models` and `/api/models/<id>` answer with; `blobs` adds sizes and the LFS hash. */
const apiRepo = (repo: FakeRepo, blobs: boolean): Record<string, unknown> => ({
  id: repo.id,
  author: repo.id.split('/')[0],
  likes: repo.likes ?? 1,
  downloads: repo.downloads ?? 1,
  createdAt: repo.createdAt ?? '2026-01-02T03:04:05.000Z',
  lastModified: '2026-02-03T04:05:06.000Z',
  tags: repo.tags ?? ['lora'],
  gated: repo.gated ?? false,
  ...(repo.pipelineTag === undefined ? {} : { pipeline_tag: repo.pipelineTag }),
  sha: commitOf(repo),
  cardData: {
    ...(repo.license === undefined ? {} : { license: repo.license }),
    ...(repo.instancePrompt === undefined ? {} : { instance_prompt: repo.instancePrompt }),
    widget: widgetOf(repo),
  },
  siblings: Object.entries(filesOf(repo)).map(([path, bytes]) =>
    siblingOf(path, bytes, blobs, repo.sizes?.[path]),
  ),
  ...ggufOf(repo),
});

/** Answers `status` with a JSON body (the fake Civitai answers with it too). */
export const sendJson = (
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void => {
  response.writeHead(status, { 'content-type': 'application/json', ...headers });
  response.end(JSON.stringify(body));
};

/** Binds `server` to a free port on 127.0.0.1 and answers its address (the fake Hugging Face and the fake Civitai both start this way). */
export const listenLocal = async (server: Server): Promise<string> => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
};

/** Stops `server` and its connections; the next connection is refused. A server already stopped is left as it is. */
export const closeLocal = async (server: Server): Promise<void> => {
  if (server.listening) {
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
  }
};

/**
 * A `fetch` that rewrites the addresses `from` matches to the fake host (`host()`, read at each call: it is known once the server listens) and refuses
 * every other address (a CDN host, another site), so a test never reaches the real network by a stray URL. `name` is the host's name in the refusal.
 */
export const rewritingFetch =
  (host: () => string, from: RegExp, name: string): typeof fetch =>
  (input, init) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const target = href.replace(from, host());
    return new URL(target).origin === new URL(host()).origin
      ? fetch(target, init)
      : Promise.reject(new TypeError(`The fake ${name} does not serve ${href}`));
  };

/** Parses `bytes=a-b` / `bytes=a-`; `end` is absent for an open range. */
export const rangeOf = (
  header: string | undefined,
): { start: number; end?: number } | undefined => {
  const match = /^bytes=(\d+)-(\d*)$/.exec(header ?? '');
  if (match === null) {
    return undefined;
  }
  return { start: Number(match[1]), ...(match[2] === '' ? {} : { end: Number(match[2]) }) };
};

/** The filler a held body sends at a time. */
const FILLER_BYTES = 100;

/**
 * Sends half of the body, then pieces of filler, never the end, until the client leaves: the filler stops one byte short of the
 * announced length, so a body smaller than a few pieces is held open too, not completed by its own filler.
 */
const holdOpen = (response: ServerResponse, bytes: Buffer): void => {
  response.writeHead(200, { 'content-type': mimeOf(''), 'content-length': bytes.length });
  let sent = Math.floor(bytes.length / 2);
  response.write(bytes.subarray(0, sent));
  const timer = setInterval(() => {
    const piece = Math.min(FILLER_BYTES, bytes.length - 1 - sent);
    if (piece > 0) {
      sent += piece;
      response.write(Buffer.alloc(piece));
    }
  }, 20);
  response.on('close', () => {
    clearInterval(timer);
  });
};

/** What the resolver handed out under a `/cdn/<token>/…` path. */
export interface CdnEntry {
  readonly bytes: Buffer;
  readonly path: string;
}

/** The fake as a server object: the switches are fields, the endpoints are methods. */
class FakeHfServer implements FakeHf {
  baseUrl = '';
  rateLimited = false;
  remaining: number | undefined = undefined;
  delayRepoMs = 0;
  readonly hold = new Set<string>();
  readonly seen: string[] = [];
  readonly authed: string[] = [];
  token: string | undefined;
  whoamiHeld = Promise.resolve();

  private readonly byId: Map<string, FakeRepo>;
  private readonly cdn = new Map<string, CdnEntry>();
  private readonly server: Server;
  private counter = 0;

  private readonly options: FakeHfOptions;

  constructor(options: FakeHfOptions) {
    this.options = options;
    this.token = options.token;
    this.byId = new Map(options.repos.map((repo) => [repo.id, repo]));
    this.server = createServer((request, response) => {
      this.handle(request, response);
    });
  }

  /** Binds a free port on 127.0.0.1. */
  async listen(): Promise<this> {
    this.baseUrl = await listenLocal(this.server);
    return this;
  }

  /**
   * `fetch` for the client under test: `https://huggingface.co` is rewritten to the fake host. Any other address
   * (a CDN host, another site) is refused, so a test never reaches the real network by a stray URL.
   */
  readonly fetch: typeof fetch = rewritingFetch(
    () => this.baseUrl,
    /^https:\/\/huggingface\.co(?=[/?#]|$)/,
    'Hugging Face',
  );

  sha256Of(id: string, path: string): string {
    return sha256(this.byId.get(id)?.files[path] ?? Buffer.alloc(0));
  }

  add(repos: readonly FakeRepo[]): void {
    for (const repo of repos) {
      this.byId.set(repo.id, repo);
    }
  }

  async stop(): Promise<void> {
    await closeLocal(this.server);
  }

  private apiHeaders(): Record<string, string> {
    return this.remaining === undefined
      ? {}
      : { ratelimit: `"api";r=${String(this.remaining)};t=300` };
  }

  private handle(request: IncomingMessage, response: ServerResponse): void {
    const url = new URL(request.url ?? '/', 'http://fake');
    this.seen.push(`${request.method ?? 'GET'} ${url.pathname}${url.search}`);
    if (request.headers.authorization !== undefined) {
      this.authed.push(`${request.method ?? 'GET'} ${url.pathname}`);
    }
    if (url.pathname === '/api/whoami-v2') {
      void this.whoamiHeld.then(() => answersBearer(this.token, url, request, response));
      return;
    }
    if (answersBearer(this.token, url, request, response)) {
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      this.api(url, response);
    } else if (url.pathname.startsWith('/cdn/')) {
      this.cdnFile(url, request, response);
    } else if (url.pathname.startsWith('/avatar-files/')) {
      this.avatarFile(url, response);
    } else {
      this.resolve(url, request, response);
    }
  }

  private api(url: URL, response: ServerResponse): void {
    if (this.rateLimited) {
      sendJson(response, 429, { error: 'Too many requests' }, { 'retry-after': '120' });
    } else if (url.pathname === '/api/models') {
      this.list(url, response);
    } else if (
      url.pathname.startsWith('/api/organizations/') ||
      url.pathname.startsWith('/api/users/')
    ) {
      this.avatar(url, response);
    } else {
      this.repo(url.pathname.slice('/api/models/'.length), response);
    }
  }

  /**
   * The ids a GGUF list call (`filter=gguf`) names: repos carrying the `gguf` tag (or `gguf` facts) whose
   * pipeline tag is the call's (a repo without one counts as `text-generation`), of the call's `author` and holding its
   * `search` text, most downloaded first.
   */
  private ggufIds(url: URL): string[] {
    const author = url.searchParams.get('author');
    const search = url.searchParams.get('search')?.toLowerCase();
    const tag = url.searchParams.get('pipeline_tag');
    return [...this.byId.values()]
      .filter((repo) => repo.gguf !== undefined || repo.tags?.includes('gguf') === true)
      .filter((repo) => (repo.pipelineTag ?? 'text-generation') === tag)
      .filter((repo) => author === null || repo.id.split('/')[0] === author)
      .filter((repo) => search === undefined || repo.id.toLowerCase().includes(search))
      .sort((a, b) => (b.downloads ?? 1) - (a.downloads ?? 1))
      .map((repo) => repo.id);
  }

  /** `GET /api/organizations|users/<name>/avatar`: `{ avatarUrl }` for an account of that kind, else 404. */
  private avatar(url: URL, response: ServerResponse): void {
    const [, , segment = '', name = ''] = url.pathname.split('/');
    const owner = this.options.owners?.[name];
    const kind = segment === 'organizations' ? 'organization' : 'user';
    if (owner?.kind !== kind) {
      sendJson(response, 404, { error: 'Not found' }, this.apiHeaders());
    } else {
      const avatarUrl =
        owner.picture === undefined
          ? `https://huggingface.co/avatars/${sha1Of(name)}.svg`
          : `https://huggingface.co/avatar-files/${name}.png`;
      sendJson(response, 200, { avatarUrl }, this.apiHeaders());
    }
  }

  /** `GET /avatar-files/<name>.png`: an account's own picture. */
  private avatarFile(url: URL, response: ServerResponse): void {
    const picture =
      this.options.owners?.[url.pathname.slice('/avatar-files/'.length, -'.png'.length)]?.picture;
    if (picture === undefined) {
      response.writeHead(404).end();
    } else {
      sendBytes(response, { bytes: picture, path: 'avatar.png' }, undefined);
    }
  }

  private list(url: URL, response: ServerResponse): void {
    const pageSize = this.options.pageSize ?? 100;
    const filters = url.searchParams.getAll('filter');
    const filter = filters.find((one) => one.startsWith('base_model:adapter:'));
    const search = url.searchParams
      .get('search')
      ?.toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const images = imageIds(this.byId.values(), filters, url.searchParams.get('search'));
    const ids = filters.includes('gguf')
      ? this.ggufIds(url)
      : (images ??
        (filter === undefined && search !== undefined
          ? idsHolding(this.byId.keys(), search)
          : (this.options.lists[filter?.slice('base_model:adapter:'.length) ?? ''] ?? [])));
    const page = Number(url.searchParams.get('page') ?? 0);
    const items = ids.slice(page * pageSize, (page + 1) * pageSize).flatMap((id) => {
      const repo = this.byId.get(id);
      return repo === undefined ? [] : [apiRepo(repo, false)];
    });
    const next = new URL(url);
    next.searchParams.set('page', String(page + 1));
    const more = (page + 1) * pageSize < ids.length;
    sendJson(response, 200, items, {
      ...this.apiHeaders(),
      ...(more ? { link: `<${next.pathname}${next.search}>; rel="next"` } : {}),
    });
  }

  private repo(id: string, response: ServerResponse): void {
    const repo = this.byId.get(id);
    const answer = (): void => {
      if (repo === undefined) {
        sendJson(response, 404, { error: 'Repo not found' }, this.apiHeaders());
      } else {
        sendJson(response, 200, apiRepo(repo, true), this.apiHeaders());
      }
    };
    const timer = setTimeout(answer, this.delayRepoMs);
    timer.unref();
    response.on('close', () => {
      clearTimeout(timer);
    });
  }

  /** `GET /<id>/resolve/<rev>/<path>`: a 307 to `/cdn/…`, as the real resolver sends LFS files to its CDN. */
  private resolve(url: URL, request: IncomingMessage, response: ServerResponse): void {
    const match = /^\/([^/]+\/[^/]+)\/resolve\/([^/]+)\/(.+)$/.exec(url.pathname);
    const repo = match === null ? undefined : this.byId.get(match[1] ?? '');
    const path = decodeURIComponent(match?.[3] ?? '');
    const bytes = repo === undefined ? undefined : filesOf(repo)[path];
    if (repo === undefined || bytes === undefined) {
      response.writeHead(404).end();
      return;
    }
    if (
      repo.gated !== undefined &&
      repo.gated !== false &&
      !admitsGated(this.token, repo, request, response)
    ) {
      return;
    }
    this.counter += 1;
    const token = String(this.counter);
    this.cdn.set(token, { bytes, path });
    response.writeHead(307, { location: `/cdn/${token}/${repo.id}/${path}` }).end();
  }

  private cdnFile(url: URL, request: IncomingMessage, response: ServerResponse): void {
    const [, , token = '', owner = '', name = '', ...rest] = url.pathname.split('/');
    const entry = this.cdn.get(token);
    if (entry === undefined) {
      response.writeHead(404).end();
      return;
    }
    const range = rangeOf(request.headers.range);
    if (range?.end === undefined && this.hold.has(`${owner}/${name}/${rest.join('/')}`)) {
      holdOpen(response, entry.bytes);
    } else {
      sendBytes(response, entry, range);
    }
  }
}

/** Answers a whole file (200) or a byte range of it (206, or 416 past the end). */
export const sendBytes = (
  response: ServerResponse,
  { bytes, path }: CdnEntry,
  range: { start: number; end?: number } | undefined,
): void => {
  const type = { 'content-type': mimeOf(path) };
  if (range === undefined) {
    response.writeHead(200, { ...type, 'content-length': bytes.length });
    response.end(bytes);
  } else if (range.start >= bytes.length) {
    response.writeHead(416, { 'content-range': `bytes */${String(bytes.length)}` }).end();
  } else {
    const end = Math.min(range.end ?? bytes.length - 1, bytes.length - 1);
    response.writeHead(206, {
      ...type,
      'content-length': end - range.start + 1,
      'content-range': `bytes ${String(range.start)}-${String(end)}/${String(bytes.length)}`,
    });
    response.end(bytes.subarray(range.start, end + 1));
  }
};

/** Starts the fake; `options` are the repos and lists. */
export const startFakeHf = (options: FakeHfOptions): Promise<FakeHf> =>
  new FakeHfServer(options).listen();
