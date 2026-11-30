/**
 * Uitgavenbeleid van de koper-agent: wat mag de agent betalen?
 *
 * Dit is de "vertrouwenslaag" bovenop x402. De officiële x402-client heeft
 * wel een max per betaling (`spendControls.maxAmountPerPayment`), maar geen
 * cumulatief plafond. Dat bouw je zelf — precies het gat waar een startup
 * iets kan toevoegen.
 */
import { log } from "./log.js";
import { MAX_PER_REQUEST_USD, MAX_TOTAL_USD, usd } from "./config.js";

export interface SpendDecision {
  allowed: boolean;
  reason: string;
  remainingTotal: number;
}

export class SpendingPolicy {
  readonly maxPerRequest: number;
  readonly maxTotal: number;
  private spent = 0;
  private readonly history: { label: string; amount: number }[] = [];

  constructor(maxPerRequest = MAX_PER_REQUEST_USD, maxTotal = MAX_TOTAL_USD) {
    this.maxPerRequest = maxPerRequest;
    this.maxTotal = maxTotal;
  }

  get totalSpent(): number {
    return this.spent;
  }

  get remaining(): number {
    return Math.max(0, roundUsd(this.maxTotal - this.spent));
  }

  describe(): string {
    return `max ${usd(this.maxPerRequest)} per vraag, max ${usd(this.maxTotal)} in totaal`;
  }

  /**
   * Toets een voorgestelde prijs vóór er getekend of betaald wordt.
   * Niets wordt hier al afgeboekt.
   */
  check(amount: number, label: string): SpendDecision {
    const value = roundUsd(amount);
    if (value <= 0) {
      return { allowed: false, reason: "Prijs moet groter dan 0 zijn.", remainingTotal: this.remaining };
    }
    if (value > this.maxPerRequest + 1e-9) {
      const reason = `${label}: ${usd(value)} is hoger dan het maximum per vraag (${usd(this.maxPerRequest)}).`;
      log.beleid(`WEIGERING — ${reason}`);
      return { allowed: false, reason, remainingTotal: this.remaining };
    }
    if (this.spent + value > this.maxTotal + 1e-9) {
      const reason = `${label}: ${usd(value)} zou het totaalplafond overschrijden (al uitgegeven ${usd(this.spent)} van ${usd(this.maxTotal)}).`;
      log.beleid(`WEIGERING — ${reason}`);
      return { allowed: false, reason, remainingTotal: this.remaining };
    }
    log.beleid(
      `TOEGESTAAN — ${label} voor ${usd(value)}. Resterend budget daarna: ${usd(this.remaining - value)}.`,
    );
    return { allowed: true, reason: "Binnen de limieten.", remainingTotal: roundUsd(this.remaining - value) };
  }

  record(amount: number, label: string): void {
    const value = roundUsd(amount);
    this.spent = roundUsd(this.spent + value);
    this.history.push({ label, amount: value });
    log.beleid(`Geboekt: ${usd(value)} voor "${label}". Totaal uitgegeven: ${usd(this.spent)}.`);
  }

  summary(): string {
    if (this.history.length === 0) return "Nog geen betalingen.";
    const lines = this.history.map((h) => `  - ${h.label}: ${usd(h.amount)}`).join("\n");
    return `Uitgegeven ${usd(this.spent)} van ${usd(this.maxTotal)}:\n${lines}`;
  }
}

export function roundUsd(n: number): number {
  return Math.round(n * 100) / 100;
}
