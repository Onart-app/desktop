import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import comfyuiLogo from '../c-provider-logo/logos/comfyui.svg?raw';

/** The SHA-256 of ComfyUI's mark as the project gives it: the studio shows it unaltered beside its name, credited in NOTICE. */
const AS_PROVIDED = 'fccfd4a21f1b94302c6f5f15b129071cc70f6eba9c7346ad6e3414ebd9b65c2f';

describe('the engine logo', () => {
  it('shows ComfyUI’s mark as the project provides it: an edit of the file fails here', () => {
    expect(createHash('sha256').update(comfyuiLogo, 'utf8').digest('hex')).toBe(AS_PROVIDED);
  });
});
