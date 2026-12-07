import { createOnartIntro } from '../../apps/web/src/shared/lib/motion/onart-intro.ts';
import { INTRO_END, INTRO_TRACKS } from '../../apps/web/src/shared/lib/motion/onart-timeline.ts';
import {
  MASTER_PATHS,
  MASTER_VIEW_BOX,
} from '../../apps/web/src/shared/ui/c-onart-mark/master-paths.ts';

import type { Track } from '../../apps/web/src/shared/lib/motion/track.ts';

/*
 * The Onart intro as a script-free page animation: `render(t)` of the studio's own timeline
 * (`apps/web/src/shared/lib/motion`) turned into inline SVG animated by CSS `@keyframes`, for the shell's start page. The page
 * has a CSP without scripts, so nothing can run `render(t)` there; this file runs it at build time instead.

 * What follows one track keeps its keys: the keyframes sit at the track's times and every stretch carries the track's own
 * cubic-bezier (the text's move and fade). What is derived from several tracks (the body's shape and opacity, the knob
 * hole's) is sampled from `render(t)` at 120 Hz with stepped keyframes (`step-end`), so each frame is the SPA's own.
 * The last frame is the master's five paths verbatim. Pure: no files; `draw-start-intro.ts` writes the result.
 */

/** The sampling rate of the derived values, Hz. */
const SAMPLE_HZ = 120;

/** How the script is run, as the generated file's header names it. */
const SOURCE = '`node scripts/draw-start-intro.ts`';

const MASK_BOX = { x: -40, y: -40, width: 220, height: 120 } as const;
const NO_KNOB = 'path("M0 0Z")';

/** A number as short CSS text: four decimals at most, no `-0`. */
function num(value: number): string {
  const text = Number(value.toFixed(4)).toString();
  return text === '-0' ? '0' : text;
}

/** The keyframe selector of time `t` ms in an animation of {@link INTRO_END} ms. */
function at(t: number): string {
  return `${num((t / INTRO_END) * 100)}%`;
}

/** One keyframe: `declarations` from `t`, and the curve of the stretch that starts here. */
function keyframe(t: number, declarations: string, timing: string): string {
  return `${at(t)}{${declarations};animation-timing-function:${timing}}`;
}

/** The CSS of a bezier easing. */
function bezier(points: readonly [number, number, number, number]): string {
  return `cubic-bezier(${points.map(num).join(',')})`;
}

/**
 * The keyframes of one track, exact: the keys at their times, each stretch on the curve that arrives at its end (CSS puts
 * that curve on the keyframe the stretch starts from). A hold before the first key and after the last is written out,
 * because a missing 0% / 100% keyframe would fall back to the element's base style.
 */
function trackKeyframes(name: string, track: Track, declare: (value: number) => string): string[] {
  const keys = [track.start, ...track.arrivals];
  const lines: string[] = [`@keyframes ${name}{`];
  if (track.start.t > 0) lines.push(keyframe(0, declare(track.start.v), 'linear'));
  keys.forEach((key, index) => {
    const next = track.arrivals[index];
    lines.push(
      keyframe(key.t, declare(key.v), next === undefined ? 'linear' : bezier(next.ease.points)),
    );
  });
  const last = keys.at(-1);
  if (last !== undefined && last.t < INTRO_END) {
    lines.push(keyframe(INTRO_END, declare(last.v), 'linear'));
  }
  lines.push('}');
  return lines;
}

/** The times of the samples: every 1/120 s from 0, while the intro is still running. */
function sampleTimes(): number[] {
  const step = 1000 / SAMPLE_HZ;
  const times: number[] = [];
  for (let k = 0; k * step < INTRO_END; k++) times.push(k * step);
  return times;
}

/** A stepped keyframes rule: a frame is written only where it differs from the one before. */
function sampledKeyframes(name: string, frames: readonly { t: number; css: string }[]): string[] {
  const lines: string[] = [`@keyframes ${name}{`];
  let previous = '';
  for (const frame of frames) {
    if (frame.css === previous) continue;
    previous = frame.css;
    lines.push(keyframe(frame.t, frame.css, 'step-end'));
  }
  lines.push('}');
  return lines;
}

/** The CSS of the whole animation, one array element per line of it. */
function cssLines(): string[] {
  const intro = createOnartIntro(MASTER_PATHS);
  const body: { t: number; css: string }[] = [];
  const knob: { t: number; css: string }[] = [];
  for (const t of sampleTimes()) {
    const scene = intro.render(t);
    if (scene.final)
      throw new Error(`the intro is final at ${num(t)} ms, before ${String(INTRO_END)}`);
    body.push({ t, css: `d:path("${scene.bodyD}");fill-opacity:${num(scene.bodyOpacity)}` });
    const mask = scene.knobMask;
    knob.push({
      t,
      css:
        mask === null
          ? `d:${NO_KNOB};fill-opacity:0`
          : `d:path("${mask.d}");fill-opacity:${num(mask.opacity)}`,
    });
  }
  const duration = `${String(INTRO_END)}ms`;
  const run = (name: string, timing: string): string => `${name} ${duration} ${timing} both`;
  const animate = (name: string, timing: string): string => `animation:${run(name, timing)}`;
  return [
    // the stage: nothing is drawn before the first keyframe, and `.still` waits for the end
    '.intro .body{fill-opacity:0}',
    '.intro .text{opacity:0;transform:translateX(27px)}',
    '.intro .still{visibility:hidden}',
    `.intro .body{${animate('intro-body', 'step-end')}}`,
    `.intro .knob{${animate('intro-knob', 'step-end')}}`,
    `.intro .text{animation:${run('intro-text-move', 'linear')},${run('intro-text-fade', 'linear')}}`,
    `.intro .run{${animate('intro-run', 'linear')}}`,
    `.intro .still{${animate('intro-still', 'linear')}}`,
    // reduced motion: the still wordmark at once, no animation
    '@media (prefers-reduced-motion:reduce){.intro .run{display:none}.intro .still{visibility:visible;animation:none}}',
    ...sampledKeyframes('intro-body', body),
    ...sampledKeyframes('intro-knob', knob),
    ...trackKeyframes(
      'intro-text-move',
      INTRO_TRACKS.text,
      (v) => `transform:translateX(${num(v)}px)`,
    ),
    ...trackKeyframes('intro-text-fade', INTRO_TRACKS.textOpacity, (v) => `opacity:${num(v)}`),
    // the moving parts leave and the master's paths take their place on the last frame
    `@keyframes intro-run{0%{visibility:visible;animation-timing-function:step-end}100%{visibility:hidden}}`,
    `@keyframes intro-still{0%{visibility:hidden;animation-timing-function:step-end}100%{visibility:visible}}`,
  ];
}

/** The animated wordmark as inline SVG (no script, no `url()` but the knob's own mask). */
function svg(): string {
  const [n, a, r, t, o] = MASTER_PATHS;
  const letters = [n, a, r, t].map((d) => `<path d="${d ?? ''}"/>`).join('');
  const { x, y, width, height } = MASK_BOX;
  const box = `x="${String(x)}" y="${String(y)}" width="${String(width)}" height="${String(height)}"`;
  return [
    `<svg class="intro" viewBox="${MASTER_VIEW_BOX}" aria-hidden="true" focusable="false">`,
    `<defs><mask id="knob" maskUnits="userSpaceOnUse" ${box}><rect ${box} fill="white"/>`,
    `<path class="knob" fill="black" fill-opacity="0" d="M0 0Z"/></mask></defs>`,
    `<g class="run"><path class="body" fill-rule="evenodd" mask="url(#knob)"/><g class="text">${letters}</g></g>`,
    `<g class="still">${letters}<path fill-rule="evenodd" clip-rule="evenodd" d="${o ?? ''}"/></g>`,
    '</svg>',
  ].join('');
}

/** A string as a single-quoted TypeScript literal (Prettier's form); the generated text never holds a quote or a backslash. */
function quote(text: string): string {
  if (/['\\\n]/.test(text)) throw new Error(`cannot quote «${text.slice(0, 60)}»`);
  return `'${text}'`;
}

/** The text of `apps/shell/src/start-intro.generated.ts`. */
export function renderStartIntro(): string {
  const lines = cssLines()
    .map((line) => `  ${quote(line)},`)
    .join('\n');
  return `/*
 * GENERATED by ${SOURCE}: do not edit by hand. The Onart intro of \`apps/web/src/shared/lib/motion\` as inline
 * SVG animated by CSS keyframes, for the shell's start page (its CSP allows no script). Rerun the script when the motion
 * or the master changes; \`scripts/draw-start-intro/render.test.ts\` fails while this file is stale.
 */

/** The intro's length in ms (the timeline's end). */
export const START_INTRO_MS = ${String(INTRO_END)};

/** The wordmark as inline SVG: the moving parts, then the master's paths verbatim for the last frame. */
export const START_INTRO_SVG =
  ${quote(svg())};

/** Its CSS: the stage, the animations and their keyframes; reduced motion shows the still wordmark at once. */
export const START_INTRO_CSS: string = [
${lines}
].join('');
`;
}
