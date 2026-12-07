import { describe, expect, it } from 'vitest';

import {
  FolderPathSchema,
  LLM_CONTEXT_CEILING,
  llmContextSteps,
  LlmSettingsPatchSchema,
  LlmSettingsSchema,
  NetworkPortSchema,
  NetworkSettingsPatchSchema,
  SettingsSetInputSchema,
} from './settings.ts';

describe('LlmSettingsPatchSchema', () => {
  it('normalises the base URL: trims, drops trailing slashes', () => {
    expect(LlmSettingsPatchSchema.parse({ baseUrl: ' http://localhost:11434/v1/// ' })).toEqual({
      baseUrl: 'http://localhost:11434/v1',
    });
  });

  it.each(['ftp://host/v1', 'http://host/v1?x=1', ''])('refuses the base URL %j', (baseUrl) => {
    expect(LlmSettingsPatchSchema.safeParse({ baseUrl }).success).toBe(false);
  });

  it('refuses a stored context past the largest step the ladder can reach', () => {
    const at = (context: number) =>
      LlmSettingsPatchSchema.safeParse({ local: { models: { m: { context } } } }).success;
    expect(llmContextSteps(Number.MAX_SAFE_INTEGER).at(-1)).toBe(LLM_CONTEXT_CEILING);
    expect(at(LLM_CONTEXT_CEILING)).toBe(true);
    expect(at(LLM_CONTEXT_CEILING + 1)).toBe(false);
  });
});

describe('settings shapes', () => {
  it('has no field that could carry the API key', () => {
    expect(Object.keys(LlmSettingsSchema.shape)).not.toContain('apiKey');
    expect(SettingsSetInputSchema.parse({})).toEqual({});
  });
});

describe('NetworkSettingsPatchSchema', () => {
  it('trims and lowercases each host and keeps a repeated one once', () => {
    expect(
      NetworkSettingsPatchSchema.parse({
        allowedHosts: [' PC.Tailnet.ts.net ', 'pc.tailnet.ts.net', 'pc.tailnet.ts.net:9240'],
      }),
    ).toEqual({ allowedHosts: ['pc.tailnet.ts.net', 'pc.tailnet.ts.net:9240'] });
  });

  it.each(['', 'https://pc.ts.net', 'pc ts.net', 'pc.ts.net/', '-pc'])(
    'refuses the host %j',
    (host) => {
      expect(NetworkSettingsPatchSchema.safeParse({ allowedHosts: [host] }).success).toBe(false);
    },
  );
});

describe('NetworkPortSchema', () => {
  it.each([0, 65_536, 80.5, 9223, 9232, 9250, 9254])('refuses %j', (port) => {
    expect(NetworkPortSchema.safeParse(port).success).toBe(false);
  });
});

describe('FolderPathSchema', () => {
  it.each([
    ['e:/Models//', 'E:\\Models'],
    ['\\\\wsl.localhost\\Ubuntu\\home\\x\\', '\\\\wsl.localhost\\Ubuntu\\home\\x'],
  ])('writes the folder %j as %j', (typed, written) => {
    expect(FolderPathSchema.parse(typed)).toBe(written);
  });

  it.each(['', 'models', 'E:\\a\\..\\b'])('refuses the folder %j', (typed) => {
    expect(FolderPathSchema.safeParse(typed).success).toBe(false);
  });
});
