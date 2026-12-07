import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { MASTER_PATHS, O_PATH } from '../../apps/web/src/shared/ui/c-onart-mark/master-paths.ts';
import {
  AGENT_CHEVRON,
  AGENT_CURSOR,
} from '../../apps/web/src/shared/ui/c-onart-mark/agent-paths.ts';
import {
  assertMaster,
  deriveDevTile,
  deriveDevTray,
  deriveFavicon,
  deriveO,
  deriveSidebar,
  deriveTile,
  MASTER_SHA256,
  masterPathData,
  oElement,
  packBmp,
  packIco,
  renderMasterPaths,
  SIDEBAR_SIZE,
  squircleData,
} from './derive.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const masterBytes = readFileSync(join(ROOT, 'assets', 'onart-logo.svg'));
const master = masterBytes.toString('utf8');

describe('the master logo', () => {
  it('has the pinned SHA-256', () => {
    expect(() => {
      assertMaster(masterBytes);
    }).not.toThrow();
    expect(MASTER_SHA256).toBe('c7b8c6944a894dcbdbc3fc0236714489650dd345dd0b7ce5d4a57730f6c32ead');
  });

  it('refuses any other bytes', () => {
    expect(() => {
      assertMaster(Buffer.from(`${master} `));
    }).toThrow(/master logo changed/);
  });

  it('has five paths, the O last and even-odd', () => {
    expect(masterPathData(master)).toHaveLength(5);
    expect(oElement(master)).toContain('fill-rule="evenodd"');
  });
});

describe('derived SVGs', () => {
  it('the O keeps the master path byte for byte', () => {
    expect(deriveO(master)).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36">
${oElement(master)}
</svg>
`,
    );
  });

  it('the squircle tile uses the O outer outline', () => {
    const svg = deriveTile(master, { size: 192, markShare: 0.5, shape: 'squircle' });
    expect(svg).toContain(`d="${squircleData(master)}"`);
    expect(squircleData(master).endsWith('Z')).toBe(true);
  });
});

describe('the installer band', () => {
  it('holds the whole wordmark verbatim, turned 90 degrees counter-clockwise, centred in the band', () => {
    const svg = deriveSidebar(master);
    for (const d of masterPathData(master)) expect(svg).toContain(`d="${d}"`);
    expect(svg).toContain('translate(43.42857142857143 277) scale(2.142857142857143) rotate(-90)');
    expect(svg).toContain(
      `viewBox="0 0 ${String(SIDEBAR_SIZE.width)} ${String(SIDEBAR_SIZE.height)}"`,
    );
  });

  it('packs pixels as a 24-bit bottom-up bitmap, blue first', () => {
    const bmp = packBmp(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 2, 2);
    expect(bmp.toString('latin1', 0, 2)).toBe('BM');
    expect(bmp.readUInt16LE(28)).toBe(24);
    expect(bmp.readInt32LE(22)).toBe(2);
    expect([...bmp.subarray(54, 60)]).toEqual([9, 8, 7, 12, 11, 10]);
    expect(() => packBmp(new Uint8Array(5), 2, 2)).toThrow(/do not fill/);
  });

  it('is committed as a 24-bit 164 x 314 bitmap, the size NSIS draws it at', () => {
    const bmp = readFileSync(join(ROOT, 'apps', 'web', 'public', 'icons', 'installer-sidebar.bmp'));
    expect(bmp.toString('latin1', 0, 2)).toBe('BM');
    expect(bmp.readInt32LE(18)).toBe(164);
    expect(bmp.readInt32LE(22)).toBe(314);
    expect(bmp.readUInt16LE(28)).toBe(24);
    expect(bmp.readUInt32LE(30)).toBe(0);
    expect(bmp.length).toBe(54 + 164 * 3 * 314);
  });
});

describe('master-paths.ts', () => {
  it('holds the five d strings of the master verbatim', () => {
    expect([...MASTER_PATHS]).toEqual(masterPathData(master));
    expect(O_PATH).toBe(masterPathData(master)[4]);
  });

  it('is what the script would write now', () => {
    const file = readFileSync(
      join(ROOT, 'apps', 'web', 'src', 'shared', 'ui', 'c-onart-mark', 'master-paths.ts'),
      'utf8',
    );
    expect(file).toBe(renderMasterPaths(master));
  });
});

function pngHeader(size: number): Buffer {
  const png = Buffer.alloc(32);
  png.writeUInt32BE(size, 16);
  png.writeUInt32BE(size, 20);
  return png;
}

describe('packIco', () => {
  it('writes the header, the directory and the images in order', () => {
    const pngs = [pngHeader(16), pngHeader(256)];
    const ico = packIco(pngs);
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(2);
    expect(ico.readUInt8(6)).toBe(16);
    expect(ico.readUInt8(6 + 16)).toBe(0);
    expect(ico.readUInt32LE(6 + 8)).toBe(32);
    expect(ico.readUInt32LE(6 + 12)).toBe(6 + 32);
    expect(ico.readUInt32LE(6 + 16 + 12)).toBe(6 + 32 + 32);
    expect(ico.length).toBe(6 + 32 + 64);
  });
});

describe('the committed icons', () => {
  const icons = join(ROOT, 'apps', 'web', 'public', 'icons');
  const size = (name: string): [number, number] => {
    const png = readFileSync(join(icons, name));
    return [png.readUInt32BE(16), png.readUInt32BE(20)];
  };

  /**
   * The alpha of the pixel (0, 0) of an 8-bit RGBA PNG. Every PNG filter leaves the first pixel of the first row
   * as stored (nothing lies left of it or above it), so inflating the data and reading bytes 1 to 4 is enough.
   */
  const cornerAlpha = (name: string): number => {
    const png = readFileSync(join(icons, name));
    const chunks: Buffer[] = [];
    for (let at = 8; at < png.length;) {
      const length = png.readUInt32BE(at);
      if (png.toString('latin1', at + 4, at + 8) === 'IDAT') {
        chunks.push(png.subarray(at + 8, at + 8 + length));
      }
      at += 12 + length;
    }
    return inflateSync(Buffer.concat(chunks)).readUInt8(4);
  };

  it('are the sizes the manifest and the shell expect', () => {
    expect(size('icon-192.png')).toEqual([192, 192]);
    expect(size('icon-512.png')).toEqual([512, 512]);
    expect(size('icon-maskable-512.png')).toEqual([512, 512]);
    expect(size('apple-touch-icon.png')).toEqual([180, 180]);
    expect(size('favicon-32.png')).toEqual([32, 32]);
    for (const theme of ['dark', 'light']) {
      expect(size(`tray-${theme}.png`)).toEqual([16, 16]);
      expect(size(`tray-${theme}@1.5x.png`)).toEqual([24, 24]);
      expect(size(`tray-${theme}@2x.png`)).toEqual([32, 32]);
    }
  });

  it('keep their alpha channel (colour type 6): the corners and the taskbar stay transparent', () => {
    const names = [
      'icon-192.png',
      'icon-512.png',
      'icon-maskable-512.png',
      'favicon-32.png',
      ...['dark', 'light'].flatMap((theme) =>
        ['', '@1.5x', '@2x'].map((suffix) => `tray-${theme}${suffix}.png`),
      ),
    ];
    for (const name of names) {
      expect(readFileSync(join(icons, name)).readUInt8(25), name).toBe(6);
    }
  });

  it('are transparent in the top-left corner, except the full-bleed maskable one', () => {
    for (const name of [
      'icon-192.png',
      'icon-512.png',
      'favicon-32.png',
      'tray-dark.png',
      'tray-light.png',
    ]) {
      expect(cornerAlpha(name), name).toBe(0);
    }
    expect(cornerAlpha('icon-maskable-512.png')).toBe(255);
  });

  it('keeps the apple-touch icon opaque (colour type 2 or 0)', () => {
    expect([0, 2]).toContain(readFileSync(join(icons, 'apple-touch-icon.png')).readUInt8(25));
  });

  it('app.ico holds 16 to 256', () => {
    const ico = readFileSync(join(icons, 'app.ico'));
    expect(ico.readUInt16LE(4)).toBe(8);
    const widths = Array.from({ length: 8 }, (_, i) => ico.readUInt8(6 + i * 16));
    expect(widths).toEqual([16, 20, 24, 32, 40, 48, 64, 0]);
  });

  it('favicon.svg is the derived one', () => {
    expect(readFileSync(join(icons, 'favicon.svg'), 'utf8')).toBe(deriveFavicon(master));
  });
});

describe('the dev copy’s icons', () => {
  const dev = join(ROOT, 'apps', 'web', 'public', 'icons', 'dev');

  it('draw the master’s outline filled white with the agent’s >_ in the ground’s colour, scaled 1.35 with stroke 3', () => {
    const svg = deriveDevTile(master, { size: 256, markShare: 0.5 });
    expect(svg).toContain(`fill="#ffffff" d="${squircleData(master)}"`);
    expect(svg).toContain(`d="${AGENT_CHEVRON}"`);
    expect(svg).toContain(`d="${AGENT_CURSOR}"`);
    expect(svg).toContain('scale(1.35)');
    expect(svg).toContain('stroke="#0e0e0e" stroke-width="3"');
  });

  it('cut the >_ out of the tray mark, so it reads on a dark and a light taskbar', () => {
    const svg = deriveDevTray(master, '#ffffff');
    expect(svg).toContain('<mask id="glyph"');
    expect(svg).toContain(`fill="#ffffff" d="${squircleData(master)}"`);
  });

  it('are committed as the same sizes as the stable set', () => {
    const ico = readFileSync(join(dev, 'app.ico'));
    expect(
      Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico.readUInt8(6 + i * 16)),
    ).toEqual([16, 20, 24, 32, 40, 48, 64, 0]);
    for (const theme of ['dark', 'light']) {
      for (const [suffix, side] of [
        ['', 16],
        ['@1.5x', 24],
        ['@2x', 32],
      ] as const) {
        const png = readFileSync(join(dev, `tray-${theme}${suffix}.png`));
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([side, side]);
      }
    }
  });
});
