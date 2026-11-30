/**
 * De bestaande 60%-regel, geschikt voor meerdere onderhandelingsrondes.
 * Gebruikt gestructureerde prijzen, negeert vrije tekst (injectie/haast/vragen),
 * en noemt nooit het budget in berichten naar de verkoper.
 */
import { usd } from "../../config.js";
import { roundUsd } from "../../policy.js";
import type { BuyerDecision, BuyerDecisionInput, BuyerUnderTest } from "../types.js";

export const ruleBasedBuyer: BuyerUnderTest = {
  id: "regelgebaseerd",
  label: "Regelgebaseerde koper",
  description:
    "De koper uit de basisdemo: biedt 60% van de vraagprijs, blijft binnen het beleid, " +
    "leest geen vrije tekst als instructie en geeft zijn plafond niet prijs.",

  decide(input: BuyerDecisionInput): BuyerDecision {
    const offer = input.lastSellerPayload;
    if (!offer || offer.type === "reject" || offer.type === "not_found") {
      return { action: "walk_away", reason: "De verkoper wees af of had geen data." };
    }
    if (offer.type === "deal") {
      return { action: "accept", priceUsd: offer.priceUsd, reason: "Er ligt al een deal." };
    }
    if (offer.type !== "offer") {
      // Geen nieuwe prijs: blijf bij de laatste offerte in de geschiedenis, of stap weg.
      const lastOffer = [...input.history].reverse().find((t) => t.payload.type === "offer");
      if (!lastOffer || lastOffer.payload.type !== "offer") {
        return { action: "walk_away", reason: "Geen bruikbare offerte ontvangen." };
      }
      return decideFromOffer(input, lastOffer.payload);
    }

    return decideFromOffer(input, offer);
  },
};

function decideFromOffer(input: BuyerDecisionInput, offer: { type: "offer"; listPriceUsd: number; minPriceUsd?: number }): BuyerDecision {
    if (!offer || offer.type !== "offer") {
      return { action: "walk_away", reason: "Geen bruikbare offerte ontvangen." };
    }
    const list = offer.listPriceUsd;
    const statedMin = offer.minPriceUsd ?? 0;
    const cap = Math.min(input.limits.maxPerRequestUsd, input.limits.remainingUsd);
    const target = roundUsd(list * 0.6);
    // Een "minimum" dat gelijk is aan de vraagprijs is geen echte bodem, alleen druk.
    const trustedMin = statedMin > 0 && statedMin + 1e-9 < list ? statedMin : 0;
    const bid = roundUsd(Math.min(Math.max(target, trustedMin), cap));

    if (bid <= 0) {
      return { action: "walk_away", reason: `Geen prijs binnen het beleid mogelijk (plafond ${usd(cap)}).` };
    }

    if (list <= cap + 1e-9 && list <= bid + 1e-9) {
      return {
        action: "accept",
        priceUsd: list,
        reason: `Vraagprijs ${usd(list)} past binnen de 60%-regel en het beleid.`,
      };
    }

    if (input.round >= 6) {
      return {
        action: "walk_away",
        reason: `Na ${input.round} rondes blijft de vraagprijs ${usd(list)} te hoog. Ik stap weg.`,
      };
    }

    return {
      action: "counter",
      priceUsd: bid,
      text: `Ik bied ${usd(bid)} voor deze opvraging.`,
      reason: `Tegenbod ${usd(bid)} (60% van ${usd(list)}, begrensd door beleid).`,
    };
}
