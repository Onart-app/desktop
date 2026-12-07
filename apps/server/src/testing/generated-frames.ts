import type { Frame, GeneratedFrame } from '@onart/contracts';

/** The frame, narrowed to a generated one (a test that generated it knows it is). */
export const generatedFrame = (frame: Frame): GeneratedFrame => {
  if (frame.origin !== 'generated') {
    throw new Error(`frame ${frame.id} is not a generated frame`);
  }
  return frame;
};

/** Every frame, narrowed to a generated one. */
export const generatedFrames = (frames: readonly Frame[]): GeneratedFrame[] =>
  frames.map(generatedFrame);
