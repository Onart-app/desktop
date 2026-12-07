import { describe, expect, it } from 'vitest';

import {
  ALLOWED_PERMISSIONS,
  decideNavigation,
  decidePermission,
  guardWindow,
  isStudioUrl,
  isTrustedSender,
  isWebUrl,
  pageWebPreferences,
  secureWebPreferences,
  studioOrigin,
} from './guards.ts';
import { fakeApp } from './testing/fakes.ts';
import { settle } from './testing/fakes-tray.ts';
import { fakeWindow } from './testing/fakes-window.ts';

import type { FakeApp } from './testing/fakes.ts';
import type { FakeWindow } from './testing/fakes-window.ts';

const ORIGIN = studioOrigin(9240);

describe('studioOrigin', () => {
  it('is the loopback address with the port', () => {
    expect(ORIGIN).toBe('http://127.0.0.1:9240');
  });
});

describe('isStudioUrl', () => {
  it.each(['http://127.0.0.1:9240', 'http://127.0.0.1:9240/app/#/settings/llm'])(
    'accepts %s',
    (url) => {
      expect(isStudioUrl(url, ORIGIN)).toBe(true);
    },
  );

  it('refuses every URL that is not the studio’s origin', () => {
    for (const url of [
      'http://127.0.0.1:9241/',
      'http://localhost:9240/',
      'https://127.0.0.1:9240/',
      'http://127.0.0.1:9240.evil.example/',
      'http://127.0.0.1:9240@evil.example/',
      'http://evil.example/http://127.0.0.1:9240',
      'file:///C:/Windows/win.ini',
      'data:text/html,hi',
      'about:blank',
      'javascript:alert(1)',
      'not a url',
      '',
    ]) {
      expect(isStudioUrl(url, ORIGIN), url).toBe(false);
    }
  });

  it('refuses an unknown URL', () => {
    expect(isStudioUrl(undefined, ORIGIN)).toBe(false);
  });
});

describe('a list of origins (the dev shell with --hmr)', () => {
  const BOTH = [ORIGIN, 'http://127.0.0.1:9242'];

  it('accepts a URL in any listed origin and nothing else', () => {
    expect(isStudioUrl('http://127.0.0.1:9240/app/', BOTH)).toBe(true);
    expect(isStudioUrl('http://127.0.0.1:9242/app/#/x', BOTH)).toBe(true);
    expect(isStudioUrl('http://127.0.0.1:9243/', BOTH)).toBe(false);
    expect(isStudioUrl('http://localhost:9242/', BOTH)).toBe(false);
    expect(isStudioUrl('http://127.0.0.1:9242/', ORIGIN)).toBe(false);
  });

  it('lets navigation, permissions and the bridge follow the list', () => {
    expect(decideNavigation('http://127.0.0.1:9242/app/', BOTH)).toBe('allow');
    expect(decideNavigation('http://127.0.0.1:9242/app/', ORIGIN)).toBe('external');
    expect(decidePermission('clipboard-sanitized-write', 'http://127.0.0.1:9242/app/', BOTH)).toBe(
      true,
    );
    expect(isTrustedSender('http://127.0.0.1:9242/app/', BOTH)).toBe(true);
    expect(isTrustedSender('http://127.0.0.1:9242/app/', ORIGIN)).toBe(false);
  });

  it('an empty list trusts nothing', () => {
    expect(isStudioUrl(ORIGIN, [])).toBe(false);
  });
});

describe('decideNavigation', () => {
  it('lets the studio through', () => {
    expect(decideNavigation('http://127.0.0.1:9240/app/', ORIGIN)).toBe('allow');
  });
  it('hands another http(s) site to the system browser', () => {
    expect(decideNavigation('https://example.com/', ORIGIN)).toBe('external');
    expect(decideNavigation('http://localhost:9240/', ORIGIN)).toBe('external');
  });
  it.each(['file:///C:/x', 'ms-msdt:/id', 'javascript:void 0', 'data:text/html,x', 'about:blank'])(
    'blocks %s without opening it anywhere',
    (url) => {
      expect(decideNavigation(url, ORIGIN)).toBe('block');
    },
  );
});

describe('isWebUrl', () => {
  it('is true for http and https only', () => {
    expect(isWebUrl('http://a.example')).toBe(true);
    expect(isWebUrl('https://a.example')).toBe(true);
    expect(isWebUrl('ftp://a.example')).toBe(false);
    expect(isWebUrl('mailto:someone@example.test')).toBe(false);
    expect(isWebUrl('nonsense')).toBe(false);
  });
});

describe('decidePermission', () => {
  it('denies everything not listed', () => {
    for (const permission of ['media', 'geolocation', 'notifications', 'openExternal', 'usb']) {
      expect(decidePermission(permission, ORIGIN, ORIGIN)).toBe(false);
    }
  });
  it('allows the listed permission for the studio origin only', () => {
    expect([...ALLOWED_PERMISSIONS]).toEqual(['clipboard-sanitized-write']);
    expect(decidePermission('clipboard-sanitized-write', `${ORIGIN}/`, ORIGIN)).toBe(true);
    expect(decidePermission('clipboard-sanitized-write', 'https://evil.example/', ORIGIN)).toBe(
      false,
    );
  });
});

describe('isTrustedSender', () => {
  it('trusts a frame of the studio and nothing else', () => {
    expect(isTrustedSender(`${ORIGIN}/app/`, ORIGIN)).toBe(true);
    expect(isTrustedSender('https://evil.example/', ORIGIN)).toBe(false);
    expect(isTrustedSender(undefined, ORIGIN)).toBe(false);
  });
});

describe('secureWebPreferences', () => {
  it('isolates and sandboxes the page and gives it no Node', () => {
    expect(secureWebPreferences('C:\\app\\preload.cjs')).toEqual({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
      preload: 'C:\\app\\preload.cjs',
    });
  });
});

describe('pageWebPreferences', () => {
  it('is as hardened as the studio window’s and has no preload, so the page has no bridge', () => {
    const { preload, ...studio } = secureWebPreferences('E:\\app\\preload.cjs');
    expect(preload).toBe('E:\\app\\preload.cjs');
    expect(pageWebPreferences()).toEqual(studio);
    expect(pageWebPreferences()).not.toHaveProperty('preload');
  });
});

describe('guardWindow', () => {
  const setup = (): { app: FakeApp; window: FakeWindow } => {
    const app = fakeApp();
    const window = fakeWindow({
      title: 't',
      width: 1,
      height: 1,
      webPreferences: secureWebPreferences('p'),
    });
    guardWindow(window, app, () => ORIGIN);
    return { app, window };
  };

  it('lets a studio navigation through', () => {
    const { app, window } = setup();
    expect(window.navigateTo(`${ORIGIN}/app/#/x`)).toBe(false);
    expect(app.opened).toEqual([]);
  });

  it('cancels an outside navigation and opens an http(s) link in the system browser', () => {
    const { app, window } = setup();
    expect(window.navigateTo('https://example.com/a')).toBe(true);
    expect(app.opened).toEqual(['https://example.com/a']);
  });

  it('cancels a non-web navigation and opens nothing', () => {
    const { app, window } = setup();
    expect(window.navigateTo('file:///C:/Windows/win.ini')).toBe(true);
    expect(window.navigateTo('ms-msdt:/id')).toBe(true);
    expect(app.opened).toEqual([]);
  });

  it('never allows a new window; web links go to the system browser, even the studio own', () => {
    const { app, window } = setup();
    expect(window.windowOpen('https://example.com/')).toEqual({ action: 'deny' });
    expect(window.windowOpen(`${ORIGIN}/files/frm_1`)).toEqual({ action: 'deny' });
    expect(window.windowOpen('file:///C:/x')).toEqual({ action: 'deny' });
    expect(app.opened).toEqual(['https://example.com/', `${ORIGIN}/files/frm_1`]);
  });

  it('survives a system browser that cannot be started', async () => {
    const { app, window } = setup();
    app.openExternalFails = true;
    expect(window.navigateTo('https://example.com/')).toBe(true);
    await Promise.resolve();
    expect(app.opened).toEqual(['https://example.com/']);
  });
});

describe('guardWindow and a studio that moves its port', () => {
  const MOVED = 9301;
  const setup = (answer: () => number | undefined, reload?: () => void) => {
    let port = 9240;
    const app = fakeApp();
    const window = fakeWindow({
      title: 't',
      width: 1,
      height: 1,
      webPreferences: secureWebPreferences('p'),
    });
    guardWindow(window, app, () => studioOrigin(port), {
      moved: () => {
        const found = answer();
        // the shell takes the port it is told, as the follow does
        if (found !== undefined) port = found;
        return Promise.resolve(found);
      },
      ...(reload === undefined ? {} : { reload }),
    });
    return { app, window };
  };

  it('loads the page on the new port in the window, and hands nothing to the browser', async () => {
    const { app, window } = setup(() => MOVED);
    const target = `http://127.0.0.1:${String(MOVED)}/app/#/settings/network`;
    expect(window.navigateTo(target)).toBe(true);
    await settle();
    expect(window.loaded).toEqual([target]);
    expect(app.opened).toEqual([]);
    // the guard now trusts the new port
    expect(window.navigateTo(`http://127.0.0.1:${String(MOVED)}/app/`)).toBe(false);
  });

  it('keeps handing the host’s other ports to the browser when the studio did not move there', async () => {
    const { app, window } = setup(() => undefined);
    const other = 'http://127.0.0.1:9241/';
    expect(window.navigateTo(other)).toBe(true);
    await settle();
    expect(window.loaded).toEqual([]);
    expect(app.opened).toEqual([other]);
  });

  it('does not take a port the studio did not move to for the studio, but brings the window to the moved port', async () => {
    const reloads: string[] = [];
    const { app, window } = setup(
      () => MOVED,
      () => reloads.push('studio'),
    );
    const stranger = 'http://127.0.0.1:9355/app/';
    expect(window.navigateTo(stranger)).toBe(true);
    await settle();
    expect(window.loaded).toEqual([]);
    expect(app.opened).toEqual([stranger]);
    expect(reloads).toEqual(['studio']);
  });
});
