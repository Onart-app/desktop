import type { HubClient } from '@onart/core';
import type { HelperPictures } from '@onart/infra';

// The example pictures of the helper catalog are OpenModelDB's: they sit on image hosts that are not Hugging Face, which the hub client
// never reaches. They are served like every card picture, by `GET /hub/images/<key>`: the key is registered in the shared picture index
// with the picture's address (never one from a request), and the route fetches it here, on the known picture hosts only.

/**
 * The Hugging Face client with the addresses `pictures` accepts answered from their own hosts (everything else passes through to the
 * client); without `pictures` the client itself.
 */
export const withHelperPictures = <C extends HubClient>(
  client: C,
  pictures: HelperPictures | undefined,
): C =>
  pictures === undefined
    ? client
    : {
        ...client,
        image: (url: string, signal?: AbortSignal) =>
          pictures.accepts(url) ? pictures.image(url, signal) : client.image(url, signal),
      };
