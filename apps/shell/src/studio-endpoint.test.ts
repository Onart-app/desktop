import { describe, expect, it } from 'vitest';

import { createStudioEndpoint } from './studio-endpoint.ts';

describe('createStudioEndpoint', () => {
  it('answers the port it was given and follows set()', () => {
    const endpoint = createStudioEndpoint(9240);
    expect(endpoint.origin()).toBe('http://127.0.0.1:9240');
    endpoint.set(9250);
    expect(endpoint.port()).toBe(9250);
    expect(endpoint.origin()).toBe('http://127.0.0.1:9250');
  });
});
