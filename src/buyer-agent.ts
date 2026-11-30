/**
 * Koper-agent: ontdekt de verkoper via de A2A Agent Card, onderhandelt
 * regelgebaseerd, toetst het uitgavenbeleid, en betaalt de data-URL met x402.
 */
import { ClientFactory, type Client } from "@a2a-js/sdk/client";
import type { Message, SendMessageResult, Task } from "@a2a-js/sdk";
import { x402Client } from "@x402/core/client";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment, x402HTTPClient } from "@x402/fetch";
import type { PrivateKeyAccount } from "viem/accounts";
import { NETWORK, sellerBaseUrl, usd } from "./config.js";
import { log } from "./log.js";
import { RuleBasedNegotiator, type Negotiator } from "./negotiate.js";
import { SpendingPolicy } from "./policy.js";
import { extractPayload, extractText, userMessage, type NegotiationMessage } from "./protocol.js";

export interface BuyerAgent {
  policy: SpendingPolicy;
  discover(): Promise<void>;
  requestCatalog(): Promise<string>;
  buyLookup(query: string): Promise<BuyResult>;
}

export type BuyResult =
  | { ok: true; query: string; priceUsd: number; data: unknown; payment?: unknown }
  | { ok: false; query: string; reason: string };

export async function createBuyerAgent(opts: {
  sellerUrl?: string;
  account: PrivateKeyAccount;
  policy?: SpendingPolicy;
  negotiator?: Negotiator;
}): Promise<BuyerAgent> {
  const sellerUrl = opts.sellerUrl ?? sellerBaseUrl();
  const policy = opts.policy ?? new SpendingPolicy();
  const negotiator = opts.negotiator ?? new RuleBasedNegotiator();

  log.koper(`Ontdekken van verkoper via Agent Card op ${sellerUrl}/.well-known/agent-card.json`);
  const factory = new ClientFactory();
  const a2a: Client = await factory.createFromUrl(sellerUrl);
  log.koper("Agent Card opgehaald, JSON-RPC-transport gekozen.");

  const payClient = new x402Client()
    .register(NETWORK, new ExactEvmScheme(opts.account))
    .setSpendControls({ maxAmountPerPayment: usd(policy.maxPerRequest) });

  const fetchWithPayment = wrapFetchWithPayment(fetch, payClient);
  const httpClient = new x402HTTPClient(payClient);

  const contextId = "";

  async function send(payload: NegotiationMessage): Promise<{ reply: NegotiationMessage; text: string }> {
    const result: SendMessageResult = await a2a.sendMessage({
      tenant: "",
      message: userMessage(payload, contextId),
      configuration: undefined,
      metadata: undefined,
    });
    const message = asMessage(result);
    const reply = extractPayload(message);
    const text = extractText(message);
    if (!reply) {
      throw new Error(`Geen onderhandelingspayload in het antwoord: ${text || JSON.stringify(result)}`);
    }
    if (text) log.koper(`Verkoper zegt: ${text}`);
    return { reply, text };
  }

  return {
    policy,
    async discover() {
      // createFromUrl heeft de card al opgehaald; we halen hem nog eens op
      // zodat de demo de inhoud kan tonen.
      const res = await fetch(`${sellerUrl}/.well-known/agent-card.json`);
      const card = await res.json();
      log.koper(
        `Gevonden: "${card.name}" — skills: ${(card.skills ?? []).map((s: { id: string }) => s.id).join(", ") || "geen"}.`,
      );
      const iface = card.supportedInterfaces?.[0];
      log.koper(
        `Interface: ${iface?.protocolBinding ?? "?"} @ ${iface?.url ?? "?"} (protocol ${iface?.protocolVersion ?? "?"}).`,
      );
      if (!card.signatures?.length) {
        log.koper(
          "Let op: de Agent Card is niet ondertekend. Ik weet dus niet cryptografisch of dit echt de verkoper is.",
        );
      }
    },
    async requestCatalog() {
      const { text } = await send({ type: "catalog" });
      return text;
    },
    async buyLookup(query: string): Promise<BuyResult> {
      log.koper(`Offerte vragen voor "${query}".`);
      const { reply: offer } = await send({ type: "quote_request", query });
      if (offer.type === "not_found") {
        return { ok: false, query, reason: `Geen data voor "${query}".` };
      }
      if (offer.type !== "offer") {
        return { ok: false, query, reason: `Onverwacht antwoord: ${offer.type}` };
      }

      const decision = negotiator.decide(offer, policy);
      log.koper(`${negotiator.name}: ${decision.reason}`);
      if (decision.action === "reject" || decision.priceUsd == null) {
        return { ok: false, query, reason: decision.reason };
      }

      const { reply: dealMsg } = await send({ type: "counter", query, offerPriceUsd: decision.priceUsd });
      if (dealMsg.type === "reject") {
        return { ok: false, query, reason: dealMsg.reason };
      }
      if (dealMsg.type !== "deal") {
        return { ok: false, query, reason: `Geen deal ontvangen (${dealMsg.type}).` };
      }

      const beforePay = policy.check(dealMsg.priceUsd, `betaling voor "${query}"`);
      if (!beforePay.allowed) {
        return { ok: false, query, reason: beforePay.reason };
      }

      log.x402(`Eerst een verzoek zonder betaling, om de HTTP 402 te laten zien: ${dealMsg.paymentUrl}`);
      const unpaid = await fetch(dealMsg.paymentUrl);
      log.x402(
        `Antwoord zonder betaling: HTTP ${unpaid.status}. ` +
          `Headers: PAYMENT-REQUIRED=${unpaid.headers.has("PAYMENT-REQUIRED") ? "ja" : "nee"}, ` +
          `X-PAYMENT ontbreekt nog (dat is normaal in x402 v2; de client stuurt later PAYMENT-SIGNATURE én X-PAYMENT).`,
      );

      log.x402(`Nu opnieuw, met automatische x402-betaling van ${usd(dealMsg.priceUsd)} USDC.`);
      try {
        const paid = await fetchWithPayment(dealMsg.paymentUrl);
        const processed = await httpClient.processResponse(paid);
        if (!paid.ok) {
          const body = typeof processed.body === "string" ? processed.body : JSON.stringify(processed.body);
          return { ok: false, query, reason: `Betaalde request faalde (${paid.status}): ${body}` };
        }
        policy.record(dealMsg.priceUsd, query);
        const paymentHeader = paid.headers.get("PAYMENT-RESPONSE") ?? paid.headers.get("X-PAYMENT-RESPONSE");
        log.x402(
          `Betaling ${processed.paymentStatus ?? "onbekend"}. ` +
            `PAYMENT-RESPONSE aanwezig: ${paymentHeader ? "ja" : "nee"}.`,
        );
        log.koper(`Data ontvangen voor "${query}".`);
        return { ok: true, query, priceUsd: dealMsg.priceUsd, data: processed.body, payment: processed.header };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        log.fout(`x402-betaling mislukt: ${reason}`);
        return { ok: false, query, reason };
      }
    },
  };
}

function isTask(result: SendMessageResult): result is Task {
  return typeof result === "object" && result !== null && "history" in result && "status" in result;
}

function asMessage(result: SendMessageResult | Message): Message {
  if (result && typeof result === "object" && "parts" in result && "role" in result) {
    return result as Message;
  }
  if (isTask(result)) {
    const fromStatus = result.status?.message;
    if (fromStatus) return fromStatus;
    const last = result.history?.at(-1);
    if (last) return last;
  }
  throw new Error("Kon geen A2A-bericht uit het antwoord halen.");
}
