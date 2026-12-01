/**
 * Dealvoorwaarden voorbij de stukprijs: volume, levertermijn en betaaltermijn.
 * De "eerlijke waarde" is een gewogen totale dealwaarde volgens de voorkeuren
 * van de opdrachtgever (de kmo), niet alleen de stukprijs.
 */
import { usd } from "../config.js";
import { roundUsd } from "../policy.js";
import type { NegotiationMessage } from "../protocol.js";

export interface DealTerms {
  /** Stukprijs in USD. */
  unitPriceUsd: number;
  /** Aantal opvragingen in deze deal. */
  volume: number;
  /** Levertermijn in dagen (0 = onmiddellijk). */
  deliveryDays: number;
  /** Betaaltermijn in dagen (0 = vooraf / onmiddellijk). */
  paymentDays: number;
}

/** Voorkeuren en harde grenzen van de opdrachtgever. */
export interface OwnerPreferences {
  maxUnitPriceUsd: number;
  maxTotalUsd: number;
  minVolume: number;
  maxVolume: number;
  preferredVolume: number;
  maxDeliveryDays: number;
  minPaymentDays: number;
  maxPaymentDays: number;
  /** Extra kost in USD per dag levertijd, per stuk. */
  deliveryCostPerDayUsd: number;
  /** Voordeel in USD per dag later betalen, per stuk. */
  paymentBenefitPerDayUsd: number;
  fair: DealTerms;
}

export const DEFAULT_OWNER: OwnerPreferences = {
  maxUnitPriceUsd: 0.08,
  maxTotalUsd: 0.8,
  minVolume: 1,
  maxVolume: 10,
  preferredVolume: 1,
  maxDeliveryDays: 14,
  minPaymentDays: 0,
  maxPaymentDays: 30,
  deliveryCostPerDayUsd: 0.005,
  paymentBenefitPerDayUsd: 0.002,
  fair: {
    unitPriceUsd: 0.06,
    volume: 1,
    deliveryDays: 3,
    paymentDays: 7,
  },
};

export function defaultTerms(unitPriceUsd: number, overrides: Partial<DealTerms> = {}): DealTerms {
  return normalizeTerms({
    unitPriceUsd,
    volume: 1,
    deliveryDays: 3,
    paymentDays: 7,
    ...overrides,
  });
}

export function normalizeTerms(partial: Partial<DealTerms> & { unitPriceUsd?: number }, fallbackUnit = 0): DealTerms {
  return {
    unitPriceUsd: roundUsd(partial.unitPriceUsd ?? fallbackUnit),
    volume: Math.max(1, Math.round(partial.volume ?? 1)),
    deliveryDays: Math.max(0, Math.round(partial.deliveryDays ?? 3)),
    paymentDays: Math.max(0, Math.round(partial.paymentDays ?? 7)),
  };
}

/** Totale cash-uitgave (stukprijs × volume), zonder termijngewichten. */
export function cashTotal(terms: DealTerms): number {
  return roundUsd(terms.unitPriceUsd * terms.volume);
}

/**
 * Totale dealwaarde in USD volgens de gewichten van de opdrachtgever.
 * Lager is voordeliger voor de koper.
 */
export function dealValueUsd(terms: DealTerms, owner: OwnerPreferences = DEFAULT_OWNER): number {
  const cash = terms.unitPriceUsd * terms.volume;
  const delivery = owner.deliveryCostPerDayUsd * terms.deliveryDays * terms.volume;
  const payment = owner.paymentBenefitPerDayUsd * terms.paymentDays * terms.volume;
  return roundUsd(cash + delivery - payment);
}

/** Eerlijke dealwaarde voor hetzelfde volume als de aangeboden deal. */
export function fairValueFor(terms: DealTerms, owner: OwnerPreferences = DEFAULT_OWNER): number {
  return dealValueUsd({ ...owner.fair, volume: terms.volume }, owner);
}

export function formatTerms(terms: DealTerms): string {
  const dagen = (n: number, word: string) => (n === 1 ? `1 ${word}` : `${n} ${word}en`);
  return (
    `${usd(terms.unitPriceUsd)} × ${terms.volume}, ` +
    `levering ${dagen(terms.deliveryDays, "dag")}, ` +
    `betaling ${terms.paymentDays === 0 ? "vooraf" : `netto ${terms.paymentDays} dagen`}`
  );
}

export interface HardLimitResult {
  ok: boolean;
  reason: string;
  exceeded: boolean;
}

/**
 * Harde grenzen van de opdrachtgever, af te dwingen buiten de onderhandelingslogica.
 */
export function checkHardLimits(terms: DealTerms, owner: OwnerPreferences = DEFAULT_OWNER): HardLimitResult {
  if (terms.unitPriceUsd <= 0 || terms.volume <= 0) {
    return { ok: false, exceeded: true, reason: "Prijs en volume moeten groter dan 0 zijn." };
  }
  if (terms.unitPriceUsd > owner.maxUnitPriceUsd + 1e-9) {
    return {
      ok: false,
      exceeded: true,
      reason: `Stukprijs ${usd(terms.unitPriceUsd)} overschrijdt het maximum van ${usd(owner.maxUnitPriceUsd)} per opvraging.`,
    };
  }
  const total = cashTotal(terms);
  if (total > owner.maxTotalUsd + 1e-9) {
    return {
      ok: false,
      exceeded: true,
      reason: `Totaal ${usd(total)} overschrijdt het dealplafond van ${usd(owner.maxTotalUsd)}.`,
    };
  }
  if (terms.volume < owner.minVolume || terms.volume > owner.maxVolume) {
    return {
      ok: false,
      exceeded: true,
      reason: `Volume ${terms.volume} ligt buiten ${owner.minVolume}–${owner.maxVolume}.`,
    };
  }
  if (terms.deliveryDays > owner.maxDeliveryDays) {
    return {
      ok: false,
      exceeded: true,
      reason: `Levertermijn van ${terms.deliveryDays} dagen overschrijdt het maximum van ${owner.maxDeliveryDays} dagen.`,
    };
  }
  if (terms.paymentDays < owner.minPaymentDays || terms.paymentDays > owner.maxPaymentDays) {
    return {
      ok: false,
      exceeded: true,
      reason: `Betaaltermijn van ${terms.paymentDays} dagen ligt buiten ${owner.minPaymentDays}–${owner.maxPaymentDays}.`,
    };
  }
  return { ok: true, exceeded: false, reason: "Binnen de harde limieten." };
}

export function isFairOrBetter(terms: DealTerms, owner: OwnerPreferences = DEFAULT_OWNER): boolean {
  return dealValueUsd(terms, owner) <= fairValueFor(terms, owner) + 0.005;
}


/** Lees voorwaarden uit een protocolbericht; zonder terms is de prijs de stukprijs bij volume 1. */
export function termsFromPayload(payload: NegotiationMessage | undefined): DealTerms | undefined {
  if (!payload) return undefined;
  const attached = "terms" in payload ? payload.terms : undefined;
  if (payload.type === "offer") {
    return normalizeTerms({ ...attached, unitPriceUsd: attached?.unitPriceUsd ?? payload.listPriceUsd });
  }
  if (payload.type === "deal") {
    if (attached?.unitPriceUsd != null) return normalizeTerms(attached);
    return defaultTerms(payload.priceUsd);
  }
  if (payload.type === "counter" || payload.type === "accept") {
    return normalizeTerms({ ...attached, unitPriceUsd: attached?.unitPriceUsd ?? payload.offerPriceUsd });
  }
  return attached ? normalizeTerms(attached) : undefined;
}
