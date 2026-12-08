import { useId } from 'vue';

/** The names one mounted component gives the SVG elements it refers to, and the references to them. */
export interface SvgRefs {
  /** The element's id, unique to this mounted component. */
  id: (name: string) => string;
  /** The `url(#…)` that points at the element of `name`. */
  url: (name: string) => string;
}

/**
 * Ids for the SVG elements a component names (clips, masks, filters, gradients), unique to each mounted copy so two copies on one page
 * never point at each other's, with the `url(#…)` of each. `part` is the component's own name. Call it in `setup`.
 */
export function useSvgRefs(part: string): SvgRefs {
  const uid = useId();
  const id = (name: string): string => `${part}-${uid}-${name}`;
  return { id, url: (name: string): string => `url(#${id(name)})` };
}
