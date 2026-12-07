import { describe, expect, it } from 'vitest';

import { parseLauncherArgs } from './args.ts';

describe('parseLauncherArgs', () => {
  it('parses up --open, down [--force] and status with the server flags', () => {
    expect(parseLauncherArgs(['up', '--open'])).toEqual({
      command: 'up',
      open: true,
      force: false,
    });
    expect(parseLauncherArgs(['down'])).toEqual({ command: 'down', open: false, force: false });
    expect(parseLauncherArgs(['down', '--force'])).toMatchObject({ command: 'down', force: true });
    expect(parseLauncherArgs(['status', '--port', '9300', '--data-dir', 'E:\\d'])).toEqual({
      command: 'status',
      open: false,
      force: false,
      port: 9300,
      dataDir: 'E:\\d',
    });
  });

  it('refuses no command, two commands, --open off up, --force off down, reserved, llama-server and zero ports', () => {
    for (const argv of [
      [],
      ['start'],
      ['up', 'down'],
      ['down', '--open'],
      ['status', '--force'],
      ['up', '--port', '9223'],
      // the studio's llama-server range: neither end, nor the middle
      ['up', '--port', '9250'],
      ['up', '--port', '9252'],
      ['up', '--port', '9254'],
      ['up', '--port', '0'],
      ['up', '--force'],
    ]) {
      expect(() => parseLauncherArgs(argv)).toThrow(
        expect.objectContaining({ code: 'INVALID_INPUT' }),
      );
    }
  });

  it('accepts the ports next to the llama-server range', () => {
    expect(parseLauncherArgs(['up', '--port', '9249']).port).toBe(9249);
    expect(parseLauncherArgs(['up', '--port', '9255']).port).toBe(9255);
  });
});
