import { DEFAULT_SERVER_PORT } from '@onart/contracts/light';
import { describe, expect, it } from 'vitest';

import { configuredPort } from './configured-port.ts';

describe('configuredPort', () => {
  it('is the default without a config.json', () => {
    expect(configuredPort(undefined)).toBe(DEFAULT_SERVER_PORT);
  });

  it('reads ports.server, with a Notepad BOM too', () => {
    expect(configuredPort('{ "ports": { "server": 9300, "engine": 9301 } }')).toBe(9300);
    expect(configuredPort('\uFEFF{ "ports": { "server": 9355 } }')).toBe(9355);
  });

  it('falls back to the default for every config that does not name a usable port (the studio itself refuses a bad file)', () => {
    for (const text of [
      '{}',
      '{ "ports": {} }',
      '{ "ports": null }',
      '{ "ports": { "server": "9300" } }',
      '{ "ports": { "server": 9228 } }',
      '{ "ports": { "server": 0 } }',
      '{ "ports": { "server": 70000 } }',
      '{ "ports": { "server": 9300.5 } }',
      '[]',
      'null',
      'not json',
      '',
    ]) {
      expect(configuredPort(text), JSON.stringify(text)).toBe(DEFAULT_SERVER_PORT);
    }
  });
});
