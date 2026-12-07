/** `send` as one call in flight: a second ask (a field's focusout, then a button) waits for the first instead of sending the same text again. */
export function oneAtATime(send: () => Promise<void>): () => Promise<void> {
  let sending: Promise<void> | null = null;
  return () => {
    sending ??= send().finally(() => {
      sending = null;
    });
    return sending;
  };
}
