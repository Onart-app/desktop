import { describe, expect, it } from 'vitest';

import {
  DISABLED_FEATURES,
  NO_TRAY,
  instancePorts,
  instanceSwitches,
  instanceWebPreferences,
  planWindow,
} from './instance.ts';
import { secureWebPreferences } from './guards.ts';
import { fakeInstanceShell } from './testing/fakes-instance.ts';

const INSTANCE = { name: 'a', scale: 1, width: 1440, height: 900, browser: false, idleMin: 30 };

describe('instanceSwitches', () => {
  it('sets software painting, the scale and exactly one disable-features', () => {
    const switches = instanceSwitches({ ...INSTANCE, scale: 1.5 });
    expect(switches).toEqual([
      { name: 'disable-gpu' },
      { name: 'force-device-scale-factor', value: '1.5' },
      { name: 'disable-features', value: DISABLED_FEATURES.join(',') },
    ]);
    // The last switch of a name wins, so there must be one of each (amendment 9).
    const names = switches.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('turns native window occlusion off, so an off-screen window keeps painting', () => {
    expect(DISABLED_FEATURES).toContain('CalculateNativeWinOcclusion');
  });
});

describe('planWindow', () => {
  const display = { x: 0, y: 0, width: 1920, height: 1080 };

  it('puts the window at the virtual screen’s right edge, not at the minimized position', () => {
    const plan = planWindow([display], INSTANCE);
    expect(plan).toEqual({ x: 1920, y: 0, width: 1440, height: 900, emulate: undefined });
    expect(plan.x).not.toBe(-32_000);
  });

  it('uses the union of several displays, also with negative coordinates', () => {
    const plan = planWindow(
      [
        { x: -2560, y: -200, width: 2560, height: 1440 },
        { x: 0, y: 0, width: 1920, height: 1080 },
      ],
      INSTANCE,
    );
    expect(plan.x).toBe(1920);
    expect(plan.y).toBe(0);
  });

  it('sits next to the display that reaches farthest right (the topmost on a tie)', () => {
    const plan = planWindow(
      [
        { x: 0, y: 300, width: 1920, height: 1080 },
        { x: 0, y: 0, width: 1920, height: 900 },
      ],
      INSTANCE,
    );
    expect(plan).toMatchObject({ x: 1920, y: 0, width: 1440, height: 900 });
  });

  it('clamps a size larger than the display and asks for emulation of the size wanted', () => {
    const plan = planWindow([{ x: 0, y: 0, width: 1366, height: 768 }], {
      width: 2560,
      height: 1440,
    });
    expect(plan).toMatchObject({
      width: 1366,
      height: 768,
      emulate: { width: 2560, height: 1440 },
    });
  });

  it('emulates when only one side is too large, and not when the size equals the display', () => {
    expect(planWindow([display], { width: 1920, height: 1200 }).emulate).toEqual({
      width: 1920,
      height: 1200,
    });
    expect(planWindow([display], { width: 1920, height: 1080 }).emulate).toBeUndefined();
  });

  it('survives a screen that reports no display', () => {
    expect(planWindow([], INSTANCE)).toMatchObject({ x: 1920, width: 1440, height: 900 });
  });
});

describe('instanceWebPreferences', () => {
  const base = secureWebPreferences('E:\\app\\preload.cjs');

  it('keeps the hardening and the preload, and stops background throttling', () => {
    expect(instanceWebPreferences(base, false)).toEqual({ ...base, backgroundThrottling: false });
  });

  it('--browser drops the preload only', () => {
    const preferences = instanceWebPreferences(base, true);
    expect(preferences).not.toHaveProperty('preload');
    expect(preferences).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      backgroundThrottling: false,
    });
  });
});

describe('instancePorts', () => {
  it('swaps in a tray that does nothing and removes the login item, keeping the rest', () => {
    const fake = fakeInstanceShell();
    const ports = instancePorts({
      ...fake.ports,
      loginItem: { isEnabled: () => true, setEnabled: () => undefined },
    });
    expect(ports.tray).toBe(NO_TRAY);
    expect(ports.loginItem).toBeUndefined();
    expect(ports.clock).toBe(fake.ports.clock);
  });

  it('shows nothing on the desktop: a reveal is only logged', () => {
    const fake = fakeInstanceShell();
    instancePorts(fake.ports).app.showItemInFolder('E:/frame.png');
    expect(fake.app.revealed).toEqual([]);
  });
});
