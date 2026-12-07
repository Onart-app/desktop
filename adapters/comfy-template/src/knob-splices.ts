/**
 * The knobs a template's graph has no node for, by template name: a node spliced into the positive link only when a
 * job sets the knob, so the entry's graph, hash and frame keys stay. FLUX.1 dev and Krea have no guidance node in their templates: the
 * engine runs them at its own 3.5 (`model_base.py`), which is the value that leaves the graph as it is. Beside the overlay, like
 * `FAMILY_BASES`: it only improves an entry, and a template absent from it is built all the same.
 */
const FLUX_GUIDANCE = {
  guidance: {
    class: 'FluxGuidance',
    input: 'guidance',
    through: 'conditioning',
    default: 3.5,
  },
};

/**
 * The splices of each template that needs one: knob name → the node class spliced in, the input its value lands in, the input of that
 * class that takes the link, and the value that leaves the graph as it is.
 */
export const KNOB_SPLICES: Readonly<
  Record<
    string,
    Readonly<
      Record<
        string,
        {
          readonly class: string;
          readonly input: string;
          readonly through: string;
          readonly default: number;
        }
      >
    >
  >
> = {
  flux_dev_full_text_to_image: FLUX_GUIDANCE,
  flux1_krea_dev: FLUX_GUIDANCE,
};
