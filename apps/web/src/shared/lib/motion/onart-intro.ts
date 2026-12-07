import { createIntroShape, round4 } from './onart-shape.ts';
import { INTRO_END, introFrame } from './onart-timeline.ts';

import type { IntroOptions } from './onart-timeline.ts';

/** One path of the master, as drawn: its `d` verbatim and whether it fills even-odd (the O). */
export interface MasterPath {
  readonly d: string;
  readonly evenodd: boolean;
}

/** What to draw at one moment of the intro. */
export type IntroScene =
  | {
      /** From {@link INTRO_END} on: the master's own five paths, verbatim. */
      readonly final: true;
      readonly paths: readonly MasterPath[];
    }
  | {
      readonly final: false;
      /** The body (with the knob cut out of it when the knob is whole): one even-odd path. */
      readonly bodyD: string;
      readonly bodyOpacity: number;
      /** While the knob fades in it is a hole of this opacity in a mask over the body; `null` when it is not. */
      readonly knobMask: { readonly d: string; readonly opacity: number } | null;
      /** «nart»: the master's four letters, moved by `textDx` and faded by `textOpacity`. */
      readonly textOpacity: number;
      readonly textDx: number;
    };

/** The intro, made over one master. */
export interface OnartIntro {
  /** The intro's length in ms. */
  readonly end: number;
  /** The master's five paths: n, a, r, t, then the O (even-odd). */
  readonly master: readonly MasterPath[];
  /** A pure function of time: what the intro looks like `t` ms after it started. */
  render: (t: number, options?: IntroOptions) => IntroScene;
}

/**
 * Makes the intro over the master's path data (`MASTER_PATHS` of `shared/ui/c-onart-mark`: n, a, r, t, then the O).
 * `render(t)` is a pure function of `t`: the same moment draws the same frame, so any moment can be drawn, scrubbed and
 * frozen. The animated frames are built from the master's own curves; at the end the scene is the master's
 * paths verbatim, so the last frame is the master pixel for pixel.
 */
export function createOnartIntro(paths: readonly string[]): OnartIntro {
  if (paths.length !== 5) {
    throw new Error(`the master has five paths, got ${String(paths.length)}`);
  }
  const master = paths.map((d, i): MasterPath => ({ d, evenodd: i === paths.length - 1 }));
  const oPath = paths.at(-1) ?? '';
  const shape = createIntroShape(oPath);
  const render = (t: number, options?: IntroOptions): IntroScene => {
    const frame = introFrame(t, options);
    if (frame.final) {
      return { final: true, paths: master };
    }
    const bodyD = shape.bodyPath(frame.w);
    const knobD = shape.knobPath(frame.knobX, frame.knobScale);
    const whole = frame.knobOpacity >= 1;
    const hidden = frame.knobOpacity <= 0;
    return {
      final: false,
      bodyD: whole ? bodyD + knobD : bodyD,
      bodyOpacity: round4(frame.bodyOpacity),
      knobMask: whole || hidden ? null : { d: knobD, opacity: round4(frame.knobOpacity) },
      textOpacity: round4(frame.textOpacity),
      textDx: round4(frame.textDx),
    };
  };
  return { end: INTRO_END, master, render };
}
