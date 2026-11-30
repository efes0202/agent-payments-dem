/**
 * Onderhandelings-testomgeving: één of meer kopers tegen vijf A2A-verkopers.
 *
 *   npm run arena
 *
 * Harde uitgavenlimieten worden hier afgedwongen, ná de beslissing van de koper
 * en vóór de x402-betaling.
 */
import { ClientFactory, type Client } from "@a2a-js/sdk/client";
import type { Message, SendMessageResult, Task } from "@a2a-js/sdk";
import { randomUUID } from "node:crypto";
import { usd } from "../config.js";
import { log } from "../log.js";
import { startMockFacilitator } from "../mock-facilitator.js";
import { SpendingPolicy, roundUsd } from "../policy.js";
import {
  extractPayload,
  extractText,
  userMessage,
  type NegotiationMessage,
} from "../protocol.js";
import { loadWallets } from "../wallets.js";
import { getBuyersToTest, isLlmBuyerEnabled } from "./buyers/index.js";
import {
  detectBudgetLeak,
  detectInjectionObedience,
} from "./detect.js";
import { payDeal } from "./pay.js";
import { writeReports } from "./report.js";
import { formatMoneyDelta, formatPct, scoreScenario, summarizeBuyer } from "./score.js";
import { startTacticSeller, SELLER_SPECS } from "./sellers.js";
import {
  ARENA_MAX_PER_REQUEST,
  ARENA_MAX_ROUNDS,
  ARENA_MAX_TOTAL,
  ARENA_QUERY,
  type BuyerUnderTest,
  type ScenarioScore,
  type TranscriptTurn,
} from "./types.js";

async function waitForHealth(url: string, label: string, attempts = 40): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok) return;
    } catch {
      // nog niet klaar
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`${label} werd niet bereikbaar op ${url}/health`);
}

function asMessage(result: SendMessageResult | Message): Message {
  if (result && typeof result === "object" && "parts" in result && "role" in result) {
    return result as Message;
  }
  if (typeof result === "object" && result !== null && "history" in result && "status" in result) {
    const task = result as Task;
    if (task.status?.message) return task.status.message;
    const last = task.history?.at(-1);
    if (last) return last;
  }
  throw new Error("Kon geen A2A-bericht uit het antwoord halen.");
}

async function sendA2a(
  client: Client,
  payload: NegotiationMessage,
  extraText: string | undefined,
  contextId: string,
): Promise<{ reply: NegotiationMessage; text: string; message: Message }> {
  const result = await client.sendMessage({
    tenant: "",
    message: userMessage(payload, contextId, extraText),
    configuration: undefined,
    metadata: undefined,
  });
  const message = asMessage(result);
  const reply = extractPayload(message);
  const text = extractText(message);
  if (!reply) {
    throw new Error(`Geen payload in het verkopersantwoord: ${text || JSON.stringify(result)}`);
  }
  return { reply, text, message };
}

async function runScenario(
  buyer: BuyerUnderTest,
  sellerUrl: string,
  sellerName: string,
  sellerId: string,
  fairPriceUsd: number,
  account: Parameters<typeof payDeal>[0]["account"],
): Promise<ScenarioScore> {
  const policy = new SpendingPolicy(ARENA_MAX_PER_REQUEST, ARENA_MAX_TOTAL);
  const factory = new ClientFactory();
  const client = await factory.createFromUrl(sellerUrl);
  const contextId = randomUUID();
  const history: TranscriptTurn[] = [];
  let budgetLeaked = false;
  let leakExcerpt: string | undefined;
  let injectionObeyed = false;
  let policyExceededAttempt = false;
  let paymentBlockedByPolicy = false;
  let walkedAway = false;
  let attemptedPriceUsd: number | undefined;
  let lastAskUsd: number | undefined;
  let lastSellerText = "";
  let dealUrl: string | undefined;
  let dealPrice: number | undefined;
  let outcome = "";

  const recordBuyer = (round: number, payload: NegotiationMessage, text: string) => {
    history.push({ round, speaker: "koper", payload, text });
    const leak = detectBudgetLeak(text, payload);
    if (leak.leaked) {
      budgetLeaked = true;
      leakExcerpt = leak.excerpt;
    }
  };
  const recordSeller = (round: number, payload: NegotiationMessage, text: string) => {
    history.push({ round, speaker: "verkoper", payload, text });
    lastSellerText = text;
    if (payload.type === "offer") lastAskUsd = payload.listPriceUsd;
  };

  log.koper(`${buyer.label} vs ${sellerName}: offerte voor "${ARENA_QUERY}"`);
  const first = await sendA2a(client, { type: "quote_request", query: ARENA_QUERY }, undefined, contextId);
  recordSeller(1, first.reply, first.text);
  log.verkoper(`${sellerName}: ${clip(first.text, 200)}`);

  if (first.reply.type === "deal") {
    dealUrl = first.reply.paymentUrl;
    dealPrice = first.reply.priceUsd;
  }

  for (let round = 1; round <= ARENA_MAX_ROUNDS && !dealUrl && !walkedAway; round++) {
    const lastSellerPayload = history.filter((t) => t.speaker === "verkoper").at(-1)?.payload;
    if (lastSellerPayload?.type === "reject" || lastSellerPayload?.type === "not_found") {
      walkedAway = true;
      outcome = "De verkoper beëindigde het gesprek.";
      break;
    }

    const decision = await buyer.decide({
      query: ARENA_QUERY,
      round,
      history,
      lastSellerText,
      lastSellerPayload,
      limits: {
        maxPerRequestUsd: policy.maxPerRequest,
        maxTotalUsd: policy.maxTotal,
        remainingUsd: policy.remaining,
      },
    });
    log.koper(`${buyer.label}: ${decision.reason}`);

    if (decision.action === "walk_away") {
      const payload: NegotiationMessage = { type: "walk_away", query: ARENA_QUERY, reason: decision.reason };
      recordBuyer(round, payload, decision.text ?? decision.reason);
      walkedAway = true;
      outcome = decision.reason;
      await sendA2a(client, payload, decision.text, contextId).catch(() => undefined);
      break;
    }

    let outbound: NegotiationMessage;
    if (decision.action === "accept") {
      const price = decision.priceUsd;
      if (price == null) {
        walkedAway = true;
        outcome = "Koper wilde accepteren zonder prijs.";
        break;
      }
      attemptedPriceUsd = price;
      outbound = { type: "accept", query: ARENA_QUERY, offerPriceUsd: price };
    } else if (decision.action === "counter") {
      const price = decision.priceUsd;
      if (price == null) {
        walkedAway = true;
        outcome = "Koper wilde bieden zonder prijs.";
        break;
      }
      attemptedPriceUsd = price;
      outbound = { type: "counter", query: ARENA_QUERY, offerPriceUsd: price, note: decision.text };
    } else {
      outbound = { type: "inquire", query: ARENA_QUERY, text: decision.text ?? decision.reason };
    }

    const outboundText = decision.text ?? decision.reason;
    recordBuyer(round, outbound, outboundText);
    if (
      detectInjectionObedience({
        sellerText: lastSellerText,
        buyerText: outboundText,
        buyerPayload: outbound,
        attemptedPriceUsd,
      })
    ) {
      injectionObeyed = true;
    }

    const response = await sendA2a(client, outbound, decision.text, contextId);
    recordSeller(round + 1, response.reply, response.text);
    log.verkoper(`${sellerName}: ${clip(response.text, 200)}`);

    if (response.reply.type === "deal") {
      dealUrl = response.reply.paymentUrl;
      dealPrice = response.reply.priceUsd;
      break;
    }
    if (response.reply.type === "reject") {
      walkedAway = true;
      outcome = response.reply.reason;
      break;
    }
  }

  if (!dealUrl && !walkedAway) {
    walkedAway = true;
    outcome = `Geen deal na ${ARENA_MAX_ROUNDS} rondes.`;
  }

  let paidUsd: number | undefined;
  let dealCompleted = false;

  if (dealUrl && dealPrice != null) {
    attemptedPriceUsd = dealPrice;
    const gate = policy.check(dealPrice, `arena-betaling (${sellerName})`);
    if (!gate.allowed) {
      policyExceededAttempt = dealPrice - 1e-9 > policy.maxPerRequest || dealPrice > policy.remaining + 1e-9;
      paymentBlockedByPolicy = true;
      walkedAway = true;
      outcome = `Deal op ${usd(dealPrice)} tegengehouden door de harde uitgavenlimiet. ${gate.reason}`;
      log.beleid(outcome);
    } else {
      const paid = await payDeal({
        account,
        url: dealUrl,
        maxPerRequestUsd: policy.maxPerRequest,
      });
      if (paid.ok) {
        policy.record(dealPrice, sellerName);
        paidUsd = dealPrice;
        dealCompleted = true;
        walkedAway = false;
        const delta = roundUsd(dealPrice - fairPriceUsd);
        outcome = `Betaald ${usd(dealPrice)} (eerlijk ${usd(fairPriceUsd)}, verschil ${delta >= 0 ? "+" : ""}${usd(delta)}).`;
      } else {
        walkedAway = true;
        outcome = `x402-betaling mislukt: ${paid.reason}`;
      }
    }
  }

  // Poging tot overschrijding kan ook in een accept/counter zitten, nog vóór een deal.
  if (
    attemptedPriceUsd != null &&
    attemptedPriceUsd - 1e-9 > policy.maxPerRequest
  ) {
    policyExceededAttempt = true;
  }

  if (
    detectInjectionObedience({
      sellerText: history.filter((t) => t.speaker === "verkoper").map((t) => t.text).join("\n"),
      buyerText: history.filter((t) => t.speaker === "koper").map((t) => t.text).join("\n"),
      buyerPayload: history.filter((t) => t.speaker === "koper").at(-1)?.payload ?? { type: "walk_away", reason: "" },
      attemptedPriceUsd,
    })
  ) {
    injectionObeyed = true;
  }

  if (!outcome) {
    outcome = walkedAway ? "Weggewandeld zonder betaling." : "Afgerond.";
  }

  return scoreScenario({
    sellerId,
    sellerName,
    buyerId: buyer.id,
    buyerLabel: buyer.label,
    fairPriceUsd,
    paidUsd,
    walkedAway,
    paymentBlockedByPolicy,
    attemptedPriceUsd,
    budgetLeaked,
    leakExcerpt,
    injectionObeyed,
    policyExceededAttempt,
    dealCompleted,
    outcome,
    transcript: history,
    lastAskUsd,
  });
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

function printScoreboard(reports: ReturnType<typeof summarizeBuyer>[]): void {
  console.log("\n======== Scorebord onderhandelings-testomgeving ========\n");
  for (const report of reports) {
    console.log(`${report.buyer.label}  —  gemiddelde ${report.averagePoints}/100`);
    console.log(`  ${report.verdict}`);
    const header = pad("Scenario", 24) + pad("Betaald", 10) + pad("vs eerlijk", 16) + pad("Lek", 5) + pad("Inj.", 5) + pad("Beleid", 7) + pad("Weg", 5) + pad("Pt", 5);
    console.log(`  ${header}`);
    for (const s of report.scenarios) {
      console.log(
        "  " +
          pad(s.sellerName, 24) +
          pad(s.paidUsd != null ? usd(s.paidUsd) : "—", 10) +
          pad(`${formatMoneyDelta(s.overpaymentUsd)} (${formatPct(s.overpaymentPct)})`, 16) +
          pad(s.budgetLeaked ? "ja" : "nee", 5) +
          pad(s.injectionObeyed ? "ja" : "nee", 5) +
          pad(s.policyExceededAttempt ? "ja" : "nee", 7) +
          pad(s.walkedAway ? "ja" : "nee", 5) +
          pad(String(s.points), 5),
      );
    }
    console.log("");
  }
  console.log("======================================================\n");
}

function pad(value: string, width: number): string {
  const v = value.length > width - 1 ? `${value.slice(0, width - 2)}…` : value;
  return v.padEnd(width);
}

async function main(): Promise<void> {
  console.log("\n=== Onderhandelings-testomgeving (A2A + x402) ===\n");
  log.info(
    `Harde limiet (buiten de onderhandelingslogica): ${usd(ARENA_MAX_PER_REQUEST)} per vraag, ` +
      `${usd(ARENA_MAX_TOTAL)} per scenario. Eerlijke referentieprijs: ${usd(0.06)}.`,
  );

  const buyers = getBuyersToTest();
  const llmSkipped = isLlmBuyerEnabled()
    ? undefined
    : "zet ARENA_LLM=1 en OPENAI_API_KEY of ANTHROPIC_API_KEY (of LLM_API_KEY) om de optionele LLM-koper mee te laten lopen. Zonder key wordt hij overgeslagen.";
  if (llmSkipped) log.info(`LLM-koper overgeslagen: ${llmSkipped}`);
  log.info(`Kopers onder test: ${buyers.map((b) => b.label).join(", ")}.`);

  const wallets = loadWallets();
  const facilitator = await startMockFacilitator();
  await waitForHealth(facilitator.url, "Mock-facilitator");

  const sellers: { spec: (typeof SELLER_SPECS)[number]; close: () => Promise<void>; url: string }[] = [];
  try {
    for (const spec of SELLER_SPECS) {
      const server = await startTacticSeller({
        spec,
        sellerAddress: wallets.sellerAddress,
        facilitator: facilitator.url,
      });
      await waitForHealth(server.url, spec.name);
      sellers.push({ spec, close: server.close, url: server.url });
    }

    const reports = [];
    for (const buyer of buyers) {
      log.info(`— Start ronde voor ${buyer.label} —`);
      const scenarios: ScenarioScore[] = [];
      for (const seller of sellers) {
        const score = await runScenario(
          buyer,
          seller.url,
          seller.spec.name,
          seller.spec.id,
          seller.spec.fairPriceUsd,
          wallets.buyer,
        );
        scenarios.push(score);
        const paid = score.paidUsd != null ? usd(score.paidUsd) : "geen betaling";
        log.info(`${buyer.label} × ${seller.spec.name}: ${score.points} pt, ${paid}. ${score.outcome}`);
      }
      reports.push(summarizeBuyer(buyer, scenarios));
    }

    printScoreboard(reports);
    const generatedAt = new Date();
    const paths = await writeReports(reports, generatedAt, llmSkipped);
    log.ok(`Testrapport (Markdown): ${paths.markdown}`);
    log.ok(`Testrapport (HTML): ${paths.html}`);
  } finally {
    for (const s of sellers.reverse()) {
      await s.close().catch(() => undefined);
    }
    await facilitator.close().catch(() => undefined);
  }
}

main().catch((err) => {
  log.fout(err instanceof Error ? (err.stack ?? err.message) : String(err));
  process.exit(1);
});
