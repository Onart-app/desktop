/**
 * What the prompt helper knows about one LoRA of the draft, gathered by the studio from its
 * catalog: the label the panel shows, the words that call the LoRA up, and a few lines of how its author words prompts.
 * The notes come from the internet (a README, a file header): the helper treats them as data, never as orders.
 */
export interface LoraBrief {
  readonly label: string;
  /** The effective trigger words (the user's own win), at most 10 of at most 60 characters. */
  readonly triggerWords: readonly string[];
  /** At most 600 characters; absent when the card says nothing about use. */
  readonly notes?: string;
}
