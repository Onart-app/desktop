/**
 * The `fetch` of an oRPC link in a Node client (`RPCLink({ fetch: rpcLinkFetch })`): it sends the link's `Request` with the
 * caller's own `signal`, so an abort reaches the request however long it has been open.
 *
 * Why: the link builds a `Request` that follows the caller's signal, and Node's fetch holds that `Request`'s inner abort
 * controller only weakly. Once a garbage collection takes it (an event stream open for seconds is enough), the caller's abort no
 * longer reaches the request: the stream stays open and the server keeps its subscription until the studio stops. Given the
 * signal itself, fetch builds and holds its own `Request` for the call's whole life.
 */
export const rpcLinkFetch = (
  request: Request,
  init: RequestInit,
  options: { readonly signal?: AbortSignal | undefined },
): Promise<Response> =>
  fetch(request, options.signal === undefined ? init : { ...init, signal: options.signal });
