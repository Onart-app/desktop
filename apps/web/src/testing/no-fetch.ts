/*
 * Setup file of the SPA's tests: an unstubbed `fetch` fails with the address it was given, where happy-dom's own would send
 * the request to its default origin (localhost:3000) and hang or pass by accident. A test that needs `fetch` stubs its own over
 * this one (`vi.stubGlobal('fetch', …)`); `vi.unstubAllGlobals()` then brings this one back, not the real one, because the
 * stand-in is assigned here and not stubbed.
 */

const addressOf = (input: Parameters<typeof fetch>[0]): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

globalThis.fetch = (input) => {
  throw new Error(`a test called fetch without stubbing it: ${addressOf(input)}`);
};
