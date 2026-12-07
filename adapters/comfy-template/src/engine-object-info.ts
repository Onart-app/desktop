import type { ObjectInfoFixture } from '@onart/contracts';

/**
 * The whole node list of the pinned engine (every class with its inputs and outputs, in the engine's own input order), as
 * captured on the CPU with the card hidden: the file is named by the engine's version (`node-lists/object-info-v<version>.json`). It
 * is the fallback: the server reads the list its engine home captured at install (`engineNodeList`) and falls back on this one only
 * for a home that has none. Never read by the SPA, which does not bundle it. A new engine pin brings its own file (`capture` writes
 * it) and the import line below.
 */
export async function loadEngineObjectInfo(): Promise<ObjectInfoFixture> {
  const file = await import('../node-lists/object-info-v0.44.2.json', { with: { type: 'json' } });
  return file.default as unknown as ObjectInfoFixture;
}
