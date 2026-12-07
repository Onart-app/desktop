import { PRODUCT_NAME } from '@onart/contracts';
import { w } from '../../shared/i18n/index.ts';
import { engineActFor, formatWholeGb } from '../../shared/lib/index.ts';

import type { EngineAct } from '../../shared/lib/index.ts';
import type {
  EnvironmentStatus,
  HardwareSummary,
  HardwareVendor,
  HardwareWarning,
  LocalTier,
} from '@onart/contracts';

const words = () => w().web.entities.environment.hardware;

/** What the banner says about this PC and the one act that fits it. */
export interface HardwareBanner {
  tier: LocalTier;
  /** The tier in one phrase. */
  title: string;
  /** The labelled facts, one line: the card and its memory, or that none was found. */
  facts: string[];
  /** The warnings, one line each, in the words they always had. */
  warnings: string[];
  /** The one button: the engine's download, or the servers' section for a PC that cannot draw. */
  act: EngineAct | null;
  /** The line under the button of a download: what the engine is and what it takes (labelled). */
  foot: string | null;
}

/** What the banner depends on besides the hardware and the engine. */
export interface BannerContext {
  /** This device may start the engine's download (a phone without the right may not: it has no act). */
  download: boolean;
  /** The switch «Локальна генерація» (on when absent): off, the act is the servers', whatever the card. */
  local?: boolean;
}

/** Where the banner's act is done when it is not done in place: the engine's section holds the download, the servers' section the way out of a PC that cannot draw. */
export const hardwareActSection = (act: EngineAct): 'engine' | 'cloud' =>
  act === 'download' ? 'engine' : 'cloud';

const TITLES: Readonly<Record<Exclude<LocalTier, 'unknown'>, () => string>> = {
  good: () => words().titleGood,
  small: () => words().titleSmall,
  none: () => words().titleNone,
};

/** The warning's words; `vendor` is the adapter the build was chosen for (only AMD's and Intel's cards are unverified). */
function warningLine(warning: HardwareWarning, vendor: HardwareVendor | undefined): string {
  switch (warning) {
    case 'unverified':
      return words().unverified(vendor === 'intel' ? 'Intel' : 'AMD', PRODUCT_NAME);
    case 'old-driver':
      return words().oldDriver;
    case 'needs-windows-11':
      return words().needsWindows11;
  }
}

/** The facts line: the card's name and its memory; «Відеокарту не знайдено» when there is none. */
function factsOf(summary: HardwareSummary): string[] {
  if (summary.device === null) {
    return [words().noDevice];
  }
  const size =
    summary.budgetMb === null
      ? null
      : words().vram(formatWholeGb(Math.max(1, Math.round(summary.budgetMb / 1024))));
  return [words().device(summary.device.name), ...(size === null ? [] : [size])];
}

/** The act that fits: no card, the server; a card and no engine, the download (where this device may start it). */
function actOf(
  tier: LocalTier,
  status: EnvironmentStatus | undefined,
  ctx: BannerContext,
): HardwareBanner['act'] {
  const { download, local = true } = ctx;
  const act = engineActFor(tier, local);
  return act === 'connect-server' || (download && status?.state === 'not-installed') ? act : null;
}

/**
 * What the banner says, from the studio's summary (`system.hardware`, `system.status.hardware`) and the engine's status: the tier as the
 * title, the labelled facts, the warnings, and the one act that fits (the engine not installed and a card that can draw: its download, for
 * the places that carry it; no card: connect a server; else none). Null while the hardware is not read (summary absent, tier `unknown`),
 * and for a good PC with nothing to press and nothing to warn of: the banner stands only when it has something to say.
 */
export function bannerOf(
  summary: HardwareSummary | undefined,
  status: EnvironmentStatus | undefined,
  ctx: BannerContext,
): HardwareBanner | null {
  if (summary === undefined || summary.tier === 'unknown') {
    return null;
  }
  const act = actOf(summary.tier, status, ctx);
  const warnings = summary.warnings.map((warning) => warningLine(warning, summary.device?.vendor));
  if (summary.tier === 'good' && act === null && warnings.length === 0) {
    return null;
  }
  return {
    tier: summary.tier,
    title: TITLES[summary.tier](),
    facts: factsOf(summary),
    warnings,
    act,
    foot: act === 'download' ? words().engineCost : null,
  };
}
