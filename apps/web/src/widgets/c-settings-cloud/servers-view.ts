import { quotesEachCall, REMOTE_PROVIDER_FACTS, REMOTE_SERVICE_IDS } from '@onart/contracts';

import { moneyText } from '../../entities/cloud/index.ts';
import { w } from '../../shared/i18n/index.ts';

import type { ConnState } from '../../shared/ui/index.ts';
import type {
  CloudSettings,
  LlmServer,
  LlmTestResult,
  ModelRemote,
  RemoteProviderId,
} from '@onart/contracts';

/** One connection as its row draws it (`c-conn-row`): what it is called, its logo, what it gives, its state and what the state says. */
export interface ConnView {
  /** A service's id, a protocol connection's id, or an assistant server's id. */
  id: string;
  name: string;
  mark: RemoteProviderId;
  facts: string[];
  state?: ConnState | undefined;
  stateTip?: string | undefined;
}

/** What an image connection's row reads of a model the «Модель» menu lists: whose it is and its price. */
export interface RemoteModelRow {
  readonly remote?: ModelRemote | undefined;
}

/** The price fact of a service's models: «від $0.003 за кадр» for several prices, «$0.040 за кадр» for one; none while no price is known. */
function priceFact(models: readonly RemoteModelRow[]): string | undefined {
  const prices = models.flatMap((model) =>
    model.remote?.price === undefined ? [] : [model.remote.price],
  );
  const least = prices.toSorted((a, b) => a.amount - b.amount)[0];
  if (least === undefined) {
    return undefined;
  }
  const words = w().web.entities.cloud;
  const one = prices.every((price) => price.amount === least.amount && price.sizes === undefined);
  return (one ? words.perUnit : words.perUnitFrom)(moneyText(least.amount), least.unit);
}

/**
 * The image group's rows: each connected service (its key stored), then each protocol connection (its host), in the contract's order. A row
 * says how many models it brings to «Модель» and their price (a service that names the price before each frame says so, a protocol has none);
 * the pin marks the type whose models «Модель» lists (`cloud.active`).
 */
export function imageRows(cloud: CloudSettings, models: readonly RemoteModelRow[]): ConnView[] {
  const t = w().web.widgets.cSettingsCloud;
  const inUse = (type: string) =>
    cloud.active === type ? { state: 'in-use' as const, stateTip: t.inModelMenu } : {};
  const services = REMOTE_SERVICE_IDS.filter(
    (id) => cloud.providers.find((one) => one.id === id)?.keySet === true,
  ).map((id): ConnView => {
    const own = models.filter((model) => model.remote?.provider === id);
    const price = quotesEachCall(id) ? t.priceQuoted : priceFact(own);
    return {
      id,
      name: w().common.remoteProviders[id],
      mark: id,
      facts: [
        w().web.shared.lib.plural.modelCount(own.length),
        ...(price === undefined ? [] : [price]),
      ],
      ...inUse(id),
    };
  });
  const hosts = cloud.connections.map((one): ConnView => ({
    id: one.id,
    name: one.host,
    mark: one.type,
    facts: [w().web.shared.lib.plural.modelCount(one.models.length), t.noPrice],
    ...inUse(one.type),
  }));
  return [...services, ...hosts];
}

/** The last two labels of a host name (`api.openai.com` is `openai.com`), which a service's own pages share. */
const domainOf = (host: string): string => host.split(':')[0]?.split('.').slice(-2).join('.') ?? '';

/** The logo of an assistant server: the service whose own pages share its host's domain (openrouter.ai), else the protocol's initial. */
export function serverMark(host: string): RemoteProviderId {
  const domain = domainOf(host);
  const service = REMOTE_SERVICE_IDS.find((id) => {
    const page = REMOTE_PROVIDER_FACTS[id].keyPage;
    return page !== undefined && domain.includes('.') && new URL(page).host.endsWith(domain);
  });
  return service ?? 'openai-compatible';
}

/** What a server's last check says: nothing asked yet, it answers (with its models), its key is refused, or it does not answer. */
export type ServerCheck =
  | { kind: 'checking' }
  | { kind: 'ok'; models: readonly string[]; priced: boolean }
  | { kind: 'refused' }
  | { kind: 'offline' };

/** A `settings.testLlm` answer as a server's check; none yet while it is asked. */
export function serverCheckOf(answer: LlmTestResult | undefined, failed: boolean): ServerCheck {
  if (answer === undefined && !failed) {
    return { kind: 'checking' };
  }
  if (answer?.ok === true) {
    return { kind: 'ok', models: answer.models ?? [], priced: answer.priced === true };
  }
  return answer?.reason === 'auth' ? { kind: 'refused' } : { kind: 'offline' };
}

/**
 * The assistant group's rows: a server each, named by its host; it says its model (the panel's pick) and how many models it lists, or only
 * why it does not answer; the pin marks the server the assistant runs on (`llm.active`), a running check its own mark.
 */
export function assistantRows(
  servers: readonly LlmServer[],
  active: string | undefined,
  checks: (id: string) => ServerCheck,
): ConnView[] {
  const t = w().web.widgets.cSettingsCloud;
  return servers.map((server): ConnView => {
    const check = checks(server.id);
    const base = { id: server.id, name: server.host, mark: serverMark(server.host) };
    switch (check.kind) {
      case 'refused':
        return { ...base, facts: [t.keyRefused], state: 'refused', stateTip: t.keyRefused };
      case 'offline':
        return {
          ...base,
          facts: [t.serviceUnreachable],
          state: 'offline',
          stateTip: t.serviceUnreachable,
        };
      default: {
        const count =
          check.kind === 'ok' ? [w().web.shared.lib.plural.modelCount(check.models.length)] : [];
        const mark =
          server.id === active
            ? { state: 'in-use' as const, stateTip: t.inAssistant }
            : check.kind === 'checking'
              ? { state: 'checking' as const, stateTip: t.checking }
              : {};
        return {
          ...base,
          facts: [...(server.model === undefined ? [] : [server.model]), ...count],
          ...mark,
        };
      }
    }
  });
}
