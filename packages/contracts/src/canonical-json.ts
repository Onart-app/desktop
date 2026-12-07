/**
 * Canonical JSON: object keys sorted at every depth, `undefined` members dropped, so two equal
 * values always print the same bytes. The frame key and a held part's key hash this text; the
 * adapter contract check compares payloads by it. Pure, so the SPA may run it too.
 */
export const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : inner,
  );
