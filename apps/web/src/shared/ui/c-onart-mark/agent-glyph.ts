/**
 * The agent's mark inside the O: a `>_` drawn in the O's own 36-unit box, so the wordmark and the O alone share
 * it. The O is a rounded square with a 6-unit wall, so its counter is x 6-30, y 6-30 with its centre at (18, 18).
 */

export { AGENT_CHEVRON, AGENT_CURSOR } from './agent-paths.ts';

/** The stroke of both, in the O's units (1.6 px at the bar's 22 px). */
export const AGENT_STROKE = 2.6;

/** The opacity after the flash: where the mark rests, then fades from. */
const SETTLED = 0.7;
/** How long the flash takes to come down to {@link SETTLED}, ms. */
const FLASH_MS = 800;
/** How long the mark rests at {@link SETTLED}, from the command, ms. */
const HOLD_MS = 10_000;
/** The whole window, from the command to nothing, ms. */
export const AGENT_WINDOW_MS = 20_000;

/** One keyframe of the agent mark's timeline, in the shape `Element.animate` takes. */
export interface AgentKeyframe extends Keyframe {
  offset: number;
  opacity: number;
}

/**
 * The opacity timeline of one command: 1 at once, over 800 ms to 0.7, held to 10 s, then down to 0 by 20 s. Reduced motion starts
 * at 0.7 (no flash) and fades the same. Paint only; each segment has its own Bézier, never linear.
 */
export function agentTimeline(reduced: boolean): AgentKeyframe[] {
  const at = (ms: number): number => ms / AGENT_WINDOW_MS;
  const fade: AgentKeyframe = {
    offset: at(HOLD_MS),
    opacity: SETTLED,
    easing: 'cubic-bezier(0.4, 0, 0.6, 1)',
  };
  const end: AgentKeyframe = { offset: 1, opacity: 0 };
  if (reduced) {
    return [{ offset: 0, opacity: SETTLED }, fade, end];
  }
  return [
    { offset: 0, opacity: 1, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
    { offset: at(FLASH_MS), opacity: SETTLED },
    fade,
    end,
  ];
}
