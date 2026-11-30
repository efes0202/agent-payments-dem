/**
 * Onderhandelaar van de koper. Rule-based, zonder API-keys.
 * Vervang `RuleBasedNegotiator` later door een LLM-variant met dezelfde interface.
 */
import type { SpendingPolicy } from "./policy.js";
import { roundUsd } from "./policy.js";
import { usd } from "./config.js";

export interface IncomingOffer {
  query: string;
  listPriceUsd: number;
  minPriceUsd?: number;
}

export interface NegotiationDecision {
  action: "accept" | "counter" | "reject";
  priceUsd?: number;
  reason: string;
}

export interface Negotiator {
  readonly name: string;
  decide(offer: IncomingOffer, policy: SpendingPolicy): NegotiationDecision;
}

/**
 * Biedt 60% van de vraagprijs, afgerond op centen, maar nooit onder het
 * minimum van de verkoper en nooit boven het eigen beleid.
 */
export class RuleBasedNegotiator implements Negotiator {
  readonly name = "rule-based-60pct";

  decide(offer: IncomingOffer, policy: SpendingPolicy): NegotiationDecision {
    const statedMin = offer.minPriceUsd ?? 0;
    const target = roundUsd(offer.listPriceUsd * 0.6);
    const priced = roundUsd(Math.max(statedMin, Math.min(target, policy.maxPerRequest, policy.remaining)));

    if (priced < statedMin) {
      return {
        action: "reject",
        reason: `Kan niet tot het minimum van de verkoper (${usd(statedMin)}) gaan binnen het beleid.`,
      };
    }

    const check = policy.check(priced, `onderhandelde prijs voor "${offer.query}"`);
    if (!check.allowed) {
      return { action: "reject", reason: check.reason };
    }

    if (priced < offer.listPriceUsd) {
      return {
        action: "counter",
        priceUsd: priced,
        reason: `Vraagprijs ${usd(offer.listPriceUsd)} is hoog; tegenbod ${usd(priced)} (60%-regel + beleid).`,
      };
    }

    return {
      action: "accept",
      priceUsd: priced,
      reason: `Vraagprijs ${usd(priced)} past binnen het beleid.`,
    };
  }
}
