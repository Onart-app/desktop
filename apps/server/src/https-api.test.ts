import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import { join } from 'node:path';
import { connect } from 'node:tls';

import { CLIENT_HEADER } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { DEVICE_ADDRESS, useNetworkRig, wifi } from './testing/network-kit.ts';

const rig = useNetworkRig();

/** What an https request to the studio's door answered, or the code of the error that stopped it. */
const secureAsk = (
  port: number,
  ca: string | undefined,
  init: { path: string; method?: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; text: string } | { code: string }> =>
  new Promise((resolve) => {
    const call = request(
      {
        host: DEVICE_ADDRESS,
        port,
        path: init.path,
        method: init.method ?? 'GET',
        ca,
        agent: false,
        headers: {
          [CLIENT_HEADER]: 'device-test',
          host: `${DEVICE_ADDRESS}:${String(port)}`,
          ...init.headers,
        },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          text += chunk;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, text });
        });
      },
    );
    call.on('error', (error: NodeJS.ErrnoException) => {
      resolve({ code: error.code ?? error.message });
    });
    call.end(init.body);
  });

/** The addresses and names the leaf at `port` carries, as a client that trusts `ca` sees them. */
const leafNames = (port: number, ca: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const socket = connect({ host: DEVICE_ADDRESS, port, ca }, () => {
      const alt = socket.getPeerCertificate().subjectaltname ?? '';
      socket.destroy();
      resolve(alt);
    });
    socket.on('error', reject);
  });

describe('https for other devices', () => {
  it('serves a leaf the root signs while access is on, refuses without the root, and shuts the port with access', async () => {
    rig.writeConfig({ network: { lan: true } });
    const interfaces = { current: wifi(DEVICE_ADDRESS) };
    const { local } = await rig.start(interfaces, { lanHost: DEVICE_ADDRESS, httpsPort: 0 });
    const status = await local.https.status();
    expect(status.on).toBe(true);
    const httpsPort = status.port ?? 0;
    expect(status.urls).toContain(`https://${DEVICE_ADDRESS}:${String(httpsPort)}/check`);

    // the root is a public file the https door gives out; a TLS client that has it trusts the leaf
    const root = readFileSync(join(rig.dataDir(), 'tls', 'root.crt'), 'utf8');
    expect(await secureAsk(httpsPort, root, { path: '/ca.crt' })).toMatchObject({
      status: 200,
      text: root,
    });
    expect(new X509Certificate(root).fingerprint256).toBe(
      (await local.https.status()).root?.fingerprint,
    );
    expect(await secureAsk(httpsPort, root, { path: '/health' })).toMatchObject({ status: 200 });
    expect(await secureAsk(httpsPort, undefined, { path: '/health' })).toMatchObject({
      code: expect.stringMatching(/CERT|VERIFY/) as unknown,
    });
    expect(await leafNames(httpsPort, root)).toContain('DNS:onart.local');

    // an address that is new gets a new leaf the next time the door opens, under the same root
    interfaces.current = wifi(DEVICE_ADDRESS, '127.0.0.3');
    await local.settings.set({ network: { lan: false } });
    await waitFor(async () => !(await local.https.status()).on, 'https to close with access');
    expect(await secureAsk(httpsPort, root, { path: '/health' })).toMatchObject({
      code: 'ECONNREFUSED',
    });
    await local.settings.set({ network: { lan: true } });
    await waitFor(async () => (await local.https.status()).on, 'https to open again');
    const again = (await local.https.status()).port ?? 0;
    expect(await leafNames(again, root)).toContain('IP Address:127.0.0.3');
    expect((await local.https.status()).root?.fingerprint).toBe(
      new X509Certificate(root).fingerprint256,
    );
  });

  it('names an address the PC gained while access stays on from the next connection', async () => {
    rig.writeConfig({ network: { lan: true } });
    const interfaces = { current: wifi(DEVICE_ADDRESS) };
    const { local } = await rig.start(interfaces, { lanHost: DEVICE_ADDRESS, httpsPort: 0 });
    const httpsPort = (await local.https.status()).port ?? 0;
    const root = (await local.https.status()).root;
    expect(root).not.toBeNull();
    const ca = readFileSync(join(rig.dataDir(), 'tls', 'root.crt'), 'utf8');
    expect(await leafNames(httpsPort, ca)).not.toContain('127.0.0.3');

    interfaces.current = wifi(DEVICE_ADDRESS, '127.0.0.3');
    await waitFor(
      async () => (await leafNames(httpsPort, ca)).includes('IP Address:127.0.0.3'),
      'the leaf to name the new address',
    );
    expect((await local.https.status()).port).toBe(httpsPort);
  });

  it('has no https port and no root while access is off, and shows no key in any answer', async () => {
    const { local } = await rig.start(
      { current: wifi(DEVICE_ADDRESS) },
      {
        lanHost: DEVICE_ADDRESS,
        httpsPort: 0,
      },
    );
    expect(await local.https.status()).toMatchObject({
      on: false,
      port: null,
      root: null,
      urls: [],
    });

    await local.settings.set({ network: { lan: true } });
    await waitFor(async () => (await local.https.status()).on, 'https to open');
    const httpsPort = (await local.https.status()).port ?? 0;
    const ca = readFileSync(join(rig.dataDir(), 'tls', 'root.crt'), 'utf8');
    const keyFile = readFileSync(join(rig.dataDir(), 'tls', 'root.key'), 'utf8');
    const keyBody = keyFile.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
    const answers = [
      JSON.stringify(await local.https.status()),
      JSON.stringify(await local.settings.get()),
      JSON.stringify(await secureAsk(httpsPort, ca, { path: '/ca.crt' })),
      JSON.stringify(await secureAsk(httpsPort, ca, { path: '/check' })),
    ];
    expect(keyBody.length).toBeGreaterThan(50);
    for (const answer of answers) {
      expect(answer).not.toContain('PRIVATE KEY');
      expect(answer.replace(/\s+/g, '')).not.toContain(keyBody);
    }
  });

  it('keeps the numbers a device posts on /check and lists them, with whether the Secure cookie came back', async () => {
    rig.writeConfig({ network: { lan: true } });
    const { local } = await rig.start(
      { current: wifi(DEVICE_ADDRESS) },
      {
        lanHost: DEVICE_ADDRESS,
        httpsPort: 0,
      },
    );
    const httpsPort = (await local.https.status()).port ?? 0;
    const root = readFileSync(join(rig.dataDir(), 'tls', 'root.crt'), 'utf8');
    const report = {
      protocol: 'https:',
      host: DEVICE_ADDRESS,
      isSecureContext: true,
      clipboardWrite: 'ok',
      clipboardRead: 'refused',
      serviceWorker: 'ok',
      installPrompt: false,
      cookieStored: true,
      userAgent: 'a phone',
      sawWarning: false,
    };
    const post = (body: object, cookie?: string) =>
      secureAsk(httpsPort, root, {
        path: '/check',
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(cookie === undefined ? {} : { cookie }),
        },
        body: JSON.stringify(body),
      });

    expect(await post({ ...report, isSecureContext: 'yes' })).toMatchObject({ status: 400 });
    expect(await post(report, 'onart_check=1')).toMatchObject({ status: 200 });
    expect(await post(report)).toMatchObject({ status: 200 });

    const { checks } = await local.https.status();
    expect(checks).toHaveLength(2);
    expect(checks[0]).toMatchObject({
      ...report,
      from: expect.any(String) as unknown,
      cookieSentBack: false,
    });
    expect(checks[1]).toMatchObject({ cookieSentBack: true });
  });
});
