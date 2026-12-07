import { nextTick } from 'vue';

import type { QueryClient } from '@tanstack/vue-query';
import type { Pinia } from 'pinia';
import type { Router } from 'vue-router';

/**
 * The attribute on `<html>` the agent API waits for after a reload: `'1'`
 * once the first route is mounted and `system.status` has settled. Always on, in every build and every browser,
 * so a reload of the user's own window and a `--browser` instance work too.
 */
const READY_ATTRIBUTE = 'data-onart-ready';

/** The page's name for the handle: `window.__onart`. */
const HANDLE_KEY = '__onart';

/**
 * What an agent reaches from `window.__onart` through `/eval`: the live router, query client and Pinia,
 * and `ready`. Present only in the instance SPA build (see {@link agentBuild}).
 */
export interface OnartHandle {
  readonly router: Router;
  readonly queryClient: QueryClient;
  readonly pinia: Pinia;
  /** Resolves when the first route is mounted and `system.status` has settled (answered or failed). */
  readonly ready: Promise<void>;
}

/**
 * Whether this is the instance SPA build: `apps/web/vite.config.ts` defines `__ONART_AGENT__` as true when
 * `ONART_AGENT_SPA=1` (the build made for an agent instance) and as false in every other
 * build, so the handle's code is dropped from the studio the user's server serves. Unset (vitest, the
 * dev server's raw modules) reads as false; a test stubs the global.
 */
export function agentBuild(): boolean {
  return typeof __ONART_AGENT__ !== 'undefined' && __ONART_AGENT__;
}

/** Puts the handle on `target` (the `window`) as `__onart`. */
export function installAgentHandle(target: object, handle: OnartHandle): void {
  Reflect.set(target, HANDLE_KEY, handle);
}

/** What readiness waits for. */
export interface ReadyParts {
  readonly router: Router;
  /** Asks for `system.status` through the query client (shared with the page's own query). */
  readonly fetchStatus: () => Promise<unknown>;
  readonly root: HTMLElement;
}

/**
 * Resolves once the first navigation is done and one render pass has passed (the route's page is mounted): what the start splash
 * waits for, since the app can be used from here and its data arrives as the page asks for it. Never rejects.
 */
export async function firstRouteMounted(router: Router): Promise<void> {
  await router.isReady().catch(() => undefined);
  await nextTick();
}

/**
 * Waits for {@link firstRouteMounted} and the first `system.status` (answered or failed: a studio that is down is a state worth a
 * shot), then sets {@link READY_ATTRIBUTE} on `root`. Never rejects.
 */
export async function becomeReady({ router, fetchStatus, root }: ReadyParts): Promise<void> {
  await firstRouteMounted(router);
  await fetchStatus().catch(() => undefined);
  root.setAttribute(READY_ATTRIBUTE, '1');
}
