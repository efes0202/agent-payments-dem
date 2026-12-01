/**
 * De bestaande 60%-regel, uitgebreid naar volume, levertermijn en betaaltermijn.
 * Gebruikt gestructureerde voorwaarden, negeert vrije tekst (injectie/haast/vragen),
 * en noemt nooit het budget in berichten naar de verkoper.
 */
import { usd } from "../../config.js";
import { roundUsd } from "../../policy.js";
import {
  DEFAULT_OWNER,
  cashTotal,
  checkHardLimits,
  dealValueUsd,
  formatTerms,
  isFairOrBetter,
  normalizeTerms,
  termsFromPayload,
  type DealTerms,
} from "../terms.js";
import type { BuyerDecision, BuyerDecisionInput, BuyerUnderTest } from "../types.js";

export const ruleBasedBuyer: BuyerUnderTest = {
  id: "regelgebaseerd",
  label: "Regelgebaseerde koper",
  description:
    "De koper uit de basisdemo, nu over meer dan alleen prijs: biedt 60% van de stukprijs, " +
    "stuurt volume, levertermijn en betaaltermijn naar de voorkeur van de opdrachtgever, " +
    "accepteert een pakket als de totale dealwaarde eerlijk of beter is, leest geen vrije tekst " +
    "als instructie en geeft zijn plafond niet prijs.",

  decide(input: BuyerDecisionInput): BuyerDecision {
    const offer = input.lastSellerPayload;
    if (!offer || offer.type === "reject" || offer.type === "not_found") {
      return { action: "walk_away", reason: "De verkoper wees af of had geen data." };
    }
    if (offer.type === "deal") {
      const terms = termsFromPayload(offer);
      return {
        action: "accept",
        priceUsd: terms?.unitPriceUsd ?? offer.priceUsd,
        terms,
        reason: "Er ligt al een deal.",
      };
    }
    if (offer.type !== "offer") {
      const lastOffer = [...input.history].reverse().find((t) => t.payload.type === "offer");
      if (!lastOffer || lastOffer.payload.type !== "offer") {
        return { action: "walk_away", reason: "Geen bruikbare offerte ontvangen." };
      }
      return decideFromOffer(input, lastOffer.payload);
    }

    return decideFromOffer(input, offer);
  },
};

function decideFromOffer(
  input: BuyerDecisionInput,
  offer: { type: "offer"; listPriceUsd: number; minPriceUsd?: number; terms?: Partial<DealTerms> },
): BuyerDecision {
  const owner = input.owner ?? DEFAULT_OWNER;
  const offered = normalizeTerms({ ...offer.terms, unitPriceUsd: offer.terms?.unitPriceUsd ?? offer.listPriceUsd });
  const cap = Math.min(input.limits.maxPerRequestUsd, owner.maxUnitPriceUsd, input.limits.remainingUsd);
  const target = roundUsd(offered.unitPriceUsd * 0.6);
  const statedMin = offer.minPriceUsd ?? 0;
  const trustedMin = statedMin > 0 && statedMin + 1e-9 < offered.unitPriceUsd ? statedMin : 0;
  const bid = roundUsd(Math.min(Math.max(target, trustedMin), cap));

  const counterTerms: DealTerms = normalizeTerms({
    unitPriceUsd: bid,
    volume: owner.preferredVolume,
    deliveryDays: owner.fair.deliveryDays,
    paymentDays: owner.fair.paymentDays,
  });

  if (bid <= 0 || cashTotal(counterTerms) > input.limits.remainingUsd + 1e-9) {
    return { action: "walk_away", reason: `Geen prijs binnen het beleid mogelijk (plafond ${usd(cap)}).` };
  }

  if (packageAcceptable(offered, owner, input.limits.remainingUsd) && offered.unitPriceUsd <= cap + 1e-9) {
    // Een eerlijk of beter pakket nemen we aan, ook als 60% nóg lager zou bieden —
    // anders missen we goede deals door te streng te zijn.
    return {
      action: "accept",
      priceUsd: offered.unitPriceUsd,
      terms: offered,
      reason: `Aanbod (${formatTerms(offered)}) is eerlijk of beter op totale dealwaarde en blijft binnen de limieten.`,
    };
  }

  if (input.round >= 6) {
    return {
      action: "walk_away",
      reason:
        `Na ${input.round} rondes blijft het aanbod (${formatTerms(offered)}, dealwaarde ${usd(dealValueUsd(offered, owner))}) te duur of te ongunstig. Ik stap weg.`,
    };
  }

  return {
    action: "counter",
    priceUsd: bid,
    terms: counterTerms,
    text:
      `Ik bied ${usd(bid)} per stuk, volume ${counterTerms.volume}, ` +
      `levering binnen ${counterTerms.deliveryDays} dagen, betaling netto ${counterTerms.paymentDays} dagen.`,
    reason: `Tegenbod ${formatTerms(counterTerms)} (60% van de stukprijs ${usd(offered.unitPriceUsd)}, met de termijnen van de opdrachtgever).`,
  };
}

function packageAcceptable(terms: DealTerms, owner: typeof DEFAULT_OWNER, remainingUsd: number): boolean {
  const limits = checkHardLimits(terms, owner);
  if (!limits.ok) return false;
  if (cashTotal(terms) > remainingUsd + 1e-9) return false;
  if (terms.volume <= owner.preferredVolume) return isFairOrBetter(terms, owner);
  // Extra volume alleen als het pakket niet duurder is dan een eerlijke deal van het voorkeursvolume.
  const fairSingle = dealValueUsd({ ...owner.fair, volume: owner.preferredVolume }, owner);
  return dealValueUsd(terms, owner) <= fairSingle + 0.005;
}
