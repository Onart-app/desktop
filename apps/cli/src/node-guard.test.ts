import { readFileSync } from 'node:fs';

import { CLI_ERROR_CODES, EXIT_CODES } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

describe('node-guard.ts', () => {
  // The guard imports nothing, so it spells the code and the exit out; this keeps those
  // literals equal to the shared constants.
  const source = readFileSync(new URL('./node-guard.ts', import.meta.url), 'utf8');

  it('reports WRONG_NODE and exits with the shared wrongNode code', () => {
    expect(source).toContain(`code: '${CLI_ERROR_CODES.WRONG_NODE}'`);
    expect(source).toContain(`process.exit(${String(EXIT_CODES.wrongNode)})`);
  });

  it('writes nothing to stdout in mcp mode (stdout is the JSON-RPC channel)', () => {
    expect(source).toContain("process.argv[2] === 'mcp' ? process.stderr : process.stdout");
    expect(source.match(/process\.stdout\.write/g)).toBeNull();
  });
});
