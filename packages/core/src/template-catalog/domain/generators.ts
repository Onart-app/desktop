/**
 * Templates of the index that take the shape of a text-to-image template and are no generator, by name with the
 * reason in plain words. The place that reads the index's set of templates leaves them out and says why; the converter is not
 * asked about them.
 */
export const NOT_GENERATORS: Readonly<Record<string, string>> = {
  utility_pid_latent_upscale_dit:
    'it decodes a latent that another model made, to a larger picture; it starts from no prompt',
};
