/** `edit` for an image-to-image LoRA (a pipeline tag of `image-to-image`), else `image`. */
export function kindOf(pipelineTag: string | undefined): 'image' | 'edit' {
  return pipelineTag === 'image-to-image' ? 'edit' : 'image';
}
