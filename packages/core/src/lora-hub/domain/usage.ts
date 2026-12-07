/*
 * What a LoRA card says about using it: the lines of a README (already plain text, see
 * `plainText`) that tell how its author words prompts, picked by keywords in English and Chinese (many Qwen cards are
 * Chinese). Licence, training, install, credits, links, tables and bare settings (strength, steps, cfg: the job of `settings-lines.ts`)
 * never count. Pure string work; the result goes into the prompt helper's `<loras>` data block, never anywhere it
 * could be rendered as markup.
 */

/** The most characters of notes one LoRA gets. */
const NOTES_MAX = 600;

/** A line worth keeping: it speaks of the trigger, the prompt, the use or the look. */
const USEFUL =
  /trigger|prompt|\buse[ds]?\b|\busing\b|usage|recommend|\bbest\b|works?\s+(?:well|best)|\btips?\b|\bavoid\b|\bstyle\b|\bdescribe\b|触发词|提示词|推荐|使用|建议/i;

/** A line about something else: licence, training, installing, credit, money, settings. */
const NOISE =
  /licen[sc]e|apache|creativeml|\bmit\b|许可|\btrain(?:ed|ing)?\b|\bepochs?\b|\bsteps?\b|\brank\b|\balpha\b|learning[\s_-]?rate|\blr\b|\bbatch\b|\bdataset\b|\boptimi[sz]er\b|训练|数据集|\binstall|\bworkflow|comfy\s?ui|\bnodes?\b|\bdownload|下载|安装|\bcredits?\b|\bthanks\b|\bdonat|patreon|buy me|ko-fi|discord|\bcfg\b|\bsampler\b|\bscheduler\b|\bstrength\b|\bweights?\b|\bseed\b/i;

const isTableRow = (line: string): boolean => line.startsWith('|') || /^[-=*_\s]{3,}$/.test(line);

/** Mostly links or numbers: nothing to read. */
const isThin = (line: string): boolean => {
  const words = line.replaceAll(/https?:\/\/\S+/g, '').replaceAll(/[\d\s.,:;%x/()-]+/g, '');
  return words.length < 4;
};

/** The line as one tidy sentence: list marks and emphasis gone, whitespace collapsed. */
const tidy = (line: string): string =>
  line
    .replace(/^[\s>*•\-–]+/, '')
    .replaceAll(/[*_`]{1,3}/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim();

/** `text` cut to `max` characters at the last sentence end that leaves at least 40% of it, else at a word, with «…». */
const cutAtSentence = (text: string, max: number): string => {
  if (text.length <= max) {
    return text;
  }
  const head = text.slice(0, max);
  const ends = [...head.matchAll(/[.!?。！？](?=\s|$)/g)];
  const last = ends.at(-1);
  if (last !== undefined && last.index + 1 >= max * 0.4) {
    return head.slice(0, last.index + 1);
  }
  const space = head.lastIndexOf(' ');
  return `${(space > max * 0.5 ? head.slice(0, space) : head).trimEnd()}…`;
};

/**
 * The usage notes of a card: its lines that mention the trigger, the prompt, the use or the look, in card order, joined
 * by a space and cut at a sentence to `max` characters (600). `undefined` when no line scores, so the helper writes no
 * `Notes` line rather than an empty one.
 */
export function loraUsageNotes(readmePlain: string, max = NOTES_MAX): string | undefined {
  const picked: string[] = [];
  let used = 0;
  for (const raw of readmePlain.split('\n')) {
    const line = tidy(raw);
    if (line === '' || isTableRow(line) || isThin(line) || NOISE.test(line) || !USEFUL.test(line)) {
      continue;
    }
    if (picked.includes(line)) {
      continue;
    }
    picked.push(line);
    used += line.length + 1;
    if (used >= max) {
      break;
    }
  }
  return picked.length === 0 ? undefined : cutAtSentence(picked.join(' '), max);
}
