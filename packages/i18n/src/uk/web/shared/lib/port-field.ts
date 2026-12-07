/** The Ukrainian words of `web/shared/lib/port-field`: the refusals every settings section's port field shares. */
export const portField = {
  /** The page's own refusal before sending: not a port. */
  number: 'Ціле число від 1 до 65535',
  /** The page's other refusal: the Figma plugin's range, from `from` to `to`. */
  figma: (from: number, to: number): string => `${String(from)}–${String(to)} зайняті Figma`,
  /** The studio refused a port the page let through. */
  studio: 'Порт не прийнято',
  /** Another program holds the port the studio was asked to move to. */
  busy: 'Порт зайнятий',
};
