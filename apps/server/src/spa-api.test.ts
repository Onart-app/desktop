import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { SPA_CLIENT_COOKIE, SPA_CSP } from './http/spa.ts';
import { createApp } from './create-app.ts';
import { ownIpv4Addresses } from './network-addresses.ts';
import { noGpu } from './testing/no-gpu.ts';
import { phoneFetch } from './testing/phone-client.ts';

import type { RunningStudio, StudioApp } from './create-app.ts';

let dataDir: string;
let webDist: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-spa-'));
  webDist = join(dataDir, 'web-dist');
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** A build the way `vite build` lays it out: `index.html` and hashed files under `assets/`. */
const writeBuild = (): void => {
  mkdirSync(join(webDist, 'assets'), { recursive: true });
  writeFileSync(join(webDist, 'index.html'), '<!doctype html><title>Onart SPA</title></html>');
  writeFileSync(join(webDist, 'build.json'), JSON.stringify({ stamp: 'spa' }));
  writeFileSync(join(webDist, 'assets', 'index-abc123.js'), 'console.log(1)');
  writeFileSync(join(webDist, 'assets', 'index-abc123.css'), 'body{}');
  writeFileSync(join(dataDir, 'secret.txt'), 'outside dist');
};

/** The web package's `public/` folder: what `vite build` copies to the root of the build. */
const PUBLIC = fileURLToPath(new URL('../../web/public', import.meta.url));

/** The web package's root: its source `index.html` is the page the build turns into `dist/index.html`. */
const WEB_ROOT = fileURLToPath(new URL('../../web', import.meta.url));

const startStudio = async (): Promise<RunningStudio> => {
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu, webDist });
  apps.push(app);
  return app.start();
};

/** A raw request: `fetch` would normalise `..` away, and the Host header needs to be ours. */
const raw = (
  port: number,
  path: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: Record<string, unknown>; body: string }> =>
  new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (body += chunk));
      res.on('end', () => {
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
      });
    });
    req.on('error', reject);
    req.end();
  });

describe('the SPA under /app/', () => {
  it('serves the build: index.html revalidated, hashed assets immutable, the manifest and icons, client routes, the redirects, the Host guard, and nothing outside the build', async () => {
    writeBuild();
    cpSync(PUBLIC, webDist, { recursive: true });
    const studio = await startStudio();

    const page = await raw(studio.port, '/app/');
    expect(page.status).toBe(200);
    expect(page.body).toContain('Onart SPA');
    expect(page.headers['content-type']).toBe('text/html; charset=utf-8');
    // the mark the page's `<img>` loads carry where the browser sends no fetch metadata (the phone over plain http)
    expect(String(page.headers['set-cookie'])).toContain(`${SPA_CLIENT_COOKIE}=web;`);
    expect(page.headers['cache-control']).toBe('no-cache');

    const js = await raw(studio.port, '/app/assets/index-abc123.js');
    const css = await raw(studio.port, '/app/assets/index-abc123.css');
    expect(js.body).toBe('console.log(1)');
    expect(js.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(js.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(css.headers['content-type']).toBe('text/css; charset=utf-8');

    const manifest = await raw(studio.port, '/app/manifest.webmanifest');
    expect(manifest.headers['content-type']).toBe('application/manifest+json; charset=utf-8');
    expect(manifest.headers['cache-control']).toBe('no-cache');
    expect(JSON.parse(manifest.body)).toMatchObject({
      name: 'Onart',
      scope: './',
      start_url: './',
    });
    for (const [path, type] of [
      ['/app/icons/icon-192.png', 'image/png'],
      ['/app/icons/favicon.svg', 'image/svg+xml'],
    ] as const) {
      const icon = await raw(studio.port, path);
      expect([icon.status, icon.headers['content-type'], icon.headers['cache-control']]).toEqual([
        200,
        type,
        'no-cache',
      ]);
    }

    const route = await raw(studio.port, '/app/projects/prj_0000000001');
    const missing = await raw(studio.port, '/app/assets/gone.js');
    expect(route.status).toBe(200);
    expect(route.body).toContain('Onart SPA');
    expect([missing.status, missing.body]).toEqual([404, expect.stringContaining('NOT_FOUND')]);
    for (const path of [
      '/app/../secret.txt',
      '/app/assets/../../secret.txt',
      '/app/%2e%2e/secret.txt',
    ]) {
      expect((await raw(studio.port, path)).body, path).not.toContain('outside dist');
    }

    // `/app` and `/` lead to the page; a foreign Host is refused on both
    const bare = await raw(studio.port, '/app');
    const home = await raw(studio.port, '/');
    expect([bare.status, bare.headers.location]).toEqual([302, '/app/']);
    expect([home.status, home.headers.location]).toEqual([302, '/app/']);
    expect((await raw(studio.port, '/app/', { host: 'evil.example' })).status).toBe(400);
    expect((await raw(studio.port, '/', { host: 'evil.example' })).status).toBe(400);
    const followed = await fetch(`${studio.url}/`);
    expect(followed.url).toBe(`${studio.url}/app/`);
    expect(await followed.text()).toContain('Onart SPA');
  });
});

describe('the SPA content security policy', () => {
  it('is sent with the page, a client route and the how-to-build page, not with its files', async () => {
    const down = await startStudio();
    const notBuilt = await raw(down.port, '/app/');
    expect(notBuilt.status).toBe(503);
    expect(notBuilt.body).toContain('The SPA is not built');
    expect(notBuilt.body).toContain('pnpm --filter @onart/web build');
    expect(notBuilt.headers['content-security-policy']).toBe(SPA_CSP);
    expect(notBuilt.body).not.toContain('style=');

    writeBuild();
    const studio = await startStudio();
    const page = await raw(studio.port, '/app/');
    const route = await raw(studio.port, '/app/projects/prj_0000000001');
    const js = await raw(studio.port, '/app/assets/index-abc123.js');
    const css = await raw(studio.port, '/app/assets/index-abc123.css');

    expect(page.headers['content-security-policy']).toBe(SPA_CSP);
    expect(route.headers['content-security-policy']).toBe(SPA_CSP);
    expect(js.headers['content-security-policy']).toBeUndefined();
    expect(css.headers['content-security-policy']).toBeUndefined();
  });

  it("is sent to a phone: under the PC's own LAN address and under an allowed tailnet name", async () => {
    writeBuild();
    const tailnetName = 'pc.tail1234.ts.net';
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ allowedHosts: [tailnetName] }));
    const studio = await startStudio();
    const phoneGet = async (host: string): Promise<Response> =>
      phoneFetch(studio.port, host)(new Request(`http://${host}/app/`));

    const tailnet = await phoneGet(tailnetName);
    expect(tailnet.status).toBe(200);
    expect(tailnet.headers.get('content-security-policy')).toBe(SPA_CSP);

    // The LAN address is the PC's own, so a machine with no network has none to try.
    for (const address of ownIpv4Addresses()) {
      const lan = await phoneGet(`${address}:${String(studio.port)}`);
      expect(lan.status).toBe(200);
      expect(lan.headers.get('content-security-policy')).toBe(SPA_CSP);
    }
  });

  it("holds for the web package's page: scripts only from files (the theme's head script, then the module), no inline script or style", () => {
    const html = readFileSync(join(WEB_ROOT, 'index.html'), 'utf8');

    expect(html.match(/<script\b[^>]*>/g)).toEqual([
      '<script src="/look-boot.js">',
      '<script type="module" src="/src/app/main.ts">',
    ]);
    expect(html).not.toMatch(/<style\b|\sstyle=|\son[a-z]+=|javascript:/i);
    // the policy lets in no inline code and no remote origin
    expect(SPA_CSP).not.toMatch(/unsafe-|https?:|\*/);
  });
});
