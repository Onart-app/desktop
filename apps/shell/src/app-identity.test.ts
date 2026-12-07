import { describe, expect, it } from 'vitest';

import { DEV_APP_ID, PRODUCT_APP_ID } from '@onart/contracts/light';

import { applyAppIdentity, exeIdentity } from './app-identity.ts';
import { fakeApp } from './testing/fakes.ts';

describe('applyAppIdentity', () => {
  it('gives an installed app the id of the installer’s link', () => {
    const app = fakeApp();
    applyAppIdentity(app, true);
    expect(app.log).toEqual([`appUserModelId:${PRODUCT_APP_ID}`]);
  });

  it('leaves a dev shell on Electron’s own id', () => {
    const app = fakeApp();
    applyAppIdentity(app, false);
    expect(app.log).toEqual([]);
  });

  it('takes the dev copy’s own id for a window that Onart.exe started, and relaunches through the exe with its flags only', () => {
    const argv = ['main.mjs', '--data-dir', 'E:\\Studio\\data', '--agent-port', '9260', '--hmr'];
    const identity = exeIdentity('E:\\Studio\\scripts\\app-launcher\\Onart.exe', argv);
    expect(identity?.relaunchCommand).toBe(
      '"E:\\Studio\\scripts\\app-launcher\\Onart.exe" --data-dir "E:\\Studio\\data" --agent-port "9260"',
    );
    const app = fakeApp();
    applyAppIdentity(app, false, identity);
    expect(app.log).toEqual([`appUserModelId:${DEV_APP_ID}`]);
    expect(DEV_APP_ID).not.toBe(PRODUCT_APP_ID);
  });

  it('keeps Electron’s id for an agent’s instance and for a run the exe did not start', () => {
    expect(exeIdentity('E:\\Studio\\Onart.exe', ['main.mjs', '--instance', 'a'])).toBeUndefined();
    expect(exeIdentity(undefined, ['main.mjs', '--data-dir', 'E:\\d'])).toBeUndefined();
  });
});
