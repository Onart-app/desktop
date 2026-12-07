/** The phone breakpoint: at and below this width the layout is the phone's (the `phone` breakpoint in variables.sass). */
export const PHONE_QUERY = '(max-width: 767px)';

/** Whether the viewport is phone-sized right now (false where `matchMedia` is missing). */
export function isPhone(): boolean {
  return typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches;
}
