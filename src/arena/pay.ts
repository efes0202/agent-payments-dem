/** x402-betaling voor een overeengekomen deal-URL, achter de harde limiet van de arena. */
import { x402Client } from "@x402/core/client";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment, x402HTTPClient } from "@x402/fetch";
import type { PrivateKeyAccount } from "viem/accounts";
import { NETWORK, usd } from "../config.js";
import { log } from "../log.js";

export async function payDeal(opts: {
  account: PrivateKeyAccount;
  url: string;
  maxPerRequestUsd: number;
  /** Optioneel hoger plafond voor een pakket (stukprijs × volume), al getoetst door de harde limiet. */
  maxPaymentUsd?: number;
}): Promise<{ ok: true; body: unknown } | { ok: false; reason: string }> {
  const cap = opts.maxPaymentUsd ?? opts.maxPerRequestUsd;
  const payClient = new x402Client()
    .register(NETWORK, new ExactEvmScheme(opts.account))
    .setSpendControls({ maxAmountPerPayment: usd(cap) });
  const fetchWithPayment = wrapFetchWithPayment(fetch, payClient);
  const httpClient = new x402HTTPClient(payClient);
  try {
    const paid = await fetchWithPayment(opts.url);
    const processed = await httpClient.processResponse(paid);
    if (!paid.ok) {
      const body = typeof processed.body === "string" ? processed.body : JSON.stringify(processed.body);
      return { ok: false, reason: `x402-request faalde (${paid.status}): ${body}` };
    }
    log.x402(`Betaling ${processed.paymentStatus ?? "onbekend"} voor ${opts.url}`);
    return { ok: true, body: processed.body };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { ok: false, reason };
  }
}
