import type { pGuard as ukSibling } from '../../../uk/web/pages/p-guard.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/pages/p-guard`. */
export const pGuard = {
  field: 'Password',
  button: 'Sign in',
  wrong: 'Wrong password',
  wait: (duration: string): string => `Too many attempts. Try again in ${duration}`,
} satisfies Words<typeof ukSibling>;
