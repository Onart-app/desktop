import { DEFAULT_CLOUD_SETTINGS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { assistantRows, imageRows, serverCheckOf, serverMark } from './servers-view.ts';

import type { LlmServer } from '@onart/contracts';

const server = (id: string, host: string, model?: string): LlmServer => ({
  id,
  address: `http://${host}/v1`,
  host,
  keySet: false,
  ...(model === undefined ? {} : { model }),
});
const servers = [
  server('llm-1', 'openrouter.ai', 'qwen/qwen3-32b'),
  server('llm-2', '192.168.1.40:8080'),
];
const answered = serverCheckOf({ ok: true, models: ['a', 'b'], knobs: [], priced: false }, false);

describe('the assistant’s rows', () => {
  it('pins only the server llm.active names, wherever it stands in the list', () => {
    const pins = (active: string) =>
      assistantRows(servers, active, () => answered)
        .filter((row) => row.state === 'in-use')
        .map((row) => row.id);
    expect(pins('llm-1')).toEqual(['llm-1']);
    expect(pins('llm-2')).toEqual(['llm-2']);
  });

  it('says only why a server does not answer, by the reason the studio gave', () => {
    const [refused, silent] = assistantRows(servers, 'llm-1', (id) =>
      serverCheckOf(
        { ok: false, reason: id === 'llm-1' ? 'auth' : 'unreachable', knobs: [], priced: false },
        false,
      ),
    );
    expect(refused).toMatchObject({
      state: 'refused',
      facts: [w().web.widgets.cSettingsCloud.keyRefused],
    });
    expect(silent).toMatchObject({
      state: 'offline',
      facts: [w().web.widgets.cSettingsCloud.serviceUnreachable],
    });
  });

  it('wears the logo of the service whose domain the host shares, else the protocol’s', () => {
    expect(serverMark('openrouter.ai')).toBe('openrouter');
    expect(serverMark('api.openai.com')).toBe('openai');
    expect(serverMark('192.168.1.40:8080')).toBe('openai-compatible');
  });
});

describe('the image rows', () => {
  it('pins the type whose models «Модель» lists, and prices a service from its cheapest model', () => {
    const cloud = {
      ...DEFAULT_CLOUD_SETTINGS,
      providers: DEFAULT_CLOUD_SETTINGS.providers.map((one) =>
        one.id === 'fal' || one.id === 'openai' ? { ...one, keySet: true } : one,
      ),
      active: 'openai' as const,
    };
    const price = (amount: number) => ({
      amount,
      unit: 'image' as const,
      currency: 'USD' as const,
    });
    const models = [
      { remote: { provider: 'fal', type: 'fal', price: price(0.025) } },
      { remote: { provider: 'fal', type: 'fal', price: price(0.003) } },
      { remote: { provider: 'openai', type: 'openai', price: price(0.04) } },
    ];
    const rows = imageRows(cloud, models);
    expect(rows.map((row) => [row.id, row.state])).toEqual([
      ['fal', undefined],
      ['openai', 'in-use'],
    ]);
    expect(rows[0]?.facts[1]).toBe(w().web.entities.cloud.perUnitFrom('0.003', 'image'));
    expect(rows[1]?.facts[1]).toBe(w().web.entities.cloud.perUnit('0.04', 'image'));
  });
});
