import { w } from '../../shared/i18n/index.ts';

const t = () => w().web.entities.settings.rootSteps;

/** The platforms that have steps, in the order the steps page draws them. */
export const ROOT_PLATFORM_IDS = ['ios', 'android', 'windows', 'macos'] as const;

/** A platform that has steps for trusting the studio's root. */
export type RootPlatformId = (typeof ROOT_PLATFORM_IDS)[number];

/** One platform's group of steps: its name, its numbered steps and the one line on the menus' names. */
export interface RootPlatform {
  id: RootPlatformId;
  title: string;
  steps: readonly string[];
  varies: string;
}

/** Every platform's steps, in the order of {@link ROOT_PLATFORM_IDS}: the one owner of the steps for the steps page of «Мережа» and the install guide. */
export const rootPlatforms = (): readonly RootPlatform[] =>
  ROOT_PLATFORM_IDS.map((id) => ({ id, ...t()[id] }));

/** The title and the foot of the steps: the foot says what to see once the root is trusted. */
export const rootStepsWords = () => ({ title: t().title, foot: t().foot });

/** What the browser tells about the device. */
export interface DeviceHints {
  userAgent: string;
  /** `navigator.maxTouchPoints`: an iPad asks for the desktop page and says «Macintosh», touch tells it apart. */
  touchPoints: number;
}

/** The platform of a device read from its browser's words, or null when it is none the studio has steps for. */
export function platformOf({ userAgent, touchPoints }: DeviceHints): RootPlatformId | null {
  const says = (word: string): boolean => userAgent.includes(word);
  if (says('iPhone') || says('iPad') || says('iPod') || (says('Macintosh') && touchPoints > 1)) {
    return 'ios';
  }
  if (says('Android')) {
    return 'android';
  }
  if (says('Windows')) {
    return 'windows';
  }
  return says('Macintosh') ? 'macos' : null;
}

/** The guide's groups: the ones in sight and the ones folded below them. */
export interface GuideSteps {
  open: readonly RootPlatform[];
  folded: readonly RootPlatform[];
}

/** This device's steps first and in sight, the others folded; a platform the studio does not know sees every platform's steps. */
export function guideSteps(platform: RootPlatformId | null): GuideSteps {
  const all = rootPlatforms();
  if (platform === null) {
    return { open: all, folded: [] };
  }
  return {
    open: all.filter((one) => one.id === platform),
    folded: all.filter((one) => one.id !== platform),
  };
}
