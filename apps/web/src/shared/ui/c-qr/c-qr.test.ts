import { describe, expect, it } from 'vitest';

import { QR_MODULE_PX, QR_QUIET_ZONE, drawQr, qrText } from './qr-path.ts';

const URL = 'http://192.168.1.20:9240';

describe('qrText', () => {
  it('upper-cases only a bare scheme, IP and port, which makes a 21-module alphanumeric code', () => {
    expect(qrText(URL)).toBe('HTTP://192.168.1.20:9240');
    expect(qrText('http://studio.local:9240/x')).toBe('http://studio.local:9240/x');
    // 20 characters fit version 1 in alphanumeric mode (21 modules), byte mode needs version 2 (25)
    expect(drawQr('http://10.0.0.4:9240').modules).toBe(21);
    // the longest address, 27 characters, drops from version 3 (29 modules) to version 2 (25)
    expect(drawQr('http://192.168.100.100:9240').modules).toBe(25);
  });
});

describe('drawQr', () => {
  it('draws an address of 24 characters as a version-2 code of 25 modules, 132 px with its quiet zone', () => {
    const drawing = drawQr(URL);
    expect(drawing.modules).toBe(25);
    // the quiet zone is four modules on every side
    expect(drawing.box).toBe(25 + QR_QUIET_ZONE * 2);
    expect(drawing.px).toBe(drawing.box * QR_MODULE_PX);
    expect(drawing.px).toBe(132);
  });

  it('grows to version 3 (29 modules, 148 px) for a 27-character text that is not a bare address', () => {
    const drawing = drawQr('http://studio.local:9240/abc');
    expect(drawing.modules).toBe(29);
    expect(drawing.px).toBe(148);
  });

  it('is the same code for the same text and another for another', () => {
    expect(drawQr(URL).path).toBe(drawQr(URL).path);
    expect(drawQr('http://10.0.0.4:9240').path).not.toBe(drawQr(URL).path);
  });

  it('counts the dark modules and draws each as part of one path', () => {
    const drawing = drawQr(URL);
    expect(drawing.dark).toBeGreaterThan(200);
    expect(drawing.dark).toBeLessThan(drawing.modules * drawing.modules);
    // the runs of the path add up to the dark modules
    const runs = [...drawing.path.matchAll(/h(\d+)v1/g)].map((run) => Number(run[1]));
    expect(runs.reduce((sum, run) => sum + run, 0)).toBe(drawing.dark);
    // nothing is drawn inside the quiet zone
    for (const [, x, y] of drawing.path.matchAll(/M(\d+) (\d+)/g)) {
      expect(Number(x)).toBeGreaterThanOrEqual(QR_QUIET_ZONE);
      expect(Number(y)).toBeGreaterThanOrEqual(QR_QUIET_ZONE);
    }
  });
});
