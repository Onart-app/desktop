import { describe, expect, it } from 'vitest';

import { certState, measureTrust, needsMeasure, noticeShown } from './cert-view.ts';

import type { WorkerContainer } from './cert-view.ts';

describe('certState', () => {
  const phone = { hostname: '192.168.1.20', protocol: 'https:' };

  it('is the PC on any of its own names, whatever was measured', () => {
    for (const hostname of ['localhost', '127.0.0.1', '[::1]']) {
      expect(certState({ hostname, protocol: 'http:', trust: 'untrusted' })).toBe('pc');
    }
  });

  it('is plain on another device over http: no root is in play', () => {
    expect(certState({ hostname: '192.168.1.20', protocol: 'http:', trust: null })).toBe('plain');
  });

  it('waits for the measure on another device over https, then follows it', () => {
    expect(certState({ ...phone, trust: null })).toBe('pending');
    expect(certState({ ...phone, trust: 'untrusted' })).toBe('untrusted');
    expect(certState({ ...phone, trust: 'trusted' })).toBe('trusted');
    expect(certState({ ...phone, trust: 'unknown' })).toBe('unknown');
  });

  it('shows the notice while untrusted or unknown, never on the PC, while pending or once trusted', () => {
    expect(noticeShown('untrusted')).toBe(true);
    expect(noticeShown('unknown')).toBe(true);
    for (const state of ['pc', 'plain', 'pending', 'trusted'] as const) {
      expect(noticeShown(state)).toBe(false);
    }
  });

  it('measures again only where the root is not yet known to be trusted', () => {
    expect(needsMeasure('pending')).toBe(true);
    expect(needsMeasure('untrusted')).toBe(true);
    expect(needsMeasure('trusted')).toBe(false);
    expect(needsMeasure('pc')).toBe(false);
  });
});

describe('measureTrust', () => {
  const registered = (): { container: WorkerContainer; unregistered: () => boolean } => {
    let gone = false;
    return {
      container: {
        register: () =>
          Promise.resolve({
            unregister: () => {
              gone = true;
              return Promise.resolve(true);
            },
          }),
      },
      unregistered: () => gone,
    };
  };
  const refusing = (name: string): WorkerContainer => ({
    register: () => Promise.reject(Object.assign(new Error('refused'), { name })),
  });

  it('trusts a certificate the browser let register a worker, and takes the worker away again', async () => {
    const { container, unregistered } = registered();
    await expect(measureTrust(container)).resolves.toBe('trusted');
    expect(unregistered()).toBe(true);
  });

  it('reads a security error as a certificate the browser does not trust', async () => {
    await expect(measureTrust(refusing('SecurityError'))).resolves.toBe('untrusted');
  });

  it('cannot tell from another refusal or from a browser with no workers', async () => {
    await expect(measureTrust(refusing('TypeError'))).resolves.toBe('unknown');
    await expect(measureTrust(undefined)).resolves.toBe('unknown');
  });

  it('cannot tell when the registration never answers', async () => {
    const hanging: WorkerContainer = { register: () => new Promise(() => undefined) };
    await expect(measureTrust(hanging, 5)).resolves.toBe('unknown');
  });
});
