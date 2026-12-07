/**
 * The shape a language's tree must have to match the source's: every string stays a string, every function keeps its
 * parameters (and returns a string), every object recurses. The Ukrainian tree is the source; an English file ends in
 * `satisfies Words<typeof ukSibling>`, so a missing key, a missing argument or a changed parameter is a `tsc` error.
 */
export type Words<T> = T extends string
  ? string
  : T extends (...args: infer Args) => string
    ? (...args: Args) => string
    : T extends object
      ? { [Key in keyof T]: Words<T[Key]> }
      : never;
