import { onScopeDispose, readonly, ref } from 'vue';

import { agentActivitySource } from './shell-bridge.ts';

import type { Ref } from 'vue';
import type { AgentActivitySource } from './shell-bridge.ts';

/**
 * Where the strip «агент працює» is. `off`: nothing is drawn. `on`: an agent made a request within the first
 * half of its lit time, the strip is at full strength. `fade`: the second half, the strip dims to nothing
 * over `fadeMs`. A request while `fade` runs puts it back to `on`.
 */
export type AgentStripPhase = 'off' | 'on' | 'fade';

/** What `useAgentStrip` hands the component. */
export interface AgentStrip {
  readonly phase: Readonly<Ref<AgentStripPhase>>;
  /** The caller of the latest request (`x-onart-agent`); empty while `off`. */
  readonly name: Readonly<Ref<string>>;
  /** How long the fade takes: half the lit time, in milliseconds. */
  readonly fadeMs: Readonly<Ref<number>>;
}

/** Where the strip hears requests; tests pass their own, the app finds the shell's. */
export interface AgentStripOptions {
  readonly source?: AgentActivitySource | undefined;
}

/**
 * The state of the strip «агент працює»: paint only, it never takes input. Every request
 * the shell reports lights it (`on`) for half of its lit time (the lease TTL, 20 s), then it fades (`fade`)
 * for the other half and goes (`off`); a new request starts over. The timers run from the moment the page
 * hears the request, not from the shell's clock, so a skew between the two cannot cut or stretch the strip.
 * Subscribes when called (inside a component's setup or any effect scope) and stops with the scope. Without
 * the shell's source (a browser, a release app) it stays `off` and listens to nothing.
 */
export function useAgentStrip(options: AgentStripOptions = {}): AgentStrip {
  const phase = ref<AgentStripPhase>('off');
  const name = ref('');
  const fadeMs = ref(0);
  let timers: ReturnType<typeof setTimeout>[] = [];

  const clear = (): void => {
    for (const timer of timers) {
      clearTimeout(timer);
    }
    timers = [];
  };

  const source = 'source' in options ? options.source : agentActivitySource();
  const stop = source?.((event) => {
    clear();
    const half = (event.ttlSec * 1000) / 2;
    name.value = event.name;
    fadeMs.value = half;
    phase.value = 'on';
    timers = [
      setTimeout(() => {
        phase.value = 'fade';
      }, half),
      setTimeout(() => {
        phase.value = 'off';
        name.value = '';
      }, half * 2),
    ];
  });

  onScopeDispose(() => {
    clear();
    stop?.();
  });
  return { phase: readonly(phase), name: readonly(name), fadeMs: readonly(fadeMs) };
}
