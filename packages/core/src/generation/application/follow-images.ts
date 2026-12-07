import { imageRefsOf, withImageRefs } from '@onart/contracts';

import type { FollowRefs } from '../../frames/index.ts';
import type { GenerationRequest } from '@onart/contracts';

/**
 * The request with every picture it names (refs, init, mask and each named input: `imageRefsOf`) brought into its project
 * (`FollowRefs`): a picture of another project is an asset of this one in the copy that comes back, so the turn and the
 * jobs name what this project holds. When nothing moved (or there is no `follow`: a world with one project) the same request comes back.
 */
export const followImages = async (
  follow: FollowRefs | undefined,
  request: GenerationRequest,
): Promise<GenerationRequest> => {
  const named = imageRefsOf(request).map(({ ref }) => ref);
  if (follow === undefined || named.length === 0) {
    return request;
  }
  const followed = await follow(request.projectId, named);
  if (followed.every((ref, index) => ref === named[index])) {
    return request;
  }
  return withImageRefs(request, followed);
};
