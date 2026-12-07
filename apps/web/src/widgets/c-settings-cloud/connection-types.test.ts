import { describe, expect, it } from 'vitest';

import { connectionTypeChoices } from './connection-types.ts';

import type { RemoteProviderGroup } from '@onart/contracts';

const word = (id: string): string => id.toUpperCase();
const groups = (table: Record<string, RemoteProviderGroup>) => ({
  ids: Object.keys(table),
  groups: table,
});

describe('the connection-type menu rows', () => {
  it('lists the built services in the table’s order, then a separator, then the protocols', () => {
    const { ids, groups: table } = groups({ a: 'service', b: 'protocol', c: 'service' });
    const rows = connectionTypeChoices(word, word, ids, table);
    expect(rows.map((row) => (row === 'sep' ? 'sep' : row.value))).toEqual(['a', 'c', 'sep', 'b']);
  });

  it('draws no separator while only one group has a type', () => {
    const only = groups({ a: 'service', c: 'service' });
    expect(connectionTypeChoices(word, word, only.ids, only.groups)).not.toContain('sep');
    const protocols = groups({ b: 'protocol' });
    expect(connectionTypeChoices(word, word, protocols.ids, protocols.groups)).toHaveLength(1);
  });

  it('lists the services of the contract’s own table, then the protocol after the separator', () => {
    expect(
      connectionTypeChoices(word, word).map((row) => (row === 'sep' ? row : row.value)),
    ).toEqual([
      'fal',
      'openrouter',
      'openai',
      'together',
      'recraft',
      'bfl',
      'gemini',
      'ideogram',
      'runware',
      'replicate',
      'higgsfield',
      'sep',
      'openai-compatible',
    ]);
  });
});
